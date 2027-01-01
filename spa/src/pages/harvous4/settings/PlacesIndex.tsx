/** Settings' first page in Harvous 4: the places on a phone, or the pages of a place that has no first page. */
import type { ReactNode } from 'react';
import { Navigate, useSearch } from '@tanstack/react-router';
import { prototypeSettingsAccountRouteTo } from '@/lib/prototype-path';
import { playSound } from '@/utils/sounds';
import { useProtoShell } from '../../../layouts/proto-shell-context';
import { useConnectorStatus } from '../../../hooks/queries/useConnectorStatus';
import { useProfile } from '../../../hooks/queries/useProfile';
import { useSubscriptionStatus } from '../../../hooks/queries/useSubscriptionStatus';
import SettingsAdminShortcut from '../../prototype/settings/SettingsAdminShortcut';
import { SettingsGroup, SettingsRow, SettingsShell } from '../../prototype/settings/SettingsShell';
import { useSettingsCategories } from '../../prototype/settings/settingsCategories';
import { PLACES, PLACE_PARAM, placeAt } from './places';
import { useGoToPlace } from './useGoToPlace';
import '../harvous-4.css';

const Label = ({ children }: { children: ReactNode }) => <h2 className="h4-settings__label">{children}</h2>;
const Note = ({ children }: { children: ReactNode }) => <p className="h4-settings__note">{children}</p>;

function People() {
  const { toPage } = useGoToPlace();
  const { data: profile } = useProfile();
  const { data: plan } = useSubscriptionStatus();
  return (
    <SettingsShell>
      <SettingsGroup>
        <SettingsRow
          leadingIcon="church"
          label={profile?.churchName || 'Your church'}
          sublabel={profile?.churchName ? 'Your church' : 'Find it, or say where you go'}
          onClick={() => toPage('church')}
        />
        {plan?.familyAvailable ? (
          <SettingsRow leadingIcon="people-roof" label="Your family" sublabel="A shared place, and the kids’ notebooks" onClick={() => toPage('family')} />
        ) : null}
      </SettingsGroup>
      <Label>What you share</Label>
      <SettingsGroup>
        <SettingsRow label="Notebooks, links and Discover" onClick={() => toPage('sharing')} />
      </SettingsGroup>
      <Note>Change who is in a notebook from the notebook itself.</Note>
    </SettingsShell>
  );
}

function Notes() {
  const { toPage } = useGoToPlace();
  const { data: profile } = useProfile();
  const apps = useSettingsCategories().some((page) => page.key === 'connector');
  const connected = useConnectorStatus(apps).data?.clients.filter((client) => !client.disconnected).length;
  return (
    <SettingsShell>
      <SettingsGroup>
        <SettingsRow
          label="Lock PIN"
          value={profile?.hasLockPinSet === undefined ? undefined : profile.hasLockPinSet ? 'Set' : 'Not set'}
          onClick={() => toPage('lock-pin')}
        />
      </SettingsGroup>
      <Note>One PIN opens every locked note. It can’t be recovered if you forget it.</Note>
      <Label>Your notes</Label>
      <SettingsGroup>
        <SettingsRow label="Backups" sublabel="Save a copy, bring notes in, or delete them" onClick={() => toPage('data')} />
      </SettingsGroup>
      {apps ? (
        <>
          <Label>AI apps</Label>
          <SettingsGroup>
            <SettingsRow label="Connected apps" value={connected ? String(connected) : undefined} onClick={() => toPage('connector')} />
          </SettingsGroup>
          <Note>They never see a locked note.</Note>
        </>
      ) : null}
    </SettingsShell>
  );
}

function Help() {
  const { toPage } = useGoToPlace();
  return (
    <SettingsShell>
      <SettingsGroup>
        <SettingsRow label="Get support" sublabel="Reach Derek directly" onClick={() => toPage('support')} />
        <SettingsRow label="Keyboard shortcuts" onClick={() => toPage('keyboard-shortcuts')} />
      </SettingsGroup>
    </SettingsShell>
  );
}

export default function PlacesIndex() {
  const { isMobileSidebar } = useProtoShell();
  const { toPlace } = useGoToPlace();
  const here = placeAt('', (useSearch({ strict: false }) as Record<string, unknown>)[PLACE_PARAM]);

  if (here) return here.place.id === 'people' ? <People /> : here.place.id === 'notes' ? <Notes /> : <Help />;
  if (!isMobileSidebar) return <Navigate to={prototypeSettingsAccountRouteTo()} replace />;

  const row = (place: (typeof PLACES)[number]) => (
    <SettingsRow
      key={place.id}
      leadingIcon={place.icon}
      label={place.title}
      sublabel={place.holds}
      onClick={() => {
        playSound('nav.drillIn');
        toPlace(place);
      }}
    />
  );
  return (
    <SettingsShell>
      <SettingsGroup>{PLACES.slice(0, 6).map(row)}</SettingsGroup>
      <SettingsGroup>{PLACES.slice(6).map(row)}</SettingsGroup>
      <SettingsAdminShortcut variant="row" />
    </SettingsShell>
  );
}
