// ============================================================
// Shared TanStack QueryClient with Strict User-Isolation Support
// ============================================================

import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 2,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

/**
 * Helper to create user-scoped query keys so cached responses
 * never leak across account switches.
 */
export function scopedQueryKey(domain: string, userId?: string | null, ...parts: unknown[]) {
  return [domain, userId || 'anonymous', ...parts] as const;
}
