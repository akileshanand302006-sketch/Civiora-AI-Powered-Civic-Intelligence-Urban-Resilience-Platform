// ============================================================
// Civiora Intelligence — Shared Agent & Generative UI Contracts
// Consumed by both @civicpulse/backend and @civicpulse/web
// ============================================================

import type { Role } from '../constants/roles';
import type { ReportFormat, IntelligenceReportType } from './reportFormats';

export type AgentUiState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'searching'
  | 'executing'
  | 'waiting_approval'
  | 'speaking'
  | 'completed'
  | 'error';

export type AgentRiskLevel = 'read' | 'reversible' | 'sensitive' | 'critical';

export type AgentToolCategory =
  | 'reports'
  | 'assignments'
  | 'workers'
  | 'completion'
  | 'analytics'
  | 'notifications'
  | 'exports'
  | 'navigation';

export interface AgentToolDescriptor {
  name: string;
  description: string;
  category: AgentToolCategory;
  riskLevel: AgentRiskLevel;
  requiresApproval: boolean;
  requiredPermissions: string[];
  allowedRoles: Role[];
}

export interface AgentAppContextInput {
  currentRoute?: string;
  currentPage?: string;
  selectedIncidentId?: string;
  selectedAssignmentId?: string;
  activeFilters?: Record<string, unknown>;
  location?: {
    latitude?: number;
    longitude?: number;
    city?: string;
    district?: string;
    formattedAddress?: string;
  };
}

export interface AgentServerContext {
  userId: string;
  email: string;
  displayName: string;
  role: Role;
  roleLabel: string;
  organizationId: string;
  organizationName?: string;
  departmentId?: string;
  departmentName?: string;
  effectivePermissions: string[];
  currentRoute?: string;
  currentPage?: string;
  selectedIncidentId?: string;
  selectedAssignmentId?: string;
  activeFilters?: Record<string, unknown>;
  dashboardStats: {
    totalReports: number;
    activeJobs: number;
    pendingApprovals: number;
    overdueJobs: number;
    criticalEmergencies: number;
    resolutionRate: number;
  };
  suggestedPrompts: string[];
  providerMode: 'gemini' | 'openai' | 'civiora-deterministic';
  voiceEnabled: boolean;
}

export interface ToolExecutionStep {
  id: string;
  toolName: string;
  category?: AgentToolCategory;
  status: 'running' | 'completed' | 'waiting_approval' | 'failed';
  summary: string;
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  resultPreview?: unknown;
  error?: string;
}

export interface AgentSourceReference {
  id: string;
  type: 'incident' | 'assignment' | 'worker' | 'report' | 'audit' | 'policy' | 'notification';
  label: string;
  route?: string;
}

export interface AgentApprovalCardData {
  approvalId: string;
  toolName: string;
  actionTitle: string;
  explanation: string;
  resourceType: string;
  resourceId: string;
  currentState: string;
  proposedState: string;
  impactSummary: string;
  recipients?: string[];
  status: 'pending' | 'approved' | 'cancelled' | 'expired' | 'executed' | 'failed';
  expiresAt: string;
  args?: Record<string, unknown>;
}

export type GenerativeUICard =
  | {
      type: 'incident_list';
      title: string;
      subtitle?: string;
      incidents: Array<{
        id: string;
        incidentNumber: string;
        title: string;
        category: string;
        severity: string;
        priority: string;
        status: string;
        reportStatus?: string;
        address: string;
        createdAt: string;
        aiConfidence?: number | null;
        isEmergency?: boolean;
        coordinates?: [number, number];
      }>;
    }
  | {
      type: 'worker_comparison';
      title: string;
      incidentId?: string;
      incidentNumber?: string;
      incidentTitle?: string;
      workers: Array<{
        id: string;
        name: string;
        email: string;
        departmentName: string;
        skills: string[];
        serviceAreas: string[];
        availabilityStatus: string;
        activeJobs: number;
        maxConcurrentJobs: number;
        distanceKm?: number;
        eligible: boolean;
        ineligibilityReason?: string;
        recommendationScore: number;
      }>;
    }
  | {
      type: 'analytics_kpis';
      title: string;
      timeRange: string;
      kpis: Array<{
        label: string;
        value: string | number;
        changeLabel?: string;
        tone?: 'primary' | 'cyan' | 'success' | 'warning' | 'danger' | 'violet';
      }>;
      series?: Array<{ label: string; value: number; resolved?: number }>;
    }
  | {
      type: 'map_incidents';
      title: string;
      center?: [number, number];
      markers: Array<{
        id: string;
        incidentNumber: string;
        title: string;
        category: string;
        priority: string;
        status: string;
        coordinates: [number, number];
        address: string;
      }>;
      filterRoute: string;
    }
  | {
      type: 'approval_request';
      approval: AgentApprovalCardData;
    }
  | {
      type: 'completion_review';
      title: string;
      reviews: Array<{
        jobId: string;
        incidentId: string;
        incidentNumber: string;
        incidentTitle: string;
        workerName: string;
        workerEmail?: string;
        submittedAt: string;
        workSummary: string;
        completionNotes?: string;
        materialsUsed?: string[];
        reviewStatus: string;
        afterEvidenceIds?: string[];
        beforeEvidenceIds?: string[];
      }>;
    }
  | {
      type: 'report_preview';
      reportId: string;
      title: string;
      reportType: IntelligenceReportType;
      periodLabel: string;
      generatedAt: string;
      format: ReportFormat;
      availableFormats: ReportFormat[];
      includedSections: string[];
      summary: {
        totalReports: number;
        resolvedReports: number;
        overdueJobs: number;
        slaComplianceRate: number;
      };
      downloadUrl: string;
    }
  | {
      type: 'notification_list';
      title: string;
      notifications: Array<{
        id: string;
        type: string;
        title: string;
        message?: string;
        status?: string;
        recipient?: string;
        createdAt: string;
        isRead?: boolean;
        canRetry?: boolean;
      }>;
    }
  | {
      type: 'navigation_action';
      title: string;
      description: string;
      route: string;
      tabSection?: string;
      filters?: Record<string, unknown>;
    };

export interface AgentMessageAttachment {
  name: string;
  mimeType: string;
  sizeBytes?: number;
  previewUrl?: string;
  aiAnalysisSummary?: string;
}

export interface AgentConversationMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
  toolSteps?: ToolExecutionStep[];
  uiCards?: GenerativeUICard[];
  sources?: AgentSourceReference[];
  attachments?: AgentMessageAttachment[];
  state?: AgentUiState;
}

export interface AgentConversationSummary {
  id: string;
  title: string;
  lastActivityAt: string;
  messageCount: number;
  lastPreview?: string;
  isArchived?: boolean;
}

export interface AgentConversationDetail {
  id: string;
  title: string;
  role: Role;
  organizationId: string;
  messages: AgentConversationMessage[];
  createdAt: string;
  updatedAt: string;
}

export type AgentStreamEvent =
  | { type: 'meta'; conversationId: string; messageId: string; providerMode: string }
  | { type: 'state'; state: AgentUiState; label?: string }
  | { type: 'tool_start'; step: ToolExecutionStep }
  | { type: 'tool_result'; step: ToolExecutionStep }
  | { type: 'ui_card'; card: GenerativeUICard }
  | { type: 'source'; source: AgentSourceReference }
  | { type: 'approval_required'; approval: AgentApprovalCardData }
  | { type: 'token'; delta: string }
  | { type: 'done'; message: AgentConversationMessage }
  | { type: 'error'; message: string; code?: string };
