import { useEffect } from 'react';
import { useNavigate, useParams } from '@tanstack/react-router';
import AdminChurchesPanel from '@/components/react/AdminChurchesPanel';
import AdminChurchDetail from '@/components/react/AdminChurchDetail';
import AdminShell from '@/components/react/AdminShell';
import ProtoStatusChip from '@/components/react/ProtoStatusChip';
import { useHarvousAdminCheck } from '@/hooks/queries/useVotdPreview';
import { prototypeAdminChurchesRouteTo } from '@/lib/prototype-path';
import '@/styles/admin-usage.css';

/**
 * /admin/churches and /admin/churches/<id>: the front page (what needs you, every church by
 * stage) and one church's own page. Both live under the admin shell on the prototype host.
 */
export default function AdminChurchesPage() {
  const navigate = useNavigate();
  const admin = useHarvousAdminCheck();
  const params = useParams({ strict: false }) as { churchId?: string };
  const listHref = prototypeAdminChurchesRouteTo();
  const churchHref = (churchId: string) => `${listHref}/${encodeURIComponent(churchId)}`;

  useEffect(() => {
    // Only leave after a definitive non-admin result — not while auth/admin check is in flight.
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

  if (params.churchId) {
    return (
      <AdminShell>
        <AdminChurchDetail
          key={params.churchId}
          churchId={params.churchId}
          listHref={listHref}
          onBack={() => navigate({ to: listHref as never })}
        />
      </AdminShell>
    );
  }

  return (
    <AdminShell title="Churches" subtitle="What needs you first, then every church by where it is.">
      <AdminChurchesPanel
        churchHref={churchHref}
        onOpenChurch={(churchId) => navigate({ to: churchHref(churchId) as never })}
      />
    </AdminShell>
  );
}
