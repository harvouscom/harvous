/**
 * Email members that sign-in is leaving Clerk. docs/CLERK_EXIT.md, "Telling members".
 *
 * Without --send it only counts: who would get it, who has no confirmed address, whose mail bounces.
 * It reads Clerk and our database and writes to neither.
 *
 *   npx tsx server/scripts/sign-in-move-notice.ts --on=2027-03-01 [--who=parents]
 *   ... --out=<folder outside this checkout>      writes the email and the ids it can't reach
 *   ... --out=<folder> --test-to=<your address>   sends one copy there
 *   ... --out=<folder> --send                     asks you to type "send", then sends
 *
 * sent-members.csv and sent-parents.csv in the folder are the record. Run it again after a stop (the
 * sender has a daily limit) and it skips everyone already sent.
 *
 * Needs CLERK_SECRET_KEY, the database, and CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_EMAIL_API_TOKEN to send.
 */
import 'dotenv/config';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { homedir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { eq } from 'drizzle-orm';
import { daysUntil, moveNotice, NOTICE_DAYS, planNotice, type NoticeKind } from '../auth/move-notice';
import { cloudflareEmailConfig, sendCloudflareEmail } from '../family/cloudflare-email';
import { requireDbTarget } from '../utils/require-db-target';
import { sendNotices } from './child-notice-change-email';

const arg = (argv: readonly string[], name: string) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

export async function run(argv: readonly string[], env = process.env) {
  const movesOn = arg(argv, 'on');
  if (!movesOn) throw new Error('--on=<the day it moves, 2027-03-01> is required.');
  const kind = (arg(argv, 'who') ?? 'members') as NoticeKind;
  if (kind !== 'members' && kind !== 'parents') throw new Error('--who is members or parents.');
  const daysLeft = daysUntil(movesOn);
  const example = moveNotice(kind, movesOn, 'Ruth');
  const rawOut = arg(argv, 'out');
  const outDir = rawOut ? resolve(rawOut.replace(/^~(?=\/|$)/, homedir())) : undefined;
  if (outDir && !relative(process.cwd(), outDir).startsWith('..')) throw new Error('--out must be outside this checkout: it will hold addresses.');
  const sentLog = outDir && join(outDir, `sent-${kind}.csv`);
  const sending = argv.includes('--send');
  const testTo = arg(argv, 'test-to');
  const cloudflare = cloudflareEmailConfig(env);
  if ((sending || testTo) && !(outDir && cloudflare)) throw new Error('Sending needs --out, CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_EMAIL_API_TOKEN.');
  // A send that is being finished the next day keeps the promise the first day made.
  if (sending && daysLeft < NOTICE_DAYS && !existsSync(sentLog!)) throw new Error(`Members are promised ${NOTICE_DAYS} days and ${movesOn} is ${daysLeft} away. Pick a later day.`);

  if (testTo) {
    const result = await sendCloudflareEmail(cloudflare!, { to: testTo, ...example, subject: `[Test] ${example.subject}` });
    console.log(result.ok ? 'Test sent.' : `Test failed: ${result.code}`);
    return;
  }

  requireDbTarget({ scriptName: 'sign-in-move-notice', writes: false, argv, env });
  const { db, EmailContacts } = await import('../db');
  const { FamilyChildren } = await import('../db/schema');
  const { allClerkPeople } = await import('../auth/clerk-people');
  const [people, bounced, parents] = await Promise.all([
    allClerkPeople(),
    db.select({ email: EmailContacts.email }).from(EmailContacts).where(eq(EmailContacts.status, 'bounced')),
    db.select({ id: FamilyChildren.parentUserId }).from(FamilyChildren).where(eq(FamilyChildren.status, 'active')),
  ]);
  const plan = planNotice(people, new Set(bounced.map((row) => row.email)), kind === 'parents' ? new Set(parents.map((row) => row.id)) : undefined);
  console.log(`${people.length} people in Clerk. ${kind}: ${plan.send.length} to email, ${plan.unconfirmed.length} with no confirmed address, ${plan.bounced.length} whose mail bounces.`);
  if (!outDir) return console.log(`\nSubject: ${example.subject}\n\n${example.text}`);

  mkdirSync(outDir, { recursive: true, mode: 0o700 });
  writeFileSync(join(outDir, `email-${kind}.html`), example.html);
  writeFileSync(join(outDir, `cannot-reach-${kind}.csv`), ['id,why', ...plan.unconfirmed.map((id) => `${id},no confirmed address`), ...plan.bounced.map((id) => `${id},bounces`)].join('\n') + '\n', { mode: 0o600 });
  if (!sending || !plan.send.length) return;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`\nEmail ${plan.send.length} ${kind}? Type "send" to go ahead: `);
  rl.close();
  if (answer.trim() !== 'send') return console.log('Nothing sent.');
  const tally = await sendNotices(plan.send, (r) => moveNotice(kind, movesOn, r.firstName), sentLog!, (email) => sendCloudflareEmail(cloudflare!, email));
  console.log(`Sent ${tally.sent}, sent before ${tally.skipped}, failed ${tally.failed}.${tally.stopped ? ' Stopped early: run the same command again once it’s fixed, or tomorrow if it was the daily limit.' : ''}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  run(process.argv.slice(2)).then(() => process.exit(0), (error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
}
