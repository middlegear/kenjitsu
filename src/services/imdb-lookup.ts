import { redisGetCache, redisSetCache } from '../config/redis.js';
import type { ICineMetaSearch } from '../types/cinemeta.js';
import type { MediaType } from './aiometadata.js';

interface LookupResult {
  imdbId: string;
  title: string;
  type: MediaType;
  year?: number;
}

export async function searchImdb(title: string, type: MediaType): Promise<ICineMetaSearch[]> {
  // Only shorten the worker query. The matcher uses the original titles.
  const q = title.match(/[\p{L}\p{N}]+/gu)?.slice(0, 6).join(' ').slice(0, 120).trim();
  if (!q) return [];

  const key = 'imdb-lookup-' + type + '-' + q.toLowerCase();
  const cached = await redisGetCache<ICineMetaSearch[]>(key);
  if (cached) return cached;

  try {
    const url = new URL('https://imdb-lookup.kenjitsu.workers.dev/search');
    url.search = new URLSearchParams({ q, type }).toString();
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const { results } = (await response.json()) as { results: LookupResult[] };
    const data = results
      .filter(item => item.type === type && /^tt\d+$/.test(item.imdbId) && typeof item.title === 'string')
      .map(item => ({
        id: item.imdbId,
        imdbId: item.imdbId,
        name: item.title,
        type,
        startYear: item.year == null ? null : String(item.year),
        endYear: null,
        posterImage: null,
        coverImage: null,
      }));
    if (data.length) await redisSetCache(key, data, 72);
    return data;
  } catch (error) {
    console.error('IMDb lookup failed', { q, type, error });
    return [];
  }
}
