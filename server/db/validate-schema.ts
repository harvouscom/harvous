/**
 * Schema Validation Script
 *
 * Connects to the Supabase Postgres database via Drizzle and validates
 * that all expected tables are accessible with the expected column names.
 *
 * Run with: npx tsx server/db/validate-schema.ts
 *
 * Requires SUPABASE_DATABASE_URL (or SUPABASE_DIRECT_URL) in .env.
 */

import { config } from 'dotenv';
import { resolve } from 'path';
import { pathToFileURL } from 'node:url';
config({ path: resolve(import.meta.dirname || __dirname, '..', '..', '.env') });

export const REQUIRED_COLUMNS: Record<string, readonly string[]> = {
  LegalAcknowledgments: ['id', 'userId', 'document', 'version', 'surface', 'acknowledgedAt'],
  Spaces: ['deletedAt', 'recoveryUntil', 'ministryId', 'audience'],
  ChurchMinistries: ['id', 'orgId', 'name', 'description', 'sortOrder', 'createdByUserId', 'archivedAt', 'createdAt', 'updatedAt'],
  ChurchMinistryStaff: ['id', 'orgId', 'ministryId', 'userId', 'createdByUserId', 'createdAt'],
  AuthUsers: [
    'id', 'name', 'firstName', 'lastName', 'email', 'emailVerified', 'image', 'importedFromClerkAt', 'createdAt', 'updatedAt',
  ],
  AuthEmailAliases: [
    'email', 'userId', 'createdAt',
  ],
  AuthSessions: [
    'id', 'userId', 'token', 'expiresAt', 'ipAddress', 'userAgent', 'createdAt', 'updatedAt',
  ],
  AuthAccounts: [
    'id', 'userId', 'accountId', 'providerId', 'accessToken', 'refreshToken', 'idToken', 'accessTokenExpiresAt', 'refreshTokenExpiresAt', 'scope', 'password', 'createdAt', 'updatedAt',
  ],
  AuthVerifications: [
    'id', 'identifier', 'value', 'expiresAt', 'createdAt', 'updatedAt',
  ],
  AuthPasskeys: [
    'id', 'userId', 'name', 'publicKey', 'credentialID', 'counter', 'deviceType', 'backedUp', 'transports', 'aaguid', 'createdAt',
  ],
  AuthConnectClients: [
    'id', 'clientId', 'clientSecret', 'clientDiscoveryId', 'disabled', 'skipConsent', 'enableEndSession', 'subjectType', 'scopes', 'clientCredentialsScopes', 'userId', 'createdAt', 'updatedAt', 'name', 'uri', 'icon', 'contacts', 'tos', 'policy', 'softwareId', 'softwareVersion', 'softwareStatement', 'redirectUris', 'postLogoutRedirectUris', 'backchannelLogoutUri', 'backchannelLogoutSessionRequired', 'tokenEndpointAuthMethod', 'applicationType', 'jwks', 'jwksUri', 'grantTypes', 'responseTypes', 'requirePKCE', 'dpopBoundAccessTokens', 'referenceId', 'metadata',
  ],
  AuthConnectResources: [
    'id', 'identifier', 'name', 'accessTokenTtl', 'refreshTokenTtl', 'signingAlgorithm', 'signingKeyId', 'allowedScopes', 'customClaims', 'dpopBoundAccessTokensRequired', 'disabled', 'createdAt', 'updatedAt', 'policyVersion', 'metadata',
  ],
  AuthConnectClientResources: [
    'id', 'clientId', 'resourceId', 'metadata', 'createdAt',
  ],
  AuthConnectRefreshTokens: [
    'id', 'token', 'clientId', 'sessionId', 'userId', 'referenceId', 'authorizationCodeId', 'resources', 'requestedUserInfoClaims', 'expiresAt', 'createdAt', 'revoked', 'rotatedAt', 'rotationReplayResponse', 'rotationReplayExpiresAt', 'authTime', 'confirmation', 'scopes',
  ],
  AuthConnectAccessTokens: [
    'id', 'token', 'clientId', 'sessionId', 'userId', 'referenceId', 'authorizationCodeId', 'resources', 'requestedUserInfoClaims', 'refreshId', 'expiresAt', 'createdAt', 'revoked', 'confirmation', 'scopes',
  ],
  AuthConnectConsents: [
    'id', 'clientId', 'userId', 'referenceId', 'resources', 'requestedUserInfoClaims', 'scopes', 'createdAt', 'updatedAt',
  ],
  AuthConnectAssertions: [
    'id', 'expiresAt',
  ],
  ChurchStaffRosters: ['orgId', 'source', 'createdAt'],
  ChurchStaff: ['id', 'orgId', 'userId', 'role', 'createdAt', 'updatedAt'],
  ChurchStaffInvites: [
    'id', 'orgId', 'email', 'role', 'tokenHash', 'invitedByUserId', 'status', 'acceptedByUserId',
    'expiresAt', 'createdAt', 'updatedAt',
  ],
  ChurchContentSubmissions: [
    'id', 'orgId', 'channelSpaceId', 'noteId', 'authorUserId', 'planThreadId', 'status', 'publishAt',
    'reviewedByUserId', 'reviewedAt', 'reviewNote', 'publishedAt', 'createdAt', 'updatedAt',
  ],
  StudyPlanStepGuides: ['id', 'threadId', 'noteId', 'leaderNotes', 'questions', 'copiedFromGuideId', 'updatedByUserId', 'createdAt', 'updatedAt'],
  GatheringAgendas: ['id', 'serviceId', 'items', 'stepThreadId', 'stepNoteId', 'updatedByUserId', 'createdAt', 'updatedAt'],
  StudyPlanLibraryItems: ['id', 'threadId', 'noteId', 'libraryItemId', 'sortOrder', 'attachedByUserId', 'createdAt'],
  StudyPlanCopyBaselines: ['id', 'threadId', 'sourceThreadId', 'stepFingerprints', 'createdAt', 'updatedAt'],
  // Without these the shared-thread import has nothing to be idempotent on,
  // and a repeat click silently forks a second copy of the whole thread.
  Threads: ['copiedFromThreadId', 'copiedFromAuthorId'],
  Notes: [
    'currentVersionId',
    'copiedFromNoteId',
    'copiedFromVersionId',
    'copiedFromAuthorId',
    'copiedFromAuthorDisplayName',
    'startedFromTemplateId',
    'startedFromTemplateName',
    'coEditEnabled',
    'coEditEnabledAt',
    // The staff half of the sermon link. Named here so a database missing it
    // fails loudly rather than silently dropping every "Write this sermon" link.
    'plannedForServiceId',
  ],
  NoteVersions: [
    'id',
    'noteId',
    'version',
    'title',
    'content',
    'contentEncrypted',
    'source',
    'authorId',
    'editedBy',
    'createdAt',
  ],
  SpaceNotes: [
    'id',
    'spaceId',
    'noteId',
    'addedBy',
    'addedAt',
    'updatedAt',
    'removedBy',
    'removedAt',
    'isPinned',
    'primaryCollection',
    'secondaryCollections',
    'collectionPinned',
    'collectionUserOverride',
    'order',
    'coEditEnabled',
    'coEditEnabledAt',
  ],
  StudyThreadEntries: [
    'spaceId',
    'noteVersionId',
    'resolvedVersionId',
    'anchorQuote',
    'anchorPrefixContext',
    'anchorSuffixContext',
    'anchorStatus',
    'resolvedAnchorStart',
    'resolvedAnchorEnd',
    'anchorResolvedAt',
    'anchorDetachedAt',
    'actorDisplayNameSnapshot',
  ],
  // Only the two church columns: the rest of ReviewItems predates this list.
  ReviewItems: ['churchExerciseId', 'churchExerciseVersion'],
  ChurchReviewExercises: [
    'id',
    'churchId',
    'orgId',
    'channelSpaceId',
    'kind',
    'prompt',
    'content',
    'scriptureReference',
    'translation',
    'origin',
    'suggestionKey',
    'sourceNoteId',
    'sourceServiceId',
    'sourceSeriesId',
    'status',
    'version',
    'answeredCount',
    'createdBy',
    'updatedBy',
    'publishedAt',
    'createdAt',
    'updatedAt',
  ],
  Families: ['id', 'ownerUserId', 'spaceId', 'frozenAt', 'frozenReason', 'createdAt', 'updatedAt'],
  FamilyRoleRequests: [
    'id',
    'familyId',
    'userId',
    'toRole',
    'status',
    'escalatedAt',
    'supportTicketId',
    'decidedBy',
    'decidedVia',
    'decidedAt',
    'createdAt',
  ],
  FamilyEvents: ['id', 'familyId', 'actorUserId', 'actorKind', 'kind', 'targetUserId', 'detail', 'reason', 'createdAt'],
  FamilyMembers: [
    'id',
    'familyId',
    'userId',
    'role',
    'invitedBy',
    'inviteId',
    'joinedAt',
    'roleChangedAt',
    'roleChangedBy',
    'createdAt',
    'updatedAt',
  ],
  FamilyInvites: [
    'id',
    'familyId',
    'token',
    'role',
    'label',
    'createdBy',
    'expiresAt',
    'redeemedBy',
    'redeemedAt',
    'revokedAt',
    'createdAt',
  ],
  ChurchJoinLinks: [
    'id',
    'churchId',
    'token',
    'createdBy',
    'useCount',
    'revokedAt',
    'revokedReason',
    'createdAt',
  ],
  Churches: [
    'id',
    'orgId',
    'hmcChurchId',
    'name',
    'city',
    'state',
    'country',
    'timezone',
    'createdBy',
    'billingPlan',
    'billingPlanUpdatedAt',
    'billingSubscriptionId',
    'billingStatus',
    'pilotUntil',
    'isActive',
    'deletedAt',
    'recoveryUntil',
    'createdAt',
    'updatedAt',
  ],
  ChurchServices: [
    'id',
    'churchId',
    'spaceId',
    'serviceDate',
    'serviceTime',
    'title',
    'seriesId',
    'reference',
    'starterTemplateId',
    'createdBy',
    'updatedBy',
    'createdAt',
    'updatedAt',
  ],
  ChurchServiceTimes: [
    'id',
    'churchId',
    'dayOfWeek',
    'startTime',
    'label',
    'sortOrder',
    'createdAt',
    'updatedAt',
  ],
  ChurchServiceTimeAssignments: ['id', 'serviceId', 'serviceTimeId', 'serviceDate', 'createdAt'],
  ChurchServiceChoices: ['userId', 'churchId', 'hmcChurchId', 'dayOfWeek', 'startTime', 'createdAt', 'updatedAt'],
  ChurchServiceTimeSpaces: ['id', 'churchId', 'serviceTimeId', 'spaceId', 'createdByUserId', 'createdAt'],
  ChurchApplications: [
    'id', 'hmcChurchId', 'name', 'city', 'state', 'country', 'applicantUserId', 'source', 'applicantName', 'applicantRole',
    'contactEmail', 'timezone', 'notes', 'startWith', 'startWhen', 'sundaySize', 'status', 'decidedByUserId', 'decidedAt', 'decisionNote',
    'churchId', 'createdAt', 'updatedAt',
  ],
  ChurchAdminNotes: ['id', 'churchId', 'body', 'createdByUserId', 'createdAt'],
  ChurchInvoices: [
    'id', 'churchId', 'amountCents', 'reference', 'sentAt', 'paidAt', 'coversUntil', 'createdByUserId', 'createdAt', 'updatedAt',
  ],
  ChurchSeries: [
    'id',
    'churchId',
    'spaceId',
    'title',
    // Presentation. Both nullable — `seriesAccent` derives a colour from the row
    // id when `color` is unset, so their absence is a valid state, not a gap.
    'color',
    'description',
    // Seasonal recurrence — see the column docblock. NULL for every run that
    // has no sibling, which is most of them.
    'runLabel',
    'createdBy',
    'createdAt',
    'updatedAt',
  ],
  UserMetadata: [
    'hmcChurchId',
    'connectedChurchId',
    'connectedOrgId',
    'connectedChurchAt',
    // Web push reminders — `npm run push:schema:apply` on an older database.
    'timezone',
    'reminderSettings',
    'lastActiveAt',
    'lastReminderSentOn',
    // Review exercise emphasis — `npm run review-exercises:schema:apply` on an older database.
    'reviewExerciseSettings',
  ],
  PushSubscriptions: ['id', 'userId', 'endpoint', 'p256dh', 'auth', 'userAgent', 'createdAt', 'lastSuccessAt', 'failCount'],
  ReminderDeliveries: [
    'id',
    'userId',
    'kind',
    'variant',
    'sentAt',
    'localDate',
    'localHour',
    'deviceCount',
    'outcome',
    'outcomeAt',
    'outcomeSource',
  ],
  ResourceLibraries: ['id', 'ownerKind', 'ownerId', 'title', 'createdAt', 'updatedAt'],
  LibraryItems: [
    'id',
    'libraryId',
    'kind',
    'title',
    'description',
    'sourceUrl',
    'sourceDomain',
    'sourceSiteName',
    'sourceImage',
    'fileStorageKey',
    'fileName',
    'fileMime',
    'fileBytes',
    'access',
    'createdByUserId',
    'createdAt',
    'updatedAt',
    'archivedAt',
  ],
};

