import * as cheerio from 'cheerio';
import { BaseClass, type ClientConfig } from '../models/base.js';
import type { IResponse, IVideoSource } from '../../types/base.js';

export class EchoVideo extends BaseClass {
  constructor(options: ClientConfig = {}) {
    super(options);
  }

  async extract(videoUrl: URL, referer: string): Promise<IResponse<IVideoSource | null>> {
    const extractedData: IVideoSource = {
      intro: {
        start: 0,
        end: 0,
      },
      outro: {
        start: 0,
        end: 0,
      },
      subtitles: [],
      sources: [],
    };
    try {
      const initialResponse = await this.client.fetch(`${videoUrl.href}&autostart=true`, {
        method: 'GET',
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Encoding': 'gzip, deflate, br, zstd',
          Referer: `${referer}/`,
        },
      });

      if (!initialResponse.ok) {
        return {
          data: null,
          error: initialResponse.statusText,
          status: initialResponse.status,
        };
      }

      const initialResult = await initialResponse.text();
      const id = this.parseMediaId(cheerio.load(initialResult));

      const response = await this.client.fetch(`${videoUrl.origin}/embed-1/getSources?id=${id}`, {
        method: 'GET',
        headers: {
          Accept: '*/*',
          Referer: `${videoUrl.href}&autostart=true`,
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

      extractedData.sources.push({
        url: result.sources,
        isM3u8: result.sources.includes('m3u8'),
        type: result.sources.includes('m3u8') ? 'hls' : 'unknown',
      });
      extractedData.intro = result.intro;
      extractedData.outro = result.outro;
      extractedData.subtitles = result.tracks
        .filter((item: any) => item.label?.toLowerCase().includes('english') || item.label?.toLowerCase().includes('eng'))
        .map((item: any) => ({
          url: item.file,
          lang: item.label,
          default: item.default,
        }));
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

  private parseMediaId($: cheerio.CheerioAPI) {
    const selector: cheerio.SelectorType = 'body > div#screen ';
    const id = $(selector).attr('data-id')?.trim();
    return id;
  }
}
