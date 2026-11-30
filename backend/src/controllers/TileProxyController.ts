import { Request, Response } from 'express';
import https from 'https';
import { IncomingHttpHeaders } from 'http';
import { promises as fs } from 'fs';
import path from 'path';
import { createHash, randomUUID } from 'crypto';

const DAY = 86400;
const cacheDir = path.resolve(process.env.TILE_CACHE_DIR || './tile-cache');

function setting(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Invalid ${name}: expected an integer between ${min} and ${max}`);
  }
  return value;
}

const minTTL = setting('TILE_CACHE_MIN_TTL', 7 * DAY, 0, 365 * DAY);
const maxTTL = setting('TILE_CACHE_MAX_TTL', 7 * DAY, 0, 365 * DAY);
if (minTTL > maxTTL) throw new Error('TILE_CACHE_MIN_TTL must not exceed TILE_CACHE_MAX_TTL');
const maxBytes = setting('TILE_CACHE_MAX_MB', 0, 0, 1000000) * 1024 * 1024;
const concurrency = setting('TILE_UPSTREAM_CONCURRENCY', 4, 1, 100);
const userAgent = process.env.TILE_USER_AGENT || 'DerMagPlatform/1.0 (https://github.com/Crack8502pl/der-mag-platform)';
const referer = 'https://github.com/Crack8502pl/der-mag-platform';
const inFlight = new Map<string, Promise<TileResult>>();
const negative = new Map<string, { until: number; staleAllowed: boolean }>();
let active = 0;
const waiting: Array<() => void> = [];

interface Metadata {
  hash: string;
  expiresAt: number;
  etag?: string;
  lastModified?: string;
  cacheControl?: string;
  expires?: string;
}
interface CachedTile {
  data: Buffer;
  meta: Metadata;
  mtimeMs: number;
}
type CacheStatus = 'HIT' | 'MISS' | 'STALE' | 'REVALIDATED';
interface TileResult {
  tile: CachedTile;
  status: CacheStatus;
}
class UpstreamError extends Error {
  constructor(message: string, readonly staleAllowed: boolean) { super(message); }
}

function hash(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

function ttl(headers: IncomingHttpHeaders): number {
  const control = headers['cache-control'] || '';
  if (/(?:^|,)\s*no-cache(?:\s|,|$)/i.test(control)) return 0;
  const maxAge = /(?:^|,)\s*s-maxage\s*=\s*"?(\d+)/i.exec(control)
    || /(?:^|,)\s*max-age\s*=\s*"?(\d+)/i.exec(control);
  const date = Date.parse(headers.date || '') || Date.now();
  const expires = Date.parse(headers.expires || '');
  const age = Math.max(Number(headers.age) || 0, (Date.now() - date) / 1000);
  const seconds = maxAge ? Number(maxAge[1]) - age : Number.isFinite(expires) ? (expires - date) / 1000 - age : minTTL;
  return Math.max(minTTL, Math.min(maxTTL, Math.max(0, seconds)));
}

function validPng(data: Buffer): boolean {
  if (data.length < 45 || !data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return false;
  let offset = 8;
  let hasHeader = false;
  let hasData = false;
  while (offset + 12 <= data.length) {
    const length = data.readUInt32BE(offset);
    if (length > data.length - offset - 12) return false;
    const type = data.toString('ascii', offset + 4, offset + 8);
    if (offset === 8 && (type !== 'IHDR' || length !== 13)) return false;
    if (type === 'IHDR') hasHeader = true;
    if (type === 'IDAT') hasData = true;
    offset += length + 12;
    if (type === 'IEND') return length === 0 && hasHeader && hasData && offset === data.length;
  }
  return false;
}

async function atomicWrite(file: string, data: Buffer | string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, data, { flag: 'wx' });
    await fs.rename(temp, file);
  } finally {
    await fs.unlink(temp).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') console.error('Tile temporary file cleanup failed:', error);
    });
  }
}

async function readTile(file: string): Promise<CachedTile | undefined> {
  try {
    const [data, stat] = await Promise.all([fs.readFile(file), fs.stat(file)]);
    if (!validPng(data)) {
      console.error('Invalid cached PNG:', file);
      return undefined;
    }
    let meta: Metadata | undefined;
    try {
      const parsed: Metadata = JSON.parse(await fs.readFile(`${file}.json`, 'utf8'));
      if (parsed.hash === hash(data) && Number.isFinite(parsed.expiresAt)) meta = parsed;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error('Invalid tile metadata:', error);
    }
    return { data, mtimeMs: stat.mtimeMs, meta: meta || { hash: hash(data), expiresAt: 0 } };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

async function withUpstreamSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= concurrency) {
    if (waiting.length >= 512) throw new UpstreamError('Tile upstream queue full', true);
    await new Promise<void>(resolve => waiting.push(resolve));
  } else {
    active++;
  }
  try {
    return await fn();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

function fetchTile(key: string, previous?: CachedTile): Promise<{ status: number; headers: IncomingHttpHeaders; data: Buffer }> {
  return withUpstreamSlot(() => new Promise((resolve, reject) => {
    const headers: Record<string, string> = { 'User-Agent': userAgent, Referer: referer };
    if (previous?.meta.etag) headers['If-None-Match'] = previous.meta.etag;
    if (previous?.meta.lastModified) headers['If-Modified-Since'] = previous.meta.lastModified;
    const req = https.get(`https://tile.openstreetmap.org/${key}.png`, { headers }, response => {
      const status = response.statusCode || 502;
      if (status !== 200 && status !== 304) {
        response.resume();
        reject(new UpstreamError(`OSM returned ${status}`, status === 429 || status >= 500));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 2 * 1024 * 1024) response.destroy(new Error('Tile exceeds size limit'));
        else chunks.push(chunk);
      });
      response.on('error', error => reject(new UpstreamError(error.message, true)));
      response.on('end', () => {
        const data = Buffer.concat(chunks);
        const length = response.headers['content-length'];
        if (!response.complete || (status === 200 && length !== undefined && Number(length) !== data.length) ||
            (status === 200 && !validPng(data))) {
          reject(new UpstreamError('Incomplete or invalid tile response', true));
        } else {
          resolve({ status, headers: response.headers, data });
        }
      });
    });
    const timer = setTimeout(() => req.destroy(new Error('OSM request timed out')), 15000);
    req.on('close', () => clearTimeout(timer));
    req.on('error', error => reject(new UpstreamError(error.message, true)));
  }));
}

