/**
 * Admin › People: everybody on the Harvous email list, members and people who only get the
 * emails. The list itself, and its rules, live in server/utils/email-contacts.ts.
 *
 *   GET    /api/admin/people?q=&filter=&tag=&limit=  — find people
 *   GET    /api/admin/people/export.csv              — the whole list
 *   GET    /api/admin/people/:id                     — one person
 *   POST   /api/admin/people/:id/tags                — {tag}
 *   DELETE /api/admin/people/:id/tags                — {tag}
 *   POST   /api/admin/people/import                  — {apply}: count, or copy, from Audienceful
 *
 * Nothing here sends, or changes who may be emailed: until mailings leave Audienceful, stopping
 * somebody's emails has to happen there, and the import brings it over. What people write is never read.
 */
import { Hono } from 'hono';
import { db, EmailContacts, Entitlements, FamilyMembers, UserMetadata, and, count, desc, eq, isNull, isNotNull, or, sql, type SQL } from '../db';
import { requireHarvousAdmin } from '../utils/harvous-admin';
import { contactsToCsv, importFromAudienceful, withTag, withoutTag } from '../utils/email-contacts';
import { isPgUndefinedRelation } from '../utils/pg-undefined-relation';
import { handleAPIError } from '@/utils/error-handling';

const app = new Hono();

const FILTERS: Record<string, SQL | undefined> = {
  all: undefined,
  members: isNotNull(EmailContacts.userId),
  'email-only': isNull(EmailContacts.userId),
  unsubscribed: eq(EmailContacts.status, 'unsubscribed'),
  bounced: eq(EmailContacts.status, 'bounced'),
};
const PAGE = 100;
const MAX_ROWS = 5000;

const hasPlus = sql<boolean>`exists (select 1 from ${Entitlements} where ${Entitlements.userId} = ${EmailContacts.userId} and ${Entitlements.status} = 'active')`;
const isChild = sql<boolean>`exists (select 1 from ${FamilyMembers} where ${FamilyMembers.userId} = ${EmailContacts.userId} and ${FamilyMembers.role} = 'child')`;
const columns = {
  id: EmailContacts.id,
  email: EmailContacts.email,
  userId: EmailContacts.userId,
  firstName: EmailContacts.firstName,
  lastName: EmailContacts.lastName,
  status: EmailContacts.status,
  tags: EmailContacts.tags,
  plus: hasPlus,
  child: isChild,
  lastActiveAt: UserMetadata.lastActiveAt,
};

function failed(error: unknown, action: string) {
  const missing = isPgUndefinedRelation(error, 'EmailContacts');
  const e = handleAPIError(error, { endpoint: '/api/admin/people', action });
  return missing ? { error: 'The email list isn’t set up in the database yet.', code: 'LIST_MISSING' } : { error: e.message, code: e.code };
}

// Covers `/api/admin/people` itself too.
app.use('/api/admin/people/*', async (c, next) => (await requireHarvousAdmin(c)) ?? next());

app.get('/api/admin/people', async (c) => {
  try {
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    const tag = (c.req.query('tag') ?? '').trim();
    const limit = Math.min(MAX_ROWS, Math.max(1, Number(c.req.query('limit')) || PAGE));
    // strpos, not LIKE: an underscore in an address is an underscore.
    const has = (value: unknown) => sql`strpos(lower(coalesce(${value}, '')), ${q}) > 0`;
    const where = and(
      FILTERS[c.req.query('filter') ?? 'all'],
      tag ? sql`${EmailContacts.tags} @> ${JSON.stringify([tag])}::jsonb` : undefined,
      q ? or(has(EmailContacts.email), has(sql`concat_ws(' ', ${EmailContacts.firstName}, ${EmailContacts.lastName})`), has(sql`${EmailContacts.tags}::text`)) : undefined,
    );
    const [people, [{ matching }], [counts], tags] = await Promise.all([
      db
        .select(columns)
        .from(EmailContacts)
        .leftJoin(UserMetadata, eq(UserMetadata.userId, EmailContacts.userId))
        .where(where)
        .orderBy(sql`${UserMetadata.lastActiveAt} desc nulls last`, desc(EmailContacts.createdAt), EmailContacts.id)
        .limit(limit),
      db.select({ matching: count() }).from(EmailContacts).where(where),
      db
        .select({
          all: count(),
          members: count(EmailContacts.userId),
          subscribed: sql<number>`(count(*) filter (where ${EmailContacts.status} = 'subscribed'))::int`,
          unsubscribed: sql<number>`(count(*) filter (where ${EmailContacts.status} = 'unsubscribed'))::int`,
          bounced: sql<number>`(count(*) filter (where ${EmailContacts.status} = 'bounced'))::int`,
        })
        .from(EmailContacts),
      db.execute(sql`select tag, count(*)::int as people from ${EmailContacts}, jsonb_array_elements_text(${EmailContacts.tags}) as tag group by tag order by people desc, tag`),
    ]);
    return c.json({ people, matching, counts, tags: [...(tags as unknown as Iterable<{ tag: string; people: number }>)] });
  } catch (error) {
    return c.json(failed(error, 'admin_people_list'), 500);
  }
});

