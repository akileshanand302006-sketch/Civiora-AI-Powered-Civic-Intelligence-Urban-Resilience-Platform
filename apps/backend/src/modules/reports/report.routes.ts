// ============================================================
// Civiora — Enterprise Report Generation Centre Routes
// Mounted BEFORE legacy incidentRoutes on /api/reports and /api/v1/reports
// ============================================================

import { Router } from 'express';
import {
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import {
  getReportDashboardAnalytics,
  listGeneratedReports,
  generateEnterpriseReport,
  getGeneratedReportMeta,
  downloadGeneratedReport,
} from './enterpriseReport.controller.js';

const router = Router();

router.use(authenticate, checkSessionRevocation, requireActiveAccount);

router.get('/', listGeneratedReports);
router.get('/analytics', getReportDashboardAnalytics);
router.post('/generate', generateEnterpriseReport);
router.get('/:reportId/download/:format', downloadGeneratedReport);
router.get('/:reportId/status', getGeneratedReportMeta);

// Only intercept /api/reports/:reportId when it looks like RPT-... so incidentRoutes handles /:id/report.pdf & /:id/export seamlessly
router.get('/:reportId', (req, res, next) => {
  const id = String(req.params.reportId || '');
  if (!id.toUpperCase().startsWith('RPT-')) {
    return next('route');
  }
  return getGeneratedReportMeta(req, res, next);
});

export default router;
