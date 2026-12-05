# Contributing to Kenjitsu

Issues and pull requests are welcome. When a provider stops working, the usual cause is a changed page layout or domain, so please include the failing endpoint and the response you got.

## Adding a provider(scraper)

Every anime scraper **must extend `AnimeParser`** (`providers/models/animeparser.ts`), which itself extends `BaseClass`. `AnimeParser` is the contract that keeps all providers interchangeable, so a scraper that skips it will not be merged.

A scraper must:

1. **Extend `AnimeParser`** and call `super(baseUrl, options)` in its constructor.
2. **Implement the three abstract methods** with these responsibilities:
   - `search(query, ...args)` returns search results as `IResponse<IBase[] | []>` or `IBaseAnimePaginated<IBaseAnime[] | []>`.
   - `fetchAnimeInfo(id)` returns metadata, and episodes when the site provides them, as `IAnimeInfoResponse<...>` or `IResponse<...>`.
   - `fetchSources(episodeId, ...args)` returns `ISourceBaseResponse<IVideoSource | null>`, including the `headers.Referer` needed to play the stream.
3. **Never throw to the caller.** Wrap network and parsing code in `try`/`catch` and return the shared shape with `data`, `error` and `status`.
4. **Validate required arguments first** and return a `400` using `this.formatHttpError(400)`.
5. **Keep site-specific parsing in `private` methods** (for example `parseSearchResults`), so the public methods stay thin.
6. **Reuse `BaseClass` helpers** instead of rewriting them: `this.client` for requests, `formatHttpError`, `createSlug`, `normalizeKey` and `getMappedValue`.
7. **Add extra capabilities as extra public methods** (for example `fetchServers`, `fetchEpisodes`), without changing the abstract signatures.
8. **Build the client config in the constructor.** Put the provider's default options first and spread the caller's `options` after them, so callers can override the defaults. Pass the same `config` to `super()` and to any extractor.
9. **Keep embed players in an extractor.** If sources come from a separate player site, write an extractor in `providers/extractors/`, create it in the constructor, and call it from `fetchSources`. Do not put player logic in the scraper itself.

Skeleton:

```ts
import type { ClientOptions } from '../../config/client.js';
import type { IBase, IResponse, ISourceBaseResponse, IVideoSource, IBaseMediaInfo } from '../../types/base.js';
import type { IAnimeInfoResponse } from '../../types/anime.js';
import { AnimeParser } from '../models/animeparser.js';
import { MyExtractor } from '../extractors/myextractor.js';

export class MyProvider extends AnimeParser {
  private MyExtractor: MyExtractor;

  constructor(baseUrl = 'https://example.com', options: ClientOptions = {}) {
    const config: ClientOptions = {
      browser: 'firefox158',
      ...options,
    };

    super(baseUrl, config);
    this.baseUrl = baseUrl;
    this.MyExtractor = new MyExtractor(config);
  }

  override async search(query: string): Promise<IResponse<IBase[] | []>> {
    if (!query) return { data: [], error: this.formatHttpError(400), status: 400 };
    try {
      const response = await this.client.fetch(`${this.baseUrl}/search?q=${encodeURIComponent(query)}`, { method: 'GET' });
      if (!response.ok) return { data: [], error: response.statusText, status: response.status };
      // parse the response into IBase[]
      return { data: [] };
    } catch (error) {
      return { data: [], error: error instanceof Error ? error.message : 'Unknown error', status: 500 };
    }
  }

  override async fetchAnimeInfo(id: string): Promise<IAnimeInfoResponse<IBaseMediaInfo | null>> {
    // ...
  }

  override async fetchSources(episodeId: string): Promise<ISourceBaseResponse<IVideoSource | null>> {
    // ...
  }
}
```

Metadata providers (such as AniList and TMDB) are not scrapers. They extend `BaseClass` directly and follow the same rules for error handling and response shapes.

## Routes and docs

1. Add a routes file with the same validation, caching and error handling as the existing ones.
2. Register it under its own `/api/<name>` prefix.
3. Add tests for each public method.
4. Add documentation pages for every endpoint.