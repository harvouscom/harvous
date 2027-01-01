/** What a place holds besides the page it opens on, at the foot of that page. */
import { useState, useSyncExternalStore } from 'react';
import { useClerk } from '@clerk/clerk-react';
import {
  SOUND_PREFERENCES,
  getSoundPreferenceServerSnapshot,
  getSoundPreferenceSnapshot,
  subscribeSoundPreference,
} from '@/utils/sound-prefs';
import { useSubscriptionStatus } from '../../../hooks/queries/useSubscriptionStatus';
import { SettingsGroup, SettingsRow } from '../../prototype/settings/SettingsShell';
import { useGoToPlace } from './useGoToPlace';

function YouMore() {
  const clerk = useClerk();
  const { toPage } = useGoToPlace();
  const { data } = useSubscriptionStatus();
  const [leaving, setLeaving] = useState(false);
  return (
    <>
      <SettingsGroup>
        <SettingsRow label="Harvous Plus" value={data ? (data.hasSharedSpaces ? 'On' : 'Free') : undefined} onClick={() => toPage('addons')} />
      </SettingsGroup>
      <SettingsGroup>
        <SettingsRow
          label={leaving ? 'Signing out…' : 'Sign out'}
          trailing="none"
          disabled={leaving}
          onClick={() => {
            setLeaving(true);
            void clerk.signOut({ redirectUrl: '/sign-in' }).finally(() => setLeaving(false));
          }}
        />
      </SettingsGroup>
    </>
  );
}

function StudyMore() {
  const { toPage } = useGoToPlace();
  return (
    <div className="h4-settings__more">
      <h2 className="h4-settings__label">Review</h2>
      <SettingsGroup>
        <SettingsRow label="Question kinds" sublabel="Which kinds Review asks you" onClick={() => toPage('review-exercises')} />
      </SettingsGroup>
    </div>
  );
}

function LookMore() {
  const { toPage } = useGoToPlace();
  const sounds = useSyncExternalStore(subscribeSoundPreference, getSoundPreferenceSnapshot, getSoundPreferenceServerSnapshot);
  return (
    <div className="proto-settings__inset h4-settings__more">
      <SettingsGroup>
        <SettingsRow label="Sounds" value={SOUND_PREFERENCES.find((p) => p.id === sounds)?.label} onClick={() => toPage('sounds')} />
      </SettingsGroup>
    </div>
  );
}

export default function More({ place }: { place: 'you' | 'study' | 'look' }) {
  if (place === 'you') return <YouMore />;
  return place === 'study' ? <StudyMore /> : <LookMore />;
}
