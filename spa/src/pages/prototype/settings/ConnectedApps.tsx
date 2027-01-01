/**
 * The AI apps connected to an account, each with its own icon and a way to disconnect it. Its own
 * piece so any settings page can show it: give it the clients from `useConnectorStatus`.
 */
import { useState, type ReactNode } from 'react';
import { getRelativeTime } from '@/utils/date-formatting';
import { connectorAppFromClientName } from '@/utils/connector-app-name';
import Icon from '@/components/react/Icon';
import { apiUrl } from '../../../lib/api';
import type { ConnectorClient } from '../../../hooks/queries/useConnectorStatus';
import { useConnectorClientAccess } from '../../../hooks/mutations/useConnectorClientAccess';
import { AiAppMark, type AiAppMarkName as AppKey } from './ai-app-marks';
import { SettingsGroup, SettingsRow } from './SettingsShell';

/** The apps with setup steps, in the order their tabs stand. */
export const APP_ORDER: AppKey[] = ['claude', 'chatgpt', 'grok', 'muse'];

/** Apps name themselves on connect ("Anthropic/ClaudeAI"); show the name people know. */
export function displayAppName(raw: string): string {
  const app = connectorAppFromClientName(raw);
  return app.slug === 'app' && app.name === 'an AI app' ? 'Unknown app' : app.name;
}

/** The setup tab a connected app covers, or null for any other app (Cursor, a token…). */
export function setupAppForClient(name: string): AppKey | null {
  const slug = connectorAppFromClientName(name).slug;
  return (APP_ORDER as readonly string[]).includes(slug) ? (slug as AppKey) : null;
}

/** The app's own icon, from its website; `children` (its one-color mark) stands in when it won't load. */
export function RealAppIcon({ app, size, children }: { app: string; size: number; children: ReactNode }) {
  const [missing, setMissing] = useState(false);
  if (missing) return <>{children}</>;
  return (
    <img
      className="proto-connector-app-icon"
      src={apiUrl(`/api/user/connector/app-icon/${app}`)}
      alt=""
      width={size}
      height={size}
      onError={() => setMissing(true)}
    />
  );
}

/**
 * The picture on a Connected row: the app's real icon when the server could prove which app it is,
 * its one-color mark when it only says so, and a puzzle piece for the rest.
 */
function ClientMark({ client }: { client: ConnectorClient }) {
  const named = setupAppForClient(client.name);
  const mark = (
    <span className="proto-connector-client-mark">
      {named ? <AiAppMark app={named} size={16} /> : <Icon name={client.clientId.startsWith('token:') ? 'key' : 'puzzle-piece'} size={14} />}
    </span>
  );
  return <span aria-hidden="true">{client.app ? <RealAppIcon app={client.app} size={30}>{mark}</RealAppIcon> : mark}</span>;
}

function clientSublabel(client: ConnectorClient): string {
  if (client.disconnected) return 'Disconnected — it can no longer read your study';
  return `Connected · last used ${getRelativeTime(new Date(client.lastUsedAt)).toLowerCase()}`;
}

export function ConnectedAppsList({ clients }: { clients: readonly ConnectorClient[] }) {
  const access = useConnectorClientAccess();
  return (
    <SettingsGroup>
      {clients.map((client) => (
        <SettingsRow
          key={client.clientId}
          leadingNode={<ClientMark client={client} />}
          label={displayAppName(client.name)}
          sublabel={clientSublabel(client)}
          value={client.disconnected ? 'Allow again' : 'Disconnect'}
          trailing="none"
          disabled={access.isPending}
          onClick={() => access.mutate({ clientId: client.clientId, disconnected: !client.disconnected })}
        />
      ))}
    </SettingsGroup>
  );
}
