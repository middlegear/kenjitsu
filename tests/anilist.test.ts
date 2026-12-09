import { expect, test } from 'vitest';
import { Anilist } from '../src/providers/main.js';
import { Cinemeta } from '../src/services/cinemeta-anime.js';
import { AnimeInfoResolver } from '../src/services/anime-resolver.js';
import { AnimeTmdb } from '../src/services/anime-tmdb.js';
import { AniSchedule } from '../src/services/anischedule.js';

const anilist = new Anilist();
const animeInfoResolver = new AnimeInfoResolver();

test('returns an array of anime related to search query', async () => {
  const data = await anilist.search('bleach', 'ANIME', 1, 20);
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an array containing airing anime', async () => {
  const data = await anilist.fetchTopAiring(1, 25);
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an object containing anime info', async () => {
  const data = await anilist.fetchInfo(21, 'ANIME');
  expect(data.data).not.toBeNull();
});

test('returns an array of related anime', async () => {
  const data = await anilist.fetchRelatedAnime(115230);
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an array of trending anime', async () => {
  const data = await anilist.fetchTrending('ANIME', 'TV');
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('retuns an object containing anime cast and characters ', async () => {
  const data = await anilist.fetchCharacters(116674);
  expect(data.data).not.toBeNull();
});

test('returns an array of most popular anime', async () => {
  const data = await anilist.fetchMostPopular('ANIME', 'ONA', 1, 25);
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an array of top rated anime', async () => {
  const data = await anilist.fetchTopRated('ANIME', 'MUSIC', 1, 3);
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an array containing seasonal anime', async () => {
  const data = await anilist.fetchSeasonalAnime('WINTER', 2025, 1, 10, 'ONA');
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an array of upcoming anime', async () => {
  const data = await anilist.fetchTopUpcoming(1, 10);
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an object that contains both providerId and anime info for Anizone', async () => {
  const data = await anilist.fetchAnizoneProviderId(169755);
  expect(data.provider).not.toBeNull();
  expect(data.data).not.toBeNull();
});

test('returns an object that contains both providerId and anime info for Anikoto', async () => {
  const data = await anilist.fetchAnikotoProviderId(169755);
  expect(data.provider).not.toBeNull();
  expect(data.data).not.toBeNull();
});

test('returns an object that contains both providerId and anime info for Anipm', async () => {
  const data = await anilist.fetchAnipmProviderId(116674);
  expect(data.provider).not.toBeNull();
  expect(data.data).not.toBeNull();
});
test('returns an object containing info from anischedule', async () => {
  const data = await new AniSchedule().fetchInfo(116674);
  expect(data.data).not.toBeNull();
});

test('returns an object that contains both providerId and anime info for Animeheaven', async () => {
  const data = await anilist.fetchAnimeHeavenProviderId(116674);
  expect(data.provider).not.toBeNull();
  expect(data.data).not.toBeNull();
});

test('returns an object that contains both providerId and anime info for KickAssAnime', async () => {
  const data = await anilist.fetchKickAssAnimeProviderId(116674);
  expect(data.provider).not.toBeNull();
  expect(data.data).not.toBeNull();
});

test('returns an array of episodes', async () => {
  const data = await new Cinemeta(animeInfoResolver).fetchAnimeEpisode(116674);
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns anime metadata from tmdb ', async () => {
  const data = await new AnimeTmdb(animeInfoResolver).fetchAnimeMeta(169755);
  expect(data.data).not.toBeNull();
  expect(Array.isArray(data.data?.artWorks.backdrop && data.data.artWorks.logos && data.data.artWorks.posterImages)).toBe(
    true,
  );
  expect(
    data.data?.artWorks.backdrop.length && data.data.artWorks.logos.length && data.data.artWorks.posterImages.length,
  ).toBeGreaterThan(0);
  expect(Array.isArray(data.data?.parsedEpisodes)).toBe(true);
  expect(data.data?.parsedEpisodes.length).toBeGreaterThan(0);
});
