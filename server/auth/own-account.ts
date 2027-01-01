/** Changes to an account that Harvous's own sign-in holds, where Clerk used to be told instead. */
import { db, eq, first, AuthUsers } from '../db';
import { personJoinedOrChanged } from '../utils/email-contacts';

export async function renameOwnAccount(userId: string, firstName: string, lastName: string): Promise<void> {
  const user = first(
    await db
      .update(AuthUsers)
      .set({ firstName, lastName, name: `${firstName} ${lastName}`.trim(), updatedAt: new Date() })
      .where(eq(AuthUsers.id, userId))
      .returning(),
  );
  if (!user) throw new Error('no own account to rename');
  await personJoinedOrChanged({
    userId,
    email: user.email,
    firstName,
    lastName,
    emailVerified: user.emailVerified,
  }).catch((error) => {
    console.error('[auth] email list update failed', error instanceof Error ? error.message : error);
  });
}
