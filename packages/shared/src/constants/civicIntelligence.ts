// ============================================================
// Civiora Stage 1 & Stage 2 Canonical Intelligence Taxonomy & Contracts
// Synchronized across Shared Package, Express Backend, FastAPI AI Service & React Web
// ============================================================

import { mapAiCategoryToCanonical, type IncidentCategory } from './incidents';

export const CANONICAL_CIVIC_ISSUE_CLASSES = [
  'POTHOLE',
  'LONGITUDINAL_CRACK',
  'TRANSVERSE_CRACK',
  'ALLIGATOR_CRACK',
  'ROAD_SURFACE_DAMAGE',
  'GARBAGE_PILE',
  'PLASTIC_WASTE',
  'OVERFLOWING_BIN',
  'ILLEGAL_DUMPING',
  'WATERLOGGING',
  'DRAINAGE_DAMAGE',
  'OPEN_DRAIN',
  'BLOCKED_DRAIN',
  'EXPOSED_ELECTRICAL_WIRE',
  'DAMAGED_ELECTRICAL_POLE',
  'DAMAGED_TRANSFORMER',
  'STREETLIGHT_FAILURE',
  'BROKEN_FOOTPATH',
  'DAMAGED_ROADSIDE_STRUCTURE',
  'FALLEN_TREE',
  'DAMAGED_PUBLIC_PROPERTY',
] as const;

export type CanonicalCivicIssueClass = (typeof CANONICAL_CIVIC_ISSUE_CLASSES)[number];

export const CANONICAL_ISSUE_CLASS_LABELS: Record<CanonicalCivicIssueClass, string> = {
  POTHOLE: 'Pothole',
  LONGITUDINAL_CRACK: 'Longitudinal Road Crack',
  TRANSVERSE_CRACK: 'Transverse Road Crack',
  ALLIGATOR_CRACK: 'Alligator Pavement Crack',
  ROAD_SURFACE_DAMAGE: 'Road Surface Damage',
  GARBAGE_PILE: 'Garbage Pile',
  PLASTIC_WASTE: 'Plastic Waste Accumulation',
  OVERFLOWING_BIN: 'Overflowing Waste Bin',
  ILLEGAL_DUMPING: 'Illegal Dumping',
  WATERLOGGING: 'Waterlogging / Urban Flooding',
  DRAINAGE_DAMAGE: 'Drainage Structural Damage',
  OPEN_DRAIN: 'Unprotected Open Drain',
  BLOCKED_DRAIN: 'Blocked Storm Drain',
  EXPOSED_ELECTRICAL_WIRE: 'Exposed Electrical Wire',
  DAMAGED_ELECTRICAL_POLE: 'Damaged Electrical Pole',
  DAMAGED_TRANSFORMER: 'Damaged Transformer',
  STREETLIGHT_FAILURE: 'Streetlight Failure',
  BROKEN_FOOTPATH: 'Broken Footpath / Sidewalk',
  DAMAGED_ROADSIDE_STRUCTURE: 'Damaged Roadside Structure',
  FALLEN_TREE: 'Fallen Tree / Branch',
  DAMAGED_PUBLIC_PROPERTY: 'Damaged Public Property',
};

export const CANONICAL_TO_INCIDENT_CATEGORY: Record<CanonicalCivicIssueClass, IncidentCategory> = {
  POTHOLE: 'pothole',
  LONGITUDINAL_CRACK: 'road_damage',
  TRANSVERSE_CRACK: 'road_damage',
  ALLIGATOR_CRACK: 'road_damage',
  ROAD_SURFACE_DAMAGE: 'road_damage',
  GARBAGE_PILE: 'garbage_accumulation',
  PLASTIC_WASTE: 'garbage_accumulation',
  OVERFLOWING_BIN: 'garbage_accumulation',
  ILLEGAL_DUMPING: 'illegal_dumping',
  WATERLOGGING: 'flooding',
  DRAINAGE_DAMAGE: 'drainage_blockage',
  OPEN_DRAIN: 'unsafe_public_space',
  BLOCKED_DRAIN: 'drainage_blockage',
  EXPOSED_ELECTRICAL_WIRE: 'exposed_electrical_hazard',
  DAMAGED_ELECTRICAL_POLE: 'exposed_electrical_hazard',
  DAMAGED_TRANSFORMER: 'transformer_hazard',
  STREETLIGHT_FAILURE: 'broken_streetlight',
  BROKEN_FOOTPATH: 'damaged_sidewalk',
  DAMAGED_ROADSIDE_STRUCTURE: 'public_infrastructure_damage',
  FALLEN_TREE: 'fallen_tree',
  DAMAGED_PUBLIC_PROPERTY: 'public_infrastructure_damage',
};

