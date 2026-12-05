import type { IResponse } from '../../types/base.js';
import type {
  AiringSchedule,
  IAnilistCharacters,
  IMetaAnime,
  IMetaAnimePaginated,
  IMetaFormat,
  IMetaProviderIdResponse,
  IProviderId,
  IRelatedAnimeData,
  MediaSchedule,
  Seasons,
} from '../../types/meta/meta-anime.js';
import {
  characterQuery,
  fetchAiringByDate,
  fetchByIdQuery,
  mediaAiringSchedule,
  mediaTrendQuery,
  popularAnimeQuery,
  relatedQuery,
  searchQueryWithSort,
  seasonQuery,
  topQuery,
} from '../../utils/queries.js';

import { Kitsu } from './kitsu.js';
import { Anizone } from '../anime/anizone.js';

import { AnimeHeaven } from '../anime/animeheaven.js';

import { findBestMatch } from '../../utils/libs.js';
import { BaseClass, type ClientConfig } from '../models/base.js';
import { Anikoto } from '../anime/anikoto.js';
import { redisGetCache, redisSetCache } from '../../config/redis.js';
import { AniWaves } from '../anime/aniwaves.js';
import { Anipm, KickAssAnime } from '../main.js';

/**
 * A class for interacting with the Anilist API to search for anime, fetch detailed information,
 * retrieve various lists (trending, popular, top-rated, seasonal, upcoming), and get character
 * and episode information from specific providers.
 *
 *
 */
export class Anilist extends BaseClass {
  private readonly baseUrl: string = 'https://graphql.anilist.co';

  constructor(options: ClientConfig = {}) {
    super({
      rateLimit: { intervalMs: 60000, requestsPerInterval: 29 },
      ...options,
    });
  }

