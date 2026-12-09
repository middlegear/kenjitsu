import type { ClientOptions } from '../../config/client.js';
import type { IBaseAnime, IAnimeInfoResponse } from '../../types/anime.js';
import type { IResponse, IBaseMediaInfo, IVideoSource, IBaseEpisodes } from '../../types/base.js';
import { AnimeParser } from '../models/animeparser.js';

export class Anipm extends AnimeParser {
  constructor(baseUrl: string = 'https://anipm.pk', options: ClientOptions = {}) {
    super(baseUrl, {
      browser: 'firefox158',
      ...options,
    });
  }

  async search(query: string): Promise<IResponse<IBaseAnime[] | []>> {
    if (!query) {
      return {
        data: [],
        error: 'Missing required params : query!',
        status: 400,
      };
    }
    try {
      const response = await this.client.fetch(`${this.baseUrl}/api/anime/search?q=${query}`, {
        method: 'GET',
        headers: { Referer: `${this.baseUrl}/` },
      });

      if (!response.ok) {
        return {
          data: [],
          error: response.statusText,
          status: response.status,
        };
      }
      const result = await response.json();

      const items = result.items.map((item: any) => ({
        id: item.id,
        name: item.title,
        romaji: null,
        posterImage: `${this.baseUrl}/${item.poster}`,
        type: item.type,
        episodes: {
          dub: item.dubCount,
          sub: item.subCount,
        },
        totalEpisodes: item.episodeCount,
      }));

      if (items.length === 0) {
        return { data: [], error: 'No results found', status: 404 };
      }

      return {
        data: items,
      };
    } catch (error) {
      return {
        data: [],
        error: error instanceof Error ? error.message : 'Unknown Error',
        status: 500,
      };
    }
  }
  async fetchAnimeInfo(id: number): Promise<IAnimeInfoResponse<IBaseMediaInfo | null>> {
    if (!id) {
      return {
        data: null,
        providerEpisodes: [],
        error: 'Missing required params : id!',
        status: 400,
      };
    }
    try {
      const response = await this.client.fetch(`${this.baseUrl}/api/anime/series/${id}?routes=e4`, {
        method: 'GET',
        headers: { Referer: `${this.baseUrl}/` },
      });
      if (!response.ok) {
        return {
          data: null,
          providerEpisodes: [],
          error: response.statusText,
          status: response.status,
        };
      }
      const result = await response.json();

      const info: IBaseMediaInfo = {
        id: result.id,
        name: result.title,
        romaji: null,
        posterImage: `${this.baseUrl}/${result.poster}`,
        coverImahe: `${this.baseUrl}/${result.banner}`,
        type: result.type,
        releaseDate: null,
        releaseYear: result.year,
        synopsis: result.synopsis,
        studios: result.studios,
        status: result.status,
        score: result.score,
        episodes: {
          dub: result.dubCount,
          sub: result.subCount,
        },
        totalEpisodes: result.episodeCount,
      };
      const episodes = result.episodes.map((item: any) => ({
        episodeId: `${result.id}-${item.number}`,
        episodeNumber: item.number,
        title: item.title,
        thumbnail: `${this.baseUrl}${item.thumbnail}`,
        summary: item.description,
        hasSub: Boolean(item.sub && item.subExact),
        hasDub: Boolean(item.dub && item.dubExact),
      }));

      if (episodes.length === 0) {
        return { data: null, providerEpisodes: [], error: 'No results found', status: 404 };
      }

      return {
        data: info,
        providerEpisodes: episodes,
      };
    } catch (error) {
      return {
        data: null,
        providerEpisodes: [],
        error: error instanceof Error ? error.message : 'Unknown Error',
        status: 500,
      };
    }
  }

