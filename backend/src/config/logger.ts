type LogLevel = 'info' | 'warn' | 'error' | 'debug';

const SENSITIVE_KEY_PATTERN =
  /^(password|passwordHash|token|accessToken|access_token|refreshToken|refresh_token|jwt|secret|authorization|apiKey|api_key|clientSecret|client_secret|OPENAI_API_KEY|AMADEUS_CLIENT_SECRET|STRIPE_SECRET_KEY|RAZORPAY_KEY_SECRET|DATABASE_URL)$/i;

function sanitizeString(str: string): string {
  // Mask Bearer tokens and Postgres credentials in URLs
  return str
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/(postgres(?:ql)?:\/\/[^:]+:)[^@]+(@)/gi, '$1[REDACTED]$2');
}

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    return sanitizeString(value);
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, depth + 1));
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeString(value.message),
      stack: process.env.NODE_ENV === 'production' ? undefined : value.stack
    };
  }

  if (typeof value === 'object') {
    const sanitized: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        sanitized[key] = '[REDACTED]';
      } else {
        sanitized[key] = redactSensitiveData(val, depth + 1);
      }
    }
    return sanitized;
  }

  return value;
}

class Logger {
  private formatLog(level: LogLevel, message: string, context?: string, data?: unknown): string {
    const timestamp = new Date().toISOString();
    const safeMessage = sanitizeString(message);
    const safeData = data !== undefined ? redactSensitiveData(data) : undefined;

    if (process.env.NODE_ENV === 'production') {
      return JSON.stringify({
        timestamp,
        level: level.toUpperCase(),
        context: context || 'App',
        message: safeMessage,
        ...(safeData !== undefined ? { data: safeData } : {})
      });
    }

    const ctx = context ? `[${context}]` : '';
    const serializedData = safeData !== undefined ? ` | ${JSON.stringify(safeData)}` : '';
    return `[${timestamp}] [${level.toUpperCase()}] ${ctx} ${safeMessage}${serializedData}`;
  }

  info(message: string, context?: string, data?: unknown): void {
    console.log(this.formatLog('info', message, context, data));
  }

  warn(message: string, context?: string, data?: unknown): void {
    console.warn(this.formatLog('warn', message, context, data));
  }

  error(message: string, context?: string, error?: unknown): void {
    const errorDetails = redactSensitiveData(error);
    console.error(this.formatLog('error', message, context, errorDetails));
  }

  debug(message: string, context?: string, data?: unknown): void {
    if (process.env.NODE_ENV !== 'production') {
      console.debug(this.formatLog('debug', message, context, data));
    }
  }
}

export const logger = new Logger();
