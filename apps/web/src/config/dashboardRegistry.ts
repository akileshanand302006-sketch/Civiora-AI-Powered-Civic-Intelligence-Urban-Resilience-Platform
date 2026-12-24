import { ROLES, type Role } from '@civicpulse/shared';
import {
  ROLE_DASHBOARD_PATHS,
  getDashboardPathForRole,
} from './navigation/navigationResolver';

export const roleDashboardMap: Record<Role, string> = ROLE_DASHBOARD_PATHS;
export { ROLES, getDashboardPathForRole };
