import type { ClientOptions } from '../../config/client.js';
import * as cheerio from 'cheerio';
import type { IBaseAnimeInfo, IAnimeInfoResponse, IBaseAnime } from '../../types/anime.js';
import type { IResponse, IBaseMediaInfo, ISourceBaseResponse, IVideoSource } from '../../types/base.js';
import { AnimeParser } from '../models/animeparser.js';

export class KickAssAnime extends AnimeParser {
  fetchSources(episodeId: any, ...args: any[]): Promise<ISourceBaseResponse<IVideoSource | null>> {
    throw new Error('Method not implemented.');
  }
  constructor(baseUrl: string = 'https://kaa.lt', options: ClientOptions = {}) {
    super(baseUrl, options);
  }

  async search(query: string): Promise<IResponse<IBaseAnime[] | []>> {
    if (!query) {
      return {
        data: [],
        error: this.formatHttpError(400),
        status: 400,
      };
    }
    try {
      const payload = {
        query: query,
      };
      const response = await this.client.fetch(`${this.baseUrl}/api/search`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/plain, */*',
          Referer: `${this.baseUrl}/`,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        return { data: [], error: response.statusText, status: response.status };
      }
      const result = await response.json();
      const items = result.map((item: any) => ({
        id: item.slug,
        name: item.title_en,
        romaji: item.title,
        posterImage: item.poster?.hq
          ? `${this.baseUrl}/image/poster/${item.poster.hq}.${item.poster.formats?.includes('webp') ? 'webp' : (item.poster.formats?.[0] ?? 'webp')}`
          : undefined,
        type: item.type,
        year: item.year,
      }));

      return { data: items };
    } catch (error) {
      return { data: [], error: error instanceof Error ? error.message : 'Unknown err', status: 500 };
    }
  }

  async fetchAnimeInfo(id: string): Promise<IAnimeInfoResponse<IBaseAnimeInfo | null>> {
    try {
      const response = await this.client.fetch(`${this.baseUrl}/api/show/${id}`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/plain, */*',
          Referer: `${this.baseUrl}/`,
        },
      });
      if (!response.ok) {
        return {
          data: null,
          providerEpisodes: [],
          error: response.statusText,
          status: response.status,
        };
      }

