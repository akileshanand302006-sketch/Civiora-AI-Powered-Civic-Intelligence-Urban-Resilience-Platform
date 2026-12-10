// ============================================================
// Location Routes
// ============================================================

import { Router } from 'express';
import {
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import { requireRole } from '../../middleware/authorize.js';
import {
  setActiveLocation,
  getSavedLocations,
  addSavedLocation,
  getZones,
  getInfrastructureAssets,
  getNearbyIncidentsAndAssets,
  getDistricts,
  getIncidentsInBounds,
  validateLocation,
  detectIpLocation,
  reverseGeocodeServer,
  reportLocationConfirmation,
  updateWorkerLocationSession,
  stopWorkerLocationSession,
} from './location.controller.js';

const router = Router();

// Public / Authenticated district, viewport, reverse-geocode & coarse IP assistance
router.get('/districts', getDistricts);
router.get('/bounds', getIncidentsInBounds);
router.get('/ip', detectIpLocation);
router.get('/reverse-geocode', reverseGeocodeServer);
router.post('/validate', validateLocation);
router.get('/nearby', getNearbyIncidentsAndAssets);
router.get('/zones', getZones);
router.get('/infrastructure', getInfrastructureAssets);

// Authenticated user & operational location controls
router.use(authenticate, checkSessionRevocation, requireActiveAccount);
router.post('/active', setActiveLocation);
router.get('/saved', getSavedLocations);
router.post('/saved', addSavedLocation);
router.post('/report-confirmation', reportLocationConfirmation);
router.post('/work-session', requireRole('field_worker'), updateWorkerLocationSession);
router.delete('/work-session', requireRole('field_worker'), stopWorkerLocationSession);

export default router;
