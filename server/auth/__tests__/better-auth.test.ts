import { describe, expect, it } from 'vitest';
import { hasOwnSessionCookie, isBetterAuthEnabled } from '../config';
import { verifiedEmails } from '../clerk-people';
import { buildCodeEmail } from '../sign-in-email';

const env = (values: Record<string, string>) => values as unknown as NodeJS.ProcessEnv;

describe('own sign-in settings', () => {
  it('needs both the switch and a secret', () => {
    expect(isBetterAuthEnabled(env({}))).toBe(false);
    expect(isBetterAuthEnabled(env({ BETTER_AUTH: 'on' }))).toBe(false);
    expect(isBetterAuthEnabled(env({ BETTER_AUTH_SECRET: 'x' }))).toBe(false);
    expect(isBetterAuthEnabled(env({ BETTER_AUTH: 'on', BETTER_AUTH_SECRET: 'x' }))).toBe(true);
  });

  it('recognizes only our own session cookie', () => {
    expect(hasOwnSessionCookie('__Secure-harvous.session_token=a.b')).toBe(true);
    expect(hasOwnSessionCookie('x=1; harvous.session_token=a.b')).toBe(true);
    expect(hasOwnSessionCookie('__session=a.b.c; notharvous.session_token=a')).toBe(false);
    expect(hasOwnSessionCookie(undefined)).toBe(false);
  });
});

describe('verifiedEmails', () => {
  it('puts the main address first and leaves out unconfirmed ones', () => {
    const email = (id: string, email_address: string, status: string) => ({ id, email_address, verification: { status } });
    expect(verifiedEmails({
      id: 'user_1', primary_email_address_id: 'b',
      email_addresses: [email('a', 'Two@x.co', 'verified'), email('b', 'One@x.co', 'verified'), email('c', 'three@x.co', 'unverified')],
    })).toEqual(['one@x.co', 'two@x.co']);
  });
});

describe('buildCodeEmail', () => {
  it('shows the code first and in both versions', () => {
    const mail = buildCodeEmail('042917', 'sign-in', 10);
    expect(mail.subject).toBe('042917 is your Harvous code');
    expect(mail.text).toContain('042917');
    expect(mail.html).toContain('042917');
  });
});
