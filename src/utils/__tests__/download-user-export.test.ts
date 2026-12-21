import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildUserExportUrl,
  downloadUserBackupZip,
  downloadUserLeaf,
  parseExportFilename,
  validateExportResponse,
} from '../download-user-export';

describe('buildUserExportUrl', () => {
  it('encodes format query param', () => {
    expect(buildUserExportUrl('csv-threads', '')).toBe('/api/user/export?format=csv-threads');
  });

  it('prefixes configured API base', () => {
    expect(buildUserExportUrl('markdown', 'https://app.harvous.com')).toBe(
      'https://app.harvous.com/api/user/export?format=markdown',
    );
  });
});

describe('validateExportResponse', () => {
  it('accepts text/csv', () => {
    expect(() =>
      validateExportResponse(new Response('a,b', { status: 200, headers: { 'Content-Type': 'text/csv' } })),
    ).not.toThrow();
  });

  it('rejects HTML responses', () => {
    expect(() =>
      validateExportResponse(new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/html' } })),
    ).toThrow(/unexpected response type/);
  });

  it('rejects non-ok status', () => {
    expect(() => validateExportResponse(new Response(null, { status: 401 }))).toThrow(/Export failed/);
  });
});

describe('parseExportFilename', () => {
  it('uses Content-Disposition when present', () => {
    const response = new Response(null, {
      headers: { 'Content-Disposition': 'attachment; filename="my-export.csv"' },
    });
    expect(parseExportFilename(response, 'csv-threads')).toBe('my-export.csv');
  });

  it('falls back to dated filename', () => {
    const response = new Response(null);
    expect(parseExportFilename(response, 'csv-threads')).toMatch(/^harvous-export-\d{4}-\d{2}-\d{2}\.csv$/);
  });
});

describe('downloadUserBackupZip', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fetches the backup zip and saves a dated filename', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(new Blob(['zip-bytes'], { type: 'application/zip' }), {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': 'attachment; filename="harvous-backup-2026-07-22.zip"',
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const filename = await downloadUserBackupZip('https://app.harvous.com/');

    expect(fetchMock).toHaveBeenCalledWith(
      'https://app.harvous.com/api/user/export?format=backup',
      expect.objectContaining({ credentials: 'include' }),
    );
    expect(filename).toBe('harvous-backup-2026-07-22.zip');
  });

  it('throws the server error body on a non-ok response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Authentication required' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    await expect(downloadUserBackupZip('')).rejects.toThrow(/Authentication required/);
  });
});

describe('downloadUserLeaf', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the filename and what the file left out', async () => {
    const summary = { notes: 2, highlights: 1, leftOut: { noVerse: 1, locked: 0, verseOnly: 0, highlights: 0, duplicates: 0, tags: 0 } };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('title "x"', {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': 'attachment; filename="harvous-notes-2026-12-21.leaf"',
          'X-Harvous-Leaf-Summary': JSON.stringify(summary),
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    await expect(downloadUserLeaf('')).resolves.toEqual({ filename: 'harvous-notes-2026-12-21.leaf', summary });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/user/export?format=leaf');
  });

  it("passes on the server's own words when it fails", async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error: 'Nope' }, { status: 500 })));
    await expect(downloadUserLeaf('')).rejects.toThrow('Nope');
  });
});
