import type { FastifyReply, FastifyRequest } from 'fastify';
import { sendError } from './send-error.ts';

export interface AccessRules {
  /** The only Tailscale login allowed in, in lower case. */
  allowedLogin: string;
  /** The address shown in the browser, for example https://server.example.ts.net:8444 */
  publicOrigin: string;
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Tailscale Serve removes any Tailscale-* identity header the client sent and adds the real one.
 * That is only trustworthy because the API listens on 127.0.0.1 alone, so Serve is the way in.
 *
 * Returns true when the request was rejected and answered.
 */
export function createAccessCheck({ allowedLogin, publicOrigin }: AccessRules) {
  const allowedHosts = new Set(['127.0.0.1', 'localhost', new URL(publicOrigin).hostname]);

  function findProblem({ headers, method }: FastifyRequest): { status: 401 | 403; reason: string } | null {
    // Funnel is Tailscale's public access. It must never reach this application.
    if (headers['tailscale-funnel-request'] !== undefined) return { status: 403, reason: 'funnel' };

    // Node joins repeated headers with a comma, so two identities never equal the allowed one.
    const login = String(headers['tailscale-user-login'] ?? '').trim().toLowerCase();
    if (login === '') return { status: 401, reason: 'missing identity' };
    if (login !== allowedLogin) return { status: 403, reason: 'unexpected identity' };

    // Stops a hostile site from reaching the API by pointing its own name at 127.0.0.1.
    const host = URL.parse(`http://${headers.host}`)?.hostname;
    if (host === undefined || !allowedHosts.has(host)) return { status: 403, reason: 'unexpected host' };

    // Stops other sites from using the owner's browser to change data.
    if (!SAFE_METHODS.has(method) && headers.origin !== publicOrigin) return { status: 403, reason: 'unexpected origin' };

    return null;
  }

  return function rejectUnlessAllowed(request: FastifyRequest, reply: FastifyReply): boolean {
    const problem = findProblem(request);
    if (problem === null) return false;

    // The reason is a fixed text, so the rejected identity stays out of the logs.
    request.log.warn({ reason: problem.reason }, 'Request rejected');
    if (problem.status === 401) sendError(reply, 401, 'unauthenticated', 'Open JobFinder through Tailscale.');
    else sendError(reply, 403, 'forbidden', 'This request is not allowed.');
    return true;
  };
}