const REQUIRED_INDEXES: Record<string, readonly string[]> = {
  Spaces: ['Spaces_deletedAt_recoveryUntilIndex'],
  /** The import's duplicate guard itself, not an access path. */
  Threads: ['Threads_copiedFromThread_space_unique'],
  Notes: [
    'Notes_copiedFromNoteIdIndex',
    'Notes_startedFromServiceIdIndex',
    // Leads with userId because that is the only way the column is queried.
    'Notes_userId_plannedForServiceIdIndex',
  ],
  NoteVersions: [
    'NoteVersions_note_version_unique',
    'NoteVersions_noteId_createdAtIndex',
    'NoteVersions_authorId_createdAtIndex',
  ],
  SpaceNotes: [
    'SpaceNotes_space_note_unique',
    'SpaceNotes_spaceId_removedAt_orderIndex',
    'SpaceNotes_noteId_removedAtIndex',
  ],
  StudyThreadEntries: [
    'StudyThreadEntries_noteVersionIdIndex',
    'StudyThreadEntries_resolvedVersionIdIndex',
    'StudyThreadEntries_spaceId_parentNoteIdIndex',
    'StudyThreadEntries_anchorStatusIndex',
  ],
  Churches: ['Churches_orgId_unique', 'Churches_hmcChurchId_unique', 'Churches_createdByIndex'],
  ChurchServices: ['ChurchServices_church_dateIndex', 'ChurchServices_space_date_unique'],
  ChurchServiceTimes: [
    'ChurchServiceTimes_church_day_time_unique',
    'ChurchServiceTimes_churchIdIndex',
  ],
  /** The one-answer guarantee, moved here from ChurchServices_church_date_unique. */
  ChurchServiceTimeAssignments: ['ChurchServiceTimeAssignments_slot_date_unique'],
  ChurchServiceTimeSpaces: ['ChurchServiceTimeSpaces_time_space_unique'],
  ChurchApplications: ['ChurchApplications_hmc_pending_unique'],
  /** Both halves required — one index per plan scope, neither optional. */
  ChurchSeries: ['ChurchSeries_church_title_run_unique', 'ChurchSeries_space_title_run_unique'],
  UserMetadata: ['UserMetadata_connectedChurchIdIndex', 'UserMetadata_hmcChurchIdIndex'],
  // The partial unique index is the "one live link per church" rule, not just a lookup.
  Families: ['Families_spaceId_unique', 'Families_ownerUserId_unique'],
  FamilyMembers: ['FamilyMembers_userId_unique', 'FamilyMembers_familyIdIndex'],
  FamilyInvites: ['FamilyInvites_token_unique', 'FamilyInvites_familyIdIndex'],
  FamilyRoleRequests: ['FamilyRoleRequests_pending_unique', 'FamilyRoleRequests_familyIdIndex'],
  FamilyEvents: ['FamilyEvents_familyId_createdAtIndex'],
  ChurchJoinLinks: ['ChurchJoinLinks_token_unique', 'ChurchJoinLinks_church_live_unique'],
  ChurchReviewExercises: [
    'ChurchReviewExercises_channel_statusIndex',
    'ChurchReviewExercises_channel_suggestion_unique',
  ],
  // One open submission per note per channel.
  ChurchContentSubmissions: ['ChurchContentSubmissions_open_unique', 'ChurchContentSubmissions_status_publishAtIndex'],
  StudyPlanStepGuides: ['StudyPlanStepGuides_thread_note_unique'],
  GatheringAgendas: ['GatheringAgendas_serviceId_unique'],
  StudyPlanLibraryItems: ['StudyPlanLibraryItems_plan_item_unique', 'StudyPlanLibraryItems_step_item_unique'],
  // Doubles as the lock for "Add the new steps".
  StudyPlanCopyBaselines: ['StudyPlanCopyBaselines_threadId_unique'],
  // The endpoint unique index is what the subscribe upsert targets.
  PushSubscriptions: ['PushSubscriptions_endpoint_unique', 'PushSubscriptions_userIdIndex'],
  ReminderDeliveries: ['ReminderDeliveries_userId_sentAtIndex', 'ReminderDeliveries_outcome_sentAtIndex'],
  // The owner unique index is the lazy-creation race guard, not just a constraint.
  ResourceLibraries: ['ResourceLibraries_owner_unique'],
  LibraryItems: [
    'LibraryItems_libraryId_archivedAtIndex',
    'LibraryItems_libraryId_updatedAtIndex',
  ],
};

