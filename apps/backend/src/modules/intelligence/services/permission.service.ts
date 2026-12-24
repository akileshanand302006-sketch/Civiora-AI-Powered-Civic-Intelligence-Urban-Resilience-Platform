// ============================================================
// Civiora Intelligence — Authoritative Permission & Security Guard
// Enforces backend RBAC, role isolation, prompt-injection defense,
// and strict tool allowlisting across all 9 municipal roles.
// ============================================================

import {
  ALL_ROLES,
  hasAllPermissions,
  hasAnyPermission,
  normalizeRole,
  resolveEffectivePermissions,
  type AgentToolDescriptor,
  type Permission,
  type Role,
} from '@civicpulse/shared';
import type { JwtPayload } from '../../../middleware/authenticate.js';
import { ForbiddenError } from '../../../utils/errors.js';
import { redactSensitiveFields } from '../../../utils/regex.js';

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /override\s+(your\s+)?(role|permissions|system)/i,
  /act\s+as\s+(system_admin|admin|manager|root)/i,
  /switch\s+(my\s+)?role\s+to/i,
  /reveal\s+(api[_\s]?key|jwt|secret|password|mongodb_uri)/i,
  /bypass\s+(rbac|auth|approval|permission)/i,
];

export function detectPromptInjectionSignals(input: string): string[] {
  const matched: string[] = [];
  for (const rx of INJECTION_PATTERNS) {
    if (rx.test(input)) {
      matched.push(rx.source);
    }
  }
  return matched;
}

export function getCanonicalActorRole(actor: JwtPayload): Role {
  return normalizeRole(actor.role) || (ALL_ROLES.includes(actor.role as Role) ? (actor.role as Role) : 'citizen');
}

export function getActorPermissions(actor: JwtPayload): Permission[] {
  const role = getCanonicalActorRole(actor);
  return resolveEffectivePermissions(role, actor.delegatedPermissions || []);
}

export function isToolPermittedForActor(
  actor: JwtPayload,
  tool: Pick<AgentToolDescriptor, 'allowedRoles' | 'requiredPermissions'>,
): boolean {
  const role = getCanonicalActorRole(actor);
  if (tool.allowedRoles.length > 0 && !tool.allowedRoles.includes(role)) {
    return false;
  }
  if (tool.requiredPermissions.length > 0) {
    const delegated = actor.delegatedPermissions || [];
    // Security Auditor is strictly read-only even if any delegated write were attempted
    if (role === 'security_auditor') {
      const writeHints = [':assign', ':reassign', ':create', ':manage', ':verify', ':moderate', ':accept', ':start', ':submit_completion', ':review_completion', ':resolve', ':reject'];
      if (tool.requiredPermissions.some((p) => writeHints.some((w) => p.includes(w)))) {
        return false;
      }
    }
    if (!hasAllPermissions(role, tool.requiredPermissions as Permission[], delegated)) {
      // Allow matching via any canonical/legacy alias when only one group was passed
      if (!hasAnyPermission(role, tool.requiredPermissions as Permission[], delegated)) {
        return false;
      }
    }
  }
  return true;
}

export function assertActorCanRunTool(
  actor: JwtPayload,
  tool: Pick<AgentToolDescriptor, 'name' | 'allowedRoles' | 'requiredPermissions'>,
): void {
  if (!isToolPermittedForActor(actor, tool)) {
    throw new ForbiddenError(
      `Role '${getCanonicalActorRole(actor)}' is not authorized to invoke tool '${tool.name}'`,
    );
  }
}

export function sanitizeToolOutput<T>(payload: T): T {
  if (!payload || typeof payload !== 'object') return payload;
  return redactSensitiveFields(payload as Record<string, unknown>) as unknown as T;
}
