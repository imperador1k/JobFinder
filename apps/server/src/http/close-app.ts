import type { FastifyInstance } from 'fastify';

/**
 * Lets requests in progress finish, then drops whatever is still connected. Without the limit,
 * a connection that never sends a complete request would keep the process from stopping.
 */
export async function closeApp(app: FastifyInstance, graceMs = 5000): Promise<void> {
  const timer = setTimeout(() => app.server.closeAllConnections(), graceMs);
  try {
    await app.close();
  } finally {
    clearTimeout(timer);
  }
}
