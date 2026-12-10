import { useCallback, useEffect, useState } from 'react';
import {
  checkGeolocationPermission,
  subscribeGeolocationPermission,
} from '../services/location/locationService';

export function useLocationPermission() {
  const [permission, setPermission] = useState<PermissionState | 'unsupported'>('prompt');

  const refreshPermission = useCallback(async () => {
    const state = await checkGeolocationPermission();
    setPermission(state);
    return state;
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};

    subscribeGeolocationPermission((nextState) => {
      if (active) setPermission(nextState);
    }).then((cleanup) => {
      if (active) {
        unsubscribe = cleanup;
      } else {
        cleanup();
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return { permission, setPermission, refreshPermission };
}
