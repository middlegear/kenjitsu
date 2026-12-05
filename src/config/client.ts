import { Impit } from 'impit';
import PQueue from 'p-queue';
import type { ImpitOptions, ImpitResponse, RequestInit } from 'impit';
import { redisGetCache, redisSetCache } from './redis.js';

export interface ClientOptions extends ImpitOptions {
  /**
   * Route all requests through a rotating pool of free public HTTP proxies.
   * Fail-closed: never falls back to a direct connection.
   * Ignored if you pass your own `proxyUrl`.
   */
  useInbuiltProxy?: boolean;
  /** Max distinct proxies to try for one request. Default: 25. */
  maxProxyAttempts?: number;
  /** How many proxies race in parallel. Only GET/HEAD/OPTIONS. Default: 10. */
  proxyRaceSize?: number;
  /** Max time per proxy attempt, in ms. Default: 5000. */
  proxyRequestTimeoutMs?: number;
  /** Optional request throttling. */
  rateLimit?: {
    requestsPerInterval?: number;
    intervalMs?: number;
    concurrency?: number;
  };
}

export interface ProxyStat {
  proxy: string;
  ok: number;
  blocked: number;
  dead: number;
  lastUsed?: string;
}

const PROXY_CACHE_KEY = 'proxy:good';
const PROXY_CACHE_TTL_HOURS = 0.5;

const PROXY_SOURCES: { label: string; url: string }[] = [
  {
    label: 'proxyscrape',
    url: 'https://api.proxyscrape.com/v2/?request=displayproxies&protocol=http&timeout=5000&country=US,DE,GB,CA&ssl=yes&anonymity=elite',
  },
  {
    label: 'monosans',
    url: 'https://raw.githubusercontent.com/monosans/proxy-list/main/proxies/http.txt',
  },
];

const PROXY_RE = /^[\w.-]+:\d{2,5}$/;

const MIN_REFETCH_MS = 60_000;
const MAX_WINNERS_PER_HOST = 10;

const DEAD_STATUS = new Set([407, 502, 503, 504]);
const BLOCKED_STATUS = new Set([401, 403, 429]);
const RACEABLE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      v => (clearTimeout(t), resolve(v)),
      e => (clearTimeout(t), reject(e)),
    );
  });

function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const hostOf = (url: string | URL): string => {
  try {
    return new URL(url.toString()).host;
  } catch {
    return String(url);
  }
};

const shortUrl = (url: string | URL): string => {
  try {
    const u = new URL(url.toString());
    return u.host + u.pathname;
  } catch {
    return String(url);
  }
};

const shortError = (err: unknown): string => {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.replace(/\s+/g, ' ').slice(0, 140);
};

class ProxyPool {
  private candidates: string[] = [];
  private good: string[] = [];
  private cursor = -1;
  private lastFetch = 0;
  private loading?: Promise<void>;
  private stats = new Map<string, ProxyStat>();
  private hydrated = false;

  private winners = new Map<string, string[]>();
  private hostBlocked = new Map<string, Set<string>>();

  private stat(proxy: string): ProxyStat {
    let s = this.stats.get(proxy);
    if (!s) {
      s = { proxy, ok: 0, blocked: 0, dead: 0 };
      this.stats.set(proxy, s);
    }
    return s;
  }

  record(proxy: string, kind: 'ok' | 'blocked' | 'dead'): void {
    const s = this.stat(proxy);
    s[kind]++;
    s.lastUsed = new Date().toISOString();
  }

  getStats(): ProxyStat[] {
    return [...this.stats.values()].sort((a, b) => b.ok - a.ok);
  }

  getWorking(): string[] {
    return [...this.good];
  }

  rememberWinner(host: string, proxy: string): void {
    const list = (this.winners.get(host) ?? []).filter(p => p !== proxy);
    list.unshift(proxy);
    this.winners.set(host, list.slice(0, MAX_WINNERS_PER_HOST));
    this.hostBlocked.get(host)?.delete(proxy);
  }

  markBlocked(host: string, proxy: string): void {
    let set = this.hostBlocked.get(host);
    if (!set) this.hostBlocked.set(host, (set = new Set()));
    set.add(proxy);
    const w = this.winners.get(host);
    if (w)
      this.winners.set(
        host,
        w.filter(p => p !== proxy),
      );
  }

  isBlocked(host: string, proxy: string): boolean {
    return this.hostBlocked.get(host)?.has(proxy) ?? false;
  }

  getMemory(): Record<string, { winners: string[]; blocked: string[] }> {
    const hosts = new Set([...this.winners.keys(), ...this.hostBlocked.keys()]);
    const out: Record<string, { winners: string[]; blocked: string[] }> = {};
    for (const h of hosts) {
      out[h] = {
        winners: [...(this.winners.get(h) ?? [])],
        blocked: [...(this.hostBlocked.get(h) ?? [])],
      };
    }
    return out;
  }