export const LEGACY_SYNONYM_TO_CANONICAL_CLASS: Record<string, CanonicalCivicIssueClass> = {
  pothole: 'POTHOLE',
  longitudinal_crack: 'LONGITUDINAL_CRACK',
  transverse_crack: 'TRANSVERSE_CRACK',
  alligator_crack: 'ALLIGATOR_CRACK',
  road_crack: 'ROAD_SURFACE_DAMAGE',
  road_damage: 'ROAD_SURFACE_DAMAGE',
  road_surface_damage: 'ROAD_SURFACE_DAMAGE',
  garbage: 'GARBAGE_PILE',
  garbage_pile: 'GARBAGE_PILE',
  garbage_accumulation: 'GARBAGE_PILE',
  plastic_bottle: 'PLASTIC_WASTE',
  plastic_waste: 'PLASTIC_WASTE',
  overflowing_bin: 'OVERFLOWING_BIN',
  illegal_dumping: 'ILLEGAL_DUMPING',
  waterlogging: 'WATERLOGGING',
  flooding: 'WATERLOGGING',
  drainage_damage: 'DRAINAGE_DAMAGE',
  drainage_obstruction: 'BLOCKED_DRAIN',
  drainage_blockage: 'BLOCKED_DRAIN',
  open_drain: 'OPEN_DRAIN',
  blocked_drain: 'BLOCKED_DRAIN',
  exposed_electrical_wire: 'EXPOSED_ELECTRICAL_WIRE',
  exposed_electrical_hazard: 'EXPOSED_ELECTRICAL_WIRE',
  damaged_electrical_pole: 'DAMAGED_ELECTRICAL_POLE',
  damaged_transformer: 'DAMAGED_TRANSFORMER',
  transformer_hazard: 'DAMAGED_TRANSFORMER',
  transformer_spark: 'DAMAGED_TRANSFORMER',
  broken_streetlight: 'STREETLIGHT_FAILURE',
  damaged_streetlight: 'STREETLIGHT_FAILURE',
  streetlight_failure: 'STREETLIGHT_FAILURE',
  damaged_sidewalk: 'BROKEN_FOOTPATH',
  broken_footpath: 'BROKEN_FOOTPATH',
  damaged_roadside_structure: 'DAMAGED_ROADSIDE_STRUCTURE',
  fallen_tree: 'FALLEN_TREE',
  public_infrastructure_damage: 'DAMAGED_PUBLIC_PROPERTY',
  damaged_public_property: 'DAMAGED_PUBLIC_PROPERTY',
};

export function normalizeToCanonicalIssueClass(raw?: string | null): CanonicalCivicIssueClass | null {
  if (!raw) return null;
  const key = String(raw).trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (LEGACY_SYNONYM_TO_CANONICAL_CLASS[key]) {
    return LEGACY_SYNONYM_TO_CANONICAL_CLASS[key];
  }
  const upper = key.toUpperCase() as CanonicalCivicIssueClass;
  if ((CANONICAL_CIVIC_ISSUE_CLASSES as readonly string[]).includes(upper)) {
    return upper;
  }
  const cat = mapAiCategoryToCanonical(raw);
  const reverseMap: Partial<Record<IncidentCategory, CanonicalCivicIssueClass>> = {
    pothole: 'POTHOLE',
    road_damage: 'ROAD_SURFACE_DAMAGE',
    garbage_accumulation: 'GARBAGE_PILE',
    illegal_dumping: 'ILLEGAL_DUMPING',
    flooding: 'WATERLOGGING',
    drainage_blockage: 'BLOCKED_DRAIN',
    exposed_electrical_hazard: 'EXPOSED_ELECTRICAL_WIRE',
    transformer_hazard: 'DAMAGED_TRANSFORMER',
    transformer_spark: 'DAMAGED_TRANSFORMER',
    broken_streetlight: 'STREETLIGHT_FAILURE',
    damaged_sidewalk: 'BROKEN_FOOTPATH',
    fallen_tree: 'FALLEN_TREE',
    public_infrastructure_damage: 'DAMAGED_PUBLIC_PROPERTY',
    unsafe_public_space: 'OPEN_DRAIN',
  };
  return reverseMap[cat] ?? null;
}

