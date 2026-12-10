import React, { createContext, useContext } from 'react';
import { useLiveLocation } from '../hooks/useLiveLocation';

type LocationContextValue = ReturnType<typeof useLiveLocation>;

const LocationContext = createContext<LocationContextValue | null>(null);

export const LocationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const engine = useLiveLocation({ autoResolveAddress: true });
  return <LocationContext.Provider value={engine}>{children}</LocationContext.Provider>;
};

export function useLocationEngine(): LocationContextValue {
  const ctx = useContext(LocationContext);
  if (!ctx) {
    throw new Error('useLocationEngine must be used within a LocationProvider');
  }
  return ctx;
}
