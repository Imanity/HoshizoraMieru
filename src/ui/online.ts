import { useSyncExternalStore } from 'react';

function watch(notify: () => void) {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
}

/** 设备是否连着网络；连着也未必真的通 */
export const useOnline = () => useSyncExternalStore(watch, () => navigator.onLine);
