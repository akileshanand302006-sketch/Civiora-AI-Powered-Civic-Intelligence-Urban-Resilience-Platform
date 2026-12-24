// ============================================================
// Civiora Intelligence — Agent, Conversation, Approval & Voice Routes
// Mounted at /api/intelligence and /api/v1/intelligence
// ============================================================

import { Router } from 'express';
import {
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../../middleware/authenticate.js';
import { requireTenantAccess } from '../../../middleware/authorize.js';
import * as ctrl from '../controllers/agent.controller.js';

const router = Router();

router.get('/health', ctrl.getIntelligenceHealth);

router.use(authenticate, checkSessionRevocation, requireActiveAccount, requireTenantAccess);

router.post('/chat', ctrl.postChat);
router.post('/stream', ctrl.postStream);

router.get('/conversations', ctrl.getConversations);
router.post('/conversations', ctrl.postConversation);
router.get('/conversations/:id', ctrl.getConversation);
router.delete('/conversations/:id', ctrl.removeConversation);
router.get('/conversations/:id/export', ctrl.exportConversation);

router.get('/tools', ctrl.getTools);
router.get('/context', ctrl.getContext);
router.get('/activity', ctrl.getActivity);

router.get('/approvals/pending', ctrl.getPendingApprovalsList);
router.post('/approvals/request', ctrl.postApprovalRequest);
router.post('/approvals/:id/approve', ctrl.postApproveAction);
router.post('/approvals/:id/cancel', ctrl.postCancelAction);

router.get('/memory', ctrl.getMemories);
router.post('/memory', ctrl.postMemory);
router.delete('/memory/:id', ctrl.removeMemory);

router.get('/voice/status', ctrl.getVoiceCapability);
router.post('/voice/token', ctrl.postVoiceToken);

export default router;
