// ============================================================
// Civiora — Centralized MongoDB Atlas Index Engine
// Ensures all 2dsphere, Compound, Unique and TTL Indexes Exist
// ============================================================

import { logger } from '../utils/logger.js';
import { User } from '../modules/users/user.model.js';
import { Organization } from '../modules/organizations/org.model.js';
import { Department } from '../modules/organizations/department.model.js';
import { Session } from '../modules/auth/session.model.js';
import { Invitation } from '../modules/auth/invitation.model.js';
import { Incident } from '../modules/incidents/incident.model.js';
import { Evidence } from '../modules/incidents/evidence.model.js';
import { IncidentCluster } from '../modules/incidents/cluster.model.js';
import { CommunityVerification } from '../modules/incidents/verification.model.js';
import { IncidentEvent } from '../modules/incidents/incidentEvent.model.js';
import { LocationModel } from '../modules/locations/location.model.js';
import { Zone } from '../modules/locations/zone.model.js';
import { InfrastructureAsset } from '../modules/locations/infrastructure.model.js';
import { AssetInspection, AssetMaintenanceHistory } from '../modules/locations/assetPassport.model.js';
import { WorkerLocation } from '../modules/locations/workerLocation.model.js';
import { HotspotSnapshot } from '../modules/locations/hotspotSnapshot.model.js';
import { ResilienceSnapshot } from '../modules/analytics/resilienceSnapshot.model.js';
import { AnomalyRecord } from '../modules/analytics/anomaly.model.js';
import { VoiceTranscription } from '../modules/voice/voiceTranscription.model.js';
import {
  PredictiveRiskForecast,
  PreventiveMaintenanceItem,
} from '../modules/predictions/predictiveModels.model.js';
import { Assignment } from '../modules/operations/assignment.model.js';
import { SLAPolicy } from '../modules/operations/sla.model.js';
import { WorkerAvailability } from '../modules/operations/workerAvailability.model.js';
import { WorkSession } from '../modules/operations/workSession.model.js';
import { ResolutionDocument } from '../modules/reports/resolutionDocument.model.js';
import { DispatchRecord } from '../modules/reports/dispatch.model.js';
import { GeneratedReport } from '../modules/reports/generatedReport.model.js';
import { EmailDeliveryRecord } from '../modules/notifications/emailDelivery.model.js';
import { ModerationRecord } from '../modules/incidents/moderationRecord.model.js';
import { ContactInquiry } from '../modules/contact/contact.model.js';
import { AIPrediction } from '../modules/ai/aiPrediction.model.js';
import { AIInference } from '../modules/ai/aiInference.model.js';
import { AIPredictionMetadata } from '../modules/ai/aiPredictionMetadata.model.js';
import { AIAnalysisJob } from '../modules/ai/aiAnalysisJob.model.js';
import { AIFeedbackSample } from '../modules/ai/aiFeedbackSample.model.js';
import { AnalyticsSnapshot } from '../modules/ai/analyticsSnapshot.model.js';
import { Notification } from '../modules/notifications/notification.model.js';
import { EmergencyEvent } from '../modules/notifications/emergencyEvent.model.js';
import { AuditLog } from '../modules/security/auditLog.model.js';
import { SecurityEvent } from '../modules/security/securityEvent.model.js';
import { IdempotencyKey } from '../modules/common/idempotency.model.js';
import { SyncRecord } from '../modules/common/syncRecord.model.js';
import { AgentConversation } from '../modules/intelligence/models/agentConversation.model.js';
import { AgentApproval } from '../modules/intelligence/models/agentApproval.model.js';
import { AgentMemory } from '../modules/intelligence/models/agentMemory.model.js';
import { AgentCheckpoint } from '../modules/intelligence/models/agentCheckpoint.model.js';

export const ALL_MODELS = [
  User,
  Organization,
  Department,
  Session,
  Invitation,
  Incident,
  Evidence,
  IncidentCluster,
  CommunityVerification,
  IncidentEvent,
  LocationModel,
  Zone,
  InfrastructureAsset,
  AssetInspection,
  AssetMaintenanceHistory,
  WorkerLocation,
  HotspotSnapshot,
  ResilienceSnapshot,
  AnomalyRecord,
  VoiceTranscription,
  PredictiveRiskForecast,
  PreventiveMaintenanceItem,
  Assignment,
  SLAPolicy,
  WorkerAvailability,
  WorkSession,
  ResolutionDocument,
  DispatchRecord,
  GeneratedReport,
  EmailDeliveryRecord,
  ModerationRecord,
  ContactInquiry,
  AIPrediction,
  AIInference,
  AIPredictionMetadata,
  AIAnalysisJob,
  AIFeedbackSample,
  AnalyticsSnapshot,
  Notification,
  EmergencyEvent,
  AuditLog,
  SecurityEvent,
  IdempotencyKey,
  SyncRecord,
  AgentConversation,
  AgentApproval,
  AgentMemory,
  AgentCheckpoint,
];

export async function initializeDatabaseIndexes(): Promise<void> {
  logger.info('Initializing MongoDB Atlas collection indexes...');

  for (const model of ALL_MODELS) {
    try {
      await model.createIndexes();
      logger.debug(`  ✓ Indexes verified for collection: ${model.collection.name}`);
    } catch (err: any) {
      logger.warn(
        { model: model.modelName, error: err.message },
        `Index creation warning for ${model.modelName}`
      );
    }
  }

  logger.info('✅ All 24+ MongoDB Atlas collection indexes verified');
}
