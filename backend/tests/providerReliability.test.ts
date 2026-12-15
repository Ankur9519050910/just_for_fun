import {
  executeWithRetry,
  isTransientHttpError,
  parseRetryAfterMs
} from '../src/utils/httpRetry';
import { AmadeusClient, amadeusClient } from '../src/services/providers/amadeus/amadeusClient';
import { AmadeusHotelProvider } from '../src/services/providers/amadeus/amadeusHotelProvider';
import { DeterministicMockHotelProvider } from '../src/services/providers/fixtures/mockHotelProvider';
import { ResilientFlightService, ResilientHotelService } from '../src/services/providers/providerFactory';
import { validateEnv } from '../src/config/env';

describe('Phase 6B.1: API Provider Reliability Suite', () => {
  describe('1. Centralized Amadeus Configuration Validation', () => {
    it('should validate AMADEUS_ENV, AMADEUS_TIMEOUT_MS, AMADEUS_MAX_RETRIES, and AMADEUS_RETRY_BASE_DELAY_MS', () => {
      const cfg = validateEnv({
        NODE_ENV: 'development',
        AMADEUS_ENV: 'production',
        AMADEUS_TIMEOUT_MS: '15000',
        AMADEUS_MAX_RETRIES: '3',
        AMADEUS_RETRY_BASE_DELAY_MS: '250'
      });

      expect(cfg.AMADEUS_ENV).toBe('production');
      expect(cfg.AMADEUS_TIMEOUT_MS).toBe(15000);
      expect(cfg.AMADEUS_MAX_RETRIES).toBe(3);
      expect(cfg.AMADEUS_RETRY_BASE_DELAY_MS).toBe(250);
    });

    it('should reject invalid AMADEUS_ENV or out-of-range timeout/retry values', () => {
      expect(() =>
        validateEnv({ NODE_ENV: 'development', AMADEUS_ENV: 'staging' as any })
      ).toThrow();

      expect(() =>
        validateEnv({ NODE_ENV: 'development', AMADEUS_TIMEOUT_MS: '100' })
      ).toThrow();

      expect(() =>
        validateEnv({ NODE_ENV: 'development', AMADEUS_MAX_RETRIES: '20' })
      ).toThrow();
    });

    it('should select sandbox vs production base URL and InventorySource dynamically', () => {
      const sandboxClient = new AmadeusClient({ amadeusEnv: 'sandbox' });
      expect(sandboxClient.getBaseUrl()).toBe('https://test.api.amadeus.com');
      expect(sandboxClient.getInventorySource()).toBe('AMADEUS_TEST_SANDBOX');

      const prodClient = new AmadeusClient({ amadeusEnv: 'production' });
      expect(prodClient.getBaseUrl()).toBe('https://api.amadeus.com');
      expect(prodClient.getInventorySource()).toBe('AMADEUS_PRODUCTION');
    });
  });

  describe('2. Transient vs Permanent Error Classification', () => {
    it('should classify network timeouts, 429, and 5xx as transient', () => {
      expect(isTransientHttpError({ code: 'ECONNABORTED' })).toBe(true);
      expect(isTransientHttpError({ code: 'ECONNRESET' })).toBe(true);
      expect(isTransientHttpError({ code: 'ETIMEDOUT' })).toBe(true);
      expect(isTransientHttpError({ response: { status: 429 } })).toBe(true);
      expect(isTransientHttpError({ response: { status: 500 } })).toBe(true);
      expect(isTransientHttpError({ response: { status: 502 } })).toBe(true);
      expect(isTransientHttpError({ response: { status: 503 } })).toBe(true);
      expect(isTransientHttpError({ response: { status: 504 } })).toBe(true);
    });

    it('should classify 400, 401, 403, 404, and 422 as permanent (non-retryable)', () => {
      expect(isTransientHttpError({ response: { status: 400 } })).toBe(false);
      expect(isTransientHttpError({ response: { status: 401 } })).toBe(false);
      expect(isTransientHttpError({ response: { status: 403 } })).toBe(false);
      expect(isTransientHttpError({ response: { status: 404 } })).toBe(false);
      expect(isTransientHttpError({ response: { status: 422 } })).toBe(false);
    });
  });

  describe('3. Exponential Backoff, Max Retries & Retry-After Handling', () => {
    it('should retry transient 503 errors with exponential backoff and succeed on retry', async () => {
      let attempts = 0;
      const recordedDelays: number[] = [];

      const result = await executeWithRetry(
        async () => {
          attempts += 1;
          if (attempts < 3) {
            throw { response: { status: 503 }, message: 'Service Unavailable' };
          }
          return 'ok';
        },
        {
          maxRetries: 2,
          baseDelayMs: 20,
          onRetry: (_attempt, delayMs) => recordedDelays.push(delayMs)
        }
      );

      expect(result).toBe('ok');
      expect(attempts).toBe(3);
      expect(recordedDelays).toEqual([20, 40]); // Exponential: 20ms, 40ms
    });

    it('should respect Retry-After header (seconds) on HTTP 429', async () => {
      let attempts = 0;
      const recordedDelays: number[] = [];

      const result = await executeWithRetry(
        async () => {
          attempts += 1;
          if (attempts === 1) {
            throw {
              response: {
                status: 429,
                headers: { 'retry-after': '0.05' } // 50ms
              },
              message: 'Too Many Requests'
            };
          }
          return 'rate_limit_recovered';
        },
        {
          maxRetries: 2,
          baseDelayMs: 10,
          onRetry: (_attempt, delayMs) => recordedDelays.push(delayMs)
        }
      );

      expect(result).toBe('rate_limit_recovered');
      expect(attempts).toBe(2);
      expect(recordedDelays[0]).toBe(50);
    });

    it('should parse HTTP-date Retry-After headers safely and cap by maxDelayMs', () => {
      const futureDate = new Date(Date.now() + 2000).toUTCString();
      const parsed = parseRetryAfterMs(futureDate, 500, 30000);
      expect(parsed).toBeGreaterThan(500);
      expect(parsed).toBeLessThanOrEqual(2500);

      // Huge Retry-After capped at maxDelayMs
      expect(parseRetryAfterMs('999', 500, 5000)).toBe(5000);
    });

    it('should enforce maxRetries limit on persistent timeouts and throw', async () => {
      let attempts = 0;

      await expect(
        executeWithRetry(
          async () => {
            attempts += 1;
            throw { code: 'ECONNABORTED', message: 'timeout of 1000ms exceeded' };
          },
          { maxRetries: 2, baseDelayMs: 10 }
        )
      ).rejects.toMatchObject({ code: 'ECONNABORTED' });

      expect(attempts).toBe(3); // 1 initial + 2 retries
    });

    it('should NEVER retry permanent errors like HTTP 401 or 400', async () => {
      let authAttempts = 0;
      await expect(
        executeWithRetry(
          async () => {
            authAttempts += 1;
            throw { response: { status: 401 }, message: 'Unauthorized' };
          },
          { maxRetries: 3, baseDelayMs: 10 }
        )
      ).rejects.toMatchObject({ response: { status: 401 } });
      expect(authAttempts).toBe(1);

      let badReqAttempts = 0;
      await expect(
        executeWithRetry(
          async () => {
            badReqAttempts += 1;
            throw { response: { status: 400 }, message: 'Bad Request' };
          },
          { maxRetries: 3, baseDelayMs: 10 }
        )
      ).rejects.toMatchObject({ response: { status: 400 } });
      expect(badReqAttempts).toBe(1);
    });
  });

  describe('4. Provider Failure Isolation & Live vs Mock Provenance', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('should fall back to SIMULATED_MOCK_FIXTURE with provenance notice when live flight provider fails, without affecting hotels', async () => {
      const flightSvc = new ResilientFlightService();
      const hotelSvc = new ResilientHotelService();

      jest.spyOn(amadeusClient, 'isConfigured').mockReturnValue(true);
      jest
        .spyOn((flightSvc as any).liveProvider, 'searchFlights')
        .mockRejectedValueOnce({ response: { status: 503 }, message: 'Amadeus Flight Down' });

      jest.spyOn((hotelSvc as any).liveProvider, 'searchHotels').mockResolvedValueOnce([
        {
          id: 'live_h1',
          hotelName: 'Live Resort',
          hotelId: 'LH1',
          address: 'Beach Rd',
          city: 'Goa',
          latitude: 15.5,
          longitude: 73.7,
          starRating: 5,
          userRating: 4.8,
          pricePerNight: 5000,
          totalPrice: 10000,
          currency: 'INR',
          roomType: 'Suite',
          amenities: ['WiFi'],
          imageUrl: null,
          source: 'AMADEUS_TEST_SANDBOX',
          isMockData: false,
          retrievedAt: new Date().toISOString(),
          searchParams: {}
        }
      ]);

      const [flightRes, hotelRes] = await Promise.all([
        flightSvc.searchFlights({
          originAirport: 'CCU',
          destAirport: 'GOI',
          departureDate: '2026-12-10',
          travelers: 2
        }),
        hotelSvc.searchHotels({
          destination: 'Goa',
          checkInDate: '2026-12-10',
          checkOutDate: '2026-12-12',
          guests: 2
        })
      ]);

      // Flight fell back to mock with explicit provenance
      expect(flightRes.errorRecord).toBeDefined();
      expect(flightRes.errorRecord!.errorCode).toBe('HTTP_503');
      expect(flightRes.errorRecord!.fallbackTriggered).toBe(true);
      expect(flightRes.results[0].isMockData).toBe(true);
      expect(flightRes.results[0].source).toBe('SIMULATED_MOCK_FIXTURE');

      // Hotel succeeded with live inventory completely unaffected
      expect(hotelRes.errorRecord).toBeUndefined();
      expect(hotelRes.results[0].isMockData).toBe(false);
      expect(hotelRes.results[0].source).toBe('AMADEUS_TEST_SANDBOX');
    });
  });

  describe('5. Hotel Discovery Error Propagation, Empty Results & Null Coordinates', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('should propagate error when both geocode and city-code discovery fail, producing ProviderErrorRecord and mock fallback', async () => {
      const hotelSvc = new ResilientHotelService();

      jest.spyOn(amadeusClient, 'isConfigured').mockReturnValue(true);
      jest
        .spyOn(amadeusClient, 'get')
        .mockRejectedValueOnce({ response: { status: 503 }, message: 'Geocode Service Unavailable' })
        .mockRejectedValueOnce({ response: { status: 502 }, message: 'City Search Bad Gateway' });

      const res = await hotelSvc.searchHotels({
        destination: 'Jaipur',
        cityIataCode: 'JAI',
        latitude: 26.9124,
        longitude: 75.7873,
        checkInDate: '2026-12-10',
        checkOutDate: '2026-12-12',
        guests: 2
      });

      expect(res.errorRecord).toBeDefined();
      expect(res.errorRecord!.provider).toBe('AMADEUS_HOTEL_API');
      expect(res.errorRecord!.errorCode).toBe('HTTP_502');
      expect(res.errorRecord!.fallbackTriggered).toBe(true);
      expect(res.results.length).toBeGreaterThan(0);
      expect(res.results[0].isMockData).toBe(true);
      expect(res.results[0].source).toBe('SIMULATED_MOCK_FIXTURE');
      expect(res.results[0].notice).toContain('EXPLICIT FALLBACK');
    });

    it('should distinguish genuine empty hotel results from API failures', async () => {
      const hotelSvc = new ResilientHotelService();

      jest.spyOn(amadeusClient, 'isConfigured').mockReturnValue(true);
      jest
        .spyOn(amadeusClient, 'get')
        .mockResolvedValueOnce({ data: [] }) // geocode returns 0 hotels
        .mockResolvedValueOnce({ data: [] }); // city search returns 0 hotels

      const res = await hotelSvc.searchHotels({
        destination: 'SmallTown',
        cityIataCode: 'SMT',
        latitude: 12.0,
        longitude: 76.0,
        checkInDate: '2026-12-10',
        checkOutDate: '2026-12-12',
        guests: 2
      });

      expect(res.errorRecord).toBeUndefined();
      expect(res.results).toEqual([]);
    });

    it('should preserve unknown hotel coordinates as null rather than fabricating (0, 0)', async () => {
      const mockProvider = new DeterministicMockHotelProvider();
      const mockHotels = await mockProvider.searchHotels({
        destination: 'UnknownPlace',
        checkInDate: '2026-12-10',
        checkOutDate: '2026-12-12',
        guests: 2
      });
      expect(mockHotels[0].latitude).toBeNull();
      expect(mockHotels[0].longitude).toBeNull();

      const liveProvider = new AmadeusHotelProvider();
      jest
        .spyOn(amadeusClient, 'get')
        .mockResolvedValueOnce({ data: [{ hotelId: 'H_NO_COORDS' }] })
        .mockResolvedValueOnce({
          data: [
            {
              hotel: { hotelId: 'H_NO_COORDS', name: 'No Coords Hotel' },
              offers: [{ price: { total: '6000', currency: 'INR' } }]
            }
          ]
        });

      const liveHotels = await liveProvider.searchHotels({
        destination: 'RemoteCity',
        cityIataCode: 'RMC',
        checkInDate: '2026-12-10',
        checkOutDate: '2026-12-12',
        guests: 2
      });

      expect(liveHotels.length).toBe(1);
      expect(liveHotels[0].latitude).toBeNull();
      expect(liveHotels[0].longitude).toBeNull();
    });
  });
});
