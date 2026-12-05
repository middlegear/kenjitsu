import 'dotenv/config';
import { Redis } from 'ioredis';
import { LRUCache } from 'lru-cache';

const port = Number(process.env.REDIS_PORT) || 6379;
const host = process.env.REDIS_HOST;
const password = process.env.REDIS_PASSWORD;

const isRedisEnabled = Boolean(host && password);

let redisInstance: Redis | null = null;

function initRedis() {
  if (!isRedisEnabled) return null;
  if (!redisInstance) {
    redisInstance = new Redis({
      host,
      port,
      password,
      tls: {},
      lazyConnect: true,
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
    });

    redisInstance.on('connect', () => console.log('🟢 Redis connected'));
    redisInstance.on('error', err => console.error('🔴 Redis error:', err.message));
    redisInstance.on('end', () => console.log('🟡 Redis connection closed'));
  }
  return redisInstance;
}

const redis = initRedis();

export async function checkRedis() {
  if (!redis) {
    console.warn('⚠️ Redis is disabled (missing environment variables). Using in-memory cache only.');
    return;
  }

  try {
    if (redis.status === 'wait' || redis.status === 'end') {
      await redis.connect();
    }
  } catch (err) {
    console.error('❌ Redis Connection Failed:', err);
  }
}

const DEFAULT_CACHE_EXPIRY_HOURS = 1;
const MEMORY_MAX_ENTRIES = 100;

const memoryCache = new LRUCache<string, string>({ max: MEMORY_MAX_ENTRIES });

const HOUR_MS = 3_600_000;

/**
 * Sets a value in the cache (in-memory, plus Redis when configured).
 * @param key your key to set cache
 * @param value the data you want cached
 * @param ttlInHours Set cache expiry in hours. Use 0 for permanent storage (default = 1 hour)
 */
async function redisSetCache<T>(key: string, value: T, ttlInHours: number = DEFAULT_CACHE_EXPIRY_HOURS): Promise<void> {
  const stringValue = JSON.stringify(value);

  // lru-cache: ttl 0 = no expiry (still subject to LRU eviction at max entries)
  memoryCache.set(key, stringValue, { ttl: ttlInHours * HOUR_MS });
  console.log(
    ttlInHours === 0
      ? `Data stored permanently in memory (Key: ${key})`
      : `Data stored in memory with TTL (Key: ${key}, TTL: ${ttlInHours} hours)`,
  );

  if (!redis) return;

  try {
    if (ttlInHours === 0) {
      await redis.set(key, stringValue);
      console.log(`Data stored permanently in Redis (Key: ${key})`);
    } else {
      await redis.set(key, stringValue, 'EX', Math.ceil(ttlInHours * 3600));
      console.log(`Data stored in Redis with TTL (Key: ${key}, TTL: ${ttlInHours} hours)`);
    }
  } catch (error) {
    console.error(`Redis set failed (Key: ${key}):`, error instanceof Error ? error.message : error);
  }
}

/**
 * Retrieves a value from the cache (memory first, then Redis when configured).
 * @param key your key to retrieve data
 */
async function redisGetCache<T>(key: string): Promise<T | null> {
  const local = memoryCache.get(key);
  if (local !== undefined) {
    console.log(`Cache hit (memory) - Key: ${key}`);
    return JSON.parse(local) as T;
  }

  if (!redis) {
    console.log(`Cache miss - Key: ${key}`);
    return null;
  }

  try {
    const data = await redis.get(key);

    if (data === null) {
      console.log(`Cache miss - Key: ${key}`);
      return null;
    }

    const remainingMs = await redis.pttl(key);
    if (remainingMs === -2) {
      console.log(`Cache miss - Key: ${key}`);
      return null;
    }
    memoryCache.set(key, data, { ttl: remainingMs > 0 ? remainingMs : 0 });

    console.log(`Cache hit (Redis) - Key: ${key}`);
    return JSON.parse(data) as T;
  } catch (error) {
    console.error(`Redis get failed (Key: ${key}):`, error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Purges a specific key or the entire cache (memory + Redis when configured).
 */
async function purgeCache(key?: string): Promise<void> {
  if (key) memoryCache.delete(key);
  else memoryCache.clear();

  if (!redis) return;

  try {
    if (key) {
      await redis.del(key);
      console.log(`Cache cleared for key: ${key}`);
    } else {
      await redis.flushdb();
      console.log('Entire cache has been purged');
    }
  } catch (error) {
    console.error('Redis purge failed:', error instanceof Error ? error.message : error);
  }
}

export { redis, redisGetCache, redisSetCache, purgeCache };