async function refresh(key: string, file: string, previous?: CachedTile): Promise<TileResult> {
  const failure = negative.get(key);
  if (failure && failure.until > Date.now()) {
    if (previous && failure.staleAllowed) return { tile: previous, status: 'STALE' };
    throw new UpstreamError('OSM temporarily unavailable', failure.staleAllowed);
  }
  negative.delete(key);
  let upstream: Awaited<ReturnType<typeof fetchTile>>;
  try {
    upstream = await fetchTile(key, previous);
    if (upstream.status === 304 && !previous) throw new UpstreamError('Unexpected OSM 304', true);
    if (/(?:^|,)\s*(?:no-store|private)(?:\s|,|$)/i.test(upstream.headers['cache-control'] || '')) {
      throw new UpstreamError('OSM response prohibits shared caching', false);
    }
  } catch (error) {
    if (!(error instanceof UpstreamError)) throw error;
    if (negative.size >= 10000) negative.delete(negative.keys().next().value as string);
    negative.set(key, { until: Date.now() + 60000, staleAllowed: error.staleAllowed });
    console.error('Tile upstream error:', error.message);
    if (previous && error.staleAllowed) return { tile: previous, status: 'STALE' };
    throw error;
  }

  const data = upstream.status === 304 ? previous!.data : upstream.data;
  const cacheControl = upstream.headers['cache-control'] || (upstream.status === 304 ? previous?.meta.cacheControl : undefined);
  const expires = upstream.headers.expires || (upstream.status === 304 ? previous?.meta.expires : undefined);
  const meta: Metadata = {
    hash: hash(data),
    expiresAt: Date.now() + ttl({ ...upstream.headers, 'cache-control': cacheControl, expires }) * 1000,
    etag: upstream.headers.etag || (upstream.status === 304 ? previous?.meta.etag : undefined),
    lastModified: upstream.headers['last-modified'] || (upstream.status === 304 ? previous?.meta.lastModified : undefined),
    cacheControl,
    expires,
  };
  if (upstream.status === 200) await atomicWrite(file, data);
  await atomicWrite(`${file}.json`, JSON.stringify(meta));
  if (upstream.status === 304) {
    const now = new Date();
    await fs.utimes(file, now, now);
  }
  const stat = await fs.stat(file);
  return { tile: { data, meta, mtimeMs: stat.mtimeMs }, status: upstream.status === 304 ? 'REVALIDATED' : 'MISS' };
}

