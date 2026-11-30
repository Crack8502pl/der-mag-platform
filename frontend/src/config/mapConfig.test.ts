import { describe, expect, it } from 'vitest';
import { getTileProvider } from './mapConfig';

describe('map tile configuration', () => {
  it('uses the backend tile endpoint with OpenStreetMap attribution', () => {
    const provider = getTileProvider();
    expect(provider.url).toMatch(/\/api\/tiles\/\{z\}\/\{x\}\/\{y\}\.png$/);
    expect(provider.url).not.toMatch(/tile\.openstreetmap\.org/i);
    expect(provider.attribution).toContain('https://www.openstreetmap.org/copyright');
    expect(provider.maxZoom).toBe(19);
  });
});
