import * as cheerio from 'cheerio';

import type { ClientOptions } from '../../config/client.js';

import type { IResponse, ISourceBaseResponse, IVideoSource } from '../../types/base.js';
import { EchoVideo } from '../extractors/echovideo.js';
import type {
  IBaseAnime,
  IAnimeInfoResponse,
  IBaseAnimeInfo,
  IBaseAnimeEpisodes,
  IAnimeServerInfo,
  ISubOrDub,
} from '../../types/anime.js';

import { redisGetCache, redisSetCache } from '../../config/redis.js';
import { AnimeParser } from '../models/animeparser.js';

type AniWavesServers = 'vidplay' | 'byms'; // byms has tokenized video(filemoon stuff will have to extract directly on client device)

export class AniWaves extends AnimeParser {
  private readonly EchoVideo: EchoVideo;

  constructor(baseUrl: string = 'https://aniwaves.tv', options: ClientOptions = {}) {
    const config: ClientOptions = {
      browser: 'firefox158',
      ...options,
    };

    super(baseUrl, config);
    this.EchoVideo = new EchoVideo(config);
  }

  /**
   * Searches for anime based on the provided query string.
   * @param {string} query - The search query string (required).
   * @returns  A promise that resolves to an object containing an array of anime titles  or an error message.
   */
  async search(query: string): Promise<IResponse<IBaseAnime[] | []>> {
    try {
      const response = await this.client.fetch(`${this.baseUrl}/filter?keyword=${query}`, {
        method: 'GET',
      });
      if (!response.ok) {
        return {
          data: [],
          error: response.statusText,
          status: response.status,
        };
      }

      const result = await response.text();

      return this.parseSearchResults(cheerio.load(result));
    } catch (error) {
      return {
        data: [],
        error: error instanceof Error ? error.message : 'Unknown Error',
        status: 500,
      };
    }
  }

