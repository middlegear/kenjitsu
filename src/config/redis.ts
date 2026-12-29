import 'dotenv/config';
import { Redis } from 'ioredis';
import { LRUCache } from 'lru-cache';

const { REDIS_HOST: host, REDIS_PASSWORD: password } = process.env;
const HOUR_MS = 3_600_000;
const max = Number(process.env.MEMORY_MAX_ENTRIES ?? 1000);
if (!Number.isSafeInteger(max) || max <= 0) {
  throw new RangeError('MEMORY_MAX_ENTRIES must be a positive integer');
}

const memory = new LRUCache<string, string>({
  max,
  maxSize: 16 * 1024 * 1024,
  sizeCalculation: (value, key) => 2 * (value.length + key.length),
});
const pending = new Map<string, Promise<string | null>>();
export const redis =
  host && password
    ? new Redis({
        host,
        password,
        port: Number(process.env.REDIS_PORT) || 6379,
        tls: {},
        lazyConnect: true,
        maxRetriesPerRequest: 3,
        enableReadyCheck: true,
      })
    : null;

function report(operation: string, error: unknown) {
  console.error(`Redis ${operation} failed`, error instanceof Error ? error.message : error);
}

redis?.on('error', error => report('connection', error));

export async function checkRedis(): Promise<void> {
  if (!redis) {
    console.warn('Redis disabled. Using in-memory cache only.');
    return;
  }
  try {
    if (redis.status === 'wait' || redis.status === 'end') await redis.connect();
  } catch (error) {
    report('health check', error);
  }
}

/** Zero disables expiration. Entries can still be evicted. */
export async function redisSetCache<T>(key: string, value: T, ttlInHours = 1): Promise<void> {
  const ttl = Math.ceil(ttlInHours * HOUR_MS);
  if (ttlInHours < 0 || !Number.isSafeInteger(ttl)) {
    throw new RangeError('Invalid cache TTL');
  }
  const data = JSON.stringify(value);
  if (data === undefined) throw new TypeError('Cache values must be JSON serializable');

  pending.delete(key);
  memory.set(key, data, { ttl });
  if (!redis) return;
  try {
    if (ttl === 0) await redis.set(key, data);
    else await redis.set(key, data, 'PX', ttl);
  } catch (error) {
    report('write', error);
  }
}

async function readRedis(client: Redis, key: string, current: () => boolean): Promise<string | null> {
  try {
    const start = Date.now();

    const data = await client.get(key);
    if (data === null) return null;
    const remaining = await client.pttl(key);
    if (remaining !== -1 && remaining <= 0) return null;
    JSON.parse(data);
    const ttl = remaining === -1 ? 0 : remaining - Math.max(0, Date.now() - start);

    if (current() && (remaining === -1 || ttl > 0)) {
      memory.set(key, data, { ttl });
    }
    return data;
  } catch (error) {
    report('read', error);
    return null;
  }
}

export async function redisGetCache<T>(key: string): Promise<T | null> {
  const local = memory.get(key);
  if (local !== undefined) {
    return JSON.parse(local) as T;
  }
  if (!redis) return null;

  let request = pending.get(key);
  if (!request) {
    request = readRedis(redis, key, () => pending.get(key) === request);
    pending.set(key, request);
  }
  try {
    const data = await request;
    return data === null ? null : (JSON.parse(data) as T);
  } finally {
    if (pending.get(key) === request) pending.delete(key);
  }
}

/** With no key, clears the entire selected Redis database. */
export async function purgeCache(key?: string): Promise<void> {
  if (key === undefined) {
    pending.clear();
    memory.clear();
  } else {
    memory.delete(key);
    pending.delete(key);
  }
  if (!redis) return;
  try {
    if (key === undefined) await redis.flushdb();
    else await redis.del(key);
  } catch (error) {
    report('purge', error);
  }
}