app.get('/api/admin/people/export.csv', async (c) => {
  try {
    const rows = await db.select().from(EmailContacts).orderBy(EmailContacts.email);
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', 'attachment; filename="harvous-people.csv"');
    c.header('Cache-Control', 'private, no-store');
    return c.body(contactsToCsv(rows));
  } catch (error) {
    return c.json(failed(error, 'admin_people_export'), 500);
  }
});

app.post('/api/admin/people/import', async (c) => {
  const apiKey = process.env.AUDIENCEFUL_API_KEY;
  if (!apiKey) return c.json({ error: 'Harvous has no Audienceful key.', code: 'NO_KEY' }, 503);
  try {
    const body = (await c.req.json().catch(() => ({}))) as { apply?: unknown };
    return c.json(await importFromAudienceful({ apiKey, dryRun: body?.apply !== true }));
  } catch (error) {
    return c.json(failed(error, 'admin_people_import'), 500);
  }
});

app.get('/api/admin/people/:id', async (c) => {
  try {
    const [person] = await db
      .select({
        ...columns,
        statusChangedAt: EmailContacts.statusChangedAt,
        emailVerified: EmailContacts.emailVerified,
        signupAttribution: EmailContacts.signupAttribution,
        audienceful: EmailContacts.audienceful,
        createdAt: EmailContacts.createdAt,
        joinedAt: UserMetadata.createdAt,
        churchName: UserMetadata.churchName,
      })
      .from(EmailContacts)
      .leftJoin(UserMetadata, eq(UserMetadata.userId, EmailContacts.userId))
      .where(eq(EmailContacts.id, c.req.param('id')))
      .limit(1);
    return person ? c.json({ person }) : c.json({ error: 'That person isn’t on the list.', code: 'NOT_FOUND' }, 404);
  } catch (error) {
    return c.json(failed(error, 'admin_people_detail'), 500);
  }
});

for (const [method, change] of [['POST', withTag], ['DELETE', withoutTag]] as const) {
  app.on(method, '/api/admin/people/:id/tags', async (c) => {
    try {
      const body = (await c.req.json().catch(() => ({}))) as { tag?: unknown };
      const tag = typeof body?.tag === 'string' ? body.tag.trim() : '';
      if (!tag || tag.length > 60) return c.json({ error: 'A tag is 1 to 60 characters.', code: 'BAD_TAG' }, 400);
      const tags = await db.transaction(async (tx) => {
        const [row] = await tx.select({ tags: EmailContacts.tags }).from(EmailContacts).where(eq(EmailContacts.id, c.req.param('id'))).for('update');
        if (!row) return null;
        const next = change(row.tags, tag);
        await tx.update(EmailContacts).set({ tags: next, updatedAt: new Date() }).where(eq(EmailContacts.id, c.req.param('id')));
        return next;
      });
      return tags ? c.json({ tags }) : c.json({ error: 'That person isn’t on the list.', code: 'NOT_FOUND' }, 404);
    } catch (error) {
      return c.json(failed(error, 'admin_people_tags'), 500);
    }
  });
}

export default app;
