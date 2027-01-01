import { useMemo } from 'react';
import { useAdminChurchApplications, useAdminChurches } from './useAdminChurches';
import { useAdminSupportTickets } from './useAdminSupport';
import { useAdminDiagnosticIssues } from './useAdminDiagnostics';
import { useAdminFamilies } from './useAdminFamilies';
import { useDiscoverSubmissionsForReview } from '../../../spa/src/hooks/queries/useDiscoverListings';
import { buildInbox, inboxCounts } from '@/components/react/admin-inbox/inbox-model';

/** Everything waiting on a Harvous admin, from the queries each section already uses. */
export function useAdminInbox() {
  const churches = useAdminChurches();
  const applications = useAdminChurchApplications();
  const tickets = useAdminSupportTickets('open');
  const submissions = useDiscoverSubmissionsForReview('submitted');
  const families = useAdminFamilies('');
  const problems = useAdminDiagnosticIssues(7);

  const items = useMemo(
    () =>
      buildInbox({
        applications: applications.data?.applications ?? [],
        churches: churches.data?.churches ?? [],
        billingReady: churches.data?.billingReady ?? true,
        tickets: tickets.data?.tickets ?? [],
        submissions: submissions.data?.submissions ?? [],
        families: families.data?.families ?? [],
        problems: problems.data?.issues ?? [],
      }),
    [applications.data, churches.data, tickets.data, submissions.data, families.data, problems.data],
  );

  const sources = [churches, applications, tickets, submissions, families, problems];
  return {
    items,
    counts: inboxCounts(items),
    loading: sources.some((q) => q.isLoading),
    /** Which sections didn't load, so the inbox can say so instead of looking clear. */
    failed: [
      churches.isError || applications.isError ? 'Churches' : null,
      tickets.isError ? 'Support' : null,
      submissions.isError ? 'Discover' : null,
      families.isError ? 'Families' : null,
      problems.isError ? 'System' : null,
    ].filter((name): name is string => Boolean(name)),
    churches: churches.data?.churches ?? [],
    applications: applications.data?.applications ?? [],
    tickets: tickets.data?.tickets ?? [],
    submissions: submissions.data?.submissions ?? [],
    families: families.data?.families ?? [],
  };
}
