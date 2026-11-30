import express from 'express';
import request from 'supertest';
import https from 'https';
import { EventEmitter } from 'events';
import { Readable } from 'stream';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64');
let dir: string;
let app: express.Express;
let prune: () => Promise<void>;
let upstream: jest.SpyInstance;

function respond(status: number, body: Buffer = png, headers: Record<string, string> = {}): void {
  upstream.mockImplementationOnce((_url: string, _options: unknown, callback: (response: Readable) => void) => {
    const client = new EventEmitter() as EventEmitter & { destroy: (error: Error) => void };
    client.destroy = error => client.emit('error', error);
    const response = Readable.from(status === 304 ? [] : [body]);
    Object.assign(response, { statusCode: status, headers, complete: true });
    process.nextTick(() => {
      callback(response);
      response.on('end', () => client.emit('close'));
    });
    return client;
  });
}

async function expire(z: number, x: number, y: number): Promise<void> {
  const file = path.join(dir, `${z}`, `${x}`, `${y}.png.json`);
  const meta = JSON.parse(await fs.readFile(file, 'utf8'));
  meta.expiresAt = 0;
  await fs.writeFile(file, JSON.stringify(meta));
}

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dermag-tile-test-'));
  process.env.TILE_CACHE_DIR = dir;
  process.env.TILE_CACHE_MIN_TTL = '60';
  process.env.TILE_CACHE_MAX_TTL = '3600';
  process.env.TILE_CACHE_MAX_MB = '1';
  const controller = await import('../../src/controllers/TileProxyController');
  prune = controller.pruneTileCache;
  app = express();
  app.get('/tiles/:z/:x/:y', controller.TileProxyController.getTile);
  upstream = jest.spyOn(https, 'get');
});

afterEach(() => upstream.mockReset());
afterAll(async () => {
  upstream.mockRestore();
  await fs.rm(dir, { recursive: true, force: true });
});

test('MISS, HIT and browser conditional ETag use one upstream response', async () => {
  respond(200, png, { etag: '"osm-v1"', 'cache-control': 'max-age=120' });
  const first = await request(app).get('/tiles/2/0/0.png').expect(200);
  expect(first.headers['x-cache']).toBe('MISS');
  expect(first.headers.etag).toBe('"osm-v1"');
  expect(Number(first.headers['cache-control'].match(/max-age=(\d+)/)?.[1])).toBeLessThanOrEqual(120);
  const second = await request(app).get('/tiles/2/0/0.png').expect(200);
  expect(second.headers['x-cache']).toBe('HIT');
  const conditional = await request(app).get('/tiles/2/0/0.png').set('If-None-Match', '"osm-v1"').expect(304);
  expect(conditional.headers['x-cache']).toBe('HIT');
  expect(conditional.body).toHaveLength(0);
  expect(upstream).toHaveBeenCalledTimes(1);
  expect(upstream.mock.calls[0][0]).toBe('https://tile.openstreetmap.org/2/0/0.png');
  expect(upstream.mock.calls[0][1].headers['User-Agent']).toContain('DerMagPlatform');
});

test('expired tile is revalidated with upstream ETag and 304', async () => {
  respond(200, png, { etag: '"old"', 'last-modified': 'Wed, 21 Oct 2015 07:28:00 GMT' });
  await request(app).get('/tiles/2/0/1.png').expect(200);
  await expire(2, 0, 1);
  respond(304, png, { 'cache-control': 'max-age=300' });
  const result = await request(app).get('/tiles/2/0/1.png').expect(200);
  expect(result.headers['x-cache']).toBe('REVALIDATED');
  expect(upstream.mock.calls[1][1].headers['If-None-Match']).toBe('"old"');
  expect(upstream.mock.calls[1][1].headers['If-Modified-Since']).toBe('Wed, 21 Oct 2015 07:28:00 GMT');
  expect((await request(app).get('/tiles/2/0/1.png')).headers['x-cache']).toBe('HIT');
});

test('concurrent requests are deduplicated', async () => {
  respond(200);
  const results = await Promise.all(Array.from({ length: 10 }, () => request(app).get('/tiles/2/1/0.png')));
  expect(results.every(result => result.status === 200)).toBe(true);
  expect(upstream).toHaveBeenCalledTimes(1);
});

