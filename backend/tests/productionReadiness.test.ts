import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/db/prisma';
import { validateEnv, DEV_DEFAULT_JWT_SECRET } from '../src/config/env';
import { redactSensitiveData } from '../src/config/logger';
import { getCheckpointer, resetCheckpointerInstance } from '../src/agent/checkpointer';

const app = createApp();

describe('Phase 6A: Production Readiness & Security Hardening', () => {
  describe('1. Production Environment Validation', () => {
    it('should allow dev defaults in development/test environments', () => {
      const cfg = validateEnv({ NODE_ENV: 'development' });
      expect(cfg.NODE_ENV).toBe('development');
      expect(cfg.JWT_SECRET).toBe(DEV_DEFAULT_JWT_SECRET);
    });

    it('should reject dev default or short JWT_SECRET in production', () => {
      expect(() =>
        validateEnv({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://user:pass@localhost:5432/prod',
          CORS_ORIGIN: 'https://travel.example.com',
          JWT_SECRET: DEV_DEFAULT_JWT_SECRET
        })
      ).toThrow();

      expect(() =>
        validateEnv({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://user:pass@localhost:5432/prod',
          CORS_ORIGIN: 'https://travel.example.com',
          JWT_SECRET: 'short_secret_123456'
        })
      ).toThrow();
    });

    it('should reject SQLite DATABASE_URL and wildcard CORS_ORIGIN in production', () => {
      expect(() =>
        validateEnv({
          NODE_ENV: 'production',
          DATABASE_URL: 'file:./dev.db',
          CORS_ORIGIN: 'https://travel.example.com',
          JWT_SECRET: 'a_very_strong_production_secret_key_over_32_chars'
        })
      ).toThrow();

      expect(() =>
        validateEnv({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://user:pass@localhost:5432/prod',
          CORS_ORIGIN: '*',
          JWT_SECRET: 'a_very_strong_production_secret_key_over_32_chars'
        })
      ).toThrow();
    });

    it('should pass validation in production with valid PostgreSQL, strong JWT_SECRET, and explicit CORS_ORIGIN', () => {
      const cfg = validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/prod',
        CORS_ORIGIN: 'https://travel.example.com',
        JWT_SECRET: 'a_very_strong_production_secret_key_over_32_chars'
      });
      expect(cfg.NODE_ENV).toBe('production');
      expect(cfg.CORS_ORIGIN).toBe('https://travel.example.com');
    });
  });

  describe('2. Checkpointer Production Fail-Loud Behavior', () => {
    beforeEach(() => {
      resetCheckpointerInstance();
    });

    it('should refuse MemorySaver fallback and throw in production when DATABASE_URL is not PostgreSQL', async () => {
      await expect(
        getCheckpointer({ nodeEnv: 'production', databaseUrl: 'file:./dev.db' })
      ).rejects.toThrow('Production environment requires a PostgreSQL DATABASE_URL');
    });

    it('should refuse MemorySaver fallback and throw in production when PostgreSQL connection fails', async () => {
      await expect(
        getCheckpointer({
          nodeEnv: 'production',
          databaseUrl: 'postgresql://invalid:invalid@127.0.0.1:59999/nonexistent'
        })
      ).rejects.toThrow();
    }, 15000);
  });

  describe('3. Secret Redaction in Logs', () => {
    it('should mask passwords, tokens, secrets, Bearer headers, and Postgres URLs', () => {
      const sanitized = redactSensitiveData({
        email: 'user@example.com',
        password: 'MySecretPassword123',
        jwt: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def',
        nested: {
          authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.xyz',
          AMADEUS_CLIENT_SECRET: 'secret_abc',
          connStr: 'postgresql://postgres:supersecretpass@db.example.com:5432/app'
        }
      }) as any;

      expect(sanitized.email).toBe('user@example.com');
      expect(sanitized.password).toBe('[REDACTED]');
      expect(sanitized.jwt).toBe('[REDACTED]');
      expect(sanitized.nested.authorization).toBe('[REDACTED]');
      expect(sanitized.nested.AMADEUS_CLIENT_SECRET).toBe('[REDACTED]');
      expect(sanitized.nested.connStr).toBe('postgresql://postgres:[REDACTED]@db.example.com:5432/app');
    });
  });

  describe('4. Health Check Readiness Endpoint', () => {
    it('should return 200 OK when database is connected', async () => {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.database).toBe('connected');
    });

    it('should return 503 Service Unavailable when database check fails', async () => {
      const spy = jest.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('DB down'));
      const res = await request(app).get('/api/health');
      spy.mockRestore();

      expect(res.status).toBe(503);
      expect(res.body.status).toBe('degraded');
      expect(res.body.database).toBe('degraded');
    });
  });

  describe('5. Prisma Migration File Encoding Hygiene', () => {
    it('should contain zero UTF-8 BOM or UTF-16 BOM characters in any migration SQL or lock file', () => {
      const prismaRoot = path.resolve(__dirname, '../prisma');
      const migrationDirs = [
        path.join(prismaRoot, 'migrations'),
        path.join(prismaRoot, 'sqlite', 'migrations')
      ];

      const checkedFiles: string[] = [];

      const walk = (dir: string) => {
        if (!fs.existsSync(dir)) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(fullPath);
          } else if (entry.name.endsWith('.sql') || entry.name.endsWith('.toml')) {
            const buf = fs.readFileSync(fullPath);
            const hasUtf8Bom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
            const hasUtf16Bom =
              buf.length >= 2 &&
              ((buf[0] === 0xfe && buf[1] === 0xff) || (buf[0] === 0xff && buf[1] === 0xfe));
            expect({ file: fullPath, hasUtf8Bom, hasUtf16Bom }).toEqual({
              file: fullPath,
              hasUtf8Bom: false,
              hasUtf16Bom: false
            });
            checkedFiles.push(fullPath);
          }
        }
      };

      migrationDirs.forEach(walk);
      expect(checkedFiles.length).toBeGreaterThanOrEqual(4);
    });
  });
});
