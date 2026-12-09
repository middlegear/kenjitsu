# Contributing to Kenjitsu

Issues and pull requests are welcome. When a provider stops working, the usual cause is a changed page layout or domain, so please include the failing endpoint and the response you got.

## Adding a provider (scraper)

Every anime scraper **must extend `AnimeParser`** (`src/providers/models/animeparser.ts`), which itself extends `BaseClass`. `AnimeParser` is the contract that keeps all providers interchangeable, so a scraper that skips it will not be merged.

Scrapers live in `src/providers/`.

A scraper must:

1. **Extend `AnimeParser`** and call `super(baseUrl, config)` in its constructor, where `config` is the merged client config (see rule 8).
2. **Implement the three abstract methods** with these responsibilities:
   - `search(query, ...args)` returns search results as `IResponse<IBase[] | []>` or `IBaseAnimePaginated<IBaseAnime[] | []>`.
   - `fetchAnimeInfo(id)` returns metadata, and episodes when the site provides them, as `IAnimeInfoResponse<...>` or `IResponse<...>`.
   - `fetchSources(episodeId, ...args)` returns `ISourceBaseResponse<IVideoSource | null>`, including the `headers.Referer` needed to play the stream.
3. **Never throw to the caller.** Wrap network and parsing code in `try`/`catch` and return the shared shape with `data`, `error` and `status` (including `status: 500` from the `catch` block). `this.client.fetch` itself can throw (network errors, timeouts, proxy exhaustion), so every call to it must be inside a `try`.
4. **Validate required arguments first** and return a `400` where practical, with a short plain-text `error` message (for example `'Query is required'`).
5. **Keep site-specific parsing in `private` methods** (for example `parseSearchResults`), so the public methods stay thin.
6. **Reuse `BaseClass` helpers** instead of rewriting them: `this.client` for requests, `createSlug`, `normalizeKey` and `getMappedValue`.
7. **Add extra capabilities as extra public methods** (for example `fetchServers`, `fetchEpisodes`), without changing the abstract signatures.
8. **Build the client config in the constructor, defaults first.** Put the provider's default options first and spread the caller's `options` after them, so callers can override the defaults. Pass the **merged** config to `super()` and to any extractor, never the raw `options`. Passing `options` directly silently drops your defaults (for example `timeout`, `rateLimit` or `ignoreTlsErrors`). All available options are listed in [Client options](#client-options).
9. **Keep embed players in an extractor.** If sources come from a separate player site, write an extractor in `src/providers/extractors/`, create it in the constructor, and call it from `fetchSources`. Do not put player logic in the scraper itself.

### Skeleton

```ts
import type {
  IBase,
  IBaseMediaInfo,
  IResponse,
  ISourceBaseResponse,
  IVideoSource,
} from '../../types/base.js';
import type { IAnimeInfoResponse } from '../../types/anime.js';
import { AnimeParser } from '../models/animeparser.js';
import type { ClientConfig } from '../models/base.js';
import { MyExtractor } from '../extractors/myextractor.js';

export class MyProvider extends AnimeParser {
  private myExtractor: MyExtractor;

  constructor(baseUrl: string = 'https://example.com', options: ClientConfig = {}) {
    // Defaults first, caller's options last so they can override.
    const config: ClientConfig = {
      browser: 'firefox158',
      timeout: 10_000,
      rateLimit: { requestsPerInterval: 2, intervalMs: 1000 },
      ...options,
    };

    // Pass the merged config, never the raw `options`.
    super(baseUrl, config);
    this.baseUrl = baseUrl;
    this.myExtractor = new MyExtractor(config);
  }

  override async search(query: string): Promise<IResponse<IBase[] | []>> {
    if (!query) return { data: [], error: 'Query is required', status: 400 };

    try {
      const response = await this.client.fetch(
        `${this.baseUrl}/search?q=${encodeURIComponent(query)}`,
        { method: 'GET' },
      );
      if (!response.ok) return { data: [], error: response.statusText, status: response.status };

      // parse the response into IBase[] with a private method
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

If the provider has no extractor, writing the merged object inline is also fine:

```ts
super(baseUrl, {
  browser: 'firefox158',
  ...options,
});
```

### Metadata providers

Metadata providers (such as AniList and TMDB) are not scrapers. They extend `BaseClass` directly and follow the same rules for error handling and response shapes.

## Client options

`this.client` is a `Client` (`src/utils/client.ts`), a wrapper around [`impit`](https://github.com/apify/impit) that adds rate limiting and an optional built-in proxy pool. It is built from the merged config you pass to `super()`.

The config type is `ClientOptions`, which **extends `ImpitOptions`**. Every `impit` option is accepted as is, and additional options(`rateLimit` and the proxy pool settings) are added on top. All fields are optional.

```ts
interface ClientOptions extends ImpitOptions {
  useInbuiltProxy?: boolean;
  maxProxyAttempts?: number;
  proxyRaceSize?: number;
  proxyRequestTimeoutMs?: number;
  rateLimit?: {
    requestsPerInterval?: number;
    intervalMs?: number;
    concurrency?: number;
  };
}
```

One default is set by `Client` itself: `ignoreTlsErrors` is `false`.

### Impit options

These come straight from `ImpitOptions` and are passed to `impit` unchanged.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `browser` | `Browser` | none (no impersonation) | Browser to impersonate, for example `'chrome'` or `'firefox158'`. See the `Browser` type in `impit` for the supported values. |
| `ignoreTlsErrors` | `boolean` | `false` | Ignore TLS errors such as invalid certificates. |
| `vanillaFallback` | `boolean` | `false` | Fall back to a vanilla user agent if the target rejects the impersonated browser. |
| `proxyUrl` | `string` | none | Your own HTTP, HTTPS, SOCKS4 or SOCKS5 proxy. Takes priority over `useInbuiltProxy`. Not supported with `http3`. |
| `timeout` | `number \| null` | none | Default request timeout in ms. `null` disables it. |
| `http3` | `boolean` | `false` | Enable HTTP/3. Proxies are not supported when this is on. |
| `followRedirects` | `boolean` | `true` | Follow redirects automatically. |
| `maxRedirects` | `number` | `10` | Maximum redirects to follow. Exceeding it rejects the request. |
| `cookieJar` | tough-cookie compatible jar | none | Jar used to store and send cookies. Without one, cookies are not kept between requests. |
| `headers` | `Headers \| Record<string, string> \| [string, string][]` | none | Headers added to every request. See precedence below. |
| `localAddress` | `string` | OS chosen | Local IPv4 or IPv6 address to bind to. |

**Header precedence** (lowest to highest):

1. Headers added by browser impersonation.
2. `headers` in the client config.
3. `headers` in the per-request options.

Matching is case-insensitive. To remove an impersonated header, set its value to an empty string.

### Rate limiting

Optional request throttling, backed by `p-queue`. Without `rateLimit`, requests are not throttled. Set it for sites that block bursts.

```ts
rateLimit: { requestsPerInterval: 2, intervalMs: 1000, concurrency: 1 }
```

| Field | Default | Description |
| --- | --- | --- |
| `requestsPerInterval` | `1` | Requests allowed per interval. |
| `intervalMs` | `1000` | Interval length in ms. |
| `concurrency` | `1` | Requests in flight at once. |

The limit applies per `Client` instance, not globally.

### Built-in proxy pool

Routes requests through a rotating pool of free public HTTP proxies.

| Option | Default | Description |
| --- | --- | --- |
| `useInbuiltProxy` | `false` | Turn the pool on. Ignored if `proxyUrl` is set. |
| `maxProxyAttempts` | `25` | Maximum distinct proxies tried for one request. |
| `proxyRaceSize` | `25` | Proxies raced in parallel per wave. Only `GET`, `HEAD` and `OPTIONS` race. Other methods try one proxy at a time. |
| `proxyRequestTimeoutMs` | `4000` | Maximum time per proxy attempt in ms. If `timeout` is also set, the lower of the two is used. |

How it behaves:

- **Fail-closed.** If every attempt fails, `fetch` throws an error such as `All proxy attempts failed (tried 25: 20 dead, 5 blocked by target)`. It never falls back to a direct connection, because that would leak your real IP.
- **Ignored with `proxyUrl`.** If you pass your own `proxyUrl`, `useInbuiltProxy` has no effect.
- **No HTTP/3.** Proxies do not work with `http3`, so do not combine them.
- **Status classification.** `407`, `502`, `503` and `504` mean the proxy is dead and it is dropped. `401`, `403` and `429` mean the target blocked it, so that proxy is skipped for that host only.
- **Per-host memory.** Proxies that succeed for a host are tried first on later requests to that host.
- **Shared and cached.** The pool is shared by all `Client` instances. Working proxies are cached in Redis for 1 hour.
- **Debugging.** Use `Client.getProxyStats()`, `Client.getWorkingProxies()` and `Client.getProxyMemory()`.

### Per-request options

`this.client.fetch(url, options)` takes `RequestInit` from `impit`. The `options` argument is required, so pass at least `{ method: 'GET' }`.

| Option | Description |
| --- | --- |
| `method` | `GET` (default), `POST`, `PUT`, `DELETE`, `PATCH`, `HEAD`, `OPTIONS` or `TRACE`. |
| `headers` | Headers for this request. They override the client-wide `headers`. |
| `body` | A string, `ArrayBuffer`, `Uint8Array`, `DataView`, `Blob`, `File`, `URLSearchParams`, `FormData` or `ReadableStream`. |
| `timeout` | Timeout for this request in ms. Overrides the client-wide `timeout`. `null` disables it. |
| `forceHttp3` | Force HTTP/3 for this request. Fails if `http3` is not enabled on the client or the server does not support it. |
| `signal` | An `AbortSignal` to cancel the request. |
| `redirect` | `'follow'` (default), `'manual'` (return the 3xx as is) or `'error'` (throw on a redirect). Overrides `followRedirects` for this request. |

The response is an `ImpitResponse`, which mirrors the Fetch API: `status`, `statusText`, `ok`, `headers`, `url` (the final URL after redirects), and `text()`, `json()`, `arrayBuffer()`, `bytes()` and `body`. A body can only be read once.

## Routes and docs

Routes live in `src/routes/`.

1. Add a routes file with the same validation, caching and error handling as the existing ones.
2. Register it under its own `/api/<name>` prefix.
3. Add tests for each public method.