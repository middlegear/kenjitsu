import { Impit } from 'impit';
import PQueue from 'p-queue';
import type { ImpitOptions, ImpitResponse, RequestInit } from 'impit';

export interface ClientOptions extends ImpitOptions {
  /**
   * Route all requests through a rotating pool of free public HTTP proxies.
   * Fail-closed: if no proxy works, the request throws instead of falling
   * back to a direct connection (which would reveal your real IP).
   * Ignored if you pass your own `proxyUrl`.
   */
  useInbuiltProxy?: boolean;
  /** How many different proxies to try per request (default 5). */
  maxProxyAttempts?: number;
  rateLimit?: {
    requestsPerInterval?: number;
    intervalMs?: number;
    concurrency?: number;
  };
}

const PROXY_SOURCES: { url: string; split: RegExp }[] = [
  {
    url: 'https://api.proxyscrape.com/v2/?request=displayproxies&protocol=http&timeout=5000&country=US,DE,GB,CA&ssl=yes&anonymity=elite',
    split: /\r?\n/,
  },
  {
    url: 'https://raw.githubusercontent.com/monosans/proxy-list/main/proxies/http.txt',
    split: /\r?\n/,
  },
];

const PROXY_TTL_MS = 5 * 60 * 1000;
const RETRYABLE_STATUS = new Set([401, 403, 407, 429, 502, 503, 504]);

/** Shared across all Client instances so we only scrape the lists once. */
class ProxyPool {
  private proxies: string[] = [];
  private lastFetch = 0;
  private refreshing?: Promise<void>;

  private async refresh(): Promise<void> {
    for (const source of PROXY_SOURCES) {
      try {
        const res = await fetch(source.url, { signal: AbortSignal.timeout(6000) });
        if (!res.ok) continue;
        const list = (await res.text())
          .split(source.split)
          .map(p => p.trim())
          .filter(p => /^[\w.-]+:\d{2,5}$/.test(p));
        if (list.length > 0) {
          this.proxies = list;
          this.lastFetch = Date.now();
          return;
        }
      } catch {
        // try next source
      }
    }
  }

  async pick(): Promise<string | null> {
    const stale = Date.now() - this.lastFetch > PROXY_TTL_MS;
    if (this.proxies.length === 0 || stale) {
      this.refreshing ??= this.refresh().finally(() => (this.refreshing = undefined));
      await this.refreshing;
    }
    if (this.proxies.length === 0) return null;
    const top = Math.min(this.proxies.length, 30);
    return this.proxies[Math.floor(Math.random() * top)];
  }

  remove(proxy: string): void {
    this.proxies = this.proxies.filter(p => p !== proxy);
  }
}

const sharedPool = new ProxyPool();

export class Client {
  private impit: Impit;
  private readonly impitConfig: ImpitOptions;
  private readonly queue?: PQueue;
  private readonly useInbuiltProxy: boolean;
  private readonly maxProxyAttempts: number;

  private activeProxy: string | null = null;
  private proxiedImpit: Impit | null = null;

  constructor(options: ClientOptions = {}) {
    const { rateLimit, useInbuiltProxy, maxProxyAttempts, ...impitConfig } = options;

    this.impitConfig = impitConfig;
    this.impit = new Impit(impitConfig);

    this.useInbuiltProxy = !!useInbuiltProxy && !impitConfig.proxyUrl;
    this.maxProxyAttempts = maxProxyAttempts ?? 5;

    if (rateLimit) {
      this.queue = new PQueue({
        intervalCap: rateLimit.requestsPerInterval ?? 1,
        interval: rateLimit.intervalMs ?? 1000,
        concurrency: rateLimit.concurrency ?? 1,
        carryoverIntervalCount: false,
      });
    }
  }

  public async fetch(url: string | URL, options: RequestInit): Promise<ImpitResponse> {
    const run = () => (this.useInbuiltProxy ? this.fetchViaProxy(url, options) : this.impit.fetch(url, options));

    if (this.queue) {
      return this.queue.add(run) as Promise<ImpitResponse>;
    }
    return run();
  }

  private async fetchViaProxy(url: string | URL, options: RequestInit): Promise<ImpitResponse> {
    let lastError: unknown;

    for (let attempt = 0; attempt < this.maxProxyAttempts; attempt++) {
      if (!this.activeProxy || !this.proxiedImpit) {
        const proxy = await sharedPool.pick();
        if (!proxy) break;
        this.activeProxy = proxy;
        this.proxiedImpit = new Impit({ ...this.impitConfig, proxyUrl: `http://${proxy}` });
      }

      try {
        const res = await this.proxiedImpit.fetch(url, options);
        if (!RETRYABLE_STATUS.has(res.status)) return res;
        lastError = new Error(`Proxy ${this.activeProxy} returned status ${res.status}`);
      } catch (err) {
        lastError = err;
      }

      // Bad proxy: drop it and rotate on the next loop iteration.
      sharedPool.remove(this.activeProxy);
      this.activeProxy = null;
      this.proxiedImpit = null;
    }

    // Deliberately NO direct fallback, that would leak your real IP.
    throw new Error(`All proxy attempts failed${lastError instanceof Error ? `: ${lastError.message}` : ''}`);
  }
}
