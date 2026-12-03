import { prisma } from '../db/prisma';
import { AppError } from '../middleware/errorHandler';
import { optimizeBudget } from './budgetOptimizer';
import { destinationProvider } from './providers/destination/destinationProvider';
import { weatherProvider } from './providers/weather/openMeteoProvider';
import {
  BudgetOptimizationResult,
  DayItinerary,
  DestinationAttraction,
  ItineraryActivityItem,
  NormalizedFlightOffer,
  NormalizedHotelOffer,
  WeatherForecastDay
} from '../agent/types';

export interface AddActivityInput {
  dayNumber: number;
  title: string;
  description?: string;
  locationName: string;
  latitude?: number | null;
  longitude?: number | null;
  estimatedCost?: number;
  durationMins?: number;
  category?: string;
  timeSlot?: 'MORNING' | 'AFTERNOON' | 'EVENING' | 'NIGHT';
  isApproved?: boolean;
}

export interface UpdateActivityInput {
  title?: string;
  description?: string;
  locationName?: string;
  latitude?: number | null;
  longitude?: number | null;
  estimatedCost?: number;
  durationMins?: number;
  category?: string;
  timeSlot?: 'MORNING' | 'AFTERNOON' | 'EVENING' | 'NIGHT';
  isApproved?: boolean;
}

export interface ReorderActivityInput {
  activityId: string;
  targetDayNumber: number;
  targetIndex: number;
}

export interface RegenerateDayInput {
  overwriteApproved?: boolean;
  confirmOverwriteApproved?: boolean;
  vibe?: string[];
}

export interface ItineraryMutationResult {
  tripId: string;
  itineraryId: string;
  days: DayItinerary[];
  budgetBreakdown: BudgetOptimizationResult;
}

