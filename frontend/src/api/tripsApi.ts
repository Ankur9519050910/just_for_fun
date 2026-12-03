import { apiClient } from './apiClient';
import {
  Trip,
  DashboardSummary,
  DayItinerary,
  BudgetOptimizationResult
} from '../types/trip';

export interface HydratedTripResponse {
  trip: Trip;
  days: DayItinerary[];
  budgetBreakdown: BudgetOptimizationResult | null;
}

export interface ItineraryMutationResponse {
  tripId: string;
  itineraryId: string;
  days: DayItinerary[];
  budgetBreakdown: BudgetOptimizationResult;
}

export const tripsApi = {
  async listUserTrips(): Promise<Trip[]> {
    const res = await apiClient.get('/trips');
    return res.data.data.trips;
  },

  async getTripById(tripId: string): Promise<Trip> {
    const res = await apiClient.get(`/trips/${tripId}`);
    return res.data.data.trip;
  },

  async getTripDetails(tripId: string): Promise<HydratedTripResponse> {
    const res = await apiClient.get(`/trips/${tripId}`);
    return res.data.data;
  },

  async getDashboardSummary(): Promise<DashboardSummary> {
    const res = await apiClient.get('/trips/summary');
    return res.data.data;
  },

  async createTrip(tripData: Partial<Trip>): Promise<Trip> {
    const res = await apiClient.post('/trips', tripData);
    return res.data.data.trip;
  },

  async addActivity(
    tripId: string,
    payload: {
      dayNumber: number;
      title: string;
      description?: string;
      locationName: string;
      estimatedCost?: number;
      durationMins?: number;
      category?: string;
    }
  ): Promise<ItineraryMutationResponse> {
    const res = await apiClient.post(`/trips/${tripId}/itinerary/activities`, payload);
    return res.data.data;
  },

  async updateActivity(
    tripId: string,
    activityId: string,
    payload: {
      title?: string;
      description?: string;
      locationName?: string;
      estimatedCost?: number;
      durationMins?: number;
      category?: string;
      isApproved?: boolean;
    }
  ): Promise<ItineraryMutationResponse> {
    const res = await apiClient.patch(`/trips/${tripId}/itinerary/activities/${activityId}`, payload);
    return res.data.data;
  },

  async deleteActivity(tripId: string, activityId: string): Promise<ItineraryMutationResponse> {
    const res = await apiClient.delete(`/trips/${tripId}/itinerary/activities/${activityId}`);
    return res.data.data;
  },

  async reorderActivity(
    tripId: string,
    payload: {
      activityId: string;
      targetDayNumber: number;
      targetIndex: number;
    }
  ): Promise<ItineraryMutationResponse> {
    const res = await apiClient.put(`/trips/${tripId}/itinerary/reorder`, payload);
    return res.data.data;
  },

  async regenerateDay(
    tripId: string,
    dayNumber: number,
    options?: {
      overwriteApproved?: boolean;
      confirmOverwriteApproved?: boolean;
    }
  ): Promise<ItineraryMutationResponse> {
    const res = await apiClient.post(`/trips/${tripId}/itinerary/days/${dayNumber}/regenerate`, options || {});
    return res.data.data;
  }
};
