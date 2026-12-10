import type { FastifyReply } from 'fastify';

type ErrorCode = 'unauthenticated' | 'forbidden' | 'invalid_request' | 'not_found' | 'internal_error';

/** The one error format of the API. */
export function sendError(reply: FastifyReply, status: number, code: ErrorCode, message: string): FastifyReply {
  return reply.code(status).send({ error: { code, message } });
}