function minsToTimeStr(totalMinutes: number): string {
  const normalized = Math.max(0, Math.min(1439, Math.floor(totalMinutes)));
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}`;
}

function getTimeSlotFromMins(minutes: number): 'MORNING' | 'AFTERNOON' | 'EVENING' | 'NIGHT' {
  if (minutes < 720) return 'MORNING';
  if (minutes < 1020) return 'AFTERNOON';
  if (minutes < 1260) return 'EVENING';
  return 'NIGHT';
}

export class ItineraryMutationService {
  /**
   * Verifies trip exists and user is owner or collaborator.
   */
  private async getAuthorizedTripWithItinerary(tripId: string, userId: string, tx: any = prisma) {
    const trip = await tx.trip.findFirst({
      where: {
        id: tripId,
        OR: [{ userId }, { members: { some: { userId } } }]
      },
      include: {
        flightOptions: { orderBy: { totalPrice: 'asc' } },
        hotelOptions: { orderBy: { totalPrice: 'asc' } },
        itineraries: {
          orderBy: { version: 'desc' },
          take: 1,
          include: {
            activities: {
              orderBy: [{ dayNumber: 'asc' }, { sortOrder: 'asc' }]
            }
          }
        }
      }
    });

    if (!trip) {
      throw new AppError('Trip not found or unauthorized access', 404, 'TRIP_NOT_FOUND');
    }

    return trip;
  }

  /**
   * Recalculates chronological, non-overlapping times for all activities on a given day inside a transaction.
   */
  private async recalculateDaySchedule(tx: any, itineraryId: string, dayNumber: number): Promise<void> {
    const activities = await tx.itineraryActivity.findMany({
      where: { itineraryId, dayNumber },
      orderBy: { sortOrder: 'asc' }
    });

    let currentMins = 570; // 09:30 AM start
    const MAX_DAY_MINS = 1320; // 22:00 PM ceiling

    for (let i = 0; i < activities.length; i++) {
      const act = activities[i];
      const duration = Math.max(15, Number(act.durationMins) || 90);

      // Keep Hotel Check-in anchored at 14:00-15:00 on Day 1 if it wouldn't overlap
      if (dayNumber === 1 && act.title.toLowerCase().includes('check-in') && currentMins <= 840) {
        await tx.itineraryActivity.update({
          where: { id: act.id },
          data: {
            sortOrder: i,
            timeSlot: 'AFTERNOON',
            startTime: '14:00',
            endTime: '15:00'
          }
        });
        currentMins = 930; // 15:30 PM after check-in + 30m buffer
        continue;
      }

      if (currentMins + duration > MAX_DAY_MINS) {
        // Overflow: mark flexible/unscheduled instead of clamping to 23:59
        await tx.itineraryActivity.update({
          where: { id: act.id },
          data: {
            sortOrder: i,
            timeSlot: act.timeSlot || 'EVENING',
            startTime: '',
            endTime: ''
          }
        });
      } else {
        const startMins = currentMins;
        const endMins = startMins + duration;
        await tx.itineraryActivity.update({
          where: { id: act.id },
          data: {
            sortOrder: i,
            timeSlot: getTimeSlotFromMins(startMins),
            startTime: minsToTimeStr(startMins),
            endTime: minsToTimeStr(endMins)
          }
        });
        currentMins = endMins + 30; // 30m transit gap
      }
    }
  }

  /**
   * Builds authoritative DayItinerary[] and BudgetOptimizationResult from DB state and persists Itinerary.totalCost.
   */
  private async buildAndSyncAuthoritativeState(
    tx: any,
    tripId: string,
    itineraryId: string,
    weatherByDate?: Map<string, WeatherForecastDay>
  ): Promise<ItineraryMutationResult> {
    const trip = await tx.trip.findUnique({
      where: { id: tripId },
      include: {
        flightOptions: { orderBy: { totalPrice: 'asc' } },
        hotelOptions: { orderBy: { totalPrice: 'asc' } },
        itineraries: {
          where: { id: itineraryId },
          include: {
            activities: {
              orderBy: [{ dayNumber: 'asc' }, { sortOrder: 'asc' }]
            }
          }
        }
      }
    });

    const itineraryRecord = trip.itineraries[0];
    const allActivities = itineraryRecord.activities;

    const flightResults: NormalizedFlightOffer[] = trip.flightOptions.map((f: any) => ({
      ...f,
      pricePerPerson: Number(f.pricePerPerson),
      totalPrice: Number(f.totalPrice),
      isMockData: f.isMockData ?? true
    }));

    const hotelResults: NormalizedHotelOffer[] = trip.hotelOptions.map((h: any) => ({
      ...h,
      pricePerNight: Number(h.pricePerNight),
      totalPrice: Number(h.totalPrice),
      amenities: typeof h.amenities === 'string' ? JSON.parse(h.amenities || '[]') : (h.amenities || []),
      isMockData: h.isMockData ?? true
    }));

    const attractionResults: DestinationAttraction[] = allActivities.map((a: any) => ({
      title: a.title,
      description: a.description,
      locationName: a.locationName,
      latitude: a.latitude,
      longitude: a.longitude,
      category: a.category,
      estimatedCost: Number(a.estimatedCost) || 0,
      recommendedDurationMins: Number(a.durationMins) || 90
    }));

    const budgetBreakdown = optimizeBudget({
      flightResults,
      hotelResults,
      attractionResults,
      targetBudget: Number(trip.totalBudget),
      totalDays: trip.totalDays,
      travelers: trip.travelers,
      currency: trip.currency || 'INR'
    });

    await tx.itinerary.update({
      where: { id: itineraryId },
      data: { totalCost: budgetBreakdown.totalProjectedSpend as any }
    });

    const startDate = new Date(trip.startDate);
    const days: DayItinerary[] = [];

    for (let d = 1; d <= trip.totalDays; d++) {
      const dayDate = new Date(startDate.getTime() + (d - 1) * 86400000).toISOString().split('T')[0];
      const dayDbActs = allActivities.filter((a: any) => a.dayNumber === d);

      const activities: ItineraryActivityItem[] = dayDbActs.map((a: any) => ({
        id: a.id,
        timeSlot: a.timeSlot,
        startTime: a.startTime || '',
        endTime: a.endTime || '',
        title: a.title,
        description: a.description,
        locationName: a.locationName,
        latitude: a.latitude === 0 && a.longitude === 0 ? null : a.latitude,
        longitude: a.latitude === 0 && a.longitude === 0 ? null : a.longitude,
        estimatedCost: Number(a.estimatedCost) || 0,
        durationMins: a.durationMins,
        isApproved: Boolean(a.isApproved),
        category: a.category,
        bookingUrl: a.bookingUrl || undefined
      }));

      const namedLocations = activities.map((a) => a.locationName).filter(Boolean);
      const geographicCluster = namedLocations.length > 0 ? `${namedLocations[0]} Area` : `${trip.destination} Central`;

      const forecast = weatherByDate?.get(dayDate);
      const weatherNote = forecast ? ` (${forecast.maxTempC}°C, ${forecast.condition})` : '';

      let theme = `Day ${d}: ${trip.destination} Exploration${weatherNote}`;
      if (d === 1) {
        theme = `Day 1: Arrival, Hotel Check-in & ${geographicCluster}${weatherNote}`;
      } else if (d === trip.totalDays) {
        theme = `Day ${d}: Leisure, Highlights & Farewell${weatherNote}`;
      }

      const dayTotalCost = activities.reduce((sum, a) => sum + a.estimatedCost, 0);

      days.push({
        dayNumber: d,
        date: dayDate,
        theme,
        geographicCluster,
        activities,
        dayTotalCost
      });
    }

    return {
      tripId,
      itineraryId,
      days,
      budgetBreakdown
    };
  }

  async getHydratedItineraryAndBudget(tripId: string, userId: string): Promise<ItineraryMutationResult | null> {
    const trip = await this.getAuthorizedTripWithItinerary(tripId, userId);
    const itinerary = trip.itineraries[0];
    if (!itinerary) return null;
    return this.buildAndSyncAuthoritativeState(prisma, trip.id, itinerary.id);
  }

  async addActivity(tripId: string, userId: string, input: AddActivityInput): Promise<ItineraryMutationResult> {
    return prisma.$transaction(async (tx) => {
      const trip = await this.getAuthorizedTripWithItinerary(tripId, userId, tx);

      if (input.dayNumber < 1 || input.dayNumber > trip.totalDays) {
        throw new AppError(`dayNumber must be between 1 and ${trip.totalDays}`, 400, 'INVALID_DAY_NUMBER');
      }

      let itinerary = trip.itineraries[0];
      if (!itinerary) {
        itinerary = await tx.itinerary.create({
          data: {
            tripId: trip.id,
            version: 1,
            isApproved: false,
            summary: `${trip.title} Itinerary`,
            totalCost: 0
          },
          include: { activities: true }
        });
      }

      const dayCount = itinerary.activities.filter((a: any) => a.dayNumber === input.dayNumber).length;

      await tx.itineraryActivity.create({
        data: {
          itineraryId: itinerary.id,
          dayNumber: input.dayNumber,
          timeSlot: input.timeSlot || 'MORNING',
          startTime: '',
          endTime: '',
          title: input.title.trim(),
          description: (input.description || '').trim(),
          locationName: input.locationName.trim(),
          latitude: typeof input.latitude === 'number' && !isNaN(input.latitude) ? input.latitude : 0,
          longitude: typeof input.longitude === 'number' && !isNaN(input.longitude) ? input.longitude : 0,
          estimatedCost: Math.max(0, Number(input.estimatedCost) || 0) as any,
          durationMins: Math.max(15, Math.floor(Number(input.durationMins) || 90)),
          isApproved: Boolean(input.isApproved),
          category: (input.category || 'SIGHTSEEING').toUpperCase(),
          sortOrder: dayCount
        }
      });

      await this.recalculateDaySchedule(tx, itinerary.id, input.dayNumber);
      return this.buildAndSyncAuthoritativeState(tx, trip.id, itinerary.id);
    });
  }

  async updateActivity(
    tripId: string,
    userId: string,
    activityId: string,
    input: UpdateActivityInput
  ): Promise<ItineraryMutationResult> {
    return prisma.$transaction(async (tx) => {
      const trip = await this.getAuthorizedTripWithItinerary(tripId, userId, tx);
      const itinerary = trip.itineraries[0];
      if (!itinerary) {
        throw new AppError('Itinerary not found', 404, 'ITINERARY_NOT_FOUND');
      }

      const existing = itinerary.activities.find((a: any) => a.id === activityId);
      if (!existing) {
        throw new AppError('Activity not found in this trip', 404, 'ACTIVITY_NOT_FOUND');
      }

      const updateData: any = {};
      if (input.title !== undefined) updateData.title = input.title.trim();
      if (input.description !== undefined) updateData.description = input.description.trim();
      if (input.locationName !== undefined) updateData.locationName = input.locationName.trim();
      if (input.latitude !== undefined) {
        updateData.latitude = typeof input.latitude === 'number' && !isNaN(input.latitude) ? input.latitude : 0;
      }
      if (input.longitude !== undefined) {
        updateData.longitude = typeof input.longitude === 'number' && !isNaN(input.longitude) ? input.longitude : 0;
      }
      if (input.estimatedCost !== undefined) {
        updateData.estimatedCost = Math.max(0, Number(input.estimatedCost));
      }
      if (input.durationMins !== undefined) {
        updateData.durationMins = Math.max(15, Math.floor(Number(input.durationMins)));
      }
      if (input.category !== undefined) updateData.category = input.category.toUpperCase();
      if (input.timeSlot !== undefined) updateData.timeSlot = input.timeSlot;
      if (input.isApproved !== undefined) updateData.isApproved = Boolean(input.isApproved);

      await tx.itineraryActivity.update({
        where: { id: activityId },
        data: updateData
      });

      await this.recalculateDaySchedule(tx, itinerary.id, existing.dayNumber);
      return this.buildAndSyncAuthoritativeState(tx, trip.id, itinerary.id);
    });
  }

  async deleteActivity(tripId: string, userId: string, activityId: string): Promise<ItineraryMutationResult> {
    return prisma.$transaction(async (tx) => {
      const trip = await this.getAuthorizedTripWithItinerary(tripId, userId, tx);
      const itinerary = trip.itineraries[0];
      if (!itinerary) {
        throw new AppError('Itinerary not found', 404, 'ITINERARY_NOT_FOUND');
      }

      const existing = itinerary.activities.find((a: any) => a.id === activityId);
      if (!existing) {
        throw new AppError('Activity not found in this trip', 404, 'ACTIVITY_NOT_FOUND');
      }

      await tx.itineraryActivity.delete({
        where: { id: activityId }
      });

      await this.recalculateDaySchedule(tx, itinerary.id, existing.dayNumber);
      return this.buildAndSyncAuthoritativeState(tx, trip.id, itinerary.id);
    });
  }

  async reorderActivity(
    tripId: string,
    userId: string,
    input: ReorderActivityInput
  ): Promise<ItineraryMutationResult> {
    return prisma.$transaction(async (tx) => {
      const trip = await this.getAuthorizedTripWithItinerary(tripId, userId, tx);
      const itinerary = trip.itineraries[0];
      if (!itinerary) {
        throw new AppError('Itinerary not found', 404, 'ITINERARY_NOT_FOUND');
      }

      if (input.targetDayNumber < 1 || input.targetDayNumber > trip.totalDays) {
        throw new AppError(`targetDayNumber must be between 1 and ${trip.totalDays}`, 400, 'INVALID_DAY_NUMBER');
      }

      const movingActivity = itinerary.activities.find((a: any) => a.id === input.activityId);
      if (!movingActivity) {
        throw new AppError('Activity not found in this trip', 404, 'ACTIVITY_NOT_FOUND');
      }

      const sourceDayNumber = movingActivity.dayNumber;

      if (sourceDayNumber === input.targetDayNumber) {
        const dayActs = itinerary.activities.filter((a: any) => a.dayNumber === sourceDayNumber && a.id !== movingActivity.id);
        const boundedIndex = Math.max(0, Math.min(dayActs.length, input.targetIndex));
        dayActs.splice(boundedIndex, 0, movingActivity);

        for (let i = 0; i < dayActs.length; i++) {
          await tx.itineraryActivity.update({
            where: { id: dayActs[i].id },
            data: { sortOrder: i }
          });
        }
        await this.recalculateDaySchedule(tx, itinerary.id, sourceDayNumber);
      } else {
        const sourceActs = itinerary.activities.filter((a: any) => a.dayNumber === sourceDayNumber && a.id !== movingActivity.id);
        const targetActs = itinerary.activities.filter((a: any) => a.dayNumber === input.targetDayNumber);
        const boundedIndex = Math.max(0, Math.min(targetActs.length, input.targetIndex));

        targetActs.splice(boundedIndex, 0, { ...movingActivity, dayNumber: input.targetDayNumber });

        for (let i = 0; i < sourceActs.length; i++) {
          await tx.itineraryActivity.update({
            where: { id: sourceActs[i].id },
            data: { sortOrder: i }
          });
        }
        for (let i = 0; i < targetActs.length; i++) {
          await tx.itineraryActivity.update({
            where: { id: targetActs[i].id },
            data: {
              dayNumber: input.targetDayNumber,
              sortOrder: i
            }
          });
        }

        await this.recalculateDaySchedule(tx, itinerary.id, sourceDayNumber);
        await this.recalculateDaySchedule(tx, itinerary.id, input.targetDayNumber);
      }

      return this.buildAndSyncAuthoritativeState(tx, trip.id, itinerary.id);
    });
  }

  async regenerateDay(
    tripId: string,
    userId: string,
    dayNumber: number,
    options: RegenerateDayInput = {}
  ): Promise<ItineraryMutationResult> {
    // 1. Validate & check ownership outside transaction first
    const trip = await this.getAuthorizedTripWithItinerary(tripId, userId);
    const itinerary = trip.itineraries[0];
    if (!itinerary) {
      throw new AppError('Itinerary not found', 404, 'ITINERARY_NOT_FOUND');
    }

    if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > trip.totalDays) {
      throw new AppError(`dayNumber must be an integer between 1 and ${trip.totalDays}`, 400, 'INVALID_DAY_NUMBER');
    }

    const dayActivities = itinerary.activities.filter((a: any) => a.dayNumber === dayNumber);
    const approvedOnDay = dayActivities.filter((a: any) => a.isApproved);

    // Protect approved activities: require explicit confirmation if overwriteApproved is requested
    if (options.overwriteApproved && approvedOnDay.length > 0 && !options.confirmOverwriteApproved) {
      throw new AppError(
        'This day contains user-approved activities. Explicit confirmation is required to overwrite them.',
        409,
        'APPROVAL_CONFIRMATION_REQUIRED'
      );
    }

    // 2. Fetch fresh candidate attractions & weather BEFORE modifying DB (Regeneration Safety)
    const otherDayTitles = new Set(
      itinerary.activities
        .filter((a: any) => a.dayNumber !== dayNumber)
        .map((a: any) => a.title.trim().toLowerCase())
    );
    const preservedActivities = options.overwriteApproved ? [] : approvedOnDay;
    const preservedTitles = new Set(preservedActivities.map((a: any) => a.title.trim().toLowerCase()));
    const currentDayUnapprovedTitles = new Set(
      dayActivities.filter((a: any) => !a.isApproved).map((a: any) => a.title.trim().toLowerCase())
    );

    const candidateAttractions = await destinationProvider.getAttractions(trip.destination, options.vibe);

    // Prefer fresh attractions not on other days and not already in preserved approved list
    let freshPool = candidateAttractions.filter(
      (a) => !otherDayTitles.has(a.title.trim().toLowerCase()) && !preservedTitles.has(a.title.trim().toLowerCase())
    );

    // Prefer different activities from the unapproved ones being replaced if alternatives exist
    const nonRepeatingPool = freshPool.filter(
      (a) => !currentDayUnapprovedTitles.has(a.title.trim().toLowerCase())
    );
    if (nonRepeatingPool.length > 0) {
      freshPool = nonRepeatingPool;
    }

    // Fallback if destination has very few total attractions: allow unused on this day
    if (freshPool.length === 0) {
      freshPool = candidateAttractions.filter((a) => !preservedTitles.has(a.title.trim().toLowerCase()));
    }

    // Target 2-3 activities total on the day
    const slotsNeeded = Math.max(1, 3 - preservedActivities.length);
    const selectedNewAttractions = freshPool.slice(0, slotsNeeded);

    // Best-effort weather fetch matched strictly by date
    const weatherByDate = new Map<string, WeatherForecastDay>();
    try {
      const coords = await destinationProvider.getCoordinates(trip.destination);
      if (coords.isResolved && coords.latitude !== undefined && coords.longitude !== undefined) {
        const startDateStr = new Date(trip.startDate).toISOString().split('T')[0];
        const forecast = await weatherProvider.getForecast(
          coords.latitude,
          coords.longitude,
          startDateStr,
          trip.totalDays
        );
        forecast.forEach((f) => weatherByDate.set(f.date, f));
      }
    } catch {
      // Non-fatal: weather remains unavailable if provider fails
    }

    // 3. Apply atomic update ONLY to target dayNumber inside transaction
    return prisma.$transaction(async (tx) => {
      if (options.overwriteApproved) {
        await tx.itineraryActivity.deleteMany({
          where: { itineraryId: itinerary.id, dayNumber }
        });
      } else {
        await tx.itineraryActivity.deleteMany({
          where: { itineraryId: itinerary.id, dayNumber, isApproved: false }
        });
      }

      const startSortOrder = preservedActivities.length;
      for (let i = 0; i < selectedNewAttractions.length; i++) {
        const attr = selectedNewAttractions[i];
        await tx.itineraryActivity.create({
          data: {
            itineraryId: itinerary.id,
            dayNumber,
            timeSlot: 'MORNING',
            startTime: '',
            endTime: '',
            title: attr.title,
            description: attr.description,
            locationName: attr.locationName,
            latitude: typeof attr.latitude === 'number' && !isNaN(attr.latitude) ? attr.latitude : 0,
            longitude: typeof attr.longitude === 'number' && !isNaN(attr.longitude) ? attr.longitude : 0,
            estimatedCost: Math.max(0, Number(attr.estimatedCost) || 0) as any,
            durationMins: Math.max(15, Number(attr.recommendedDurationMins) || 90),
            isApproved: false,
            category: attr.category || 'SIGHTSEEING',
            sortOrder: startSortOrder + i
          }
        });
      }

      await this.recalculateDaySchedule(tx, itinerary.id, dayNumber);
      return this.buildAndSyncAuthoritativeState(tx, trip.id, itinerary.id, weatherByDate);
    });
  }
}

export const itineraryMutationService = new ItineraryMutationService();
