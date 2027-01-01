import { beforeEach, describe, expect, it, vi } from 'vitest';

const list = vi.fn();
vi.mock('@clerk/backend', () => ({ createClerkClient: () => ({ oauthApplications: { list } }) }));
vi.mock('../../db', () => ({ db: {}, AuthConnectClients: {} }));

import { __resetProvenApps, appFromAddresses, provenApps } from '../proven-app';

beforeEach(() => {
  __resetProvenApps();
  list.mockReset();
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_x');
  vi.stubEnv('CONNECTOR_SIGN_IN', '');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('which app is really connected', () => {
  it('needs every return address to be that app’s', () => {
    expect(appFromAddresses(['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/cb'])).toBe('claude');
    expect(appFromAddresses(['https://claude.ai/cb', 'https://evil.example/cb'])).toBeNull();
    expect(appFromAddresses(['http://localhost:3000/cb'])).toBeNull();
    expect(appFromAddresses([])).toBeNull();
  });

  it('asks Clerk once, and remembers the strangers too', async () => {
    list.mockResolvedValue({
      data: [
        { clientId: 'a', redirectUris: ['https://claude.ai/cb'] },
        { clientId: 'b', redirectUris: ['https://evil.example/cb'] },
      ],
    });
    expect([...(await provenApps(['a', 'b', 'token:1']))]).toEqual([['a', 'claude']]);
    await provenApps(['a', 'b']);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('knows an app by its own web address without asking', async () => {
    expect((await provenApps(['https://claude.ai/oauth/client.json'])).size).toBe(1);
    expect(list).not.toHaveBeenCalled();
  });

  it('shows no icon, and no error, when Clerk fails', async () => {
    list.mockRejectedValue(new Error('down'));
    expect((await provenApps(['a'], 0)).size).toBe(0);
    await provenApps(['a'], 1000);
    expect(list).toHaveBeenCalledTimes(1);
  });
});