export function validateRequiredTableColumns(
  table: string,
  actualColumns: Iterable<string>,
): { missingColumns: string[]; message: string | null } {
  const actualColumnNames = new Set(actualColumns);
  const missingColumns = (REQUIRED_COLUMNS[table] ?? []).filter((name) => !actualColumnNames.has(name));

  return {
    missingColumns,
    message:
      missingColumns.length === 0
        ? null
        : `${table} schema mismatch — missing required columns: ${missingColumns.join(', ')}. Apply the pending schema migration before deployment.`,
  };
}

async function main() {
  const { db } = await import('./index');
  const { sql } = await import('drizzle-orm');

  const tables = [
    'Spaces',
    'Threads',
    'Notes',
    'NoteVersions',
    'SpaceNotes',
    'NoteThreads',
    'StudyThreadEntries',
    'Comments',
    'Members',
    'SpaceInvitations',
    'SpaceMemberships',
    'SpaceInvites',
    'Churches',
    'Families',
    'FamilyMembers',
    'FamilyInvites',
    'FamilyRoleRequests',
    'FamilyEvents',
    'ChurchJoinLinks',
    'ChurchMinistries',
    'ChurchMinistryStaff',
    'AuthUsers',
    'AuthEmailAliases',
    'AuthSessions',
    'AuthAccounts',
    'AuthVerifications',
    'AuthPasskeys',
    'AuthConnectClients',
    'AuthConnectResources',
    'AuthConnectClientResources',
    'AuthConnectRefreshTokens',
    'AuthConnectAccessTokens',
    'AuthConnectConsents',
    'AuthConnectAssertions',
    'ChurchStaffRosters',
    'ChurchStaff',
    'ChurchStaffInvites',
    'ChurchReviewExercises',
    'ChurchContentSubmissions',
    'StudyPlanStepGuides',
    'GatheringAgendas',
    'StudyPlanLibraryItems',
    'StudyPlanCopyBaselines',
    'ReviewItems',
    'ChurchServices',
    'ChurchSeries',
    'UserMetadata',
    'UserXP',
    'UserSeasonalXP',
    'UserLifetimeXP',
    'WeeklyStreaks',
    'Tags',
    'NoteTags',
    'ScriptureMetadata',
    'NoteScriptureReferences',
    'ResourceMetadata',
    'ResourceLibraries',
    'LibraryItems',
    'InboxItems',
    'InboxItemNotes',
    'UserInboxItems',
    'MonthlyAnalytics',
    'AdminMonthlyReports',
    'DiagnosticEvents',
    'DiagnosticIssueTriage',
  ];

  let passed = 0;
  let failed = 0;

  for (const table of tables) {
    try {
      const columns = await db.execute(sql`
        SELECT column_name, data_type, is_nullable
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ${table}
        ORDER BY ordinal_position
      `);

      if (columns.length === 0) {
        console.error(`  FAIL: ${table} — table does not exist`);
        failed++;
        continue;
      }

      console.log(`  OK: ${table} — ${columns.length} columns`);
      for (const col of columns) {
        const nullable = col.is_nullable === 'YES' ? '' : ', NOT NULL';
        console.log(`       ${col.column_name} (${col.data_type}${nullable})`);
      }

      let tableValid = true;
      const columnValidation = validateRequiredTableColumns(
        table,
        columns.map((column) => String(column.column_name)),
      );
      if (columnValidation.message) {
        console.error(`  FAIL: ${columnValidation.message}`);
        tableValid = false;
      }

      const expectedIndexes = REQUIRED_INDEXES[table] ?? [];
      if (expectedIndexes.length > 0) {
        const indexes = await db.execute(sql`
          SELECT indexname
          FROM pg_indexes
          WHERE schemaname = 'public' AND tablename = ${table}
        `);
        const indexNames = new Set(indexes.map((row) => String(row.indexname)));
        const missingIndexes = expectedIndexes.filter((name) => !indexNames.has(name));
        if (missingIndexes.length > 0) {
          console.error(`  FAIL: ${table} — missing required indexes: ${missingIndexes.join(', ')}`);
          tableValid = false;
        }
      }

      const sample = await db.execute(sql`SELECT * FROM ${sql.identifier(table)} LIMIT 1`);
      if (sample.length === 0) {
        console.log(`       (no rows to sample)`);
      } else {
        const row = sample[0] as any;
        if ('createdAt' in row) {
          console.log(`       createdAt sample: ${row.createdAt} (${typeof row.createdAt})`);
        }
      }

      if (tableValid) passed++;
      else failed++;
      console.log('');
    } catch (err: any) {
      console.error(`  FAIL: ${table} — ${err.message}`);
      failed++;
    }
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed out of ${tables.length} tables`);

  if (failed > 0) process.exit(1);

  console.log('\n--- Drizzle ORM test ---');
  try {
    const { Spaces: SpacesTable } = await import('./schema');
    const result = await db.select({ count: sql<number>`count(*)` }).from(SpacesTable);
    console.log(`  Drizzle query OK: ${result[0]?.count ?? 0} spaces in database`);
  } catch (err: any) {
    console.error(`  Drizzle query FAILED: ${err.message}`);
    process.exit(1);
  }

  console.log('\nAll validations passed!');
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
  });
}
