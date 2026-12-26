/**
 * Cloudflare R2 over its S3-compatible API, for the handful of calls the API makes.
 *
 * `aws4fetch` signs requests and nothing else, which is all that is needed here; the full AWS
 * SDK would add megabytes to a bundle that ships with no node_modules.
 */

import { createHash } from 'crypto';
import { AwsClient } from 'aws4fetch';

export interface R2Object {
  key: string;
  size: number;
}

/** Enough to ride out a blip, few enough that an upload fails while the person is still there. */
const RETRIES = 3;

interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function readConfig(): R2Config | null {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey) return null;
  return { accountId, accessKeyId, secretAccessKey };
}

export function isR2Configured(): boolean {
  return readConfig() !== null;
}

let cached: { config: R2Config; client: AwsClient } | null = null;

function requireR2(): { client: AwsClient; endpoint: string } {
  const config = readConfig();
  if (!config) throw new Error('R2 storage is not configured');
  if (!cached || JSON.stringify(cached.config) !== JSON.stringify(config)) {
    cached = {
      config,
      client: new AwsClient({
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
        service: 's3',
        region: 'auto',
        retries: RETRIES,
      }),
    };
  }
  const endpoint =
    process.env.R2_ENDPOINT?.trim().replace(/\/+$/, '') || `https://${config.accountId}.r2.cloudflarestorage.com`;
  return { client: cached.client, endpoint };
}

/**
 * RFC 3986, one segment at a time. `encodeURIComponent` leaves `!'()*` alone while the signature
 * is computed over their escaped form, and uploaded file names contain parentheses.
 */
function encodeKey(key: string): string {
  return key
    .split('/')
    .map((segment) =>
      encodeURIComponent(segment).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`),
    )
    .join('/');
}

async function failure(action: string, response: Response): Promise<Error> {
  const body = await response.text().catch(() => '');
  const code = body.match(/<Code>([^<]+)<\/Code>/)?.[1];
  return new Error(`R2 ${action} failed: ${response.status}${code ? ` ${code}` : ''}`);
}

/** Uploads, then checks the stored checksum: R2's ETag for a single-part upload is its MD5. */
export async function r2Put(
  bucket: string,
  key: string,
  body: Uint8Array,
  options: { contentType: string; overwrite: boolean },
): Promise<void> {
  const { client, endpoint } = requireR2();
  const response = await client.fetch(`${endpoint}/${bucket}/${encodeKey(key)}`, {
    method: 'PUT',
    headers: { 'Content-Type': options.contentType, ...(options.overwrite ? {} : { 'If-None-Match': '*' }) },
    body: body as BodyInit,
  });
  if (!response.ok) throw await failure('upload', response);

  const etag = response.headers.get('etag')?.replace(/"/g, '');
  const expected = createHash('md5').update(body).digest('hex');
  if (etag !== expected) throw new Error(`R2 upload failed: checksum mismatch`);
}

export async function r2Exists(bucket: string, key: string): Promise<boolean> {
  const { client, endpoint } = requireR2();
  const response = await client.fetch(`${endpoint}/${bucket}/${encodeKey(key)}`, { method: 'HEAD' });
  if (response.status === 404) return false;
  if (!response.ok) throw await failure('lookup', response);
  return true;
}

export async function r2Delete(bucket: string, key: string): Promise<void> {
  const { client, endpoint } = requireR2();
  const response = await client.fetch(`${endpoint}/${bucket}/${encodeKey(key)}`, { method: 'DELETE' });
  if (!response.ok && response.status !== 404) throw await failure('delete', response);
}

/** A link anyone holding it can open until it expires. Check access before calling. */
export async function r2SignedUrl(bucket: string, key: string, ttlSeconds: number): Promise<string> {
  const { client, endpoint } = requireR2();
  const url = new URL(`${endpoint}/${bucket}/${encodeKey(key)}`);
  url.searchParams.set('X-Amz-Expires', String(ttlSeconds));
  const signed = await client.sign(url.toString(), { method: 'GET', aws: { signQuery: true } });
  return signed.url;
}

function decodeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Every object under a prefix, following pagination to the end. */
export async function r2List(bucket: string, prefix = ''): Promise<R2Object[]> {
  const { client, endpoint } = requireR2();
  const objects: R2Object[] = [];
  let token: string | null = null;

  do {
    const url = new URL(`${endpoint}/${bucket}`);
    url.searchParams.set('list-type', '2');
    if (prefix) url.searchParams.set('prefix', prefix);
    if (token) url.searchParams.set('continuation-token', token);

    const response = await client.fetch(url.toString());
    if (!response.ok) throw await failure('list', response);
    const xml = await response.text();

    for (const [, entry] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = entry.match(/<Key>([\s\S]*?)<\/Key>/)?.[1];
      if (key === undefined) throw new Error('R2 list failed: entry without a key');
      objects.push({ key: decodeXml(key), size: Number(entry.match(/<Size>(\d+)<\/Size>/)?.[1] ?? 0) });
    }

    const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
    const next = xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/)?.[1];
    if (truncated && !next) throw new Error('R2 list failed: truncated without a continuation token');
    token = truncated && next ? decodeXml(next) : null;
  } while (token);

  return objects;
}
