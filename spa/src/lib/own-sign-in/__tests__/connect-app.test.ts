import { afterEach, describe, expect, it, vi } from 'vitest';
import { answer, appName, readAsking } from '../connect-app';

const pack = (params: Record<string, string>) =>
  `?ask=${Buffer.from(new URLSearchParams(params).toString()).toString('base64url')}`;
const reply = (body: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => Response.json(body, { status })));
afterEach(() => vi.unstubAllGlobals());

describe('an app asking to connect', () => {
  it('says which website a yes leads to, or that it is on this device', () => {
    const on = (redirect_uri: string) => readAsking(pack({ client_id: 'a', redirect_uri, sig: 's' }))?.site;
    expect(on('https://claude.ai/api/mcp/auth_callback')).toBe('claude.ai');
    expect(on('http://127.0.0.1:4000/cb')).toBeNull();
    expect(on('cursor://anysphere/callback')).toBeNull();
  });

  it('hands the question back exactly as it was signed', () => {
    const params = { client_id: 'https://claude.ai/app?é=1', redirect_uri: 'https://claude.ai/cb', exp: '123', sig: 'a+b/c=' };
    expect(readAsking(pack(params))?.question).toBe(new URLSearchParams(params).toString());
  });

  it('asks nothing without a real question', () => {
    for (const search of ['', '?ask=%%', '?ask=abcd', pack({ client_id: 'a', redirect_uri: 'https://x.example' })]) {
      expect(readAsking(search), search).toBeNull();
    }
  });

  it('uses the name people know', async () => {
    const from = (redirect_uri: string) => appName(readAsking(pack({ client_id: 'a', redirect_uri, sig: 's' }))!);
    reply({ client_name: 'Anthropic/ClaudeAI' });
    expect(await from('https://claude.ai/api/mcp/auth_callback')).toBe('Claude');
    reply({ client_name: 'Notes Bot' });
    expect(await from('https://notes.example/cb')).toBe('Notes Bot');
    reply({});
    expect(await from('http://localhost:1/cb')).toBe('this app');
  });

  it('gives Claude’s name and icon only to Claude', async () => {
    reply({ client_name: 'Claude' });
    const stranger = readAsking(pack({ client_id: 'a', redirect_uri: 'https://evil.example/cb', sig: 's' }))!;
    expect(stranger.known).toBeNull();
    expect(await appName(stranger)).toBe('evil.example');
    const real = readAsking(pack({ client_id: 'a', redirect_uri: 'https://claude.ai/cb', sig: 's' }))!;
    expect(real.known?.icon).toMatch(/app-icon\/claude$/);
  });

  it('never follows an answer that would run as code, and says when the link is old', async () => {
    const asking = { question: 'q', clientId: 'a', site: null, known: null };
    reply({ url: 'JavaScript:alert(1)' });
    await expect(answer(asking, true)).rejects.toMatchObject({ kind: 'other' });
    reply({ error: 'invalid_signature' }, 400);
    await expect(answer(asking, true)).rejects.toMatchObject({ kind: 'old-link' });
  });
});
