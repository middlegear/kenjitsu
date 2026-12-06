import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { redis } from '../config/redis.js';

const ABUSE_STATUS_CODES = new Set([400, 403, 404]);
const MAX_ABUSE_HITS = 10;
const WINDOW_SECONDS = 60 * 60 * 2;
const BAN_SECONDS = 60 * 60 * 12;

function getClientIp(request: FastifyRequest): string {
  const cfIp = request.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();

  const xff = request.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }

  return request.ip;
}

export async function registerAbuseBan(app: FastifyInstance) {
  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!redis || redis.status !== 'ready') return;

    const ip = getClientIp(request);
    try {
      const banned = await redis.get(`ban:ip:${ip}`);
      if (banned) {
        return reply.code(403).send({
          error: 'Forbidden',
          message: 'Nuhh Uhh touch grass',
        });
      }
    } catch (err) {
      request.log.error({ err, ip }, 'Redis ban check failed');
    }
  });

  app.addHook('onResponse', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!redis || redis.status !== 'ready') return;
    if (!ABUSE_STATUS_CODES.has(reply.statusCode)) return;

    const ip = getClientIp(request);
    const hitsKey = `abuse:hits:${ip}`;
    const banKey = `ban:ip:${ip}`;

    try {
      const alreadyBanned = await redis.get(banKey);
      if (alreadyBanned) return;

      const hits = await redis.incr(hitsKey);
      if (hits === 1) {
        await redis.expire(hitsKey, WINDOW_SECONDS);
      }

      if (hits > MAX_ABUSE_HITS) {
        await redis.set(banKey, '1', 'EX', BAN_SECONDS);
        await redis.del(hitsKey);
        request.log.warn(
          { ip, statusCode: reply.statusCode, windowSeconds: WINDOW_SECONDS, banSeconds: BAN_SECONDS },
          'IP banned for exceeding 400/403/404 threshold',
        );
      }
    } catch (err) {
      request.log.error({ err, ip }, 'Redis abuse counter update failed');
    }
  });
}
