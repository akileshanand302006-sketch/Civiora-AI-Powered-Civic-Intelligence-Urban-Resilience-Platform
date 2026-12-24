import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

export function useDashboardSection(defaultSection: string): [string, (next: string) => void] {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const [section, setSectionState] = useState<string>(tabParam || defaultSection);

  useEffect(() => {
    if (tabParam && tabParam !== section) {
      setSectionState(tabParam);
    }
  }, [tabParam, section]);

  const setSection = useCallback(
    (next: string) => {
      setSectionState(next);
      setSearchParams(
        (prev) => {
          const updated = new URLSearchParams(prev);
          if (next === defaultSection) {
            updated.delete('tab');
          } else {
            updated.set('tab', next);
          }
          return updated;
        },
        { replace: true },
      );
    },
    [defaultSection, setSearchParams],
  );

  return [section, setSection];
}