      const infoResult = await response.json();
      const info: IBaseAnimeInfo = {
        id: infoResult.slug,
        name: infoResult.title_en,
        romaji: infoResult.title,
        synopsis: infoResult.synopsis,
        posterImage: infoResult.poster?.hq
          ? `${this.baseUrl}/image/poster/${infoResult.poster.hq}.${infoResult.poster.formats?.includes('webp') ? 'webp' : (infoResult.poster.formats?.[0] ?? 'webp')}`
          : undefined,
        type: infoResult.type,
        status: infoResult.status,
        releaseDate: infoResult.start_date,
        endDate: infoResult.end_date,
        genres: infoResult.genres,
      };

      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/plain, */*',
        Referer: `${this.baseUrl}${infoResult.watch_uri}`,
      };

      const language = await this.client.fetch(`${this.baseUrl}/api/show/${id}/language`, {
        method: 'GET',
        headers,
      });
      if (!language.ok) {
        return {
          data: null,
          providerEpisodes: [],
          error: `Failed to check available languages: ${language.statusText}`,
          status: language.status,
        };
      }

      const languageResult = await language.json();
      const languages: string[] = Array.isArray(languageResult?.result) ? languageResult.result : [];

      const subEps: any[] = [];
      if (languages.includes('ja-JP')) {
        const firstRes = await this.client.fetch(`${this.baseUrl}/api/show/${id}/episodes?lang=ja-JP&page=1`, {
          method: 'GET',
          headers,
        });
        if (!firstRes.ok) {
          return {
            data: null,
            providerEpisodes: [],
            error: firstRes.statusText,
            status: firstRes.status,
          };
        }

        const firstData = await firstRes.json();
        subEps.push(...(firstData?.result ?? []));

        const extraPages = (Array.isArray(firstData?.pages) ? firstData.pages : [])
          .map((p: any) => p?.number)
          .filter((n: any): n is number => typeof n === 'number' && n !== 1);

        if (extraPages.length > 0) {
          const extraResults = await Promise.all(
            extraPages.map(async (pageNum: number) => {
              const r = await this.client.fetch(`${this.baseUrl}/api/show/${id}/episodes?lang=ja-JP&page=${pageNum}`, {
                method: 'GET',
                headers,
              });
              if (!r.ok) return [];
              const pageData = await r.json();
              return pageData?.result ?? [];
            }),
          );
          for (const list of extraResults) {
            subEps.push(...list);
          }
        }
      }

      const dubbedEpNums = new Set<number>();
      if (languages.includes('en-US')) {
        const dubRes = await this.client.fetch(`${this.baseUrl}/api/show/${id}/episodes?lang=en-US`, {
          method: 'GET',
          headers,
        });
        if (dubRes.ok) {
          const dubData = await dubRes.json();
          const dubPages = Array.isArray(dubData?.pages) ? dubData.pages : [];
          for (const page of dubPages) {
            if (Array.isArray(page?.eps)) {
              for (const ep of page.eps) {
                if (typeof ep === 'number') dubbedEpNums.add(ep);
              }
            }
          }
          for (const ep of dubData?.result ?? []) {
            const n = Number(ep?.episode_number ?? ep?.episode_string);
            if (Number.isFinite(n)) dubbedEpNums.add(n);
          }
        }
      }

      let providerEpisodes = subEps.map(ep => {
        const epNum = String(ep.episode_string);
        const epNumVal = Number(ep.episode_number ?? ep.episode_string);
        const thumb = ep?.thumbnail;
        const ext = thumb?.formats?.includes('webp') ? 'webp' : (thumb?.formats?.[0] ?? 'webp');

        return {
          episodeNumber: epNumVal,
          episodeId: `${id}$episode$ep-${epNum}-${ep?.slug}`,
          thumbnail: thumb?.hq ? `${this.baseUrl}/image/poster/${thumb.hq}.${ext}` : undefined,
          hasSub: true,
          hasDub: Number.isFinite(epNumVal) && dubbedEpNums.has(epNumVal),
          title: ep?.title?.trim() || `Episode ${epNum}`,
        };
      });

      if (providerEpisodes.length === 0) {
        const fallbackLang = languages.find(lang => lang !== 'ja-JP' && lang !== 'en-US');
        if (fallbackLang) {
          const fallbackRes = await this.client.fetch(
            `${this.baseUrl}/api/show/${id}/episodes?lang=${encodeURIComponent(fallbackLang)}&page=1`,
            { method: 'GET', headers },
          );
          if (fallbackRes.ok) {
            const fallbackData = await fallbackRes.json();
            const fallbackEps: any[] = [...(fallbackData?.result ?? [])];
            const extraFbPages = (Array.isArray(fallbackData?.pages) ? fallbackData.pages : [])
              .map((p: any) => p?.number)
              .filter((n: any): n is number => typeof n === 'number' && n !== 1);

            if (extraFbPages.length > 0) {
              const extraFbResults = await Promise.all(
                extraFbPages.map(async (pageNum: number) => {
                  const r = await this.client.fetch(
                    `${this.baseUrl}/api/show/${id}/episodes?lang=${encodeURIComponent(fallbackLang)}&page=${pageNum}`,
                    { method: 'GET', headers },
                  );
                  if (!r.ok) return [];
                  const pageData = await r.json();
                  return pageData?.result ?? [];
                }),
              );
              for (const list of extraFbResults) {
                fallbackEps.push(...list);
              }
            }

            providerEpisodes = fallbackEps.map(ep => {
              const thumb = ep?.thumbnail;
              const ext = thumb?.formats?.includes('webp') ? 'webp' : (thumb?.formats?.[0] ?? 'webp');
              return {
                episodeNumber: Number(ep.episode_number ?? ep.episode_string),
                episodeId: `${id}$episode$ep-${ep.episode_string}-${ep.slug}`,
                thumbnail: thumb?.hq ? `${this.baseUrl}/image/poster/${thumb.hq}.${ext}` : undefined,
                hasSub: false,
                hasDub: false,
                title: ep?.title?.trim() || `Episode ${ep.episode_string}`,
              };
            });
          }
        }
      }

      return {
        data: info,
        providerEpisodes: providerEpisodes,
      };
    } catch (error) {
      return {
        data: null,
        providerEpisodes: [],
        error: error instanceof Error ? error.message : 'Unknown err',
        status: 500,
      };
    }
  }
}
