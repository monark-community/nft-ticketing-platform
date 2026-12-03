import { inspect } from 'util';
import { createLogger, format, transports } from 'winston';

const { combine, timestamp, colorize, printf, errors } = format;

// Callers log a cause as logger.error('...', { error: err }); print it after the message so the
// stack isn't lost. The old format only printed `stack`, which most calls don't set.
export function logDetail(value: unknown): string {
  if (value instanceof Error) return value.stack ?? value.message;
  if (typeof value === 'string') return value;
  if (value === undefined || value === null) return '';
  return inspect(value, { depth: 4, breakLength: Infinity });
}

const logFormat = printf(({ level, message, timestamp, stack, error }) => {
  const details = [typeof stack === 'string' ? stack : '', logDetail(error)]
    .filter((detail) => detail.length > 0)
    .join('\n');
  return details
    ? `${timestamp} [${level}]: ${message}\n${details}`
    : `${timestamp} [${level}]: ${message}`;
});

const logger = createLogger({
  level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
  // Keep test output readable
  silent: process.env.NODE_ENV === 'test',
  format: combine(
    errors({ stack: true }),
    timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    colorize(),
    logFormat
  ),
  transports: [new transports.Console()],
});

export default logger;
