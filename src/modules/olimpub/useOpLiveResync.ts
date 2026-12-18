import { onMounted, onUnmounted, ref, type Ref } from 'vue';
import * as signalR from '@microsoft/signalr';
import {
  eventLiveHubState,
  eventLiveJoinedId,
  onEventLiveJoined,
} from 'src/services/signalrService';
import { useOlimpubStore } from 'src/stores/olimpub';
import { opTrace } from './opTrace';

const CHECK_MS = 10_000;
/** Ennyi csend után egy GET, hátha a socket élőnek látszik, de már nem visz semmit. */
const QUIET_MS = 30_000;
/** Szakadt hub mellett se kérdezzünk sűrűbben. */
const STALE_MIN_GAP_MS = 10_000;
/** 401 / 403 után: ritkán, hátha közben jóváhagyták vagy újra belépett. */
const BLOCKED_GAP_MS = 60_000;

/**
 * Hub az elsődleges forrás. A GET csak: minden csoport-join után (első, reconnect, ébredés),
 * és tartaléknak, ha a hub nincs bent az eseményben, vagy QUIET_MS óta nem jött semmi.
 */
export function useOpLiveResync(
  eventId: Readonly<Ref<number | null>>,
  reload: () => unknown,
  opts?: { blocked?: () => boolean; quietMs?: () => number }
) {
  const store = useOlimpubStore();
  let timer: number | null = null;
  let stopJoined: () => void = () => {};
  const lastReloadAt = ref(0);

  function run(reason = 'check') {
    lastReloadAt.value = Date.now();
    opTrace('resync run', { eventId: eventId.value, reason });
    try {
      void Promise.resolve(reload()).catch(() => undefined);
    } catch {
      /* a következő join / ellenőrzés újra próbálja */
    }
  }

  function check() {
    const id = eventId.value;
    if (!id) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const now = Date.now();
    if (opts?.blocked?.()) {
      if (now - lastReloadAt.value >= BLOCKED_GAP_MS) run('blocked');
      return;
    }
    const lastSync = Math.max(store.getGame(id).loadedAt || 0, store.pingAt || 0, lastReloadAt.value);
    const stale =
      eventLiveHubState.value !== signalR.HubConnectionState.Connected || eventLiveJoinedId.value !== id;
    if (stale && now - lastReloadAt.value >= STALE_MIN_GAP_MS) {
      run('hub stale');
      return;
    }
    const quiet = opts?.quietMs?.() ?? QUIET_MS;
    if (now - lastSync >= quiet) run('quiet');
  }

  onMounted(() => {
    stopJoined = onEventLiveJoined((join) => {
      if (eventId.value && join.eventId === eventId.value) run('group joined');
    });
    timer = window.setInterval(check, CHECK_MS);
  });

  onUnmounted(() => {
    stopJoined();
    if (timer != null) window.clearInterval(timer);
  });

  return {
    /** Azonnali GET + teljes szinkron (kézi kapcsolat-gomb). */
    resyncNow: (reason = 'manual') => run(reason),
    /** Utolsó GET / resync (a zombi-kapcsolat UI-hoz). */
    lastReloadAt,
  };
}
