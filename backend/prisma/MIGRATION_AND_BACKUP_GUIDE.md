# PostgreSQL Migration, Data Transition & Backup Guide

## Directory Layout (Zero Mixing)
Prisma automatically looks for a `migrations/` folder in the **same directory** as the `.prisma` schema file:
- **Production PostgreSQL**: `backend/prisma/schema.prisma` + `backend/prisma/migrations/` (`provider = "postgresql"`)
- **Local SQLite Dev/Tests**: `backend/prisma/sqlite/schema.prisma` + `backend/prisma/sqlite/migrations/` (`provider = "sqlite"`)

Because they live in separate directories, `prisma migrate deploy --schema=prisma/schema.prisma` always uses the PostgreSQL migration history and never mixes with SQLite migrations.

## 1. Clean PostgreSQL Database Deployment
To initialize a clean PostgreSQL database and record the migration in `_prisma_migrations`:

```bash
export DATABASE_URL="postgresql://user:password@host:5432/ai_travel_companion?sslmode=require"

# 1. Generate Prisma Client for PostgreSQL
npm run prisma:generate:pg

# 2. Apply all migrations cleanly and record them in _prisma_migrations
npm run prisma:migrate:pg

# 3. Verify migration status (should report 0 pending migrations)
npx prisma migrate status --schema=prisma/schema.prisma
```

## 2. Migrating Existing SQLite Data to PostgreSQL
Before migrating any existing data:
1. **Create a backup** of `prisma/sqlite/dev.db`:
   ```bash
   cp prisma/sqlite/dev.db prisma/sqlite/dev.db.bak.$(date +%Y%m%d%H%M%S)
   ```
2. **Initialize the target PostgreSQL schema** using `npm run prisma:migrate:pg` (never `prisma db execute`, which skips `_prisma_migrations`).
3. **Transform SQLite types to PostgreSQL types during export/import**:
   - `UserPreference.preferredAirlines` & `dietaryPref`: Stored as JSON strings (`"[]"`) in SQLite; stored as native `TEXT[]` arrays in PostgreSQL. Parse JSON arrays before inserting into Postgres.
   - `Trip.metadata`, `Message.metadata`, `HotelOption.amenities`, `AgentRun.inputPayload`, `AgentRun.outputPayload`: Stored as stringified JSON in SQLite; stored as native `JSONB` in PostgreSQL. Parse JSON strings before inserting.
   - `Role`, `MessageRole`, `TripStatus`, `BookingType`, `BookingStatus`, `PaymentStatus`: Stored as `TEXT` in SQLite; enforced as strict PostgreSQL `ENUM`s. Validate all existing rows match enum values prior to import.

## 3. Production Backup & Restoration Readiness
- **Automated Daily Backups**: Enable managed PITR (Point-in-Time Recovery) + automated daily snapshots on Managed PostgreSQL (Railway / Render / RDS / Supabase).
- **Manual Logical Backup (`pg_dump`)**:
  ```bash
  pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl -f backup_$(date +%Y%m%d_%H%M%S).dump
  ```
- **Restoration Verification (`pg_restore`)**:
  ```bash
  pg_restore --dbname="$TARGET_RESTORE_DATABASE_URL" --clean --if-exists --no-owner --no-acl backup_YYYYMMDD_HHMMSS.dump
  ```
- Test restoration on a staging database monthly to verify RPO/RTO targets.
