import { type DestinationStream, type Logger, pino } from 'pino';

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** These can carry the Tailscale identity. */
const PRIVATE_FIELDS = ['headers', 'rawHeaders', 'rawPacket'];

export type ServiceName = 'api' | 'worker' | 'import';

/** The only way to create a logger, so that the same protection applies to every process and level. */
export function createLogger(name: ServiceName, level: LogLevel = 'info', destination?: DestinationStream): Logger {
  return pino(
    {
      name,
      level,
      serializers: { err: describeError },
      // A second barrier, for details logged under any other name.
      redact: PRIVATE_FIELDS.flatMap((field) => [field, `*.${field}`]),
    },
    destination ?? pino.destination(1),
  );
}

/**
 * Keeps only known fields. Errors can have any others: Node adds the raw bytes of a malformed
 * request, with every header, and other libraries add addresses that contain keys.
 */
function describeError(error: unknown): object {
  if (!(error instanceof Error)) return { type: typeof error, message: 'Something that is not an Error was thrown' };
  return {
    type: typeOf(error),
    // Only the error's own text. The stack holds the same message and the places in the code.
    message: error.message,
    stack: error.stack,
    ...codeOf(error),
    ...(error.cause === undefined ? {} : { cause: describeCause(error.cause, 1) }),
    ...(error instanceof AggregateError ? { errors: error.errors.map(describeError) } : {}),
  };
}

/**
 * Causes come from libraries, whose messages can quote what they read: a JSON error quotes the text it
 * could not parse. Only their type and code are kept.
 */
function describeCause(cause: unknown, depth: number): object {
  if (!(cause instanceof Error)) return { type: typeof cause };
  return {
    type: typeOf(cause),
    ...codeOf(cause),
    ...(cause.cause === undefined || depth >= 5 ? {} : { cause: describeCause(cause.cause, depth + 1) }),
  };
}

const typeOf = (error: Error) => (typeof error.constructor === 'function' ? error.constructor.name : error.name);
const codeOf = (error: Error) => ('code' in error && (typeof error.code === 'string' || typeof error.code === 'number') ? { code: error.code } : {});
