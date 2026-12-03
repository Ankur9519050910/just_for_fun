import { Router } from 'express';
import { tripController } from '../controllers/tripController';
import { authenticate } from '../middleware/authMiddleware';
import { validate } from '../middleware/validate';
import {
  createTripSchema,
  addActivitySchema,
  updateActivitySchema,
  reorderActivitySchema,
  regenerateDaySchema
} from '../utils/validation';

const router = Router();

router.use(authenticate);

router.get('/', (req, res, next) => {
  tripController.listUserTrips(req, res, next);
});

router.post('/', validate(createTripSchema), (req, res, next) => {
  tripController.createTrip(req, res, next);
});

router.get('/summary', (req, res, next) => {
  tripController.getDashboardSummary(req, res, next);
});

router.get('/:tripId', (req, res, next) => {
  tripController.getTripById(req, res, next);
});

router.post('/:tripId/optimize', (req, res, next) => {
  tripController.optimizeTrip(req, res, next);
});

router.post('/:tripId/itinerary/activities', validate(addActivitySchema), (req, res, next) => {
  tripController.addItineraryActivity(req, res, next);
});

router.patch('/:tripId/itinerary/activities/:activityId', validate(updateActivitySchema), (req, res, next) => {
  tripController.updateItineraryActivity(req, res, next);
});

router.delete('/:tripId/itinerary/activities/:activityId', (req, res, next) => {
  tripController.deleteItineraryActivity(req, res, next);
});

router.put('/:tripId/itinerary/reorder', validate(reorderActivitySchema), (req, res, next) => {
  tripController.reorderItineraryActivity(req, res, next);
});

router.post('/:tripId/itinerary/days/:dayNumber/regenerate', validate(regenerateDaySchema), (req, res, next) => {
  tripController.regenerateItineraryDay(req, res, next);
});

export const tripRoutes = router;