export function mapCanonicalClassToIncidentCategory(
  issueClass?: string | null,
): IncidentCategory {
  const canonical = normalizeToCanonicalIssueClass(issueClass);
  if (canonical) return CANONICAL_TO_INCIDENT_CATEGORY[canonical];
  return mapAiCategoryToCanonical(issueClass);
}

export const AI_SEVERITY_LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type AISeverityLevel = (typeof AI_SEVERITY_LEVELS)[number];

export const DUPLICATE_MATCH_STATUSES = [
  'POSSIBLE_DUPLICATE',
  'LIKELY_DUPLICATE',
  'RELATED_INCIDENT',
  'NO_MATCH',
] as const;
export type DuplicateMatchStatus = (typeof DUPLICATE_MATCH_STATUSES)[number];

export const RESOLUTION_VERIFICATION_STATUSES = [
  'LIKELY_RESOLVED',
  'LIKELY_UNRESOLVED',
  'INSUFFICIENT_EVIDENCE',
  'MANUAL_REVIEW_REQUIRED',
] as const;
export type ResolutionVerificationStatus = (typeof RESOLUTION_VERIFICATION_STATUSES)[number];

export const WORKER_TRACKING_STATES = [
  'NOT_SHARING',
  'ACTIVE_ON_SHIFT',
  'EN_ROUTE',
  'ON_SITE',
  'PAUSED',
  'ENDED',
] as const;
export type WorkerTrackingState = (typeof WORKER_TRACKING_STATES)[number];

export const HOTSPOT_CLASSIFICATIONS = [
  'EMERGING',
  'ACTIVE',
  'RECURRING',
  'CRITICAL',
  'STABILIZING',
  'RESOLVED',
] as const;
export type HotspotClassification = (typeof HOTSPOT_CLASSIFICATIONS)[number];

export const INFRASTRUCTURE_ASSET_TYPES = [
  'ROAD_SEGMENT',
  'DRAINAGE_LINE',
  'CULVERT',
  'STREETLIGHT_POLE',
  'TRANSFORMER',
  'ELECTRICAL_POLE',
  'WASTE_COLLECTION_POINT',
  'WATER_PIPELINE',
  'FOOTPATH',
  'PUBLIC_PARK',
  'MUNICIPAL_BUILDING',
  'BRIDGE',
  'TRAFFIC_JUNCTION',
] as const;
export type CanonicalInfrastructureAssetType = (typeof INFRASTRUCTURE_ASSET_TYPES)[number];

export const CURI_DIMENSION_WEIGHTS = {
  infrastructureCondition: 0.25,
  civicIssueResolution: 0.25,
  recurringIncidentRisk: 0.20,
  environmentalResilience: 0.15,
  maintenanceReadiness: 0.15,
} as const;

export type CURIScoreBand = 'CRITICAL' | 'FRAGILE' | 'MODERATE' | 'RESILIENT' | 'HIGHLY_RESILIENT' | 'INSUFFICIENT_DATA';

export function classifyCURIBand(score: number | null): CURIScoreBand {
  if (score === null || !Number.isFinite(score)) return 'INSUFFICIENT_DATA';
  if (score < 25) return 'CRITICAL';
  if (score < 50) return 'FRAGILE';
  if (score < 70) return 'MODERATE';
  if (score < 85) return 'RESILIENT';
  return 'HIGHLY_RESILIENT';
}
