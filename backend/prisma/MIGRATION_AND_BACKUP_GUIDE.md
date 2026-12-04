# PostgreSQL Migration, Data Transition & Backup Guide

## 1. Clean PostgreSQL Database Deployment
To initialize a clean PostgreSQL database using the generated production migrations in `prisma/migrations_pg/`:

```bash
# Set PostgreSQL connection string
export DATABASE_URL="postgresql://user:password@host:5432/ai_travel_companion?sslmode=require"

# Generate Prisma Client for PostgreSQL
npm run prisma:generate:pg

# Apply PostgreSQL migrations (using a temporary/production migrations directory or prisma/migrations_pg)
npx prisma db execute --file prisma/migrations_pg/20261204000000_init/migration.sql --schema=prisma/schema.prisma
```
*(Note: In containerized production builds where SQLite dev migrations are excluded, copy `prisma/migrations_pg` to `prisma/migrations` in the Dockerfile and run `npx prisma migrate deploy --schema=prisma/schema.prisma`.)*

## 2. Migrating Existing SQLite Data to PostgreSQL
Before migrating any existing data:
1. **Create a backup** of `prisma/dev.db`: `cp prisma/dev.db prisma/dev.db.bak.$(date +%Y%m%d%H%M%S)`
2. **Type/Format Differences to Account For**:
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
