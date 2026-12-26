/**
 * The R2 client against a real HTTP server, so what is asserted is the request on the wire.
 */
import { createHash } from 'crypto';
import { createServer, type IncomingMessage, type Server } from 'http';
import type { AddressInfo } from 'net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { r2Delete, r2Exists, r2List, r2Put, r2SignedUrl } from '../r2-client';

type Reply = { status?: number; headers?: Record<string, string>; body?: string };

let server: Server;
let requests: Array<{ method: string; url: string; headers: IncomingMessage['headers']; body: Buffer }>;
let reply: (url: string) => Reply;

beforeEach(async () => {
  requests = [];
  reply = () => ({});
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      requests.push({ method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(chunks) });
      const { status = 200, headers = {}, body = '' } = reply(req.url!);
      res.writeHead(status, headers).end(body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  vi.stubEnv('R2_ACCOUNT_ID', 'acct');
  vi.stubEnv('R2_ACCESS_KEY_ID', 'key');
  vi.stubEnv('R2_SECRET_ACCESS_KEY', 'secret');
  vi.stubEnv('R2_ENDPOINT', `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await new Promise((resolve) => server.close(resolve));
});

const md5 = (body: string) => createHash('md5').update(body).digest('hex');

describe('r2-client', () => {
  it('uploads signed bytes and escapes a file name the way the signature does', async () => {
    reply = () => ({ headers: { etag: `"${md5('hello')}"` } });
    await r2Put('b', 'user/item/Notes (final).pdf', Buffer.from('hello'), {
      contentType: 'application/pdf',
      overwrite: false,
    });
    const [request] = requests;
    expect(request.method).toBe('PUT');
    expect(request.url).toBe('/b/user/item/Notes%20%28final%29.pdf');
    expect(request.body.toString()).toBe('hello');
    expect(request.headers['content-type']).toBe('application/pdf');
    expect(request.headers['if-none-match']).toBe('*');
    expect(request.headers.authorization).toContain('Credential=key/');
  });

  it('fails an upload whose stored checksum differs', async () => {
    reply = () => ({ headers: { etag: `"${md5('truncated')}"` } });
    await expect(
      r2Put('b', 'k', Buffer.from('hello'), { contentType: 'text/plain', overwrite: true }),
    ).rejects.toThrow(/checksum/);
  });

  it('follows list pages to the end and decodes keys', async () => {
    reply = (url) =>
      url.includes('continuation-token')
        ? { body: '<R><IsTruncated>false</IsTruncated><Contents><Key>b</Key><Size>2</Size></Contents></R>' }
        : {
            body:
              '<R><IsTruncated>true</IsTruncated><NextContinuationToken>t+/=</NextContinuationToken>' +
              '<Contents><Key>a &amp; &#40;1&#41;</Key><Size>1</Size></Contents></R>',
          };
    expect(await r2List('b', 'user/')).toEqual([
      { key: 'a & (1)', size: 1 },
      { key: 'b', size: 2 },
    ]);
    expect(new URL(requests[1].url, 'http://x').searchParams.get('continuation-token')).toBe('t+/=');
    expect(new URL(requests[1].url, 'http://x').searchParams.get('prefix')).toBe('user/');
  });

  it('tells a missing object from a refused request', async () => {
    reply = () => ({ status: 404 });
    expect(await r2Exists('b', 'k')).toBe(false);
    await expect(r2Delete('b', 'k')).resolves.toBeUndefined();
    reply = () => ({ status: 403 });
    await expect(r2Exists('b', 'k')).rejects.toThrow(/403/);
    await expect(r2Delete('b', 'k')).rejects.toThrow(/403/);
  });

  it('signs a link that expires, without calling R2', async () => {
    const url = new URL(await r2SignedUrl('b', 'user/a (1).pdf', 600));
    expect(url.pathname).toBe('/b/user/a%20%281%29.pdf');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('600');
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
    expect(requests).toHaveLength(0);
  });
});
