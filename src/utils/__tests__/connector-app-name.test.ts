import { describe, expect, it } from 'vitest';
import { connectorAddedBy, connectorAppFromAddress, connectorAppFromClientName, startedInFromAddedBy } from '../connector-app-name';

describe('connector app names', () => {
  it('matches the apps the setup guide covers', () => {
    expect(connectorAppFromClientName('Anthropic/ClaudeAI')).toEqual({ slug: 'claude', name: 'Claude' });
    expect(connectorAppFromClientName('openai-mcp')).toEqual({ slug: 'chatgpt', name: 'ChatGPT' });
    expect(connectorAppFromClientName('Grok Bot')).toEqual({ slug: 'grok', name: 'Grok' });
    expect(connectorAppFromClientName('meta-ai-muse')).toEqual({ slug: 'muse', name: 'Muse' });
  });
  it('keeps an unknown app’s own name, and has a fallback', () => {
    expect(connectorAppFromClientName('acme/notes-bot')).toEqual({ slug: 'app', name: 'notes-bot' });
    expect(connectorAppFromClientName(null)).toEqual({ slug: 'app', name: 'an AI app' });
  });
  it('knows an app by where it lives, which another app can’t claim', () => {
    const slug = (address: string) => connectorAppFromAddress(address)?.slug ?? null;
    expect(slug('https://claude.ai/api/mcp/auth_callback')).toBe('claude');
    expect(slug('https://www.cursor.com/agents/mcp/oauth/callback')).toBe('cursor');
    expect(slug('cursor://anysphere.cursor-mcp/oauth/callback')).toBe('cursor');
    for (const other of ['https://claude.ai.evil.example/cb', 'https://notclaude.ai/cb', 'http://claude.ai/cb', 'http://localhost:8787/callback', 'claude://x', 'nope']) {
      expect(slug(other), other).toBeNull();
    }
  });
  it('round-trips through Notes.addedBy', () => {
    expect(startedInFromAddedBy(connectorAddedBy(connectorAppFromClientName('Claude')))).toBe('Claude');
    expect(startedInFromAddedBy('mcp-app')).toBe('an AI app');
    expect(startedInFromAddedBy('user')).toBeNull();
    expect(startedInFromAddedBy('harvous')).toBeNull();
  });
});
