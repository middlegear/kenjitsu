import * as cheerio from 'cheerio';
import type { ClientOptions } from '../config/client.js';
import { BaseClass } from '../providers/models/base.js';
import type { IMetaAnime } from '../types/meta/meta-anime.js';
import { error } from 'console';
import type { IResponse } from '../types/base.js';
import { redisGetCache, redisSetCache } from '../config/redis.js';

interface IEpisodeInfo {
  dub: { total: number | null; nextRelease: string | null };
  sub: { total: number | null; nextRelease: string | null };
  cache: { hours: number };
}

export class AniSchedule extends BaseClass {
  private readonly baseUrl: string = 'https://animeschedule.net';
  constructor(options: ClientOptions = {}) {
    super({
      browser: 'chrome157',
      rateLimit: { intervalMs: 60000, requestsPerInterval: 29 },
      ...options,
    });
  }
  private computeCacheHours(...releases: (string | null)[]): number {
    const now = Date.now();

    const hoursUntil = releases
      .filter((r): r is string => !!r)
      .map(r => Date.parse(r))
      .filter(t => !Number.isNaN(t))
      .map(t => (t - now) / 36e5);

    if (hoursUntil.length === 0) return 0;

    return Math.max(1, Math.round(Math.min(...hoursUntil)));
  }

  private parseEpisodeInfo($: cheerio.CheerioAPI): IEpisodeInfo {
    const wrapper = $('#anime-wrapper');
    const status = wrapper.attr('data-status');
    const leadingAired = Number(wrapper.attr('data-leading-aired-episode')) || null;

    const readCountdown = (typeClass: string) => {
      const container = $('#countdown-wrapper .countdown-container')
        .filter((_, el) => $(el).find(`.${typeClass}`).length > 0)
        .first();
      if (!container.length) return null;

      const epText = container.find('[data-episode-label]').first().text(); // "Episode 11"
      const nextEp = Number(epText.match(/\d+/)?.[0]);
      const target = container.find('time.countdown-time').attr('data-countdown-target');

      return {
        nextEp: Number.isNaN(nextEp) ? null : nextEp,
        nextRelease: target ?? null,
      };
    };

    const subCd = readCountdown('countdown-text-subs');
    const dubCd = readCountdown('countdown-text-dub');

    const airTypes = $('#air-types-section .air-type');
    const hasAirTypes = airTypes.length > 0;
    const confirmed = (kind: 'subbed' | 'dubbed') =>
      airTypes.filter((_, el) => {
        const t = $(el).attr('title') ?? '';
        return t.includes(kind) && t.includes('confirmed to exist');
      }).length > 0;

    let dubTotal: number | null = null;
    if (dubCd?.nextEp != null) {
      dubTotal = dubCd.nextEp - 1;
    } else if (status === 'Finished' && (!hasAirTypes || confirmed('dubbed'))) {
      dubTotal = leadingAired;
    }
    const subNext = subCd?.nextRelease ?? null;
    const dubNext = dubCd?.nextRelease ?? null;

    return {
      sub: { total: leadingAired, nextRelease: subNext },
      dub: { total: dubTotal, nextRelease: dubNext },
      cache: { hours: this.computeCacheHours(subNext, dubNext) },
    };
  }

  async fetchInfo(id: number): Promise<IResponse<IMetaAnime | null>> {
    if (!id) {
      return { data: null, error: 'Missing required params :anilistId', status: 400 };
    }

    const cacheKey = `anischedule-${id}`;
    const cached = await redisGetCache<IResponse<IMetaAnime | null>>(cacheKey);
    if (cached) return cached;

    try {
      const response = await this.client.fetch(`${this.baseUrl}/api/v3/anime?anilist-ids=${id}`, { method: 'GET' });
      if (!response.ok) {
        return { data: null, error: response.statusText, status: response.status };
      }

      const initialResult = await response.json();
      const anime = initialResult.anime?.[0];
      if (!anime) {
        return { data: null, error: 'Anime not found', status: 404 };
      }

      const data: IMetaAnime = {
        id: anime.id,
        isAdult: false, // unknown though should be null
        image: anime.imageVersionRoute
          ? `https://img.animeschedule.net/production/assets/public/img/${anime.imageVersionRoute}`
          : null,
        color: anime.posterDominantColor
          ? '#' +
            anime.posterDominantColor
              .split(' ')
              .map((n: string) => Number(n).toString(16).padStart(2, '0'))
              .join('')
          : null,
        bannerImage: null,

        title: {
          romaji: anime.title ?? null,
          english: anime.preferredTitle ?? anime.title ?? null,
          native: anime.names?.native ?? null,
        },

        trailer: null,
        format: anime.mediaTypes?.[0]?.name ?? null,
        status: anime.status ?? null,
        synonyms: [],

        country: null,
        year: anime.year ?? null,
        duration: anime.lengthMin ?? null,
        score: anime.stats?.averageScore != null ? Math.round(anime.stats.averageScore * 10) / 10 : null,
        genres: (anime.genres ?? []).map((g: any) => g.name),
        episodes: anime.leadingAiredEpisode ?? null,
        synopsis: anime.description
          ? anime.description
              .replace(/<br\s*\/?>/gi, '\n')
              .replace(/<[^>]+>/g, '')
              .trim()
          : null,
        season: anime.season?.season ?? null,
        releaseDate: anime.premier && !anime.premier.startsWith('0001-') ? anime.premier : null,
        endDate: null,
        studio: anime.studios?.[0]?.name ?? null,
        producers: [],
        route: anime.route,
      };

      const htmlResponse = await this.client.fetch(`${this.baseUrl}/anime/${data.route}`, { method: 'GET' });
      if (!htmlResponse.ok) {
        return { data: null, error: htmlResponse.statusText, status: htmlResponse.status };
      }

      const html = await htmlResponse.text();
      data.episodeInfo = this.parseEpisodeInfo(cheerio.load(html));

      const finalResult = {
        data: data,
      };
      if (data !== null) {
        await redisSetCache(cacheKey, finalResult, data.episodeInfo.cache.hours);
      }
      return finalResult;
    } catch (error: any) {
      return { data: null, error: error?.message ?? 'Unknown error', status: 500 };
    }
  }
}