  async fetchEpisodes(id: number): Promise<IResponse<IBaseEpisodes[] | []>> {
    if (!id) {
      return {
        data: [],
        error: 'Missing required params : id!',
        status: 400,
      };
    }
    try {
      const response = await this.client.fetch(`${this.baseUrl}/api/anime/series/${id}?routes=e4`, {
        method: 'GET',
        headers: { Referer: `${this.baseUrl}/` },
      });
      if (!response.ok) {
        return {
          data: [],
          error: response.statusText,
          status: response.status,
        };
      }
      const result = await response.json();

      const episodes = result.episodes.map((item: any) => ({
        episodeId: `${result.id}-${item.number}`,
        episodeNumber: item.number,
        title: item.title,
        thumbnail: `${this.baseUrl}${item.thumbnail}`,
        summary: item.description,
        hasSub: Boolean(item.sub && item.subExact),
        hasDub: Boolean(item.dub && item.dubExact),
      }));

      if (episodes.length === 0) {
        return { data: [], error: 'No results found', status: 404 };
      }
      return {
        data: episodes,
      };
    } catch (error) {
      return {
        data: [],
        error: error instanceof Error ? error.message : 'Unknown Error',
        status: 500,
      };
    }
  }

  async fetchSources(episodeId: string, version: 'sub' | 'dub' = 'sub') {
    if (!episodeId) {
      return {
        headers: { Referer: null },
        data: null,
        error: 'Missing a valid episodeId',
        status: 400,
      };
    }
    try {
      const [animeId, epNumber] = episodeId.split('-');
      const initialResponse = await this.client.fetch(
        `${this.baseUrl}/api/anime/playback-bootstrap/settlar/${animeId}?ep=${epNumber}&lang=${version}`,
        {
          method: 'GET',
          headers: { Referer: `${this.baseUrl}/` },
        },
      );
      if (!initialResponse.ok) {
        return {
          error: initialResponse.statusText,
          status: initialResponse.status,
          headers: { Referer: null },
          data: null,
        };
      }

      const initialResult = await initialResponse.json();

      const embedResponse = await this.client.fetch(
        `${this.baseUrl}/api/anime/settlar/session?selection=${initialResult.settlarSelection}&provider=anipm&ep=${epNumber}&channel=${version}&telemetry=0`,
        {
          method: 'GET',
          headers: { Referer: `${this.baseUrl}/` },
        },
      );
      if (!embedResponse.ok) {
        return {
          error: embedResponse.statusText,
          status: embedResponse.status,
          headers: { Referer: null },
          data: null,
        };
      }
      const embedResult = await embedResponse.json();

      const url = new URL(embedResult.embedUrl);

      const token = url.searchParams.get('t');
      const sessionUrl = new URL('https://embed.settlar.io/api/embed/session');
      if (token) {
        sessionUrl.searchParams.set('t', token);
      }

      const finalResponse = await this.client.fetch(sessionUrl, { method: 'GET' });
      if (!finalResponse.ok) {
        return {
          headers: { Referer: null },
          data: null,
          error: finalResponse.statusText,
          status: finalResponse.status,
        };
      }
      const finalResult = await finalResponse.json();
      const extractedData: IVideoSource = {
        intro: {
          start: initialResult?.skip?.op?.start ?? 0,
          end: initialResult?.skip?.op?.end ?? 0,
        },
        outro: {
          start: initialResult?.skip?.ed?.start ?? 0,
          end: initialResult?.skip?.ed?.end ?? 0,
        },
        subtitles: [],
        sources: [],
      };

      if (finalResult?.source) {
        extractedData.sources.push({
          url: finalResult.source,
          isM3u8: finalResult.kind === 'hls',
          type: finalResult.kind,
        });
      }

      extractedData.subtitles = (finalResult?.subtitles ?? []).map((item: any) => ({
        url: item.url,
        lang: item.label,
        default: Boolean(item.default),
      }));
      extractedData.note = 'The referer provided must be used as origin header not as referer.';

      return {
        headers: { Referer: url.origin },
        data: extractedData,
      };
    } catch (error) {
      return {
        headers: { Referer: null },
        data: null,
        error: error instanceof Error ? error.message : 'Unknown Error',
        status: 500,
      };
    }
  }
}
