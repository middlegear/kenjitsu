import 'dotenv/config';
import type { ClientOptions } from '../config/client.js';
import { redisGetCache, redisSetCache } from '../config/redis.js';
import { BaseClass } from '../providers/models/base.js';
import type { IResponse } from '../types/base.js';
import type { ICinemetaEpisode } from '../types/cinemeta.js';

interface AIOMetaAnimeMap {
  videos: Array<{
    id: string;
    episode: number;
    season: number;
    released: string | null;
    title: string;
    thumbnail: string;
    overview: string;
  }>;
  imdbId: string | null;
  tmdbId: string | null;
  kitsuId: string | null;
  malId: string | null;
  tvdbId: string | null;
  type: string | null;
  name: string | null;
}

type MediaType = 'movie' | 'series';

const AIOHashId = 'c7726feb-cfb9-46fb-acd0-75dd02d89ed6';

const isImdbId = (value: unknown): value is string => typeof value === 'string' && /^tt\d+$/.test(value);

class AIOMetadata extends BaseClass {
  private readonly baseUrl: string = `https://aiometadata.elfhosted.com/stremio/${AIOHashId}`;

  constructor(options: ClientOptions = { browser: 'okhttp5' }) {
    super(options);
  }

  /**
   * Fetches id mappings for any prefixed provider id,
   * e.g. 'anilist:21', 'kitsu:1234', 'mal:5114'.
   */
  async fetchMappingsByProviderId(providerId: string): Promise<IResponse<AIOMetaAnimeMap | null>> {
    if (!providerId) {
      return { data: null, error: 'Missing required params: providerId', status: 400 };
    }

    const cacheKey = `AIOMetadata-anime-videos-${providerId}`;
    const cached = await redisGetCache<IResponse<AIOMetaAnimeMap | null>>(cacheKey);

    if (cached) return cached;

    try {
      const response = await this.client.fetch(`${this.baseUrl}/meta/anime/${providerId}.json`, {
        method: 'GET',
      });

      if (!response.ok) {
        return { data: null, error: response.statusText, status: response.status };
      }

      const meta = ((await response.json()) as any)?.meta;

      if (!meta) {
        return { data: null, error: 'No metadata found', status: 404 };
      }

      const result: IResponse<AIOMetaAnimeMap> = {
        data: {
          videos: meta.id === providerId && meta.type === 'series' ? meta.videos ?? [] : [],
          imdbId: [meta.imdb_id, meta._imdbId, meta.imdbId].find(isImdbId) ?? null,
          tmdbId: meta._tmdbId,
          tvdbId: meta._tvdbId,
          malId: meta._malId,
          name: meta.name,
          kitsuId: meta._kitsuId,
          type: meta.type,
        },
      };

      await redisSetCache(cacheKey, result, 1);

      return result;
    } catch (error) {
      return { data: null, error: error instanceof Error ? error.message : String(error), status: 500 };
    }
  }

  async fetchEpisodes(id: string, format: string): Promise<IResponse<ICinemetaEpisode[] | []>> {
    if (!isImdbId(id)) {
      return { data: [], error: 'Invalid id: expected an IMDb id (tt...)', status: 400 };
    }

    const mediaType: MediaType = format.toLowerCase() === 'movie' ? 'movie' : 'series';
    const cacheKey = `AIOMetadata-meta-${mediaType}-${id}`;

    const cached = await redisGetCache<IResponse<ICinemetaEpisode[] | []>>(cacheKey);
    if (cached) return cached;

    try {
      const response = await this.client.fetch(`${this.baseUrl}/meta/${mediaType}/${id}.json`, { method: 'GET' });

      if (!response.ok) {
        return { data: [], error: response.statusText, status: response.status };
      }

      const meta = ((await response.json()) as any)?.meta;

      if (!meta) {
        return { data: [], error: 'No metadata found', status: 404 };
      }

      let episodes: ICinemetaEpisode[];

      if (mediaType === 'movie') {
        episodes = [
          {
            title: meta.name ?? null,
            airDate: meta.released ?? null,
            seasonNumber: null,
            seasonEpisodeNumber: null,
            thumbnail: meta.background ?? meta.landscapePoster ?? null,
            id,
            summary: meta.description ?? null,
            imdbId: meta.id?.startsWith('tt') ? meta.id : id,
            type: meta.type,
          },
        ];
      } else {
        const endOfToday = new Date();
        endOfToday.setHours(23, 59, 59, 999);

        episodes = (meta.videos ?? [])
          .map((item: any): ICinemetaEpisode => ({
            title: item.title ?? null,
            airDate: item.released ?? item.firstAired ?? null,
            seasonNumber: item.season != null ? Number(item.season) : null,
            seasonEpisodeNumber: item.episode != null ? Number(item.episode) : null,
            thumbnail: item.thumbnail ?? null,
            id,
            imdbId:
              item.id?.startsWith('tt') && item.id.includes(':')
                ? item.id
                : `${id}:${item.season ?? 0}:${item.episode ?? 0}`,
            summary: item.overview ?? null,
            type: meta.type,
          }))
          .filter((episode: ICinemetaEpisode) => {
            if (!episode.airDate) return false;

            const airDate = new Date(episode.airDate);
            return !isNaN(airDate.getTime()) && airDate <= endOfToday;
          });
      }

      const result = { data: episodes };

      if (episodes.length > 0) {
        await redisSetCache(cacheKey, result, 24);
      }

      return result;
    } catch (error) {
      return { data: [], error: error instanceof Error ? error.message : String(error), status: 500 };
    }
  }
}

export { AIOMetadata };
export type { AIOMetaAnimeMap, MediaType };
