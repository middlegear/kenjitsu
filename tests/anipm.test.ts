import { test, expect } from 'vitest';
import { Anipm } from '../src/providers/main.js';

const anipm = new Anipm('https://anipm.pk', {
  rateLimit: {
    requestsPerInterval: 1,
    intervalMs: 1500,
    concurrency: 1,
  },
});

test('return an array of search results', async () => {
  const data = await anipm.search('bleach');
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('return an object of animeinfo and array of provider episodes', async () => {
  const data = await anipm.fetchAnimeInfo(8384);
  expect(data.data).not.toBeNull();
  expect(Array.isArray(data.providerEpisodes)).toBe(true);
  expect(data.providerEpisodes.length).toBeGreaterThan(0);
});

test('return an array of episodes', async () => {
  const data = await anipm.fetchEpisodes(8384);
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('return an object containing an array of sources', async () => {
  const data = await anipm.fetchSources('8384-1');
  expect(data.data).not.toBeNull();
  expect(Array.isArray(data.data?.sources)).toBe(true);
  expect(data.data?.sources.length).toBeGreaterThan(0);
});
