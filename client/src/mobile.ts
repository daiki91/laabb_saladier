import { useEffect, useRef } from 'react';

/**
 * Garde l'écran du téléphone allumé pendant une partie (sinon il se met en veille
 * et la connexion temps réel est coupée). Sans effet si le navigateur ne le permet pas.
 */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
    if (!active || !nav.wakeLock) return;
    let lock: { release: () => Promise<void> } | null = null;
    let cancelled = false;
    const acquire = () => {
      if (document.visibilityState !== 'visible') return;
      nav.wakeLock
        ?.request('screen')
        .then((l) => {
          if (cancelled) l.release().catch(() => {});
          else lock = l;
        })
        .catch(() => {});
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', acquire);
      lock?.release().catch(() => {});
    };
  }, [active]);
}

/** Petite vibration quand une condition devient vraie (ex. « c'est ton tour »). */
export function useVibrateOn(condition: boolean, pattern: number | number[] = [120, 60, 120]) {
  const prev = useRef(condition);
  useEffect(() => {
    if (condition && !prev.current) navigator.vibrate?.(pattern);
    prev.current = condition;
  }, [condition]);
}
