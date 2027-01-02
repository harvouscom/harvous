/**
 * What goes to the private Harvous 4 test site, table by table (docs/TEST_SITE.md).
 *
 * The promise to everyone else: only what a tester wrote or belongs to is copied. Nobody else's
 * notes, and nothing about a child. Every table must be listed in COPIED or LEFT_BEHIND, and
 * `test-site-copy.test.ts` fails when a new one isn't, so a table is never copied by accident.
 *
 * Conditions are SQL over the live table. `:people`, `:spaces`, `:notes`, `:threads`, `:churches`
 * and `:orgs` are the ids already worked out for the testers.
 */
const MINE = '"userId" = ANY(:people)';
const OF_NOTE = '"noteId" = ANY(:notes)';
const OF_CHURCH = '"churchId" = ANY(:churches)';
/** Public study material, the same for everybody. */
const ALL = 'true';

export const COPIED: Record<string, string> = {
  // The same for everybody
  BibleTranslations: ALL, BibleVerses: ALL, VerseTextCache: ALL,
  ScriptureCrossReferences: ALL, ScriptureTopics: ALL, ScriptureTopicVerses: ALL, TopicRelations: ALL,
  BiblePeople: ALL, BiblePlaces: ALL, ScriptureEntityRefs: ALL,
  FeaturedItems: ALL, VotdSchedule: ALL, VotdPublishHistory: ALL, InboxItems: ALL, InboxItemNotes: ALL,
  // Only what anybody can already open in Discover.
  DiscoverListings: `"status" = 'listed'`,

  // The tester
  UserMetadata: MINE, Entitlements: MINE, LegalAcknowledgments: MINE, NoteTemplates: MINE, Tags: MINE,
  UserXP: MINE, UserSeasonalXP: MINE, UserLifetimeXP: MINE, WeeklyStreaks: MINE,
  UserFeaturedItems: MINE, UserInboxItems: MINE,

  // What they wrote
  Notes: '"id" = ANY(:notes)',
  Threads: '"id" = ANY(:threads)',
  NoteThreads: `${OF_NOTE} AND "threadId" = ANY(:threads)`,
  NoteTags: OF_NOTE, NoteVersions: OF_NOTE, NoteFingerprints: OF_NOTE,
  ScriptureMetadata: OF_NOTE, NoteScriptureReferences: OF_NOTE, ResourceMetadata: OF_NOTE,
  NoteConnections: `${MINE} AND "fromNoteId" = ANY(:notes) AND "toNoteId" = ANY(:notes)`,
  StudyThreadEntries: `${MINE} AND "parentNoteId" = ANY(:notes)`,
  StudyThreadMemberOrders: MINE, StudyThreadShares: MINE, StudyPlanStepGuides: '"threadId" = ANY(:threads)',
  Comments: `${MINE} AND ${OF_NOTE}`,
  VerseStickers: MINE, ThreadProgress: MINE, FinishedNotebooks: MINE,

  // How they study
  ReviewItems: MINE, ReviewEvents: MINE, RecallEvents: MINE, ReadingEvents: MINE, NoteVisitEvents: MINE,
  UserNodeStates: MINE, Challenges: MINE,

  // Their groups and churches, without the other people in them
  Spaces: '"id" = ANY(:spaces)',
  SpaceMemberships: `${MINE} AND "spaceId" = ANY(:spaces)`,
  Members: `${MINE} AND "spaceId" = ANY(:spaces)`,
  SpaceNotes: '"spaceId" = ANY(:spaces) AND "noteId" = ANY(:notes)',
  Churches: '"id" = ANY(:churches)',
  ChurchMemberships: `${MINE} AND ${OF_CHURCH}`,
  ChurchMinistries: '"orgId" = ANY(:orgs)',
  ChurchMinistryStaff: `${MINE} AND "orgId" = ANY(:orgs)`,
  ChurchServiceTimes: OF_CHURCH, ChurchServiceTimeSpaces: OF_CHURCH, ChurchServiceChoices: MINE,
  ChurchSeries: OF_CHURCH, ChurchServices: OF_CHURCH,
  ChurchServiceTimeAssignments: '"serviceId" IN (SELECT "id" FROM "ChurchServices" WHERE "churchId" = ANY(:churches))',
  ChurchSeriesPublishedNotes: OF_NOTE, ChurchServicePublishedNotes: OF_NOTE,
  ChurchSpaceChannelLinks: '"orgId" = ANY(:orgs)',
};

/** Emptied on the way. They point at live money. */
export const BLANKED: Record<string, readonly string[]> = {
  UserMetadata: ['polarCustomerId'],
  Churches: ['billingSubscriptionId'],
};

export const LEFT_BEHIND: Record<string, readonly string[]> = {
  'Children and families': [
    'Families', 'FamilyMembers', 'FamilyInvites', 'FamilyRoleRequests', 'FamilyEvents', 'FamilyVerifications', 'FamilyChildren',
    'FamilyChildSessions', 'FamilySpaceApprovals', 'FamilyChildBibleReadings', 'FamilyChildBibleThoughts', 'FamilyChildVerseStickers',
    'FamilyChildVerseHighlights', 'FamilyChildConsents', 'FamilyChildTransfers', 'ChildNoteResources',
  ],
  'Ways in, and who someone is': [
    'AuthUsers', 'AuthEmailAliases', 'AuthSessions', 'AuthAccounts', 'AuthVerifications', 'AuthPasskeys', 'ClerkUserMapping',
    'AuthConnectClients', 'AuthConnectResources', 'AuthConnectClientResources', 'AuthConnectRefreshTokens', 'AuthConnectAccessTokens',
    'AuthConnectConsents', 'AuthConnectAssertions',
    'ConnectorApiKeys', 'ConnectorClients', 'ConnectorPreferences', 'ConnectorUsageDays',
    'SpaceInvitations', 'SpaceInvites', 'ChurchJoinLinks', 'ChurchStaff', 'ChurchStaffInvites', 'ChurchStaffRosters',
  ],
  'Would reach live phones or inboxes': ['PushSubscriptions', 'ReminderDeliveries', 'EmailContacts'],
  'Other people’s words, or the team’s own records': [
    'ChurchAdminNotes', 'ChurchApplications', 'ChurchContentSubmissions', 'ChurchInvoices', 'ChurchReviewExercises', 'LibraryItemSuggestions', 'SpaceStudySuggestions',
    'GatheringAgendas', 'SupportTickets', 'SupportTicketNotes', 'DiagnosticEvents', 'DiagnosticIssueTriage', 'DiscoverInstalls',
    'SearchEvents', 'MonthlyAnalytics', 'AdminMonthlyReports', 'AppSyncCursors', 'Emails', 'SyncDeletedEntities',
  ],
  'Needs files, which aren’t copied': ['ResourceLibraries', 'LibraryItems', 'LibraryItemScopes', 'LibraryItemSpacePins', 'ChurchServiceLibraryItems', 'StudyPlanLibraryItems'],
  'Of no use to a tester': ['ImportSessions', 'ImportSessionItems', 'NoteChatOrigins', 'StudyPlanCopyBaselines'],
};
