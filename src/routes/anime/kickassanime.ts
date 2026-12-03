import 'dotenv/config';

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { redisGetCache, redisSetCache } from '../../config/redis.js';
import { KickAssAnime } from '../../providers/main.js';
import { type FastifyParams, type FastifyQuery } from '../../types/base.js';

const baseUrl = process.env.KAAURL || 'https://kaa.lt';
const kaa = new KickAssAnime(baseUrl);

export default async function KAARoutes(fastify: FastifyInstance) {
  fastify.get(
    '/anime/search',

    async (request: FastifyRequest<{ Querystring: FastifyQuery }>, reply: FastifyReply) => {
      reply.header('Cache-Control', `public, s-maxage=${1 * 60 * 60}, stale-while-revalidate=300`);
      const { q } = request.query;
      if (!q) return reply.status(400).send({ error: "Missing required query param: 'q'" });
      if (q.length > 1000) return reply.status(400).send({ error: 'Query string too long' });
      const cacheKey = `kaa-search-${q}`;
      const cachedData = await redisGetCache(cacheKey);
      if (cachedData) return reply.status(200).send(cachedData);
      try {
        const result = await kaa.search(q);
        if (!result || typeof result !== 'object') {
          return reply.status(502).send({
            error: 'External provider returned an invalid response(null)',
          });
        }
        if (result.error) {
          return reply.status(result.status as number).send({ error: result.error });
        }
        if (result && Array.isArray(result.data) && result.data.length > 0) {
          await redisSetCache(cacheKey, result, 168);
        }
        return reply.status(200).send(result);
      } catch (error) {
        return reply.status(500).send(error);
      }
    },
  );

  fastify.get(
    '/anime/:id',

    async (request: FastifyRequest<{ Params: FastifyParams }>, reply: FastifyReply) => {
      reply.header('Cache-Control', `public, s-maxage=${1 * 60 * 60}, stale-while-revalidate=300`);
      const id = request.params.id;
      if (!id) {
        return reply.status(400).send({
          error: `Missing required path paramater: 'id'`,
        });
      }
      const cacheKey = `kaa-animeinfo-${id}`;
      const cachedData = await redisGetCache(cacheKey);
      if (cachedData) {
        return reply.status(200).send(cachedData);
      }
      try {
        const result = await kaa.fetchAnimeInfo(id);
        if (result.error) {
          return reply.status(result.status as number).send({ error: result.error });
        }
        if (!result || typeof result !== 'object') {
          return reply.status(502).send({
            error: 'External provider returned an invalid response(null)',
          });
        }
        if (result.data !== null && Array.isArray(result.providerEpisodes) && result.providerEpisodes.length > 0) {
          const duration = result.data.status.toLowerCase() === 'finished_airing' ? 0 : 4;
          await redisSetCache(cacheKey, result, duration);
        }
        return reply.status(200).send(result);
      } catch (error) {
        return reply.status(500).send(error);
      }
    },
  );

  //   fastify.get('/anime/:id/episodes', async (request: FastifyRequest<{ Params: FastifyParams }>, reply: FastifyReply) => {
  //     reply.header('Cache-Control', `public, s-maxage=${1 * 60 * 60}, stale-while-revalidate=300`);
  //     const id = request.params.id;
  //     if (!id) {
  //       return reply.status(400).send({
  //         error: `Missing required path paramater: 'id'`,
  //       });
  //     }
  //     const cacheKey = `anipm-episodes-${id}`;
  //     const cachedData = await redisGetCache(cacheKey);
  //     if (cachedData) {
  //       return reply.status(200).send(cachedData);
  //     }
  //     try {
  //       const result = await anipm.fetchEpisodes(Number(id));
  //       if (result.error) {
  //         return reply.status(result.status as number).send({ error: result.error });
  //       }
  //       if (!result || typeof result !== 'object') {
  //         return reply.status(502).send({
  //           error: 'External provider returned an invalid response(null)',
  //         });
  //       }
  //       if (result.data && Array.isArray(result.data) && result.data.length > 0) {
  //         await redisSetCache(cacheKey, result, 2);
  //       }
  //       return reply.status(200).send(result);
  //     } catch (error) {
  //       return reply.status(500).send(error);
  //     }
  //   });

  //   fastify.get(
  //     '/sources/:episodeId',
  //     async (request: FastifyRequest<{ Querystring: FastifyQuery; Params: FastifyParams }>, reply: FastifyReply) => {
  //       const episodeId = request.params.episodeId;
  //       const version = (request.query.version as 'sub' | 'dub') || 'sub';

  //       if (!['sub', 'dub', 'raw'].includes(version)) {
  //         return reply.status(400).send({
  //           error: `Invalid version picked: '${version}'. Expected one of 'sub','dub' or 'raw'. `,
  //         });
  //       }
  //       if (!episodeId) {
  //         return reply.status(400).send({
  //           error: `Missing required path paramater: 'episodeId'`,
  //         });
  //       }
  //       const cacheKey = `anipm-sources-${episodeId}-${version}`;
  //       const cachedData = await redisGetCache(cacheKey);
  //       if (cachedData) {
  //         return reply.status(200).send(cachedData);
  //       }
  //       try {
  //         const result = await anipm.fetchSources(episodeId, version);
  //         if (!result || typeof result !== 'object') {
  //           return reply.status(502).send({
  //             error: 'External provider returned an invalid response(null)',
  //           });
  //         }
  //         if (result.error) {
  //           return reply.status(result.status as number).send({ error: result.error });
  //         }
  //         if (result.data !== null && Array.isArray(result.data.sources) && result.data.sources.length > 0) {
  //           await redisSetCache(cacheKey, result, 1);
  //         }
  //         return reply.status(200).send(result);
  //       } catch (error) {
  //         return reply.status(500).send(error);
  //       }
  //     },
  //   );
}