test('upstream concurrency is bounded for different tiles', async () => {
  let active = 0;
  let peak = 0;
  upstream.mockImplementation((_url: string, _options: unknown, callback: (response: Readable) => void) => {
    const client = new EventEmitter() as EventEmitter & { destroy: (error: Error) => void };
    client.destroy = error => client.emit('error', error);
    active++;
    peak = Math.max(peak, active);
    setTimeout(() => {
      const response = Readable.from([png]);
      Object.assign(response, { statusCode: 200, headers: {}, complete: true });
      callback(response);
      response.on('end', () => { active--; client.emit('close'); });
    }, 40);
    return client;
  });
  const results = await Promise.all(Array.from({ length: 6 }, (_, x) => request(app).get(`/tiles/3/${x}/7.png`)));
  expect(results.every(result => result.status === 200)).toBe(true);
  expect(upstream).toHaveBeenCalledTimes(6);
  expect(peak).toBe(4);
});

test('Expires is bounded by the configured TTL limits', async () => {
  respond(200, png, { date: new Date().toUTCString(), expires: new Date(Date.now() + 7200000).toUTCString() });
  const response = await request(app).get('/tiles/3/6/6.png').expect(200);
  const maxAge = Number(response.headers['cache-control'].match(/max-age=(\d+)/)?.[1]);
  expect(maxAge).toBeGreaterThan(3590);
  expect(maxAge).toBeLessThanOrEqual(3600);
});

test('no-cache requires revalidation even within the configured minimum TTL', async () => {
  respond(200, png, { etag: '"no-cache"', 'cache-control': 'no-cache' });
  const first = await request(app).get('/tiles/3/6/5.png').expect(200);
  expect(first.headers['cache-control']).toBe('public, max-age=0');
  respond(304);
  const next = await request(app).get('/tiles/3/6/5.png').expect(200);
  expect(next.headers['x-cache']).toBe('REVALIDATED');
  expect(next.headers['cache-control']).toBe('public, max-age=0');
  expect(upstream.mock.calls[1][1].headers['If-None-Match']).toBe('"no-cache"');
});

test('stale tile survives a broken download; failure is negatively cached', async () => {
  respond(200, png, { etag: '"previous"' });
  await request(app).get('/tiles/2/1/1.png').expect(200);
  await expire(2, 1, 1);
  respond(200, png.subarray(0, 24), { 'content-length': String(png.length) });
  const stale = await request(app).get('/tiles/2/1/1.png').expect(200);
  expect(stale.headers['x-cache']).toBe('STALE');
  expect(stale.body).toEqual(png);
  expect((await request(app).get('/tiles/2/1/1.png')).headers['x-cache']).toBe('STALE');
  expect(upstream).toHaveBeenCalledTimes(2);
  expect(await fs.readFile(path.join(dir, '2/1/1.png'))).toEqual(png);
  expect((await fs.readdir(path.join(dir, '2/1'))).some(file => file.endsWith('.tmp'))).toBe(false);
});

test('upstream failure without a tile returns 503 and is negatively cached', async () => {
  respond(429);
  await request(app).get('/tiles/2/2/0.png').expect(503);
  await request(app).get('/tiles/2/2/0.png').expect(503);
  expect(upstream).toHaveBeenCalledTimes(1);
});

test.each(['/tiles/20/0/0.png', '/tiles/2/4/0.png', '/tiles/2/0/4.png', '/tiles/2/1x/0.png', '/tiles/2/-1/0.png', '/tiles/2/01/0.png'])(
  'rejects invalid coordinates %s', async url => {
    await request(app).get(url).expect(400);
    expect(upstream).not.toHaveBeenCalled();
  }
);

test('background size cleanup removes oldest tiles', async () => {
  const oldest = path.join(dir, '3/0/0.png');
  const newest = path.join(dir, '3/0/1.png');
  await fs.mkdir(path.dirname(oldest), { recursive: true });
  await fs.writeFile(oldest, Buffer.alloc(700000));
  await fs.writeFile(newest, Buffer.alloc(700000));
  await fs.utimes(oldest, new Date(0), new Date(0));
  await prune();
  await expect(fs.stat(oldest)).rejects.toMatchObject({ code: 'ENOENT' });
  await expect(fs.stat(newest)).resolves.toBeDefined();
});
