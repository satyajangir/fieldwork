import { Router } from 'express';
import {
  listEquipment,
  getEquipment,
  getEquipmentAvailability,
} from '../controllers/equipmentController.js';
import { listEquipmentReviews } from '../controllers/reviewController.js';

export function createEquipmentRoutes() {
  const router = Router();
  router.get('/', listEquipment);
  router.get('/:id/availability', getEquipmentAvailability);
  router.get('/:id/reviews', listEquipmentReviews);
  router.get('/:id', getEquipment);
  return router;
}