  /**
    * Fetches search suggestions for a given query string .
    * @param  query - The search query string (required).
     @returns A promise that resolves to an object containing an array of anime titles or an error message.
    */
  async searchSuggestions(query: string): Promise<IResponse<IBaseAnime[] | []>> {
    if (!query) {
      return {
        data: [],
        error: this.formatHttpError(400),
        status: 400,
      };
    }
    try {
      const response = await this.client.fetch(`${this.baseUrl}/ajax/anime/search?keyword=${query}`, {
        headers: {
          Accept: 'application/json, text/javascript, */*; q=0.01',
          Referer: `${this.baseUrl}/}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      if (!response.ok) {
        return {
          data: [],
          error: response.statusText,
          status: response.status,
        };
      }

      const result = await response.json();

      return this.parseSearchSuggessations(cheerio.load(result.result.html));
    } catch (error) {
      return {
        data: [],
        error: error instanceof Error ? error.message : 'Unknown err',
        status: 500,
      };
    }
  }
  /**
   * Fetches detailed information about a specific anime including episodes.
   * @param {string} id - The unique identifier for the anime (required).
   * @returns  A promise that resolves to an object containing anime details,, or an error message.
   */
  async fetchAnimeInfo(id: string): Promise<IAnimeInfoResponse<IBaseAnimeInfo | null>> {
    if (!id) {
      return {
        data: null,
        providerEpisodes: [],
        error: 'Missing required params :id',
        status: 400,
      };
    }
    try {
      const response = await this.client.fetch(`${this.baseUrl}/watch/${id}`, {
        method: 'GET',
      });
      if (!response.ok) {
        return {
          data: null,
          providerEpisodes: [],
          error: response.statusText,
          status: response.status,
        };
      }
      const result = await response.text();
      const episodesResponse = await this.client.fetch(`${this.baseUrl}/ajax/episode/list/${id.split('-').at(-1)}?vrf=`, {
        method: 'GET',
      });
      if (!response.ok) {
        return {
          data: null,
          providerEpisodes: [],
          error: episodesResponse.statusText,
          status: episodesResponse.status,
        };
      }
      const episodeResult = await episodesResponse.json();
      const episodes = this.parseEpisodes(cheerio.load(episodeResult.result), id);

      const { data } = this.parseAnimeinfo(cheerio.load(result));
      return {
        data: data,
        providerEpisodes: episodes.data,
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

  /**
   * Fetches episode data for a specific anime.
   * @param {string} id - The unique identifier for the anime  (required).
   * @returns  A promise that resolves to an object containing an array of episode information or an error message.
   */
  async fetchEpisodes(id: string): Promise<IResponse<IBaseAnimeEpisodes[] | []>> {
    if (!id) {
      return {
        data: [],
        error: 'Missing required params :id',
        status: 400,
      };
    }
    try {
      const response = await this.client.fetch(`${this.baseUrl}/ajax/episode/list/${id.split('-').at(-1)}?vrf=`, {
        method: 'GET',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      if (!response.ok) {
        return {
          data: [],
          error: response.statusText,
          status: response.status,
        };
      }
      const result = await response.json();

      return this.parseEpisodes(cheerio.load(result.result), id);
    } catch (error) {
      return {
        data: [],
        error: error instanceof Error ? error.message : 'Unknown err',
        status: 500,
      };
    }
  }

  /**
   * Fetches available streaming servers for a specific anime episode.
   * @param {string} episodeId - The unique identifier for the episode  (required).
   * @returns  A promise that resolves to an object containing available streaming server details (sub, dub, raw) or an error message.
   */
  async fetchServers(episodeId: string): Promise<IResponse<IAnimeServerInfo | null>> {
    if (!episodeId) {
      return {
        data: null,
        error: 'Missing required params: valid episodeId!',
        status: 400,
      };
    }
    const cacheKey = `aniwaves-servers-${episodeId}`;
    const cached = await redisGetCache<IResponse<IAnimeServerInfo | null>>(cacheKey);
    if (cached) return cached;

    try {
      const [slug, right] = episodeId.split('$-$');

      const referer = `${slug}/ep-${right.match(/episode-(\d+)$/)?.[1]}`;
      const serverId = right.replace('-episode-', '&eps=');

      const response = await this.client.fetch(`${this.baseUrl}/ajax/server/list?servers=${serverId}`, {
        method: 'GET',
        headers: {
          Accept: `application/json, text/javascript, */*; q=0.01`,
          Referer: `${this.baseUrl}/watch/${referer}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      if (!response.ok) {
        return {
          data: null,
          error: response.statusText,
          status: response.status,
        };
      }
      const result = await response.json();

      const servers = this.parseServers(cheerio.load(result.result));
      const finalResult = { data: servers };

      const hasServers = servers != null && (servers.sub.length > 0 || servers.dub.length > 0 || servers.raw.length > 0);
      if (hasServers) {
        await redisSetCache<IResponse<IAnimeServerInfo | null>>(cacheKey, finalResult, 6);
      }

      return finalResult;
    } catch (error) {
      return {
        data: null,
        error: error instanceof Error ? error.message : 'Unknown err',
        status: 500,
      };
    }
  }

  /**

   * Fetches streaming sources for a given anime episode from a specified server and category.
   * @param {string} episodeId - The unique identifier for the episode (required).
   * @param {ISubOrDub} version  - The audio category (Subtitled or Dubbed) (optional, defaults to SubOrDub.SUB).
   * @param {string}  server - The streaming server to use (optional, defaults to vidplay).
   * @returns  A promise that resolves to an object containing streaming sources, headers, or an error message.
   */
  async fetchSources(
    episodeId: string,
    version: ISubOrDub = 'sub',
    server: AniWavesServers = 'vidplay',
  ): Promise<ISourceBaseResponse<IVideoSource | null>> {
    if (!episodeId) {
      return {
        headers: { Referer: null },
        data: null,
        error: 'Missing required params: valid episodeId!',
        status: 400,
      };
    }
    if (episodeId.startsWith('http')) {
      const serverUrl = new URL(episodeId);
      switch (server) {
        case 'vidplay':
          return {
            headers: { Referer: `${serverUrl.origin}/` },
            data: (await this.EchoVideo.extract(serverUrl, `${this.baseUrl}/`)).data,
          };

        default:
          return {
            headers: { Referer: null },
            data: null,
            error: 'FingerPrinted Sources',
            status: 400,
          };
      }
    }
    try {
      const serverInfo = await this.fetchServers(episodeId);
      if (serverInfo.error || serverInfo.data === null) {
        return {
          error: serverInfo.error,
          headers: { Referer: null },
          data: null,
          status: serverInfo.status,
        };
      }

      const serverId = this.findServerId(serverInfo.data, version, server);

      const [slug, right] = episodeId.split('$-$');

      const referer = `${slug}/ep-${right.match(/episode-(\d+)$/)?.[1]}`;

      const response = await this.client.fetch(`${this.baseUrl}/ajax/sources?id=${serverId}&asi=0&autoPlay=0`, {
        method: 'GET',
        headers: {
          Accept: 'application/json, text/javascript, */*; q=0.01',
          Referer: `${this.baseUrl}/watch/${referer}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });

      const result = await response.json();

      return await this.fetchSources(result.result.url, version, server);
    } catch (error) {
      return {
        headers: { Referer: null },
        data: null,
        error: error instanceof Error ? error.message : 'Unknown Error',
        status: 500,
      };
    }
  }

  private parseSearchResults($: cheerio.CheerioAPI) {
    const selector: cheerio.SelectorType = 'div#list-items  > div.item';

    const anime: IBaseAnime[] = [];

    $(selector).each((_, element) => {
      anime.push({
        id: $(element).find('div.ani.poster.tip > a').attr('href')?.split('/').at(-1) || null,
        name: $(element).find('div.b1 > a.name.d-title').text().trim() || null,
        romaji: $(element).find('div.b1 > a.name.d-title').attr('data-jp') || null,
        posterImage: $(element).find('div.ani.poster.tip img').attr('src') || null,
        type: $(element).find('div.meta div.right').text().trim() || null,
        episodes: {
          sub:
            Number(
              $(element)
                .find('div.meta div.m-item')
                .filter((_, el) => $(el).find('label').text().includes('Sub'))
                .find('span')
                .text()
                .trim(),
            ) || null,

          dub: Number(
            $(element)
              .find('div.meta div.m-item')
              .filter((_, el) => $(el).find('label').text().includes('Dub'))
              .find('span')
              .text()
              .trim() || null,
          ),
        },
        totalEpisodes: Number($(element).find('div.left span.ep-status.total span').text().trim()) || null,
      });
    });

    if (Array.isArray(anime) && anime.length === 0) {
      return { data: [], error: 'No results found', status: 404 };
    }
    return { data: anime };
  }

  private parseAnimeinfo($: cheerio.CheerioAPI) {
    const selector: cheerio.SelectorType = 'div#w-info div.binfo';
    const selectorJson = $('script[type="application/ld+json"]').first().html();

    const data = JSON.parse(selectorJson || '{}');
    const root = $(selector);

    const numericId = $('div#watch-main').attr('data-id');
    const seriesId = $('div#watch-main').attr('data-url')?.split('/').at(-1);
    const mediaRoot = $('#w-media');

    const bannerStyle = mediaRoot.find('#player').attr('style') || '';

    const bannerImage = bannerStyle.match(/url\(['"]?(.*?)['"]?\)/)?.[1] || null;

    const anilistId = bannerImage?.match(/anime\/banner\/(\d+)-/)?.[1] || null;
    const info: IBaseAnimeInfo = {
      id: `${seriesId}`,

      name: root.find('div.info > h1.title.d-title').text().trim() || null,

      romaji:
        root.find('div.info > h1.title.d-title').attr('data-jp') ||
        root.find('div.info div.names.font-italic.mb-2').text().trim() ||
        null,

      posterImage: root.find('div.poster > span > img').attr('src') || null,
      anilistId: anilistId || null,
      bannerImage: bannerImage || null,
      totalEpisodes:
        parseInt(
          root
            .find('div.meta > div')
            .filter((_, el) => $(el).text().includes('Episodes:'))
            .find('span')
            .text()
            .trim(),
          10,
        ) || null,

      synopsis: root.find('div.content').text().trim() || null,
      epsiodes: {
        sub: data.additionalProperty?.find((p: any) => p.name === 'Subbed episodes released')?.value,
        dub: data.additionalProperty?.find((p: any) => p.name === 'Dubbed episodes released')?.value,
      },
      score: data.aggregateRating.ratingValue * 2 || null,

      releaseDate: data.startDate || data.datePublished,
      genre: root
        .find('div.meta > div')
        .filter((_, el) => $(el).text().includes('Genres:'))
        .find('a')
        .map((_, el) => $(el).text().trim())
        .get(),

      type:
        root
          .find('div.meta > div')
          .filter((_, el) => $(el).text().includes('Type:'))
          .find('span')
          .text()
          .trim() || null,

      premiered:
        root
          .find('div.meta > div')
          .filter((_, el) => $(el).text().includes('Premiered:'))
          .find('span')
          .text()
          .trim() || null,

      status:
        root
          .find('div.meta > div')
          .filter((_, el) => $(el).text().includes('Status:'))
          .find('span')
          .text()
          .trim() || null,

      duration:
        root
          .find('div.meta > div')
          .filter((_, el) => $(el).text().includes('Duration:'))
          .find('span')
          .text()
          .trim() || null,

      studios: root
        .find('div.meta div')
        .filter((_, el) => $(el).text().includes('Studios:'))
        .find('a')
        .map((_, el) => $(el).text().trim())
        .get(),

      producers: root
        .find('div.meta div')
        .filter((_, el) => $(el).text().includes('Producers:'))
        .find('a')
        .map((_, el) => $(el).text().trim())
        .get(),
    };

    return { data: info };
  }

  private parseEpisodes($: cheerio.CheerioAPI, animeId: string) {
    const selector: cheerio.SelectorType = 'div.episodes.name > ul.ep-range > li';
    const id = animeId.replace(/-\d+$/, '');
    const episodes: IBaseAnimeEpisodes[] = [];

    $(selector).each((_, element) => {
      const $li = $(element);
      const $link = $li.find('a');
      const $dTitle = $link.find('span.d-title');

      const rawTitle =
        $dTitle.text().trim() ||
        $dTitle.attr('data-jp')?.trim() ||
        $li
          .attr('title')
          ?.replace(/^Release:\s*.*?\s*-\s*/i, '')
          .trim() ||
        null;

      const sub = Number($link.attr('data-sub')) === 1;
      const dub = Number($link.attr('data-dub')) === 1;
      const episodeId = $link.attr('data-ids')?.replace('&eps=', '-episode-');

      episodes.push({
        episodeId: episodeId ? `${id}$-$${episodeId}` : null,
        title: rawTitle,
        episodeNumber: Number($link.attr('data-num')) || null,
        hasSub: sub,
        hasDub: dub,
      });
    });
    if (Array.isArray(episodes) && episodes.length === 0) {
      return { data: [], error: 'No episodes found', status: 404 };
    }
    return { data: episodes };
  }

  private parseServers($: cheerio.CheerioAPI): IAnimeServerInfo {
    const servers: IAnimeServerInfo = {
      sub: [],
      dub: [],
      raw: [],
      episodeNumber: 0,
    };
    const episodeText = $('div.tip b').first().text().trim();
    const match = episodeText.match(/(\d+)/);

    if (match) {
      servers.episodeNumber = parseInt(match[1], 10);
    }
    $('div.servers div.type').each((_, element) => {
      const $type = $(element);
      const type = $type.attr('data-type');

      $type.find('ul li').each((_, li) => {
        const $li = $(li);
        const serverName = $li.text().trim().toLowerCase() || null;
        if (serverName === 'byfms' || serverName === 'dghg') {
          return;
        }
        const server = {
          serverId: $li.attr('data-sv-id') ?? null,
          serverName: serverName,
          mediaId: $li.attr('data-cmid') ?? null,
          eid: $li.attr('data-link-id') ?? null,
        };
        if (type === 'sub') {
          servers.sub.push(server);
        } else if (type === 'dub') {
          servers.dub.push(server);
        } else {
          servers.raw.push(server);
        }
      });
    });

    return servers;
  }

  /**
   * Finds the server ID for a given category and server name from the server data.
   * @param servers Server information containing sub, dub, and raw server lists
   * @param category Sub or dub category
   * @param server Server name to find
   * @returns The media ID of the matching server
   * @throws Error if the category or server is not found
   */
  private findServerId(servers: IAnimeServerInfo, category: ISubOrDub, server: AniWavesServers): string {
    const serverPreference: AniWavesServers[] = ['vidplay', 'byms'];

    const versionPreference: ISubOrDub[] = ['sub', 'dub'];

    const versionCandidates: ISubOrDub[] = [category, ...versionPreference.filter(v => v !== category)];

    let selectedMediaId: string | null = null;
    let usedVersion: ISubOrDub | null = null;
    let usedServer: AniWavesServers | null = null;

    for (const ver of versionCandidates) {
      const list = servers[ver];
      if (!list || list.length === 0) continue;

      const exactIdx = list.findIndex(s => (s.serverName || '').toLowerCase() === server.toLowerCase());
      if (exactIdx !== -1) {
        selectedMediaId = list[exactIdx].eid as string;
        usedVersion = ver;
        usedServer = server;
        break;
      }

      for (const pref of serverPreference) {
        const prefIdx = list.findIndex(s => (s.serverName || '').toLowerCase() === pref.toLowerCase());
        if (prefIdx !== -1) {
          selectedMediaId = list[prefIdx].eid as string;
          usedVersion = ver;
          usedServer = pref;
          break;
        }
      }

      if (selectedMediaId !== null) break;
    }

    if (selectedMediaId === null) {
      const available = versionPreference.filter(v => servers[v]?.length > 0).join(', ') || 'none';
      throw new Error(`No servers available in any version. Available versions: ${available}.`);
    }

    const requestedServerLower = server.toLowerCase();
    const usedServerLower = usedServer!.toLowerCase();

    if (usedVersion !== category) {
      console.warn(`Fallback: version '${category}' not available → using '${usedVersion}' with server '${usedServer}'.`);
    } else if (usedServerLower !== requestedServerLower) {
      const serversInVersion = servers[category].map(s => s.serverName || 'unknown').join(', ');
      console.warn(
        `Fallback: server '${server}' not found in '${category}'. Using '${usedServer}'. Available in this version: ${serversInVersion}.`,
      );
    }

    return selectedMediaId;
  }

  /**
   * Parses search suggestion results from a Cheerio instance.
   * Extracts anime suggestion details from the provided HTML.
   * @param $ CheerioAPI instance
   * @returns An array containing an array of search suggestions
   */
  private parseSearchSuggessations($: cheerio.CheerioAPI) {
    const results: IBaseAnime[] = [];

    $('.scaff.items a.item').each((_, element) => {
      $(element);
      const href = $(element).attr('href') || null;
      const dots = $(element).find('.meta .dot');
      const scoreText = dots
        .eq(1)
        .text()
        .replace(/[^0-9.]/g, '')
        .trim();

      results.push({
        id: href?.split('/watch/').pop() || null,
        name: $(element).find('.name.d-title').text().trim() || null,
        romaji: $(element).find('.name.d-title').attr('data-jp') || null,
        posterImage: $(element).find('.poster img').attr('src') || null,
        rating: dots.eq(0).text().trim() || null,
        score: scoreText ? Number(scoreText) : null,
        type: dots.eq(2).text().trim() || null,
        year: Number(dots.eq(3).text().trim()) || null,
      });
    });
    if (Array.isArray(results) && results.length === 0) {
      return { data: [], error: this.formatHttpError(400), status: 404 };
    }
    return { data: results };
  }
}
