import { BaseClass } from '../models/base.js';
import type { IResponse, IVideoSource } from '../../types/base.js';
import type { ClientOptions } from '../../config/client.js';

export class Krussdomi extends BaseClass {
  constructor(options: ClientOptions) {
    super(options);
  }

  private static readonly MANIFEST_REGEX = /manifest":\[0,"(?:https?:)?(\/\/[^"]+)"]/;

  private static readonly TRACK_REGEX =
    /"language":\[\d+,"([^"]+)"][^}]+?"name":\[\d+,"([^"]+)"][^}]+?"src":\[\d+,"([^"]+)"]/g;

  private fixUrl(raw: string, base: URL): string {
    let url = raw.trim().replace(/\\\//g, '/');

    url = url.replace(/^(https?:)\/\/+/, '$1//');

    if (url.startsWith('//')) {
      return `https:${url}`;
    }
    if (url.startsWith('/')) {
      return `${base.protocol}//${base.host}${url}`;
    }
    if (!url.startsWith('http')) {
      return `${base.protocol}//${base.host}/${url}`;
    }
    return url;
  }

  private extractFromHtml(html: string, baseUrl: URL) {
    const cleanHtml = html.replace(/&quot;/g, '"');

    const manifestMatch = Krussdomi.MANIFEST_REGEX.exec(cleanHtml);
    if (!manifestMatch?.[1]) {
      return null;
    }

    const playlistUrl = this.fixUrl(manifestMatch[1], baseUrl);
    const isM3u8 = /\.m3u8(?:$|[?#])/i.test(playlistUrl);

    const subtitles: { url: string; lang: string; default?: boolean }[] = [];
    let match: RegExpExecArray | null;

    Krussdomi.TRACK_REGEX.lastIndex = 0;
    while ((match = Krussdomi.TRACK_REGEX.exec(cleanHtml)) !== null) {
      const [, language, name, src] = match;
      const subUrl = this.fixUrl(src, baseUrl);

      try {
        new URL(subUrl);

        if (language.toLowerCase().startsWith('en') || name.toLowerCase().includes('english')) {
          subtitles.push({
            url: subUrl,
            lang: `${name} (${language})`,
            default: false,
          });
        }
      } catch {
        // skip invalid urls
      }
    }

    return {
      playlistUrl,
      isM3u8,
      subtitles,
    };
  }

  async extract(videoUrl: URL, referer?: string): Promise<IResponse<IVideoSource | null>> {
    const extractedData: IVideoSource = {
      intro: { start: 0, end: 0 },
      outro: { start: 0, end: 0 },
      subtitles: [],
      sources: [],
    };

    try {
      let finalUrl = videoUrl.href;
      if (videoUrl.pathname.includes('/vast')) {
        const rewritten = new URL(videoUrl.href);
        rewritten.pathname = '/cat-player/player';
        finalUrl = rewritten.href;
      }

      const response = await this.client.fetch(finalUrl, {
        method: 'GET',
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          Referer: referer ? `${referer}/` : videoUrl.origin + '/',
        },
      });

      if (!response.ok) {
        return {
          data: null,
          error: response.statusText,
          status: response.status,
        };
      }

      const html = await response.text();
      const parsed = this.extractFromHtml(html, new URL(finalUrl));

      if (!parsed) {
        return {
          data: null,
          error: 'Failed to find manifest / playlist',
          status: 500,
        };
      }

      extractedData.sources.push({
        url: parsed.playlistUrl,
        isM3u8: parsed.isM3u8,
        type: parsed.isM3u8 ? 'hls' : 'unknown',
      });

      extractedData.subtitles = parsed.subtitles;

      return {
        data: extractedData,
      };
    } catch (error) {
      return {
        data: null,
        error: error instanceof Error ? error.message : 'Unknown Error',
        status: 500,
      };
    }
  }
}
