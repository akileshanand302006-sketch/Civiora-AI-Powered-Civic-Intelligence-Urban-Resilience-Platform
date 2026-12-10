import { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api';
import {
  buildFallbackRoleList,
  type OrganizationSummary,
  type RoleQuotaInfo,
} from './RoleSelectorGrid';

export function useRoleAvailability(organizationSlug: string) {
  const [roles, setRoles] = useState<RoleQuotaInfo[]>(() => buildFallbackRoleList());
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async (slug: string) => {
    setLoading(true);
    try {
      const res = await api.get('/auth/role-availability', {
        params: { organizationSlug: slug.trim() || 'metropolis' },
      });
      const data = res.data?.data;
      if (Array.isArray(data?.roles) && data.roles.length > 0) {
        setRoles(data.roles);
      }
      if (Array.isArray(data?.organizations)) {
        setOrganizations(data.organizations);
      }
    } catch {
      // Retain existing or fallback role list cleanly if gateway is waking up
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const handle = setTimeout(() => {
      void refresh(organizationSlug);
    }, 150);
    return () => clearTimeout(handle);
  }, [organizationSlug, refresh]);

  return { roles, organizations, loading, refresh };
}
