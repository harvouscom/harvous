/** What an app is asking for when it sends someone to `/connect`, and passing on their answer. */
import { connectorAppFromAddress, connectorAppFromClientName, type ConnectorApp } from '@/utils/connector-app-name';
import { apiUrl } from '../api';
import { SignInProblem } from './requests';

export interface Asking {
  /** Exactly what the server signed. It goes back untouched with the answer. */
  question: string;
  clientId: string;
  /** Where a yes leads, in words: a website's name, or null for something on this device. */
  site: string | null;
  /** The app, when that address proves which one it is. */
  known: (ConnectorApp & { icon: string }) | null;
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

export function readAsking(search: string): Asking | null {
  const packed = new URLSearchParams(search).get('ask');
  if (!packed) return null;
  try {
    const bytes = Uint8Array.from(atob(packed.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const question = new TextDecoder().decode(bytes);
    const params = new URLSearchParams(question);
    const clientId = params.get('client_id');
    const back = new URL(params.get('redirect_uri') ?? '');
    if (!clientId || !params.get('sig')) return null;
    const onTheWeb = back.protocol === 'https:' && !LOOPBACK.has(back.hostname);
    const app = connectorAppFromAddress(back.href);
    return {
      question,
      clientId,
      site: onTheWeb ? back.hostname.replace(/^www\./, '') : null,
      known: app && { ...app, icon: apiUrl(`/api/user/connector/app-icon/${app.slug}`) },
    };
  } catch {
    return null;
  }
}

async function ask<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiUrl(path), {
      credentials: 'include',
      cache: 'no-store',
      ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new SignInProblem('offline');
  }
  if (res.ok) return (await res.json()) as T;
  // The library refuses for one reason a person can do something about: the question is too old.
  throw new SignInProblem(res.status === 429 ? 'too-many' : res.status < 500 ? 'old-link' : 'other');
}

/**
 * What to call the app. Apps name themselves, so a website we don't know that says it is Claude is
 * called by its address instead.
 */
export async function appName(asking: Asking): Promise<string> {
  const app = await ask<{ client_name?: string }>(`/api/auth/oauth2/public-client?client_id=${encodeURIComponent(asking.clientId)}`);
  if (asking.known) return asking.known.name;
  const own = app.client_name?.trim().slice(0, 40);
  if (asking.site && (!own || connectorAppFromClientName(own).slug !== 'app')) return asking.site;
  return own || 'this app';
}

/** Where to go next. */
export async function answer(asking: Asking, accept: boolean): Promise<string> {
  const { url } = await ask<{ url: string }>('/api/auth/oauth2/consent', { accept, oauth_query: asking.question });
  // An app may have its own kind of link (cursor://). One that would run as code here is never an app.
  if (/^(javascript|data|vbscript|blob):/i.test(url.trim())) throw new SignInProblem('other');
  return url;
}
