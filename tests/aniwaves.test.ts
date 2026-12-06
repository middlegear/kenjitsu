import { test, expect } from 'vitest';
import { AniWaves } from '../src/providers/main.js';

const aniwaves = new AniWaves('https://aniwaves.tv', {
  rateLimit: {
    requestsPerInterval: 1,
    intervalMs: 2000,
    concurrency: 1,
  },
});

test('returns an array of search results', async () => {
  const data = await aniwaves.search('bleach'); // this might be unstable
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an array of search result suggestions', async () => {
  const data = await aniwaves.searchSuggestions('frieren');

  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an object containing animeinfo and an array of provider episodes', async () => {
  const data = await aniwaves.fetchAnimeInfo('');
  expect(data.data).not.toBeNull();

  expect(Array.isArray(data.providerEpisodes)).toBe(true);
  expect(data.providerEpisodes.length).toBeGreaterThan(0);
});

test('returns an array of episdoes', async () => {
  const data = await aniwaves.fetchEpisodes('');
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an object containing serverInfo', async () => {
  const data = await aniwaves.fetchServers('');

  expect(data.data).not.toBeNull();
  expect(Array.isArray(data.data?.dub && data.data.sub)).toBe(true);
  expect(data.data?.sub.length || data.data?.dub.length).toBeGreaterThan(0);
});

test('returns an object containing sources', async () => {
  const data = await aniwaves.fetchSources('');
  expect(data.data).not.toBeNull();
  expect(Array.isArray(data.data?.sources)).toBe(true);
  expect(data.data?.sources.length).toBeGreaterThan(0);
});
