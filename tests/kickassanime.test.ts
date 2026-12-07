import { KickAssAnime } from '../src/providers/main.js';
import { test, expect } from 'vitest';

const kaa = new KickAssAnime('https://kaa.lt', {
  rateLimit: {
    intervalMs: 2000,
    requestsPerInterval: 1,
    concurrency: 1,
  },
});

test('retuns an array of search results', async () => {
  const data = await kaa.search('bleach');
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an object containing anime info and an array of provider episdoes', async () => {
  const data = await kaa.fetchAnimeInfo('sousou-no-frieren-2d15');
  expect(data.data).not.toBeNull();
  expect(Array.isArray(data.providerEpisodes)).toBe(true);
  expect(data.providerEpisodes.length).toBeGreaterThan(0);
});

test('returns an array of server info', async () => {
  const data = await kaa.fetchServers('sousou-no-frieren-2d15$episode$ep-1-f897b3');
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('return an object containing an array of sources', async () => {
  const data = await kaa.fetchSources('sousou-no-frieren-2d15$episode$ep-1-f897b3');
  expect(data.data).not.toBeNull();
  expect(Array.isArray(data.data?.sources)).toBe(true);
  expect(data.data?.sources.length).toBeGreaterThan(0);
});