  private async hydrate(): Promise<void> {
    if (this.hydrated) return;
    this.hydrated = true;

    try {
      const stored = await redisGetCache<string[]>(PROXY_CACHE_KEY);
      if (!Array.isArray(stored)) return;
      for (const p of stored) {
        if (typeof p === 'string' && PROXY_RE.test(p) && !this.good.includes(p)) {
          this.good.push(p);
        }
      }
    } catch {
      // fail-soft: broken cache must never block requests
    }
  }

  private persist(): void {
    void redisSetCache(PROXY_CACHE_KEY, [...this.good], PROXY_CACHE_TTL_HOURS).catch(() => {});
  }

  private async loadLists(): Promise<void> {
    this.loading ??= (async () => {
      const results = await Promise.allSettled(
        PROXY_SOURCES.map(async ({ url }) => {
          const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
          if (!res.ok) throw new Error(String(res.status));
          return (await res.text())
            .split(/\r?\n/)
            .map(l => l.trim().replace(/^https?:\/\//, ''))
            .filter(p => PROXY_RE.test(p));
        }),
      );

      const all = new Set<string>();
      for (const r of results) {
        if (r.status === 'fulfilled') for (const p of r.value) all.add(p);
      }

      const known = new Set([...this.good, ...this.stats.keys()]);
      this.candidates = shuffle([...all].filter(p => !known.has(p)));
      this.lastFetch = Date.now();
    })().finally(() => (this.loading = undefined));
    return this.loading;
  }

  private nextCandidate(exclude: Set<string>): string | null {
    const g = this.good.length;
    for (let i = 0; i < g; i++) {
      this.cursor = (this.cursor + 1) % g;
      const p = this.good[this.cursor];
      if (!exclude.has(p)) return p;
    }
    while (this.candidates.length > 0) {
      const p = this.candidates.pop()!;
      if (!exclude.has(p)) return p;
    }
    return null;
  }

  async pick(host: string, n: number, exclude: Set<string>): Promise<string[]> {
    await this.hydrate();

    const out: string[] = [];
    const skip = new Set(exclude);

    for (const p of this.winners.get(host) ?? []) {
      if (out.length >= n) break;
      if (skip.has(p)) continue;
      out.push(p);
      skip.add(p);
    }

    while (out.length < n) {
      let p = this.nextCandidate(skip);
      if (!p) {
        if (this.lastFetch && Date.now() - this.lastFetch < MIN_REFETCH_MS) break;
        await this.loadLists();
        p = this.nextCandidate(skip);
        if (!p) break;
      }
      skip.add(p);
      if (this.isBlocked(host, p)) continue;
      out.push(p);
    }
    return out;
  }

  promote(proxy: string): void {
    if (this.good.includes(proxy)) return;
    this.good.push(proxy);
    this.persist();
  }

  remove(proxy: string, reason: string): void {
    void reason;
    const idx = this.good.indexOf(proxy);
    if (idx !== -1) {
      this.good.splice(idx, 1);
      if (idx <= this.cursor) this.cursor--;
      this.persist();
    }
    for (const [host, list] of this.winners) {
      this.winners.set(
        host,
        list.filter(p => p !== proxy),
      );
    }
  }
}

const sharedPool = new ProxyPool();

type Outcome =
  | { kind: 'ok'; proxy: string; res: ImpitResponse; ms: number }
  | { kind: 'blocked'; proxy: string; status: number; ms: number }
  | { kind: 'dead'; proxy: string; reason: string }
  | { kind: 'aborted'; proxy: string };

interface AttemptStats {
  dead: number;
  blocked: number;
  lastError?: string;
}

export class Client {
  private readonly impit: Impit;
  private readonly impitConfig: ImpitOptions;
  private readonly queue?: PQueue;
  private readonly useInbuiltProxy: boolean;
  private readonly maxProxyAttempts: number;
  private readonly proxyRaceSize: number;
  private readonly proxyRequestTimeoutMs: number;
  private readonly proxiedClients = new Map<string, Impit>();

  constructor(options: ClientOptions = {}) {
    const { rateLimit, useInbuiltProxy, maxProxyAttempts, proxyRaceSize, proxyRequestTimeoutMs, ...rest } = options;

    this.impitConfig = { ignoreTlsErrors: false, ...rest };
    this.impit = new Impit(this.impitConfig);
    this.useInbuiltProxy = !!useInbuiltProxy && !this.impitConfig.proxyUrl;
    this.maxProxyAttempts = maxProxyAttempts ?? 25;
    this.proxyRaceSize = Math.max(1, proxyRaceSize ?? 25);
    this.proxyRequestTimeoutMs = proxyRequestTimeoutMs ?? 4_000;

    if (rateLimit) {
      this.queue = new PQueue({
        intervalCap: rateLimit.requestsPerInterval ?? 1,
        interval: rateLimit.intervalMs ?? 1000,
        concurrency: rateLimit.concurrency ?? 1,
        carryoverIntervalCount: false,
      });
    }
  }

  public static getProxyStats(): ProxyStat[] {
    return sharedPool.getStats();
  }

  public static getWorkingProxies(): string[] {
    return sharedPool.getWorking();
  }

  public static getProxyMemory(): Record<string, { winners: string[]; blocked: string[] }> {
    return sharedPool.getMemory();
  }

  public async fetch(url: string | URL, options: RequestInit): Promise<ImpitResponse> {
    const run = () => this.rawFetch(url, options);
    if (this.queue) return this.queue.add(run) as Promise<ImpitResponse>;
    return run();
  }

  private rawFetch(url: string | URL, options: RequestInit): Promise<ImpitResponse> {
    return this.useInbuiltProxy ? this.fetchViaProxy(url, options) : this.impit.fetch(url, options);
  }

  private clientFor(proxy: string): Impit {
    let c = this.proxiedClients.get(proxy);
    if (!c) {
      const configured = this.impitConfig.timeout ?? this.proxyRequestTimeoutMs;
      c = new Impit({
        ...this.impitConfig,
        timeout: Math.min(configured, this.proxyRequestTimeoutMs),
        proxyUrl: `http://${proxy}`,
      });
      this.proxiedClients.set(proxy, c);
    }
    return c;
  }

  private async fetchViaProxy(url: string | URL, options: RequestInit): Promise<ImpitResponse> {
    const method = (options?.method ?? 'GET').toUpperCase();
    const host = hostOf(url);
    const target = `${method} ${shortUrl(url)}`;
    const raceSize = RACEABLE_METHODS.has(method) ? this.proxyRaceSize : 1;

    const tried = new Set<string>();
    const stats: AttemptStats = { dead: 0, blocked: 0 };

    while (tried.size < this.maxProxyAttempts) {
      const wanted = Math.min(raceSize, this.maxProxyAttempts - tried.size);
      const wave = await sharedPool.pick(host, wanted, tried);
      if (wave.length === 0) break;
      wave.forEach(p => tried.add(p));

      const res = await this.raceWave(wave, url, options, host, target, stats);
      if (res) return res;
    }

    // No direct fallback: that would leak the caller's real IP.
    throw new Error(
      `All proxy attempts failed (tried ${tried.size}: ${stats.dead} dead, ${stats.blocked} blocked by target)` +
        (stats.lastError ? `. Last error: ${stats.lastError}` : ''),
    );
  }

  private raceWave(
    wave: string[],
    url: string | URL,
    options: RequestInit,
    host: string,
    _target: string,
    stats: AttemptStats,
  ): Promise<ImpitResponse | null> {
    return new Promise(resolve => {
      const controllers = wave.map(() => new AbortController());
      let settled = false;
      let pending = wave.length;

      const finishIfEmpty = () => {
        if (--pending === 0 && !settled) resolve(null);
      };

      wave.forEach((proxy, i) => {
        this.attempt(proxy, url, options, controllers[i].signal).then(o => {
          if (settled) return; // lost the race

          switch (o.kind) {
            case 'ok': {
              settled = true;
              sharedPool.record(o.proxy, 'ok');
              sharedPool.rememberWinner(host, o.proxy);
              sharedPool.promote(o.proxy);
              controllers.forEach((c, j) => j !== i && c.abort());
              resolve(o.res);
              return;
            }
            case 'blocked': {
              stats.blocked++;
              stats.lastError = `Target returned ${o.status} via ${o.proxy}`;
              sharedPool.record(o.proxy, 'blocked');
              sharedPool.markBlocked(host, o.proxy);
              break;
            }
            case 'dead': {
              stats.dead++;
              stats.lastError = o.reason;
              sharedPool.record(o.proxy, 'dead');
              this.drop(o.proxy, o.reason);
              break;
            }
            case 'aborted':
              break;
          }
          finishIfEmpty();
        });
      });
    });
  }

  private async attempt(proxy: string, url: string | URL, options: RequestInit, signal: AbortSignal): Promise<Outcome> {
    const start = Date.now();
    const userSignal = (options as { signal?: AbortSignal } | undefined)?.signal;
    const combined = userSignal ? AbortSignal.any([signal, userSignal]) : signal;

    try {
      const res = await withTimeout(
        this.clientFor(proxy).fetch(url, { ...options, signal: combined } as RequestInit),
        this.proxyRequestTimeoutMs + 1000,
      );
      const ms = Date.now() - start;
      if (DEAD_STATUS.has(res.status)) return { kind: 'dead', proxy, reason: `status ${res.status}` };
      if (BLOCKED_STATUS.has(res.status)) return { kind: 'blocked', proxy, status: res.status, ms };
      return { kind: 'ok', proxy, res, ms };
    } catch (err) {
      if (signal.aborted) return { kind: 'aborted', proxy };
      return { kind: 'dead', proxy, reason: shortError(err) };
    }
  }

  private drop(proxy: string, reason: string): void {
    sharedPool.remove(proxy, reason);
    this.proxiedClients.delete(proxy);
  }
}
