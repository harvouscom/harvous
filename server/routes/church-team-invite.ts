/**
 * The page an emailed staff invite opens (`/churches/team/:token`), for churches whose staff list
 * lives in Harvous (server/utils/church-roster-store.ts). Clerk hosts its own page for its invites.
 *
 *   GET  /api/church/team-invite/:token         — public; what the page shows
 *   POST /api/church/team-invite/:token/accept  — signed in; joins the team
 *
 * Holding the token is the proof, as it is with Clerk's invites: it was only ever sent to that
 * inbox, and people often use a different address for Harvous than the one their church knows. The
 * invited address is never shown back.
 */
import { Hono } from 'hono';
import { db, first, UserMetadata, eq } from '../db';
import { getAuthenticatedAuth, requireAuth, requireParam } from '../middleware/auth';
import { rateLimit } from '@/utils/rate-limit';
import { handleAPIError } from '@/utils/error-handling';
import { acceptOwnInvite, findOwnInviteByToken } from '../utils/church-roster-store';
import { connectUserToChurch } from '../utils/church-selection-write';
import { syncChurchStaffForOrg } from '../utils/church-staff-sync';
import { getActiveChurchByOrgId } from '../utils/church-staff';
import { isOwnRosterEnabled } from '../utils/clerk-org';

const app = new Hono();

const GONE = { error: 'This invite is no longer active', code: 'INVITE_GONE' } as const;

async function resolveInvite(token: string) {
  if (!isOwnRosterEnabled()) return null;
  const invite = await findOwnInviteByToken(token);
  if (!invite) return null;
  const church = await getActiveChurchByOrgId(invite.orgId);
  return church ? { invite, church } : null;
}

app.get('/api/church/team-invite/:token', rateLimit('read'), async (c) => {
  try {
    c.header('Cache-Control', 'private, max-age=0, no-store');
    const found = await resolveInvite(requireParam(c, 'token'));
    if (!found) return c.json(GONE, 410);
    const { invite, church } = found;
    const inviter = invite.invitedByUserId
      ? first(
          await db
            .select({ firstName: UserMetadata.firstName })
            .from(UserMetadata)
            .where(eq(UserMetadata.userId, invite.invitedByUserId))
            .limit(1),
        )
      : null;
    return c.json({
      church: { name: church.name, city: church.city, state: church.state },
      role: invite.role,
      inviterFirstName: inviter?.firstName ?? null,
    });
  } catch (error) {
    const e = handleAPIError(error, { endpoint: '/api/church/team-invite/:token', action: 'preview_team_invite' });
    return c.json({ error: e.message, code: e.code }, 500);
  }
});

app.post('/api/church/team-invite/:token/accept', requireAuth, rateLimit('write'), async (c) => {
  try {
    const { userId } = getAuthenticatedAuth(c);
    const found = await resolveInvite(requireParam(c, 'token'));
    if (!found) return c.json(GONE, 410);
    const { invite, church } = found;

    const result = await acceptOwnInvite(invite.id, userId);
    if (result === 'gone') return c.json(GONE, 410);
    if (result === 'full') {
      return c.json({ error: 'This team is full. Ask your church admin to make room.', code: 'TEAM_FULL' }, 409);
    }

    /* They are on the team now. What follows gives them their rooms and, if they have no church
       yet, this one; the Sync button repairs a miss, so neither may turn a join into an error. */
    await syncChurchStaffForOrg(church.orgId).catch((error) => {
      console.error('[church-team-invite] staff sync failed', error instanceof Error ? error.message : error);
    });
    try {
      const meta = first(
        await db
          .select({ connectedChurchId: UserMetadata.connectedChurchId })
          .from(UserMetadata)
          .where(eq(UserMetadata.userId, userId))
          .limit(1),
      );
      if (!meta?.connectedChurchId) await connectUserToChurch(userId, church);
    } catch (error) {
      console.error('[church-team-invite] connect failed', error instanceof Error ? error.message : error);
    }
    return c.json({ success: true, alreadyStaff: result === 'already-staff', churchName: church.name });
  } catch (error) {
    const e = handleAPIError(error, { endpoint: '/api/church/team-invite/:token/accept', action: 'accept_team_invite' });
    return c.json({ error: e.message, code: e.code }, 500);
  }
});

export default app;
