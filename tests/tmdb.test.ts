import { test, expect } from 'vitest';
import { TheMovieDatabase } from '../src/providers/main.js';

const tmdb = new TheMovieDatabase();

test('returns an array of tvshows related to query', async () => {
  const data = await tmdb.searchShows('the rookie');
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an object containing tvshows', async () => {
  const data = await tmdb.fetchShowInfo(79744);
  expect(data.data).not.toBeNull();
});

test('returns an array containing tv show episodes', async () => {
  const data = await tmdb.fetchTvEpisodes(79744, 2);
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an object containing tv episode information', async () => {
  const data = await tmdb.fetchEpisodeInfo(79744, 3, 5);
  expect(data.data).not.toBeNull();
});

test('returns an array containing trending tv', async () => {
  const data = await tmdb.fetchTrendingTv('week', 1);
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an array popular tvshows', async () => {
  const data = await tmdb.fetchPopularTv(1);
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an array of top shows', async () => {
  const data = await tmdb.fetchTopShows(1);
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an array containing movie search results', async () => {
  const data = await tmdb.searchMovie('badboys', 1);
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an object containing movie info', async () => {
  const data = await tmdb.fetchMovieInfo(38700);
  expect(data.data).not.toBe(null);
});

test('returns an array containing trending movies', async () => {
  const data = await tmdb.fetchTrendingMovies('week', 1);
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an array popular movies', async () => {
  const data = await tmdb.fetchPopularMovies(1);
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an array of top movies', async () => {
  const data = await tmdb.fetchTopMovies(1);
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an array of seasonal anime', async () => {
  const data = await tmdb.fetchSeasonalAnime();
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('return an array of popular anime', async () => {
  const data = await tmdb.fetchPopularAnime();
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an array of top anime', async () => {
  const data = await tmdb.fetchTopAnime();
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an array of weekly airing anime', async () => {
  const data = await tmdb.fetchWeeklyAnime();
  expect(Array.isArray(data.data)).toBe(true);
  expect(data.data.length).toBeGreaterThan(0);
});

test('returns an array of tv artworks', async () => {
  const data = await tmdb.fetchShowArtWorks(30984);
  expect(Array.isArray(data.data?.backdrop && data.data.logos && data.data.posterImages)).toBe(true);
  expect(data.data?.backdrop.length && data.data.logos.length && data.data.posterImages.length).toBeGreaterThan(0);
});
test('returns an array of movie artworks', async () => {
  const data = await tmdb.fetchMovieArtWorks(38700);
  expect(Array.isArray(data.data?.backdrop && data.data.logos && data.data.posterImages)).toBe(true);
  expect(data.data?.backdrop.length && data.data.logos.length && data.data.posterImages.length).toBeGreaterThan(0);
});
