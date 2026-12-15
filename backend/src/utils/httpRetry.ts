import { logger } from '../config/logger';

export interface RetryOptions {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs?: number;
  context?: string;
  onRetry?: (attempt: number, delayMs: number, error: any) => void;
}

const TRANSIENT_NETWORK_CODES = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'ECONNABORTED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ERR_NETWORK',
  'ENETUNREACH',
  'EHOSTUNREACH'
]);

const TRANSIENT_HTTP_STATUSES = new Set([429, 500, 502, 503, 504]);

/**
 * Classifies whether an error is transient and safe to retry.
 * Permanent errors (400, 401, 403, 404, 422, etc.) return false.
 */
export function isTransientHttpError(error: any): boolean {
  if (!error) return false;

  const status = error.response?.status;
  if (typeof status === 'number') {
    return TRANSIENT_HTTP_STATUSES.has(status);
  }

  // Network/timeout errors without an HTTP response
  if (error.code && TRANSIENT_NETWORK_CODES.has(String(error.code).toUpperCase())) {
    return true;
  }

  if (typeof error.message === 'string' && /timeout|network error|socket hang up/i.test(error.message)) {
    return true;
  }

  return false;
}

/**
 * Parses an HTTP Retry-After header (seconds or HTTP-date) into milliseconds,
 * bounded by maxDelayMs.
 */
export function parseRetryAfterMs(retryAfterHeader: unknown, fallbackMs: number, maxDelayMs = 30000): number {
  if (!retryAfterHeader) return Math.min(fallbackMs, maxDelayMs);

  const raw = Array.isArray(retryAfterHeader) ? retryAfterHeader[0] : String(retryAfterHeader);
  const trimmed = raw.trim();

  // Numeric seconds (e.g. "2")
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const secs = parseFloat(trimmed);
    if (!isNaN(secs) && secs >= 0) {
      return Math.min(Math.round(secs * 1000), maxDelayMs);
    }
  }

  // HTTP-date (e.g. "Wed, 21 Oct 2026 07:28:00 GMT")
  const parsedDate = Date.parse(trimmed);
  if (!isNaN(parsedDate)) {
    const deltaMs = parsedDate - Date.now();
    if (deltaMs > 0) {
      return Math.min(deltaMs, maxDelayMs);
    }
  }

  return Math.min(fallbackMs, maxDelayMs);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Executes an async operation with exponential backoff retry on transient errors.
 * Respects HTTP 429 Retry-After headers and enforces maxRetries.
 */
export async function executeWithRetry<T>(
  operation: () => Promise<T>,
  options: RetryOptions
): Promise<T> {
  const maxRetries = Math.max(0, options.maxRetries);
  const maxDelayMs = options.maxDelayMs ?? 30000;
  const context = options.context || 'HttpRetry';

  let attempt = 0;

  while (true) {
    try {
      return await operation();
    } catch (error: any) {
      const transient = isTransientHttpError(error);
      if (!transient || attempt >= maxRetries) {
        throw error;
      }

      attempt += 1;
      const exponentialDelay = Math.min(options.baseDelayMs * Math.pow(2, attempt - 1), maxDelayMs);
      const retryAfterHeader = error.response?.headers?.['retry-after'] ?? error.response?.headers?.['Retry-After'];
      const delayMs =
        error.response?.status === 429 && retryAfterHeader
          ? parseRetryAfterMs(retryAfterHeader, exponentialDelay, maxDelayMs)
          : exponentialDelay;

      const statusLabel = error.response?.status ? `HTTP ${error.response.status}` : error.code || 'TRANSIENT_ERROR';
      logger.warn(
        `Transient error (${statusLabel}). Retrying attempt ${attempt}/${maxRetries} after ${delayMs}ms`,
        context
      );

      options.onRetry?.(attempt, delayMs, error);
      await sleep(delayMs);
    }
  }
}
