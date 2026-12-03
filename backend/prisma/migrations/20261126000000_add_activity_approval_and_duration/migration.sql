-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_itinerary_activities" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "itineraryId" TEXT NOT NULL,
    "dayNumber" INTEGER NOT NULL,
    "timeSlot" TEXT NOT NULL,
    "startTime" TEXT,
    "endTime" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "locationName" TEXT NOT NULL,
    "latitude" REAL NOT NULL,
    "longitude" REAL NOT NULL,
    "estimatedCost" REAL NOT NULL DEFAULT 0.0,
    "durationMins" INTEGER NOT NULL DEFAULT 90,
    "isApproved" BOOLEAN NOT NULL DEFAULT false,
    "category" TEXT NOT NULL,
    "bookingUrl" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "itinerary_activities_itineraryId_fkey" FOREIGN KEY ("itineraryId") REFERENCES "itineraries" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_itinerary_activities" ("bookingUrl", "category", "dayNumber", "description", "endTime", "estimatedCost", "id", "itineraryId", "latitude", "locationName", "longitude", "sortOrder", "startTime", "timeSlot", "title") SELECT "bookingUrl", "category", "dayNumber", "description", "endTime", "estimatedCost", "id", "itineraryId", "latitude", "locationName", "longitude", "sortOrder", "startTime", "timeSlot", "title" FROM "itinerary_activities";
DROP TABLE "itinerary_activities";
ALTER TABLE "new_itinerary_activities" RENAME TO "itinerary_activities";
CREATE INDEX "itinerary_activities_itineraryId_dayNumber_idx" ON "itinerary_activities"("itineraryId", "dayNumber");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
