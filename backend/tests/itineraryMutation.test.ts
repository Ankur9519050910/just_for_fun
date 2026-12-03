import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/db/prisma';
import { signToken } from '../src/utils/jwt';
import { destinationProvider } from '../src/services/providers/destination/destinationProvider';

const app = createApp();

describe('Phase 5: Interactive Itinerary Management & Persistence Suite', () => {
  let ownerToken: string;
  let otherUserToken: string;
  let ownerId: string;
  let otherUserId: string;
  let tripId: string;
  let initialActivityIds: string[] = [];

  beforeAll(async () => {
    const owner = await prisma.user.upsert({
      where: { email: 'phase5_owner@example.com' },
      update: {},
      create: {
        email: 'phase5_owner@example.com',
        passwordHash: 'dummyhash',
        name: 'Phase5 Owner'
      }
    });
    ownerId = owner.id;
    ownerToken = signToken({ userId: owner.id, email: owner.email, role: 'USER' });

    const other = await prisma.user.upsert({
      where: { email: 'phase5_other@example.com' },
      update: {},
      create: {
        email: 'phase5_other@example.com',
        passwordHash: 'dummyhash',
        name: 'Phase5 Other'
      }
    });
    otherUserId = other.id;
    otherUserToken = signToken({ userId: other.id, email: other.email, role: 'USER' });
  });

  beforeEach(async () => {
    const trip = await prisma.trip.create({
      data: {
        userId: ownerId,
        title: '3-Day Goa Interactive Trip',
        destination: 'Goa',
        origin: 'CCU',
        startDate: new Date('2026-12-10'),
        endDate: new Date('2026-12-13'),
        totalDays: 3,
        travelers: 2,
        totalBudget: 50000,
        currency: 'INR',
        status: 'PLANNING',
        flightOptions: {
          create: [
            {
              airlineCode: '6E',
              airlineName: 'IndiGo',
              flightNumber: '6E-205',
              originAirport: 'CCU',
              destAirport: 'GOI',
              departureTime: new Date('2026-12-10T06:15:00Z'),
              arrivalTime: new Date('2026-12-10T09:10:00Z'),
              durationMins: 175,
              stops: 0,
              cabinClass: 'ECONOMY',
              pricePerPerson: 6000,
              totalPrice: 12000,
              currency: 'INR',
              offerReference: 'REF1',
              isMockData: true
            }
          ]
        },
        hotelOptions: {
          create: [
            {
              hotelName: 'Candolim Resort',
              hotelId: 'H1',
              address: 'Candolim Beach Rd',
              city: 'North Goa',
              latitude: 15.5173,
              longitude: 73.7631,
              starRating: 4.0,
              userRating: 4.3,
              pricePerNight: 4000,
              totalPrice: 8000,
              currency: 'INR',
              roomType: 'Deluxe',
              amenities: JSON.stringify(['WiFi']),
              isMockData: true
            }
          ]
        },
        itineraries: {
          create: {
            version: 1,
            isApproved: false,
            summary: 'Initial Goa Itinerary',
            totalCost: 23100,
            activities: {
              create: [
                {
                  dayNumber: 1,
                  timeSlot: 'MORNING',
                  startTime: '09:30',
                  endTime: '11:00',
                  title: 'Fort Aguada',
                  description: 'Historic fort',
                  locationName: 'Sinquerim',
                  latitude: 15.4925,
                  longitude: 73.7736,
                  estimatedCost: 500,
                  durationMins: 90,
                  isApproved: false,
                  category: 'HERITAGE',
                  sortOrder: 0
                },
                {
                  dayNumber: 1,
                  timeSlot: 'AFTERNOON',
                  startTime: '11:30',
                  endTime: '13:00',
                  title: 'Baga Beach',
                  description: 'Beach relaxation',
                  locationName: 'Baga',
                  latitude: 15.5553,
                  longitude: 73.7517,
                  estimatedCost: 0,
                  durationMins: 90,
                  isApproved: true,
                  category: 'RELAXATION',
                  sortOrder: 1
                },
                {
                  dayNumber: 2,
                  timeSlot: 'MORNING',
                  startTime: '09:30',
                  endTime: '11:00',
                  title: 'Old Goa Churches',
                  description: 'Basilica of Bom Jesus',
                  locationName: 'Old Goa',
                  latitude: 15.5009,
                  longitude: 73.9116,
                  estimatedCost: 300,
                  durationMins: 90,
                  isApproved: false,
                  category: 'HERITAGE',
                  sortOrder: 0
                }
              ]
            }
          }
        }
      },
      include: {
        itineraries: {
          include: {
            activities: { orderBy: [{ dayNumber: 'asc' }, { sortOrder: 'asc' }] }
          }
        }
      }
    });

    tripId = trip.id;
    initialActivityIds = trip.itineraries[0].activities.map((a) => a.id);
  });

  describe('1. Authorization & Ownership Checks', () => {
    it('should block another user from adding, editing, deleting, reordering, or regenerating', async () => {
      const addRes = await request(app)
        .post(`/api/trips/${tripId}/itinerary/activities`)
        .set('Authorization', `Bearer ${otherUserToken}`)
        .send({ dayNumber: 1, title: 'Hack', locationName: 'Nowhere' });
      expect(addRes.status).toBe(404);

      const patchRes = await request(app)
        .patch(`/api/trips/${tripId}/itinerary/activities/${initialActivityIds[0]}`)
        .set('Authorization', `Bearer ${otherUserToken}`)
        .send({ title: 'Tampered' });
      expect(patchRes.status).toBe(404);

      const delRes = await request(app)
        .delete(`/api/trips/${tripId}/itinerary/activities/${initialActivityIds[0]}`)
        .set('Authorization', `Bearer ${otherUserToken}`);
      expect(delRes.status).toBe(404);

      const reorderRes = await request(app)
        .put(`/api/trips/${tripId}/itinerary/reorder`)
        .set('Authorization', `Bearer ${otherUserToken}`)
        .send({ activityId: initialActivityIds[0], targetDayNumber: 2, targetIndex: 0 });
      expect(reorderRes.status).toBe(404);

      const regenRes = await request(app)
        .post(`/api/trips/${tripId}/itinerary/days/1/regenerate`)
        .set('Authorization', `Bearer ${otherUserToken}`)
        .send({});
      expect(regenRes.status).toBe(404);
    });
  });

  describe('2. Activity CRUD, Reordering, Moving & Budget Recalculation', () => {
    it('should add an activity, persist in DB, and recalculate budget', async () => {
      const res = await request(app)
        .post(`/api/trips/${tripId}/itinerary/activities`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          dayNumber: 2,
          title: 'Mandovi Sunset Cruise',
          description: 'Evening river cruise',
          locationName: 'Panaji Jetty',
          latitude: 15.4989,
          longitude: 73.8278,
          estimatedCost: 1500,
          durationMins: 120,
          category: 'RELAXATION'
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      const day2 = res.body.data.days.find((d: any) => d.dayNumber === 2);
      expect(day2.activities.length).toBe(2);
      expect(day2.activities[1].title).toBe('Mandovi Sunset Cruise');

      // Budget should include 500 + 300 + 1500 = 2300 activitiesCost
      expect(res.body.data.budgetBreakdown.activitiesCost).toBe(2300);

      // Persistence check via GET /api/trips/:tripId (simulating page refresh)
      const getRes = await request(app)
        .get(`/api/trips/${tripId}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(getRes.status).toBe(200);
      expect(getRes.body.data.days[1].activities.length).toBe(2);
      expect(getRes.body.data.budgetBreakdown.activitiesCost).toBe(2300);
    });

    it('should edit an activity and recalculate schedule & budget', async () => {
      const res = await request(app)
        .patch(`/api/trips/${tripId}/itinerary/activities/${initialActivityIds[0]}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          title: 'Fort Aguada Guided Tour',
          estimatedCost: 1200,
          durationMins: 120,
          isApproved: true
        });

      expect(res.status).toBe(200);
      const day1 = res.body.data.days[0];
      expect(day1.activities[0].title).toBe('Fort Aguada Guided Tour');
      expect(day1.activities[0].estimatedCost).toBe(1200);
      expect(day1.activities[0].isApproved).toBe(true);
      // Budget activitiesCost: 1200 + 0 + 300 = 1500
      expect(res.body.data.budgetBreakdown.activitiesCost).toBe(1500);
    });

    it('should delete an activity and update budget', async () => {
      const res = await request(app)
        .delete(`/api/trips/${tripId}/itinerary/activities/${initialActivityIds[0]}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.days[0].activities.length).toBe(1);
      // Remaining: Baga Beach (0) + Old Goa Churches (300) = 300
      expect(res.body.data.budgetBreakdown.activitiesCost).toBe(300);
    });

    it('should reorder activities within the same day and recalculate non-overlapping times', async () => {
      // Move Baga Beach (index 1) to index 0 on Day 1
      const res = await request(app)
        .put(`/api/trips/${tripId}/itinerary/reorder`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          activityId: initialActivityIds[1],
          targetDayNumber: 1,
          targetIndex: 0
        });

      expect(res.status).toBe(200);
      const day1Acts = res.body.data.days[0].activities;
      expect(day1Acts[0].title).toBe('Baga Beach');
      expect(day1Acts[1].title).toBe('Fort Aguada');
      expect(day1Acts[0].startTime).toBe('09:30');
      expect(day1Acts[1].startTime).toBe('11:30');
    });

    it('should move an activity between days and update both days in DB', async () => {
      // Move Fort Aguada from Day 1 to Day 3
      const res = await request(app)
        .put(`/api/trips/${tripId}/itinerary/reorder`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          activityId: initialActivityIds[0],
          targetDayNumber: 3,
          targetIndex: 0
        });

      expect(res.status).toBe(200);
      expect(res.body.data.days[0].activities.length).toBe(1);
      expect(res.body.data.days[2].activities.length).toBe(1);
      expect(res.body.data.days[2].activities[0].title).toBe('Fort Aguada');
    });

    it('should reject invalid inputs with 400 status', async () => {
      const res1 = await request(app)
        .post(`/api/trips/${tripId}/itinerary/activities`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ dayNumber: 99, title: 'Invalid Day', locationName: 'Loc' });
      expect(res1.status).toBe(400);

      const res2 = await request(app)
        .post(`/api/trips/${tripId}/itinerary/activities`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ dayNumber: 1, title: 'Negative Cost', locationName: 'Loc', estimatedCost: -50 });
      expect(res2.status).toBe(400);
    });
  });

  describe('3. Partial Day Regeneration & Approved Activity Protection', () => {
    it('should preserve approved activities by default and only regenerate unapproved activities on target day', async () => {
      // Day 1 has Fort Aguada (isApproved: false) and Baga Beach (isApproved: true)
      // Day 2 has Old Goa Churches (isApproved: false)
      const res = await request(app)
        .post(`/api/trips/${tripId}/itinerary/days/1/regenerate`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({});

      expect(res.status).toBe(200);
      const day1Titles = res.body.data.days[0].activities.map((a: any) => a.title);
      // Baga Beach (approved) MUST be preserved
      expect(day1Titles).toContain('Baga Beach');
      // Day 2 MUST remain completely untouched
      expect(res.body.data.days[1].activities.length).toBe(1);
      expect(res.body.data.days[1].activities[0].title).toBe('Old Goa Churches');
    });

    it('should require explicit confirmation (409) when overwriteApproved is requested without confirmOverwriteApproved', async () => {
      const res = await request(app)
        .post(`/api/trips/${tripId}/itinerary/days/1/regenerate`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ overwriteApproved: true });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('APPROVAL_CONFIRMATION_REQUIRED');
    });

    it('should overwrite approved activities when confirmOverwriteApproved is explicitly true', async () => {
      const res = await request(app)
        .post(`/api/trips/${tripId}/itinerary/days/1/regenerate`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ overwriteApproved: true, confirmOverwriteApproved: true });

      expect(res.status).toBe(200);
      expect(res.body.data.days[0].activities.length).toBeGreaterThan(0);
      // Day 2 untouched
      expect(res.body.data.days[1].activities[0].title).toBe('Old Goa Churches');
    });

    it('should retain existing saved itinerary unchanged if provider fails during regeneration', async () => {
      const spy = jest
        .spyOn(destinationProvider, 'getAttractions')
        .mockRejectedValueOnce(new Error('Provider unavailable'));

      const res = await request(app)
        .post(`/api/trips/${tripId}/itinerary/days/1/regenerate`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({});

      expect(res.status).toBe(500);
      spy.mockRestore();

      // Verify existing itinerary in DB is completely intact
      const getRes = await request(app)
        .get(`/api/trips/${tripId}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(getRes.status).toBe(200);
      expect(getRes.body.data.days[0].activities.map((a: any) => a.title)).toEqual([
        'Fort Aguada',
        'Baga Beach'
      ]);
    });
  });
});
