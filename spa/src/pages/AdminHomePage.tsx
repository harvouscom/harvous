import { useEffect } from 'react';
import { useNavigate } from '@tanstack/react-router';
import AdminShell from '@/components/react/AdminShell';
import AdminInbox from '@/components/react/admin-inbox/AdminInbox';
import ProtoStatusChip from '@/components/react/ProtoStatusChip';
import { useHarvousAdminCheck } from '@/hooks/queries/useVotdPreview';

/** /admin: the inbox, everything waiting on you from every section (canvas "The whole admin", B). */
export default function AdminHomePage() {
  const navigate = useNavigate();
  const admin = useHarvousAdminCheck();

  useEffect(() => {
    if (admin.isError || (admin.isSuccess && admin.data && !admin.data.isAdmin)) {
      navigate({ to: '/' });
    }
  }, [admin.isError, admin.isSuccess, admin.data, navigate]);

  if (admin.isLoading || !admin.isSuccess) {
    return <ProtoStatusChip visible variant="syncing" label="Loading…" />;
  }

  if (!admin.data?.isAdmin) {
    return null;
  }

  return (
    <AdminShell title="Inbox" subtitle="What’s waiting on you, from every section, oldest first.">
      <AdminInbox />
    </AdminShell>
  );
}