async function listTiles(): Promise<Array<{ file: string; key: string; size: number; mtimeMs: number }>> {
  const result: Array<{ file: string; key: string; size: number; mtimeMs: number }> = [];
  async function entries(dir: string) {
    try { return await fs.readdir(dir, { withFileTypes: true }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }
  for (const z of await entries(cacheDir)) {
    if (!z.isDirectory() || !/^\d+$/.test(z.name)) continue;
    for (const x of await entries(path.join(cacheDir, z.name))) {
      if (!x.isDirectory() || !/^\d+$/.test(x.name)) continue;
      const dir = path.join(cacheDir, z.name, x.name);
      for (const y of await entries(dir)) {
        if (!y.isFile() || !/^\d+\.png$/.test(y.name)) continue;
        const file = path.join(dir, y.name);
        try {
          const stat = await fs.stat(file);
          let metadataSize = 0;
          try { metadataSize = (await fs.stat(`${file}.json`)).size; }
          catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
          }
          result.push({ file, key: `${z.name}/${x.name}/${y.name.slice(0, -4)}`, size: stat.size + metadataSize, mtimeMs: stat.mtimeMs });
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
      }
    }
  }
  return result;
}

async function removeTile(file: string): Promise<void> {
  await Promise.all([fs.rm(file, { force: true }), fs.rm(`${file}.json`, { force: true })]);
}

export async function pruneTileCache(): Promise<void> {
  if (!maxBytes) return;
  const files = await listTiles();
  let size = files.reduce((total, file) => total + file.size, 0);
  for (const entry of files.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
    if (size <= maxBytes) break;
    if (inFlight.has(entry.key)) continue;
    await removeTile(entry.file);
    size -= entry.size;
  }
}

if (maxBytes && process.env.NODE_ENV !== 'test') {
  setInterval(() => {
    pruneTileCache().catch(error => console.error('Tile cache cleanup failed:', error));
  }, 60 * 60 * 1000).unref();
}

export class TileProxyController {
  static async getTile(req: Request, res: Response): Promise<void> {
    const { z, x, y } = req.params;
    if (!/^(0|[1-9]\d?)$/.test(z) || !/^(0|[1-9]\d{0,6})$/.test(x) ||
        !/^(0|[1-9]\d{0,6})\.png$/.test(y)) {
      res.status(400).json({ error: 'Invalid tile coordinates' });
      return;
    }
    const zoom = Number(z), tileX = Number(x), tileY = Number(y.slice(0, -4));
    if (zoom > 19 || tileX >= 2 ** zoom || tileY >= 2 ** zoom) {
      res.status(400).json({ error: 'Invalid tile coordinates' });
      return;
    }
    const key = `${zoom}/${tileX}/${tileY}`;
    const file = path.join(cacheDir, String(zoom), String(tileX), `${tileY}.png`);
    try {
      let result: TileResult;
      const pending = inFlight.get(key);
      if (pending) {
        result = await pending;
      } else {
        const task = (async () => {
          const cached = await readTile(file);
          return cached && cached.meta.expiresAt > Date.now()
            ? { tile: cached, status: 'HIT' as const }
            : refresh(key, file, cached);
        })();
        inFlight.set(key, task);
        try { result = await task; }
        finally { inFlight.delete(key); }
      }
      const { tile, status } = result;
      const etag = tile.meta.etag || `"${tile.meta.hash}"`;
      const lastModified = tile.meta.lastModified || new Date(tile.mtimeMs).toUTCString();
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('ETag', etag);
      res.setHeader('Last-Modified', lastModified);
      res.setHeader('X-Cache', status);
      res.setHeader('Cache-Control', `public, max-age=${status === 'STALE' ? 0 : Math.max(0, Math.floor((tile.meta.expiresAt - Date.now()) / 1000))}`);
      const match = req.get('If-None-Match');
      if (match && (match.trim() === '*' || match.split(',').some(tag => tag.trim().replace(/^W\//, '') === etag.replace(/^W\//, '')))) {
        res.status(304).end();
      } else {
        res.send(tile.data);
      }
    } catch (error) {
      console.error('Tile proxy error:', error);
      res.setHeader('Cache-Control', 'no-store');
      res.status(error instanceof UpstreamError ? 503 : 500).json({ error: 'Tile unavailable' });
    }
  }

  static async getCacheStats(_req: Request, res: Response): Promise<void> {
    try {
      const files = await listTiles();
      res.json({ success: true, data: {
        totalFiles: files.length,
        totalSizeMB: (files.reduce((sum, file) => sum + file.size, 0) / (1024 * 1024)).toFixed(2),
        cacheDir, minTTL, maxTTL,
      } });
    } catch (error) {
      console.error('Tile cache stats failed:', error);
      res.status(500).json({ error: 'Failed to get cache stats' });
    }
  }

  static async clearCache(_req: Request, res: Response): Promise<void> {
    try {
      await Promise.all(inFlight.values());
      const files = await listTiles();
      await Promise.all(files.map(entry => removeTile(entry.file)));
      negative.clear();
      res.json({ success: true, message: 'Cache cleared' });
    } catch (error) {
      console.error('Tile cache clear failed:', error);
      res.status(500).json({ error: 'Failed to clear cache' });
    }
  }
}
