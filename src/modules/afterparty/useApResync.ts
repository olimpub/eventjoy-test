import { onMounted, onUnmounted, watch, type Ref } from 'vue';
import { onEventLiveJoined } from 'src/services/signalrService';
import { useAfterpartyStore } from 'src/stores/afterparty';

/** GET csak induláskor, StateVersion résnél, és háttérből visszatérő újracsatlakozáskor. */
export function useApResync(eventId: Ref<number | null>, reload: () => void) {
  const store = useAfterpartyStore();
  let last = 0;
  let stopJoined: () => void = () => {};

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

  onMounted(() => {
    stopJoined = onEventLiveJoined((join) => {
      if (!eventId.value || join.eventId !== eventId.value) return;
      run();
    });
  });

  onUnmounted(() => {
    stopJoined();
  });

  return { markFresh };
}
