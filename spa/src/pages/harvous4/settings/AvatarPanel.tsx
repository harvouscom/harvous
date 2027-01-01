/** From your avatar: the few settings people change, and the rest one step away. */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useUser } from '@clerk/clerk-react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouterState } from '@tanstack/react-router';
import { Drawer, DrawerContent } from '@/components/ui/drawer';
import { getTranslationAbbreviationDisplay } from '@/data/translations';
import { DEFAULT_REMINDER_SETTINGS, parseReminderSettings } from '@/utils/reminder-settings';
import { getSoundPreferenceServerSnapshot, getSoundPreferenceSnapshot, subscribeSoundPreference, writeSoundPreference } from '@/utils/sound-prefs';
import { playSound } from '@/utils/sounds';
import { toast } from '@/utils/toast';
import { useProtoShell } from '../../../layouts/proto-shell-context';
import { profileQueryKey, useProfile } from '../../../hooks/queries/useProfile';
import { useSubscriptionStatus } from '../../../hooks/queries/useSubscriptionStatus';
import { api } from '../../../lib/api';
import {
  applyBackgroundWithImageTint,
  readActiveBackground,
  readColorSchemePreference,
  schedulePushAppearanceToAccount,
  writeColorSchemePreference,
  type ColorSchemePreference,
} from '../../../lib/prototype-background';
import { storeSettingsOpenerPath } from '../../../lib/prototype-settings-opener';
import { disablePushRemindersOnThisDevice, enablePushReminders, fetchPushStatus, getPushSupport } from '../../../lib/push-reminders';
import { SegmentedControl, SettingsGroup, SettingsRow, SettingsToggleRow } from '../../prototype/settings/SettingsShell';
import { PLACES } from './places';
import { useGoToPlace } from './useGoToPlace';

const SCHEMES: { value: ColorSchemePreference; label: string }[] = [
  { value: 'system', label: 'Auto' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** On for this device, off for it, or null where the switch alone can't do it and Study explains. */
function useReminders() {
  const { user } = useUser();
  const queryClient = useQueryClient();
  const { data: profile } = useProfile();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [support] = useState(getPushSupport);
  useEffect(() => {
    if (support !== 'granted') return;
    fetchPushStatus().then((status) => setOn(status.deviceCount > 0), () => {});
  }, [support]);

  const change = async (next: boolean) => {
    setBusy(true);
    try {
      if (!next) {
        await disablePushRemindersOnThisDevice();
        setOn(false);
        return;
      }
      const result = await enablePushReminders();
      if (!result.ok) {
        toast.error(result.error ?? 'Notifications are blocked for Harvous in this browser.');
        return;
      }
      setOn(true);
      // The first time, the schedule starts to exist too. One someone already set is left alone.
      if (!parseReminderSettings(profile?.reminderSettings ?? null)) {
        const { cadence, sunday, midweek, midweekDay, hour, churchUpdates } = DEFAULT_REMINDER_SETTINGS;
        await api.post('/api/user/update-reminders', {
          reminderSettings: { cadence, sunday, midweek, midweekDay, hour, churchUpdates: Boolean(churchUpdates) },
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        });
        void queryClient.invalidateQueries({ queryKey: profileQueryKey(user?.id) });
      }
    } catch {
      toast.error('Could not change your reminders.');
    } finally {
      setBusy(false);
    }
  };
  return { on, busy, change, bySwitch: support === 'granted' || support === 'default' };
}

function Panel({ photo, letter, onClose }: { photo: string | null | undefined; letter: string; onClose: () => void }) {
  const { user } = useUser();
  const { data: profile } = useProfile();
  const { data: plan } = useSubscriptionStatus();
  const here = useRouterState({ select: (s) => s.location.href });
  const { toPage, toPlace } = useGoToPlace();
  const { isMobileSidebar } = useProtoShell();
  const reminders = useReminders();
  const [scheme, setScheme] = useState(readColorSchemePreference);
  const sounds = useSyncExternalStore(subscribeSoundPreference, getSoundPreferenceSnapshot, getSoundPreferenceServerSnapshot);
  /** Settings keeps a still picture of the page behind it, so the panel has to be gone before it opens. */
  const leave = () => {
    storeSettingsOpenerPath(here);
    playSound('panel.open');
    flushSync(onClose);
  };
  const open = (page: string) => {
    leave();
    toPage(page, false);
  };
  const name = [profile?.firstName, profile?.lastName].filter(Boolean).join(' ') || user?.firstName || 'You';

  return (
    <div className="h4-panel">
      <div className="h4-panel__you">
        <span className="h4-you" aria-hidden style={photo ? { backgroundImage: `url("${photo}")` } : undefined}>
          {photo ? null : letter}
        </span>
        <span className="h4-panel__name">
          <strong>{name}</strong>
          <span>{plan?.hasSharedSpaces ? 'Harvous Plus' : 'Harvous'}</span>
        </span>
        <button type="button" className="h4-panel__edit" onClick={() => open('account')}>
          Edit
        </button>
      </div>
      <SegmentedControl
        ariaLabel="Light or dark"
        options={SCHEMES}
        value={scheme}
        onChange={(next) => {
          setScheme(next);
          writeColorSchemePreference(next);
          void applyBackgroundWithImageTint(readActiveBackground());
          schedulePushAppearanceToAccount();
        }}
      />
      <SettingsGroup>
        <SettingsRow label="Background" onClick={() => open('appearance')} />
        <SettingsRow
          label="Translation"
          value={profile?.defaultTranslation ? getTranslationAbbreviationDisplay(profile.defaultTranslation) : undefined}
          onClick={() => open('bible')}
        />
        {reminders.bySwitch ? (
          <SettingsToggleRow label="Reminders" checked={reminders.on} disabled={reminders.busy} onChange={(next) => void reminders.change(next)} />
        ) : (
          <SettingsRow label="Reminders" value="Off" onClick={() => open('reminders')} />
        )}
        <SettingsToggleRow label="Sounds" checked={sounds !== 'off'} onChange={(next) => writeSoundPreference(next ? 'everywhere' : 'off')} />
      </SettingsGroup>
      <SettingsGroup>
        <SettingsRow
          label="All settings"
          onClick={() => {
            if (isMobileSidebar) open('');
            else {
              leave();
              toPlace(PLACES[0]!, false);
            }
          }}
        />
      </SettingsGroup>
    </div>
  );
}

/** A half sheet on a phone, and hanging from the avatar on a computer. */
export default function AvatarPanel({
  photo, letter, children, open, onClose,
}: { photo: string | null | undefined; letter: string; children: ReactNode; open: boolean; onClose: () => void }) {
  const { isMobileSidebar } = useProtoShell();
  const box = useRef<HTMLDivElement | null>(null);
  const hanging = open && !isMobileSidebar;
  useEffect(() => {
    if (!hanging) return undefined;
    const away = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', escape);
    };
  }, [hanging, onClose]);

  const panel = <Panel photo={photo} letter={letter} onClose={onClose} />;
  return (
    <div ref={box} className="h4-you-wrap">
      {children}
      {hanging ? (
        <div className="h4-hang" role="dialog" aria-label="You">
          {panel}
        </div>
      ) : null}
      {isMobileSidebar ? (
        <Drawer.Root open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
          <DrawerContent onOverlayClick={onClose} overlayClassName="proto-settings-sheet-overlay" className="h4-settings h4-half" aria-describedby={undefined}>
            <Drawer.Title className="h4-half__title">You</Drawer.Title>
            <span className="h4-half__grip" aria-hidden />
            {panel}
          </DrawerContent>
        </Drawer.Root>
      ) : null}
    </div>
  );
}
