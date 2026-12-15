import axios, { AxiosInstance } from 'axios';
import { env } from '../../../config/env';
import { logger } from '../../../config/logger';
import { InventorySource } from '../../../agent/types';
import { executeWithRetry } from '../../../utils/httpRetry';

export class AmadeusClient {
  private client: AxiosInstance;
  private accessToken: string | null = null;
  private tokenExpiresAt = 0;
  private readonly baseUrl: string;
  private readonly amadeusEnv: 'sandbox' | 'production';
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;

  constructor(overrides?: {
    amadeusEnv?: 'sandbox' | 'production';
    timeoutMs?: number;
    maxRetries?: number;
    retryBaseDelayMs?: number;
  }) {
    this.amadeusEnv = overrides?.amadeusEnv ?? env.AMADEUS_ENV;
    this.timeoutMs = overrides?.timeoutMs ?? env.AMADEUS_TIMEOUT_MS;
    this.maxRetries = overrides?.maxRetries ?? env.AMADEUS_MAX_RETRIES;
    this.retryBaseDelayMs = overrides?.retryBaseDelayMs ?? env.AMADEUS_RETRY_BASE_DELAY_MS;

    this.baseUrl =
      this.amadeusEnv === 'production'
        ? 'https://api.amadeus.com'
        : 'https://test.api.amadeus.com';

    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: this.timeoutMs
    });
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public getInventorySource(): InventorySource {
    return this.amadeusEnv === 'production' ? 'AMADEUS_PRODUCTION' : 'AMADEUS_TEST_SANDBOX';
  }

  public isConfigured(): boolean {
    return Boolean(env.AMADEUS_CLIENT_ID && env.AMADEUS_CLIENT_SECRET);
  }

  public clearTokenCache(): void {
    this.accessToken = null;
    this.tokenExpiresAt = 0;
  }

  public async getAccessToken(): Promise<string> {
    const now = Date.now();
    // Use cached token if valid for at least 60 seconds
    if (this.accessToken && this.tokenExpiresAt > now + 60000) {
      return this.accessToken;
    }

    if (!this.isConfigured()) {
      throw new Error('Amadeus credentials not configured');
    }

    try {
      logger.info(`Authenticating with Amadeus OAuth2 endpoint (${this.amadeusEnv})...`, 'AmadeusClient');
      const params = new URLSearchParams();
      params.append('grant_type', 'client_credentials');
      params.append('client_id', env.AMADEUS_CLIENT_ID);
      params.append('client_secret', env.AMADEUS_CLIENT_SECRET);

      const response = await executeWithRetry(
        () =>
          this.client.post('/v1/security/oauth2/token', params.toString(), {
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded'
            },
            timeout: Math.min(this.timeoutMs, 10000)
          }),
        {
          maxRetries: this.maxRetries,
          baseDelayMs: this.retryBaseDelayMs,
          context: 'AmadeusClient:OAuth2'
        }
      );

      this.accessToken = response.data.access_token;
      this.tokenExpiresAt = Date.now() + (Number(response.data.expires_in) || 1799) * 1000;
      logger.info('Successfully obtained Amadeus access token', 'AmadeusClient');
      return this.accessToken!;
    } catch (error: any) {
      const status = error.response?.status;
      logger.error(
        `Failed to obtain Amadeus access token${status ? ` [HTTP ${status}]` : ''}`,
        'AmadeusClient',
        { status, code: error.code, message: error.message }
      );
      throw error;
    }
  }

  public async get(endpoint: string, params: Record<string, unknown> = {}): Promise<any> {
    const token = await this.getAccessToken();
    try {
      const response = await executeWithRetry(
        () =>
          this.client.get(endpoint, {
            headers: {
              Authorization: `Bearer ${token}`
            },
            params,
            timeout: this.timeoutMs
          }),
        {
          maxRetries: this.maxRetries,
          baseDelayMs: this.retryBaseDelayMs,
          context: `AmadeusClient:${endpoint}`
        }
      );
      return response.data;
    } catch (error: any) {
      const status = error.response?.status;
      logger.error(
        `Amadeus GET ${endpoint} failed${status ? ` [HTTP ${status}]` : ''}`,
        'AmadeusClient',
        { status, code: error.code, message: error.message }
      );
      throw error;
    }
  }
}

export const amadeusClient = new AmadeusClient();
