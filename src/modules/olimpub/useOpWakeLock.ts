import { onMounted, onUnmounted } from 'vue';

/**
 * Böngészős Screen Wake Lock a játékos oldalon: a lap előtérben és látható maradása közben
 * a képernyő nem alszik el (csökkenti a SignalR leszakadást). Nincs UI; nem támogatott böngészőben csend.
 */
export function useOpWakeLock() {
  let sentinel: WakeLockSentinel | null = null;
  let removeGestureListeners: (() => void) | null = null;

  function visible(): boolean {
    return typeof document !== 'undefined' && document.visibilityState === 'visible';
  }

  function supported(): boolean {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator && navigator.wakeLock != null;
  }

  function detachSentinel() {
    if (!sentinel) return;
    sentinel.removeEventListener('release', onSentinelReleased);
    sentinel = null;
  }

  function stopGestureHook() {
    removeGestureListeners?.();
    removeGestureListeners = null;
  }

  function onSentinelReleased() {
    detachSentinel();
    if (visible()) void acquire();
  }

  function hookUserGesture() {
    if (removeGestureListeners) return;
    const onGesture = () => {
      void acquire();
    };
    document.addEventListener('pointerdown', onGesture, { passive: true });
    document.addEventListener('click', onGesture, { passive: true });
    removeGestureListeners = () => {
      document.removeEventListener('pointerdown', onGesture);
      document.removeEventListener('click', onGesture);
    };
  }

  async function acquire() {
    if (!supported() || !visible() || sentinel) return;
    try {
      const next = await navigator.wakeLock.request('screen');
      sentinel = next;
      sentinel.addEventListener('release', onSentinelReleased);
      stopGestureHook();
    } catch (err) {
      const name = err instanceof DOMException ? err.name : (err as Error)?.name;
      if (name === 'NotAllowedError') hookUserGesture();
    }
  }

  async function releaseAll() {
    stopGestureHook();
    if (sentinel) {
      sentinel.removeEventListener('release', onSentinelReleased);
      try {
        await sentinel.release();
      } catch {
        /* már elengedve */
      }
      sentinel = null;
    }
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'visible') {
      void acquire();
      return;
    }
    /* Háttérben a böngésző elengedi — ne erőlködjünk. */
    detachSentinel();
  }

  onMounted(() => {
    if (!supported()) return;
    document.addEventListener('visibilitychange', onVisibilityChange);
    void acquire();
  });

  onUnmounted(() => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    void releaseAll();
  });
}