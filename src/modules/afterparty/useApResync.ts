import { onMounted, onUnmounted, watch, type Ref } from 'vue';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { onEventLiveJoined } from 'src/services/signalrService';
import { useAfterpartyStore } from 'src/stores/afterparty';

/**
 * GET csak induláskor, StateVersion résnél, és háttérből visszatérő újracsatlakozáskor.
 * `foreground: true` (telefon): app visszatéréskor (visibilitychange / Capacitor appStateChange) is újratölt.
 */
export function useApResync(
  eventId: Ref<number | null>,
  reload: () => void,
  options?: { foreground?: boolean }
) {
  const store = useAfterpartyStore();
  let last = 0;
  let stopJoined: () => void = () => {};
  let stopForeground: () => void = () => {};

  function run() {
    const now = Date.now();
    if (now - last < 800) return;
    last = now;
    reload();
  }

  function markFresh() {
    last = Date.now();
  }

  watch(
    () => store.resyncNonce,
    (nonce, prev) => {
      if (!nonce || nonce === prev) return;
      run();
    }
  );

  function bindForeground() {
    if (!options?.foreground || typeof document === 'undefined') return;
    const onVisible = () => {
      if (document.visibilityState === 'hidden' || !eventId.value) return;
      run();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onVisible);
    let disposed = false;
    let nativeHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive && eventId.value) run();
      }).then((handle) => {
        if (disposed) void handle.remove();
        else nativeHandle = handle;
      });
    }
    stopForeground = () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onVisible);
      if (nativeHandle) void nativeHandle.remove();
    };
  }

  onMounted(() => {
    stopJoined = onEventLiveJoined((join) => {
      if (!eventId.value || join.eventId !== eventId.value) return;
      run();
    });
    bindForeground();
  });

  onUnmounted(() => {
    stopJoined();
    stopForeground();
  });

  /** `refresh`: ugyanaz a (800 ms-ra szűkített) újratöltés, mint a StateVersion rés – polling-tartaléknak. */
  return { markFresh, refresh: run };
}