  /**
   * Maps an Anilist anime ID to the corresponding Kitsu provider ID.
   *
   * @param anilistId - Anilist media ID (required)
   * @returns Provider mapping result including Anilist metadata and provider-specific ID (if found)
   */
  async fetchKitsuProviderId(anilistId: number): Promise<IMetaProviderIdResponse<IMetaAnime | null>> {
    if (!anilistId) {
      return {
        error: 'Invalid or missing required parameter: anilistId!',
        data: null,
        provider: null,
        status: 400,
      };
    }

    try {
      const [anilist, kitsu] = await Promise.allSettled([
        this.fetchInfo(anilistId, 'ANIME'),
        new Kitsu().fetchMapping(anilistId),
      ]);

      if (anilist.status === 'rejected') {
        return {
          data: null,
          provider: null,
          error: anilist.reason,
          status: 500,
        };
      }

      if (kitsu.status === 'rejected') {
        return {
          data: null,
          provider: null,
          error: kitsu.reason,
          status: 500,
        };
      }

      const anilistData = anilist.value.data;

      if (!kitsu.value.data) {
        return {
          data: null,
          provider: null,
          error: kitsu.value.error,
          status: kitsu.value.status,
        };
      }
      const kitsuResult = kitsu.value.data;

      const providerResult: IProviderId = {
        id: kitsuResult.id,
        name: kitsuResult.name,
        romaji: kitsuResult.romaji,
        score: 1,
        source: 'N/A',
        provider: 'kitsu',
      };
      return {
        data: anilistData,
        provider: providerResult,
      };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unknown error occurred',
        data: null,
        provider: null,
        status: 500,
      };
    }
  }
  /**
   * Maps an Anilist anime ID to the corresponding Anizone provider ID.
   *
   * @param anilistId - Anilist media ID (required)
   * @returns Provider mapping result including Anilist metadata and provider-specific ID (if found)
   */
  async fetchAnizoneProviderId(anilistId: number): Promise<IMetaProviderIdResponse<IMetaAnime | null>> {
    if (!anilistId) {
      return {
        error: 'Invalid or missing required parameter: anilistId!',
        data: null,
        provider: null,
        status: 400,
      };
    }

    try {
      const anilist = await this.fetchInfo(anilistId, 'ANIME');

      if (anilist.error || !anilist.data) {
        return {
          data: null,
          provider: null,
          error: anilist.error,
          status: anilist.status,
        };
      }

      const titles = [anilist.data.title.english, anilist.data.title.romaji, anilist.data.title.native]
        .filter((title): title is string => Boolean(title))
        .filter((title, index, arr) => arr.indexOf(title) === index);

      const anizoneProvider = new Anizone();
      let searchResults: Awaited<ReturnType<typeof anizoneProvider.search>> | null = null;

      for (const query of titles) {
        const result = await anizoneProvider.search(query);

        if (result.data.length > 0) {
          searchResults = result;
          break;
        }
      }

      if (!searchResults) {
        return {
          error: 'No Anizone search results found.',
          data: null,
          provider: null,
          status: 404,
        };
      }

      const match = findBestMatch(
        anilist.data.title,
        searchResults.data.map(item => ({
          id: item.id,
          name: item.name,
          romaji: item.romaji,
        })),
      );

      if (!match) {
        return {
          error: 'No matching Anizone entry found.',
          data: null,
          provider: null,
          status: 404,
        };
      }

      return {
        data: anilist.data,
        provider: {
          id: match.id,
          name: match.name,
          romaji: match.romaji,
          provider: 'anizone',
          score: null,
        },
      };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unknown error occurred',
        data: null,
        provider: null,
        status: 500,
      };
    }
  }

  /**
   * Maps an Anilist anime ID to the corresponding AnimeHeaven provider ID.
   *
   * @param anilistId - Anilist media ID (required)
   * @returns Provider mapping result including Anilist metadata and provider-specific ID (if found)
   */
  async fetchAnimeHeavenProviderId(anilistId: number): Promise<IMetaProviderIdResponse<IMetaAnime | null>> {
    if (!anilistId) {
      return {
        error: 'Invalid or missing required parameter: anilistId!',
        data: null,
        provider: null,
        status: 400,
      };
    }

    try {
      const anilist = await this.fetchInfo(anilistId, 'ANIME');
      if (!anilist.data) {
        return {
          error: anilist.error,
          data: null,
          provider: null,
          status: anilist.status,
        };
      }
      const rootShow = await this.fetchParentSeries(anilistId);
      const titleObject = rootShow.data[0].title;
      const searchQueries = [anilist.data.title.romaji, titleObject.romaji, titleObject.english, anilist.data.title.english]
        .filter((title): title is string => Boolean(title))
        .filter((title, index, array) => array.indexOf(title) === index);

      const animeheavenProvider = new AnimeHeaven();
      let animeheavenResults: Awaited<ReturnType<typeof animeheavenProvider.search>> | null = null;

      for (const query of searchQueries) {
        const result = await animeheavenProvider.search(query);

        if (result.data.length > 0) {
          animeheavenResults = result;
          break;
        }
      }

      if (!animeheavenResults) {
        return {
          error: 'No matching AnimeHeaven entry found.',
          data: null,
          provider: null,
          status: 404,
        };
      }

      const match = findBestMatch(
        anilist.data.title,
        animeheavenResults.data.map(item => ({
          id: item.id,
          name: item.name,
          romaji: null,
        })),
      );

      if (!match) {
        return {
          error: 'No matching AnimeHeaven entry found.',
          data: null,
          provider: null,
          status: 404,
        };
      }

      return {
        data: anilist.data,
        provider: {
          id: match.id,
          name: match.name,
          romaji: match.romaji,
          provider: 'animeheaven',
          score: null,
        },
      };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unknown error occurred',
        data: null,
        provider: null,
        status: 500,
      };
    }
  }

  /**
   * Maps an Anilist anime ID to the corresponding Anikoto provider ID.
   *
   * @param anilistId - Anilist media ID (required)
   * @returns Provider mapping result including Anilist metadata and provider-specific ID (if found)
   */

  async fetchAnikotoProviderId(anilistId: number): Promise<IMetaProviderIdResponse<IMetaAnime | null>> {
    if (!anilistId) {
      return {
        error: 'Invalid or missing required parameter: anilistId!',
        data: null,
        provider: null,
        status: 400,
      };
    }

    try {
      const anilist = await this.fetchInfo(anilistId, 'ANIME');

      if (anilist.error || !anilist.data) {
        return {
          data: null,
          provider: null,
          error: anilist.error,
          status: anilist.status,
        };
      }

      const query = anilist.data.title.english || anilist.data.title.romaji;

      const anikotoSearchResults = await new Anikoto().search(query as string);

      const match = findBestMatch(
        anilist.data.title,
        anikotoSearchResults.data.map(item => ({
          id: item.id,
          name: item.name,
          romaji: item.romaji,
        })),
      );

      if (!match) {
        return {
          error: 'No matching entry found.',
          data: null,
          provider: null,
          status: 404,
        };
      }

      return {
        data: anilist.data,
        provider: {
          id: match.id,
          name: match.name,
          romaji: match.romaji,
          provider: 'anikoto',
          score: null,
        },
      };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unknown error occurred',
        data: null,
        provider: null,
        status: 500,
      };
    }
  }
  /**
   * Maps an Anilist anime ID to the corresponding Aniwaves provider ID.
   *
   * @param anilistId - Anilist media ID (required)
   * @returns Provider mapping result including Anilist metadata and provider-specific ID (if found)
   */

  async fetchAniWavesProviderId(anilistId: number): Promise<IMetaProviderIdResponse<IMetaAnime | null>> {
    if (!anilistId) {
      return {
        error: 'Invalid or missing required parameter: anilistId!',
        data: null,
        provider: null,
        status: 400,
      };
    }

    try {
      const anilist = await this.fetchInfo(anilistId, 'ANIME');

      if (anilist.error || !anilist.data) {
        return {
          data: null,
          provider: null,
          error: anilist.error,
          status: anilist.status,
        };
      }

      const query = anilist.data.title.english || anilist.data.title.romaji;

      const aniwavesSearchResults = await new AniWaves().searchSuggestions(query as string);
      console.log(aniwavesSearchResults);

      const match = findBestMatch(
        anilist.data.title,
        aniwavesSearchResults.data.map(item => ({
          id: item.id,
          name: item.name,
          romaji: item.romaji,
        })),
      );

      if (!match) {
        return {
          error: 'No matching entry found.',
          data: null,
          provider: null,
          status: 404,
        };
      }

      return {
        data: anilist.data,
        provider: {
          id: match.id,
          name: match.name,
          romaji: match.romaji,
          provider: 'aniwaves',
          score: null,
        },
      };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unknown error occurred',
        data: null,
        provider: null,
        status: 500,
      };
    }
  }

  /**
   * Maps an Anilist anime ID to the corresponding Anipm provider ID.
   *
   * @param anilistId - Anilist media ID (required)
   * @returns Provider mapping result including Anilist metadata and provider-specific ID (if found)
   */

  async fetchAnipmProviderId(anilistId: number): Promise<IMetaProviderIdResponse<IMetaAnime | null>> {
    if (!anilistId) {
      return {
        error: 'Invalid or missing required parameter: anilistId!',
        data: null,
        provider: null,
        status: 400,
      };
    }

    try {
      const anilist = await this.fetchInfo(anilistId, 'ANIME');

      if (anilist.error || !anilist.data) {
        return {
          data: null,
          provider: null,
          error: anilist.error,
          status: anilist.status,
        };
      }

      const query = anilist.data.title.english || anilist.data.title.romaji;

      const aniwavesSearchResults = await new Anipm().search(query as string);

      const match = findBestMatch(
        anilist.data.title,
        aniwavesSearchResults.data.map(item => ({
          id: item.id,
          name: item.name,
          romaji: item.romaji,
        })),
      );

      if (!match) {
        return {
          error: 'No matching entry found.',
          data: null,
          provider: null,
          status: 404,
        };
      }

      return {
        data: anilist.data,
        provider: {
          id: match.id,
          name: match.name,
          romaji: match.romaji,
          provider: 'anipm',
          score: null,
        },
      };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unknown error occurred',
        data: null,
        provider: null,
        status: 500,
      };
    }
  }
  /**
   * Maps an Anilist anime ID to the corresponding KickAssAnime provider ID.
   *
   * @param anilistId - Anilist media ID (required)
   * @returns Provider mapping result including Anilist metadata and provider-specific ID (if found)
   */

  async fetchKickAssAnimeProviderId(anilistId: number): Promise<IMetaProviderIdResponse<IMetaAnime | null>> {
    if (!anilistId) {
      return {
        error: 'Invalid or missing required parameter: anilistId!',
        data: null,
        provider: null,
        status: 400,
      };
    }

    try {
      const anilist = await this.fetchInfo(anilistId, 'ANIME');

      if (anilist.error || !anilist.data) {
        return {
          data: null,
          provider: null,
          error: anilist.error,
          status: anilist.status,
        };
      }

      const query = anilist.data.title.english || anilist.data.title.romaji;

      const aniwavesSearchResults = await new KickAssAnime().search(query as string);

      const match = findBestMatch(
        anilist.data.title,
        aniwavesSearchResults.data.map(item => ({
          id: item.id,
          name: item.name,
          romaji: item.romaji,
        })),
      );

      if (!match) {
        return {
          error: 'No matching entry found.',
          data: null,
          provider: null,
          status: 404,
        };
      }

      return {
        data: anilist.data,
        provider: {
          id: match.id,
          name: match.name,
          romaji: match.romaji,
          provider: 'kickassanime',
          score: null,
        },
      };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unknown error occurred',
        data: null,
        provider: null,
        status: 500,
      };
    }
  }
  /**
   * Searches for anime or manga using a query string.
   *
   * @param search - Search term / keyword (required)
   * @param mediaType - Type of media to search for
   * @param mediaType - `'ANIME'` or `'MANGA'`
   * @param [page=1] - Page number (1-based)
   * @param [perPage=20] - Results per page
   * @returns Paginated search results with media entries
   */
  async search(
    search: string,
    mediaType: 'ANIME' | 'MANGA',
    page: number = 1,
    perPage: number = 20,
  ): Promise<IMetaAnimePaginated<IMetaAnime[] | []>> {
    if (!search) {
      return {
        hasNextPage: false,
        currentPage: 0,
        lastPage: 0,
        perPage: 0,
        data: [],
        error: 'Missing required parameter: query',
        status: 400,
      };
    }
    const cacheKey = `anilist-search-${search}-${mediaType}-${page}-${perPage}`;
    const cached = await redisGetCache<IMetaAnimePaginated<IMetaAnime[] | []>>(cacheKey);
    if (cached) return cached;

    try {
      const variables = { search, page, perPage, type: mediaType, isAdult: false };
      const payload = {
        query: searchQueryWithSort,
        variables,
      };
      const response = await this.client.fetch(
        this.baseUrl,

        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(payload),
        },
      );

      if (!response.ok) {
        return {
          hasNextPage: false,
          currentPage: 0,
          lastPage: 0,
          perPage: 0,
          data: [],
          error: response.statusText,
          status: response.status,
        };
      }
      const result = await response.json();
      const pagination = {
        hasNextPage: result.data.Page.pageInfo.hasNextPage,
        total: result.data.Page.pageInfo.total,
        lastPage: result.data.Page.pageInfo.lastPage,
        currentPage: result.data.Page.pageInfo.currentPage,
        perPage: result.data.Page.pageInfo.perPage,
      };

      const res: IMetaAnime[] = result.data.Page.media.map((item: any) => ({
        malId: item.idMal,
        id: item.id,
        image: item.coverImage.extraLarge ?? item.coverImage.large ?? item.coverImage.medium,
        color: item.coverImage.color,
        bannerImage: item.bannerImage ?? null,
        title: {
          romaji: item.title.romaji ?? item.title.userPreferred,
          english: item.title.english,
          native: item.title.native,
        },
        trailer: item.trailer?.site === 'youtube' ? `https://www.youtube.com/watch?v=${item.trailer.id}` : null,
        format: item.format,
        status: item.status,
        duration: item.duration,
        score: item.meanScore ?? item.averageScore,
        genres: item.genres,
        episodes: item.episodes,
        synopsis: item.description,
        season: item.season,
        releaseDate:
          item.startDate && item.startDate.year
            ? new Date(item.startDate.year, item.startDate.month - 1, item.startDate.day).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })
            : 'Unknown',

        endDate:
          item.endDate && item.endDate.year
            ? new Date(item.endDate.year, item.endDate.month - 1, item.endDate.day).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })
            : 'Unknown',

        studio: item.studios.nodes.length > 0 ? item.studios.nodes[0].name : null,
        producers: item.studios.nodes.map((item2: any) => item2.name),
      }));

      let items: IMetaAnime[] = res;

      if (mediaType === 'MANGA') {
        items = res.filter(item => item.format !== null && item.format === 'MANGA');
      }

      const finalResult: IMetaAnimePaginated<IMetaAnime[] | []> = {
        hasNextPage: pagination.hasNextPage,
        currentPage: pagination.currentPage,
        lastPage: pagination.lastPage,
        perPage: pagination.perPage,
        data: items,
      };
      if (Array.isArray(items) && items.length > 0) {
        await redisSetCache<IMetaAnimePaginated<IMetaAnime[] | []>>(cacheKey, finalResult, 168);
      }

      return finalResult;
    } catch (error) {
      return {
        hasNextPage: false,
        currentPage: 0,
        lastPage: 0,
        perPage: 0,
        data: [],
        status: 500,
        error: error instanceof Error ? error.message : 'Internal Server Error ',
      };
    }
  }

  /**
   * Fetches detailed metadata for a single anime or manga entry by its Anilist ID.
   *
   * @param id - Anilist media ID (required)
   * @param mediaType - Type of media
   * @param mediaType - `'ANIME'` or `'MANGA'`
   * @returns Detailed media information or error
   */
  async fetchInfo(id: number, mediaType: 'ANIME' | 'MANGA'): Promise<IResponse<IMetaAnime | null>> {
    if (!id) {
      return {
        error: 'Missing required parameter : Anilistid!',
        data: null,
        status: 500,
      };
    }

    const variables = { id, type: mediaType };
    const payload = {
      query: fetchByIdQuery,
      variables,
    };
    const cacheKey = `anilist-mediainfo-${id}-${mediaType}`;
    const cached = await redisGetCache<IResponse<IMetaAnime | null>>(cacheKey);
    if (cached) return cached;

    try {
      const response = await this.client.fetch(
        this.baseUrl,

        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(payload),
        },
      );

      if (!response.ok) {
        return {
          error: response.statusText,
          data: null,
          status: response.status,
        };
      }
      const result = await response.json();
      const res = {
        malId: result.data.Media.idMal,
        id: result.data.Media.id,
        isAdult: result.data.Media.isAdult,
        image:
          result.data.Media.coverImage.extraLarge ??
          result.data.Media.coverImage.large ??
          result.data.Media.coverImage.medium,
        color: result.data.Media.coverImage.color,
        bannerImage: result.data.Media.bannerImage ?? null,

        title: {
          romaji: result.data.Media.title.romaji ?? result.data.Media.title.userPreferred,
          english: result.data.Media.title.english,
          native: result.data.Media.title.native,
        },
        trailer:
          result.data.Media.trailer?.site === 'youtube'
            ? `https://www.youtube.com/watch?v=${result.data.Media.trailer.id}`
            : null,
        format: result.data.Media.format,
        country: result.data.Media.countryOfOrigin || null,
        synonyms: result.data.Media.synonyms || null,
        year: result.data.Media.seasonYear || null,
        status: result.data.Media.status || null,
        duration: result.data.Media.duration,
        score: result.data.Media.meanScore || result.data.Media.averageScore,
        genres: result.data.Media.genres,
        episodes: result.data.Media.episodes,
        synopsis: result.data.Media.description,
        season: result.data.Media.season,
        releaseDate:
          result.data.Media.startDate && result.data.Media.startDate.year
            ? new Date(
                result.data.Media.startDate.year,
                result.data.Media.startDate.month - 1,
                result.data.Media.startDate.day,
              ).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })
            : 'Unknown',

        endDate:
          result.data.Media.endDate && result.data.Media.endDate.year
            ? new Date(
                result.data.Media.endDate.year,
                result.data.Media.endDate.month - 1,
                result.data.Media.endDate.day,
              ).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })
            : 'Unknown',

        studio: result.data.Media.studios.nodes.length > 0 ? result.data.Media.studios.nodes[0].name : null,
        producers: result.data.Media.studios.nodes.map((item2: any) => item2.name),
      };

      const finalResult = {
        data: res,
      };

      const isFinished = res.status?.toUpperCase() === 'FINISHED';
      const duration = isFinished ? 730 : 1;
      if (res) {
        await redisSetCache<IResponse<IMetaAnime | null>>(cacheKey, finalResult, duration);
      }

      return finalResult;
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unknown Err',
        data: null,
        status: 500,
      };
    }
  }

  /**
   * Fetches a list of the most anticipated upcoming anime.
   *
   * @param page - The page number for pagination (optional, defaults to 1)
   * @param perPage - The number of results per page (optional, defaults to 20)
   * @param sort - The sorting order for results (optional, defaults to POPULARITY_DESC)
   * @param status - The state of the anime('NOT_YET_RELEASED' | 'RELEASING' ) defaults to 'NOT_YET_RELEASED',
   * @param format - The anime format
   * @returns Promise that resolves to paginated list of upcoming anime
   */
  async fetchTopUpcoming(
    page: number = 1,
    perPage: number = 20,
    sort: 'TRENDING_DESC' | 'SCORE_DESC' | 'POPULARITY_DESC' = 'POPULARITY_DESC',
    status: 'NOT_YET_RELEASED' | 'RELEASING' = 'NOT_YET_RELEASED',
    format: IMetaFormat = 'TV',
  ): Promise<IMetaAnimePaginated<IMetaAnime[] | []>> {
    const cacheKey = `anilist-top-${page}-${perPage}-${sort}-${status}-${format}`;
    const cached = await redisGetCache<IMetaAnimePaginated<IMetaAnime[] | []>>(cacheKey);
    if (cached) return cached;
    try {
      const variables = { page, perPage, type: 'ANIME', format, status, isAdult: false, sort };

      const payload = {
        query: topQuery,
        variables,
      };
      const response = await this.client.fetch(
        this.baseUrl,

        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(payload),
        },
      );

      if (!response.ok) {
        return {
          hasNextPage: false,
          currentPage: 0,
          lastPage: 0,
          perPage: 0,
          data: [],
          error: response.statusText,
          status: response.status,
        };
      }
      const result = await response.json();

      const pagination = {
        hasNextPage: result.data.Page.pageInfo.hasNextPage,
        total: result.data.Page.pageInfo.total,
        lastPage: result.data.Page.pageInfo.lastPage,
        currentPage: result.data.Page.pageInfo.currentPage,
        perPage: result.data.Page.pageInfo.perPage,
      };

      const res: IMetaAnime[] = result.data.Page.media.map((item: any) => ({
        malId: item.idMal,
        id: item.id,
        image: item.coverImage.extraLarge ?? item.coverImage.large ?? item.coverImage.medium,
        bannerImage: item.bannerImage ?? null,
        title: {
          romaji: item.title.romaji ?? item.title.userPreferred,
          english: item.title.english,
          native: item.title.native,
        },
        trailer: item.trailer?.site === 'youtube' ? `https://www.youtube.com/watch?v=${item.trailer.id}` : null,
        format: item.format,
        status: item.status,
        genres: item.genres,
        synopsis: item.description,
        releaseDate:
          item.startDate && item.startDate.year
            ? new Date(item.startDate.year, item.startDate.month - 1, item.startDate.day).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })
            : 'Unknown',

        studio: item.studios.nodes.length > 0 ? item.studios.nodes[0].name : null,
        producers: item.studios.nodes.map((item2: any) => item2.name),
      }));

      const finalResult = {
        hasNextPage: pagination.hasNextPage,
        currentPage: pagination.currentPage,
        lastPage: pagination.lastPage,
        perPage: pagination.perPage,
        data: res,
      };
      if (Array.isArray(res) && res.length > 0) {
        await redisSetCache<IMetaAnimePaginated<IMetaAnime[] | []>>(cacheKey, finalResult, 168);
      }
      return finalResult;
    } catch (error) {
      return {
        hasNextPage: false,
        currentPage: 0,
        lastPage: 0,
        perPage: 0,
        data: [],
        error: error instanceof Error ? error.message : 'Unknown Err',
        status: 500,
      };
    }
  }

  /**
   * Fetches a list of the top airing anime.
   *
   * @param page - The page number for pagination (optional, defaults to 1)
   * @param perPage - The number of results per page (optional, defaults to 20)
   * @param sort - The sorting order for results (optional, defaults to SCORE_DESC)
   * @param status - Anime state defaults to RELEASING.
   * @returns Promise that resolves to paginated list of airing anime
   */
  async fetchTopAiring(
    page: number = 1,
    perPage: number = 20,
    sort: 'SCORE_DESC' = 'SCORE_DESC',
    status: 'RELEASING' = 'RELEASING',
  ): Promise<IMetaAnimePaginated<IMetaAnime[] | []>> {
    return this.fetchTopUpcoming(page, perPage, sort, status);
  }

  /**
   * Fetches a list of the most popular media
   *
   * @param {('ANIME' | 'MANGA')} mediaType - The type of media to fetch
   * @param {string} [format] - The format to filter by
   *           - When `mediaType` is `'ANIME'`: `'TV' | 'MOVIE' | 'SPECIAL' | 'OVA' | 'ONA' | 'MUSIC'`
   *           - When `mediaType` is `'MANGA'`: `'MANGA'`
   * @param {number} [page=1] - Page number for pagination.
   * @param {number} [perPage=20] - Number of items per page
   * @param sort - The criteria used to order the results.
   * @returns {Promise<Object>} Promise that resolves to a paginated response containing popular media
   *
   */
  async fetchMostPopular(
    mediaType: 'ANIME' | 'MANGA',
    format: IMetaFormat,
    page: number = 1,
    perPage: number = 20,
    sort: 'SCORE_DESC' | 'POPULARITY_DESC' = 'POPULARITY_DESC',
  ): Promise<IMetaAnimePaginated<IMetaAnime[] | []>> {
    const cacheKey = `anilist-popular-${mediaType}-${format}-${page}-${perPage}-${sort}`;
    const cached = await redisGetCache<IMetaAnimePaginated<IMetaAnime[] | []>>(cacheKey);
    if (cached) return cached;

    try {
      const variables = { page, perPage, type: mediaType, format, isAdult: false, sort };

      const payload = {
        query: popularAnimeQuery,
        variables,
      };
      const response = await this.client.fetch(
        this.baseUrl,

        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(payload),
        },
      );

      if (!response.ok) {
        return {
          hasNextPage: false,
          currentPage: 0,
          lastPage: 0,
          perPage: 0,
          data: [],
          error: response.statusText,
          status: response.status,
        };
      }
      const result = await response.json();
      const pagination = {
        hasNextPage: result.data.Page.pageInfo.hasNextPage,
        total: result.data.Page.pageInfo.total,
        lastPage: result.data.Page.pageInfo.lastPage,
        currentPage: result.data.Page.pageInfo.currentPage,
        perPage: result.data.Page.pageInfo.perPage,
      };

      const res: IMetaAnime[] = result.data.Page.media.map((item: any) => ({
        malId: item.idMal,
        id: item.id,
        image: item.coverImage.extraLarge ?? item.coverImage.large ?? item.coverImage.medium,
        bannerImage: item.bannerImage ?? null,
        title: {
          romaji: item.title.romaji ?? item.title.userPreferred,
          english: item.title.english,
          native: item.title.native,
        },
        trailer: item.trailer?.site === 'youtube' ? `https://www.youtube.com/watch?v=${item.trailer.id}` : null,
        format: item.format,
        status: item.status,
        duration: item.duration,
        score: item.meanScore ?? item.averageScore,
        genres: item.genres,
        episodes: item.episodes,
        synopsis: item.description,
        season: item.season,
        releaseDate:
          item.startDate && item.startDate.year
            ? new Date(item.startDate.year, item.startDate.month - 1, item.startDate.day).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })
            : 'Unknown',

        endDate:
          item.endDate && item.endDate.year
            ? new Date(item.endDate.year, item.endDate.month - 1, item.endDate.day).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })
            : 'Unknown',

        studio: item.studios.nodes.length > 0 ? item.studios.nodes[0].name : null,
        producers: item.studios.nodes.map((item2: any) => item2.name),
      }));

      const finalResult = {
        hasNextPage: pagination.hasNextPage,
        currentPage: pagination.currentPage,
        lastPage: pagination.lastPage,
        perPage: pagination.perPage,
        data: res,
      };

      if (Array.isArray(res) && res.length > 0) {
        await redisSetCache<IMetaAnimePaginated<IMetaAnime[] | []>>(cacheKey, finalResult, 168);
      }
      return finalResult;
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unknown err',
        hasNextPage: false,
        currentPage: 0,
        lastPage: 0,
        perPage: 0,
        data: [],
        status: 500,
      };
    }
  }

  /**
   * Fetches a list of top-rated media
   *
   * @param {('ANIME' | 'MANGA')} mediaType - The type of media to fetch
   * @param {string} [format] - The format to filter by
   *           - When `mediaType` is `'ANIME'`: `'TV' | 'MOVIE' | 'SPECIAL' | 'OVA' | 'ONA' | 'MUSIC'`
   *           - When `mediaType` is `'MANGA'`: `'MANGA'`
   * @param {number} [page=1] - Page number for pagination.
   * @param {number} [perPage=20] - Number of items per page
   * @param sort - The criteria used to order the results.
   * @returns {Promise<Object>} Promise that resolves to a paginated response containing popular media
   *
   */
  async fetchTopRated(
    mediaType: 'ANIME' | 'MANGA',
    format: IMetaFormat,
    page: number = 1,
    perPage: number = 20,
    sort: 'SCORE_DESC' | 'POPULARITY_DESC' = 'SCORE_DESC',
  ): Promise<IMetaAnimePaginated<IMetaAnime[] | []>> {
    return this.fetchMostPopular(mediaType, format, page, perPage, sort);
  }

  /**
   * Fetches a paginated list of anime released in a specific season and year.
   *
   * @param season - Anime season to query
   * @param season - `'WINTER' | 'SPRING' | 'SUMMER' | 'FALL'`
   * @param seasonYear - The year of the season (e.g. 2023, 2024, 2025)
   * @param [page=1] - Page number (1-based pagination)
   * @param [perPage=20] - Number of results per page
   * @param [format='TV'] - Format filter for the anime
   * @param format - `'TV' | 'MOVIE' | 'OVA' | 'ONA' | 'SPECIAL' | 'MUSIC'`
   * @returns Promise resolving to a paginated list of seasonal anime entries
   */
  async fetchSeasonalAnime(
    season: Seasons,
    seasonYear: number,
    page: number = 1,
    perPage: number = 20,
    format: IMetaFormat = 'TV',
  ): Promise<IMetaAnimePaginated<IMetaAnime[] | []>> {
    if (!season || !seasonYear) {
      return {
        hasNextPage: false,
        currentPage: 0,
        lastPage: 0,
        perPage: 0,
        data: [],
        error: 'Missing a required parameter : season or  seasonYear',
        status: 400,
      };
    }

    const cacheKey = `anilist-seasons-${season}-${seasonYear}-${page}-${perPage}-${format}`;
    const cached = await redisGetCache<IMetaAnimePaginated<IMetaAnime[] | []>>(cacheKey);
    if (cached) return cached;

    try {
      const variables = {
        page,
        perPage,
        type: 'ANIME',
        format,
        isAdult: false,
        season,
        seasonYear,
        sort: 'POPULARITY_DESC',
      };
      const payload = {
        query: seasonQuery,
        variables,
      };
      const response = await this.client.fetch(
        this.baseUrl,

        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },

          body: JSON.stringify(payload),
        },
      );

      if (!response.ok) {
        return {
          hasNextPage: false,
          currentPage: 0,
          lastPage: 0,
          perPage: 0,
          data: [],
          error: response.statusText,
          status: response.status,
        };
      }
      const result = await response.json();
      const pagination = {
        hasNextPage: result.data.Page.pageInfo.hasNextPage,
        total: result.data.Page.pageInfo.total,
        lastPage: result.data.Page.pageInfo.lastPage,
        currentPage: result.data.Page.pageInfo.currentPage,
        perPage: result.data.Page.pageInfo.perPage,
      };

      const res: IMetaAnime[] = result.data.Page.media.map((item: any) => ({
        malId: item.idMal,
        id: item.id,
        image: item.coverImage.extraLarge ?? item.coverImage.large ?? item.coverImage.medium,
        bannerImage: item.bannerImage ?? null,
        title: {
          romaji: item.title.romaji ?? item.title.userPreferred,
          english: item.title.english,
          native: item.title.native,
        },
        trailer: item.trailer?.site === 'youtube' ? `https://www.youtube.com/watch?v=${item.trailer.id}` : null,
        format: item.format,
        status: item.status,
        duration: item.duration,
        score: item.meanScore ?? item.averageScore,
        genres: item.genres,
        episodes: item.episodes,
        synopsis: item.description,
        season: item.season,
        releaseDate:
          item.startDate && item.startDate.year
            ? new Date(item.startDate.year, item.startDate.month - 1, item.startDate.day).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })
            : 'Unknown',

        endDate:
          item.endDate && item.endDate.year
            ? new Date(item.endDate.year, item.endDate.month - 1, item.endDate.day).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })
            : 'Unknown',

        studio: item.studios.nodes.length > 0 ? item.studios.nodes[0].name : null,
        producers: item.studios.nodes.map((item2: any) => item2.name),
      }));

      const finalResult = {
        hasNextPage: pagination.hasNextPage,
        currentPage: pagination.currentPage,
        lastPage: pagination.lastPage,
        perPage: pagination.perPage,
        data: res,
      };

      if (Array.isArray(res) && res.length > 0) {
        await redisSetCache<IMetaAnimePaginated<IMetaAnime[] | []>>(cacheKey, finalResult, 336);
      }

      return finalResult;
    } catch (error) {
      return {
        hasNextPage: false,
        currentPage: 0,
        lastPage: 0,
        perPage: 0,
        data: [],
        error: error instanceof Error ? error.message : 'Unknown err',
        status: 500,
      };
    }
  }

  /**
   * Fetches a paginated list of currently trending media (anime or manga),
   * typically ordered by recent popularity, trending score, or user activity.
   *
   * @param mediaType - Type of media to fetch
   * @param mediaType - `'ANIME'` or `'MANGA'`
   * @param format - Format filter to apply
   * @param format - For ANIME: `'TV' | 'MOVIE' | 'OVA' | 'ONA' | 'SPECIAL' | 'MUSIC'`
   * @param format - For MANGA: `'MANGA' | 'NOVEL' | 'ONE_SHOT' | 'LIGHT_NOVEL'`
   * @param [page=1] - Page number for pagination (1-based)
   * @param [perPage=20] - Number of items per page
   * @returns Promise resolving to paginated list of trending media entries
   *
   */
  async fetchTrending(
    mediaType: 'ANIME' | 'MANGA',
    format: IMetaFormat,
    page: number = 1,
    perPage: number = 20,
  ): Promise<IMetaAnimePaginated<IMetaAnime[] | []>> {
    const variables = {
      page,
      perPage,
      type: mediaType,
      format,
    };

    const cacheKey = `anilist-trending-${mediaType}-${format}-${page}-${perPage}`;
    const cached = await redisGetCache<IMetaAnimePaginated<IMetaAnime[] | []>>(cacheKey);
    if (cached) return cached;

    try {
      const payload = {
        query: mediaTrendQuery,
        variables,
      };
      const response = await this.client.fetch(this.baseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        return {
          hasNextPage: false,
          currentPage: 0,
          lastPage: 0,
          perPage: 0,
          data: [],
          error: response.statusText,
          status: response.status,
        };
      }
      const result = await response.json();
      const pagination = {
        hasNextPage: result.data.Page.pageInfo.hasNextPage,
        total: result.data.Page.pageInfo.total,
        lastPage: result.data.Page.pageInfo.lastPage,
        currentPage: result.data.Page.pageInfo.currentPage,
        perPage: result.data.Page.pageInfo.perPage,
      };

      const res: IMetaAnime[] = result.data.Page.media.map((item: any) => ({
        malId: item.idMal,
        id: item.id,
        bannerImage: item.bannerImage ?? null,
        image: item.coverImage.extraLarge ?? item.coverImage.large ?? item.coverImage.medium,
        title: {
          romaji: item.title.romaji ?? item.title.userPreferred,
          english: item.title.english,
          native: item.title.native,
        },
        format: item.format,
        status: item.status,
        popularity: item.popularity,
        score: item.meanScore ?? item.averageScore,
        genres: item.genres,
        episodes: item.episodes,
        synopsis: item.description,
        season: item.season,
        releaseDate:
          item.startDate && item.startDate.year
            ? new Date(item.startDate.year, item.startDate.month - 1, item.startDate.day).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })
            : 'Unknown',

        endDate:
          item.endDate && item.endDate.year
            ? new Date(item.endDate.year, item.endDate.month - 1, item.endDate.day).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })
            : 'Unknown',

        studio: item.studios.nodes.length > 0 ? item.studios.nodes[0].name : null,
        producers: item.studios?.nodes.map((item2: any) => item2.name),
      }));

      const finalResult = {
        hasNextPage: pagination.hasNextPage,
        currentPage: pagination.currentPage,
        lastPage: pagination.lastPage,
        perPage: pagination.perPage,
        data: res,
      };

      if (Array.isArray(res) && res.length > 0) {
        await redisSetCache<IMetaAnimePaginated<IMetaAnime[] | []>>(cacheKey, finalResult, 24);
      }
      return finalResult;
    } catch (error) {
      return {
        hasNextPage: false,
        currentPage: 0,
        lastPage: 0,
        perPage: 0,
        data: [],
        error: error instanceof Error ? error.message : 'Unknown err',
        status: 500,
      };
    }
  }
  /**
   * Fetches anime titles related to a specific anime ID, such as sequels,
   * prequels, or spin-offs.
   *
   * @param mediaId - The unique Anilist anime ID (required)
   * @returns Promise that resolves to franchise anime information
   */
  async fetchParentSeries(mediaId: number): Promise<IResponse<IRelatedAnimeData[] | []>> {
    const TIMELINE_RELATIONS = new Set(['PREQUEL', 'SEQUEL', 'PARENT']);

    let currentId = mediaId;
    const visitedIds = new Set<number>();

    let rootMedia: any = null;
    let rootEdges: any[] = [];

    const cacheKey = `anilist-franchise-${mediaId}`;
    const cached = await redisGetCache<IResponse<IRelatedAnimeData[] | []>>(cacheKey);
    if (cached) return cached;

    try {
      // Walk backwards through PREQUEL relations to find the oldest/root entry.
      while (currentId && !visitedIds.has(currentId)) {
        visitedIds.add(currentId);

        const payload = {
          query: relatedQuery,
          variables: {
            mediaId: currentId,
            type: 'ANIME',
          },
        };

        const response = await this.client.fetch(this.baseUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          return {
            error: response.statusText || 'Server returned an empty response',
            data: [],
            status: response.status,
          };
        }

        const result = await response.json();

        if (result.errors) {
          return {
            error: result.errors[0]?.message || 'AniList GraphQL Error',
            data: [],
            status: 400,
          };
        }

        const media = result.data?.Media;

        if (!media) {
          return {
            error: 'Could not resolve anime',
            data: [],
            status: 404,
          };
        }

        rootMedia = media;

        rootEdges = (media.relations?.edges ?? []).filter(
          (edge: any) => edge.node?.type === 'ANIME' && TIMELINE_RELATIONS.has(edge.relationType),
        );

        const prequelRelation = rootEdges.find((edge: any) => edge.relationType === 'PREQUEL');

        if (!prequelRelation?.node?.id) {
          break;
        }

        currentId = prequelRelation.node.id;
      }

      if (!rootMedia) {
        return {
          error: 'Could not resolve a root series',
          data: [],
          status: 404,
        };
      }

      const mapNode = (node: any, relationType: string): IRelatedAnimeData => ({
        id: node.id?.toString() ?? null,
        malId: node.idMal ?? null,
        relationType,

        title: {
          romaji: node.title?.romaji ?? node.title?.userPreferred ?? null,
          english: node.title?.english ?? null,
          native: node.title?.native ?? null,
        },

        type: node.type ?? null,
        format: node.format ?? null,

        country: node.countryOfOrigin ?? null,

        synonyms: node.synonyms ?? [],

        year: node.seasonYear ?? null,

        score: node.averageScore ?? node.meanScore ?? null,

        image: node.coverImage?.extraLarge ?? node.coverImage?.large ?? node.coverImage?.medium ?? null,

        bannerImage: node.bannerImage ?? null,

        color: node.coverImage?.color ?? null,
      });

      // Build the timeline. Do NOT assign ROOT yet.
      const res: IRelatedAnimeData[] = [
        mapNode(rootMedia, ''),
        ...rootEdges.map((edge: any) => mapNode(edge.node, edge.relationType)),
      ];

      // Sort chronologically.
      res.sort((a, b) => {
        if (!a.year && !b.year) return 0;
        if (!a.year) return 1;
        if (!b.year) return -1;

        return a.year - b.year;
      });

      // After sorting, the earliest TV entry becomes ROOT.
      const tvIndex = res.findIndex(item => item.format === 'TV');

      if (tvIndex !== -1) {
        res[tvIndex] = {
          ...res[tvIndex],
          relationType: 'ROOT',
        };
      }

      const finalResult = {
        data: res,
      };

      if (Array.isArray(res) && res.length > 0) {
        await redisSetCache<IResponse<IRelatedAnimeData[] | []>>(cacheKey, finalResult, 0);
      }
      return finalResult;
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unknown Error',
        data: [],
        status: 500,
      };
    }
  }

  /**
   * Fetches anime titles related to a specific anime ID, such as sequels,
   * prequels, or spin-offs. Does a single fetch against `mediaId`
   *
   * @param mediaId - The unique Anilist anime ID (required)
   * @returns Promise that resolves to related anime information
   */
  async fetchRelatedAnime(mediaId: number): Promise<IResponse<IRelatedAnimeData[] | []>> {
    if (!mediaId) {
      return {
        data: [],
        error: 'Missing a required parameter: mediaId',
        status: 400,
      };
    }

    const variables = {
      mediaId,
      type: 'ANIME',
    };

    const cacheKey = `anilist-releated-media-${mediaId}`;
    const cached = await redisGetCache<IResponse<IRelatedAnimeData[] | []>>(cacheKey);
    if (cached) return cached;

    try {
      const payload = {
        query: relatedQuery,
        variables,
      };

      const response = await this.client.fetch(this.baseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        return {
          error: response.statusText || 'Server returned an empty response',
          data: [],
          status: response.status,
        };
      }

      const result = await response.json();

      if (result.errors) {
        return {
          error: result.errors[0]?.message || 'AniList GraphQL Error',
          data: [],
          status: 400,
        };
      }

      const res: IRelatedAnimeData[] = result.data.Media.relations.edges
        .filter((item: any) => item.node.type === 'ANIME')
        .map((item: any) => ({
          id: item.node.id,
          malId: item.node.idMal,
          relationType: item.relationType,
          title: {
            romaji: item.node.title.romaji ?? item.node.title.userPreferred,
            english: item.node.title.english,
            native: item.node.title.native,
          },
          type: item.node.type,
          format: item.node.format,
          country: item.node.countryOfOrigin || null,
          synonyms: item.node.synonyms || null,
          year: item.node.seasonYear || null,
          score: item.node.averageScore ?? item.node.meanScore,
          image: item.node.coverImage.extraLarge ?? item.node.coverImage.large ?? item.node.coverImage.medium,
          bannerImage: item.node.bannerImage ?? null,
          color: item.node.coverImage.color ?? null,
        }));

      const finalResult = {
        data: res,
      };

      if (Array.isArray(res) && res.length > 0) {
        await redisSetCache<IResponse<IRelatedAnimeData[] | []>>(cacheKey, finalResult, 720);
      }
      return finalResult;
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unknown Error',
        data: [],
        status: 500,
      };
    }
  }

  /**
   * Fetches characters associated with a specific anime.
   *
   * @param mediaId - The unique Anilist anime ID (required)
   * @returns Promise that resolves to anime characters and their voice actors
   */
  async fetchCharacters(mediaId: number): Promise<IResponse<IAnilistCharacters | null>> {
    if (!mediaId) {
      return {
        error: 'Missing required parameter: mediaId!',
        data: null,
        status: 400,
      };
    }
    const cacheKey = `anilist-characters-${mediaId}`;
    const cached = await redisGetCache<IResponse<IAnilistCharacters | null>>(cacheKey);
    if (cached) return cached;
    try {
      const variables = {
        mediaId,
        sort: 'RELEVANCE',
        voiceActorsSort2: 'RELEVANCE',
      };
      const payload = {
        query: characterQuery,
        variables,
      };
      const response = await this.client.fetch(
        this.baseUrl,

        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(payload),
        },
      );

      if (!response.ok) {
        return {
          error: response.statusText || 'Server returned an empty response',
          data: null,
          status: response.status,
        };
      }
      const result = await response.json();
      const res: IAnilistCharacters = {
        malId: result.data.Media.idMal,
        id: result.data.Media.id,
        title: {
          romaji: result.data.Media.title.romaji ?? result.data.Media.title.userPreferred,
          english: result.data.Media.title.english,
          native: result.data.Media.title.native,
        },
        characters: result.data?.Media.characters.edges.map((item: any) => ({
          role: item.role,
          id: item.node.id,
          name: item.node.name.full,
          image: item.node.image.large ?? item.node.image.medium,
          voiceActors: item.voiceActors.map((item2: any) => ({
            name: item2.name.full,
            language: item2.languageV2,
            image: item2.image.large ?? item2.image.medium,
          })),
        })),
      };

      const finalResult = {
        data: res,
      };
      if (Array.isArray(res) && res.length > 0) {
        await redisSetCache<IResponse<IAnilistCharacters | null>>(cacheKey, finalResult, 720);
      }

      return finalResult;
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unknown err',
        data: null,
        status: 500,
      };
    }
  }

  /**
   * Fetches the airing schedule for a specific anime by its Anilist ID.
   *
   * @param {number} mediaId - The unique Anilist anime ID (required).
   * @returns  A promise that resolves to an object containing the airing schedule data or an error.
   * **/
  async fetchMediaSchedule(mediaId: number): Promise<IResponse<MediaSchedule | null>> {
    if (!mediaId) {
      return { error: 'Missing required params: anilistId', data: null, status: 400 };
    }

    const cacheKey = `anilist-schedule-${mediaId}`;
    const cached = await redisGetCache<IResponse<MediaSchedule | null>>(cacheKey);
    if (cached) return cached;
    try {
      const variables = {
        mediaId,
      };
      const payload = {
        query: mediaAiringSchedule,
        variables,
      };
      const response = await this.client.fetch(
        this.baseUrl,

        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },

          body: JSON.stringify(payload),
        },
      );

      if (!response.ok) {
        return {
          error: response.statusText || 'Server returned an empty response',
          data: null,
          status: response.status,
        };
      }
      const result = await response.json();
      const res = {
        malId: result.data.AiringSchedule.media.idMal,
        id: result.data.AiringSchedule.media.id,

        image:
          result.data.AiringSchedule.media.coverImage.extraLarge ??
          result.data.AiringSchedule.media.coverImage.large ??
          result.data.AiringSchedule.media.coverImage.medium,

        color: result.data.AiringSchedule.media.coverImage.color,

        bannerImage: result.data.AiringSchedule.media.bannerImage ?? null,

        title: {
          romaji: result.data.AiringSchedule.media.title.romaji ?? result.data.AiringSchedule.media.title.userPreferred,
          english: result.data.AiringSchedule.media.title.english,
          native: result.data.AiringSchedule.media.title.native,
        },
        status: result.data.AiringSchedule.media.status,
        format: result.data.AiringSchedule.media.format,
        duration: result.data.AiringSchedule.media.duration,

        releaseDate: result.data.AiringSchedule.media.startDate?.year
          ? new Date(
              result.data.AiringSchedule.media.startDate.year,
              result.data.AiringSchedule.media.startDate.month - 1,
              result.data.AiringSchedule.media.startDate.day,
            ).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
          : 'Unknown',

        endDate: result.data.AiringSchedule.media.endDate?.year
          ? new Date(
              result.data.AiringSchedule.media.endDate.year,
              result.data.AiringSchedule.media.endDate.month - 1,
              result.data.AiringSchedule.media.endDate.day,
            ).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
          : 'Unknown',

        nextAiringEpisode: result.data.AiringSchedule.media.nextAiringEpisode
          ? {
              episode: result.data.AiringSchedule.media.nextAiringEpisode.episode,
              id: result.data.AiringSchedule.media.nextAiringEpisode.id,
              airingAt: result.data.AiringSchedule.media.nextAiringEpisode.airingAt,
              timeUntilAiring: result.data.AiringSchedule.media.nextAiringEpisode.timeUntilAiring,
            }
          : null,
      };

      const finalResult = { data: res };
      if (res) {
        await redisSetCache<IResponse<MediaSchedule | null>>(cacheKey, finalResult, 12);
      }

      return finalResult;
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unknown err',
        data: null,
        status: 500,
      };
    }
  }

  /**
   * Fetches a paginated list of all anime airing on a specific date.
   * @param {string} date - The date to check for airing episodes (Format: ISO 8601 standard (YYYY-MM-DD)).
   * @param {number} [page=1] - The page number to fetch for pagination.
   * @param {number} [perPage=20] - The number of results to return per page.
   * @returns  A promise resolving to a paginated  object containing an array of airing schedules and page metadata.
   */
  async fetchAiringSchedule(
    date: string,
    page: number = 1,
    perPage: number = 20,
  ): Promise<IMetaAnimePaginated<AiringSchedule[] | []>> {
    const cachekey = `anilist-airing-schedule-${date}-${page}-${perPage}`;
    const cached = await redisGetCache<IMetaAnimePaginated<AiringSchedule[] | []>>(cachekey);
    if (cached) return cached;

    try {
      const start = this.getAniListVariables(date).start;
      const end = this.getAniListVariables(date).end;
      const variables = {
        airingAtLesser: end,
        airingAtGreater: start,
        page,
        perPage,
      };
      const payload = {
        query: fetchAiringByDate,
        variables,
      };
      const response = await this.client.fetch(
        this.baseUrl,

        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },

          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) {
        return {
          hasNextPage: false,
          currentPage: 0,
          lastPage: 0,
          perPage: 0,
          error: response.statusText || 'Server returned an empty response',
          data: [],
          status: response.status,
        };
      }

      const result = await response.json();
      const res = result.data.Page.airingSchedules.map((item: any) => ({
        malId: item.media.idMal,
        id: item.media.id,
        bannerImage: item.media.bannerImage ?? null,
        image: item.media.coverImage.extraLarge ?? item.media.coverImage.large ?? item.media.coverImage.medium,
        color: item.media.coverImage.color,
        title: {
          romaji: item.media.title.romaji ?? item.media.title.userPreferred,
          english: item.media.title.english,
          native: item.media.title.native,
        },
        format: item.media.format,
        status: item.media.status,
        popularity: item.media.popularity,
        score: item.media.meanScore ?? item.media.averageScore,
        genres: item.media.genres,
        episodes: item.media.episodes,
        duration: item.media.duration,
        synopsis: item.media.description,
        season: item.media.season,
        releaseDate:
          item.media.startDate && item.media.startDate.year
            ? new Date(
                item.media.startDate.year,
                item.media.startDate.month - 1,
                item.media.startDate.day,
              ).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })
            : 'Unknown',
        endDate:
          item.media.endDate && item.media.endDate.year
            ? new Date(item.media.endDate.year, item.media.endDate.month - 1, item.media.endDate.day).toLocaleDateString(
                'en-US',
                {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                },
              )
            : 'Unknown',
        nextAiringEpisode: item.media.nextAiringEpisode
          ? {
              episode: item.media.nextAiringEpisode.episode,
              id: item.media.nextAiringEpisode.id,
              airingAt: item.media.nextAiringEpisode.airingAt,
              timeUntilAiring: item.media.nextAiringEpisode.timeUntilAiring,
            }
          : null,
      }));
      const finalResult = {
        hasNextPage: result.data.Page.pageInfo.hasNextPage,
        currentPage: result.data.Page.pageInfo.currentPage,
        lastPage: result.data.Page.pageInfo.lastPage,
        perPage: result.data.Page.pageInfo.perPage,
        data: res,
      };

      if (Array.isArray(res) && res.length > 0) {
        await redisSetCache<IMetaAnimePaginated<AiringSchedule[] | []>>(cachekey, finalResult, 12);
      }

      return finalResult;
    } catch (error) {
      return {
        hasNextPage: false,
        currentPage: 0,
        lastPage: 0,
        perPage: 0,
        data: [],
        error: error instanceof Error ? error.message : 'Unknown err',
        status: 500,
      };
    }
  }

  /**
   * Converts two date strings into a variables object for AniList
   * @param {string} startDate - Format "YYYY-MM-DD"
   */
  private getAniListVariables(startDate: String) {
    const start = new Date(`${startDate}T00:00:00Z`);
    const end = new Date(`${startDate}T23:59:59Z`);

    return {
      start: Math.floor(start.getTime() / 1000),
      end: Math.floor(end.getTime() / 1000),
    };
  }
}
