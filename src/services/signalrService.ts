import * as signalR from '@microsoft/signalr';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { computed, ref, readonly } from 'vue';
import { api } from 'src/boot/axios';
import { nullableNumericId } from 'src/utils/apiPayload';
import { applyLiveChange, SIGNALR_LIVE_ACTIONS, type LiveChangeContext } from 'src/utils/eventChange';
import type { SignalRLiveRole } from 'src/utils/eventRoleNav';
import { isSignalRDebug, logSignalR, recordSignalRInbound } from 'src/utils/signalrDebug';
import { isAxiosNetworkError, markNetworkFailure } from 'src/utils/networkStatus';

const LIVE_EVENT_ROUTE_NAMES = new Set([
  'event_manage',
  'event_contribute',
  'event_participants',
  'event_ticket_scan',
  'profitability-organizer',
  'profitability-gamemaster',
  'profitability-participants',
  'profitability-game',
  'profitability-results',
  'profitability-vetites',
  'profitability-display',
  'profitability-event-detail',
  'olimpub-organizer',
  'olimpub-quizmaster',
  'olimpub-participants',
  'olimpub-quiz',
  'olimpub-results',
  'olimpub-display',
  'olimpub-player',
  'olimpub-scan',
  'olimpub-materials',
]);

export function isEventLiveRoute(name: unknown): boolean {
  return LIVE_EVENT_ROUTE_NAMES.has(String(name || ''));
}

/** Esemény kártya / adatlap — jegyolvasásra vár, még nincs a játékos adatlapon. */
export function isEventLobbyRoute(name: unknown): boolean {
  return String(name || '') === 'event_details';
}

export function isEventLiveJoinRoute(name: unknown): boolean {
  return isEventLiveRoute(name) || isEventLobbyRoute(name);
}

export interface EventLiveJoin {
  eventId: number;
  eventUserId: number | null;
  roleName: SignalRLiveRole;
  /** TV: csak event_{id}_display */
  displayOnly?: boolean;
  /** Laptop /display: a szerep csoportok mellé */
  includeDisplayGroup?: boolean;
  /** Olimpub: egy kapcsolat vagy organizer, vagy gamemaster, vagy gamer (+ saját user), vagy display. */
  opChannels?: boolean;
  /** Régi hívók mezője. Olimpubon nem ad második csoportot. */
  includeGamemaster?: boolean;
  displayToken?: string | null;
  /** Afterparty vendég token (apg_...): csak az `event_{id}_participant` csoportra jogosít. */
  guestToken?: string | null;
  /** Afterparty: egy kapcsolat, egy csoport (gamemaster | participant | display). */
  apChannels?: boolean;
  apRole?: 'dj' | 'audience' | 'display';
}

export function eventLiveGroupNames(join: EventLiveJoin): string[] {
  if (join.displayOnly || join.displayToken || join.apRole === 'display') {
    return [`event_${join.eventId}_display`];
  }
  if (join.apChannels) {
    if (join.apRole === 'dj' || join.roleName === 'gamemaster') {
      return [`event_${join.eventId}_gamemaster`];
    }
    return [`event_${join.eventId}_participant`];
  }
  if (join.opChannels) {
    if (join.roleName === 'gamemaster') return [`event_${join.eventId}_gamemaster`];
    if (join.roleName === 'organizer') return [`event_${join.eventId}_organizer`];
    const names = [`event_${join.eventId}_gamer`];
    if (join.eventUserId != null) names.push(`event_${join.eventId}_user_${join.eventUserId}`);
    return names;
  }
  const names = [`event_${join.eventId}_${join.roleName}`, `event_${join.eventId}_gamer`];
  if (join.eventUserId != null) {
    names.push(`event_${join.eventId}_user_${join.eventUserId}`);
  }
  if (join.includeDisplayGroup) {
    names.push(`event_${join.eventId}_display`);
  }
  return names;
}

function groupsKey(join: EventLiveJoin): string {
  return eventLiveGroupNames(join).slice().sort().join('|');
}

export interface EventLiveJoinedMeta {
  stateVersion: number | null;
  serverUtcNow: string;
}

function readJoinMeta(data: unknown): EventLiveJoinedMeta {
  const rec = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  const nested =
    rec.Data && typeof rec.Data === 'object' && !Array.isArray(rec.Data)
      ? (rec.Data as Record<string, unknown>)
      : rec;
  const source = nested.StateVersion != null || nested.ServerUtcNow != null ? nested : rec;
  const version = Number(source.StateVersion ?? source.stateVersion);
  return {
    stateVersion: Number.isFinite(version) ? version : null,
    serverUtcNow: String(source.ServerUtcNow ?? source.serverUtcNow ?? ''),
  };
}

function joinKey(join: EventLiveJoin): string {
  return `${join.eventId}:${join.roleName}:${join.eventUserId ?? ''}:${join.displayOnly ? 'tv' : ''}:${
    join.includeDisplayGroup ? 'wall' : ''
  }:${join.opChannels ? 'op' : ''}:${join.apChannels ? `ap-${join.apRole || join.roleName}` : ''}:${join.includeGamemaster ? 'qm' : ''}`;
}

function isJoinRejected(data: unknown): boolean {
  if (data == null) return false;
  if (typeof data === 'string') return /invalid/i.test(data);
  if (typeof data !== 'object') return false;
  const rec = data as Record<string, unknown>;
  const msg = String(
    rec.Message ?? rec.message ?? rec.Error ?? rec.error ?? rec.ReturnDescription ?? ''
  );
  if (/invalid/i.test(msg)) return true;
  if (rec.ok === false || rec.Success === false || rec.success === false) return true;
  return false;
}

function apiRootUrl(): string {
  return String(api.defaults.baseURL || '').replace(/\/+$/, '');
}

let displayAccessToken = '';
let guestAccessToken = '';

export function setSignalRDisplayToken(token: string | null) {
  displayAccessToken = token || '';
}

/** Afterparty vendég token: ha be van állítva, ez előz meg minden mást (a telefon oldal vendég módban fut). */
export function setSignalRGuestToken(token: string | null) {
  guestAccessToken = String(token || '').trim();
}

function accessToken(): string {
  return guestAccessToken || localStorage.getItem('token') || displayAccessToken;
}

const joinedEventIdRef = ref<number | null>(null);
const connectionIdRef = ref<string | null>(null);
const joinedGroupsRef = ref<string[]>([]);
const hubStateRef = ref<string>(signalR.HubConnectionState.Disconnected);

/** A `/signalr/join` 401 / 403 státusza; sikeres joinnál null. */
const joinDeniedRef = ref<number | null>(null);
/** Elutasított join után a watchdog ennyi ideig nem próbálja újra ugyanazt. */
const JOIN_DENIED_BACKOFF_MS = 120_000;

function authDeniedStatus(err: unknown): number | null {
  const status = (err as { response?: { status?: unknown } } | null)?.response?.status;
  return status === 401 || status === 403 ? status : null;
}

const joinListeners = new Set<(join: EventLiveJoin, meta?: EventLiveJoinedMeta) => void>();

/** Minden sikeres csoport-join után (első, reconnect, ébredés, watchdog). A hub nem pótolja a kihagyott pinget. */
export function onEventLiveJoined(
  listener: (join: EventLiveJoin, meta?: EventLiveJoinedMeta) => void
): () => void {
  joinListeners.add(listener);
  return () => {
    joinListeners.delete(listener);
  };
}

export const eventLiveJoinDenied = readonly(joinDeniedRef);
export const eventLiveJoinedId = readonly(joinedEventIdRef);
export const eventLiveConnectionId = readonly(connectionIdRef);
export const eventLiveJoinedGroups = readonly(joinedGroupsRef);
/** HubConnection.state — nem ugyanaz, mint „a szerver csoportban tart”. */
export const eventLiveHubState = readonly(hubStateRef);

export type EventLiveState = 'live' | 'reconnecting' | 'offline';

/**
 * Felhasználóbarát kapcsolat-állapot (jelzőpont a UI-nak):
 * `live` = a socket él ÉS a csoport-join megvan; `reconnecting` = épül / újraépül / join folyamatban;
 * `offline` = nincs kapcsolat, vagy a join-t a szerver elutasította (401/403).
 */
export const eventLiveState = computed<EventLiveState>(() => {
  if (joinDeniedRef.value != null) return 'offline';
  const state = hubStateRef.value;
  if (state === signalR.HubConnectionState.Connected) {
    return joinedEventIdRef.value != null ? 'live' : 'reconnecting';
  }
  if (
    state === signalR.HubConnectionState.Connecting ||
    state === signalR.HubConnectionState.Reconnecting
  ) {
    return 'reconnecting';
  }
  return 'offline';
});

function coalesceHubPayload(action: string, args: unknown[]): unknown {
  if (args.length === 0) return { Action: action };
  if (args.length === 1) return args[0];
  const merged: Record<string, unknown> = { Action: action };
  for (const arg of args) {
    if (typeof arg === 'string') {
      try {
        const parsed = JSON.parse(arg);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          Object.assign(merged, parsed as Record<string, unknown>);
          continue;
        }
      } catch {
        /* not json */
      }
    }
    if (arg && typeof arg === 'object' && !Array.isArray(arg)) {
      Object.assign(merged, arg as Record<string, unknown>);
      continue;
    }
    if (typeof arg === 'number' && Number.isFinite(arg) && merged.EventID == null) {
      merged.EventID = arg;
    }
  }
  return merged;
}

const EXTRA_HUB_METHODS = [
  'Receive',
  'ReceiveChange',
  'EventChange',
  'Notify',
  'Send',
  'Broadcast',
  'Change',
  'LiveChange',
  'ReceiveNotification',
  'ReceiveEventChange',
];

const KNOWN_HUB_METHODS = new Set([...SIGNALR_LIVE_ACTIONS, ...EXTRA_HUB_METHODS]);

/** Ping; a szerver-timeoutnak ennek a kétszeresének kell lennie. */
const KEEP_ALIVE_MS = 15_000;
const SERVER_TIMEOUT_MS = 60_000;
const STALE_CHECK_MS = 20_000;
const REJOIN_WHILE_CONNECTED_MS = 120_000;
const JOIN_RETRY_ATTEMPTS = 4;
const CONNECT_WAIT_MS = 15_000;

/** Soha nem adja fel: 0, 2, 5, 10, 15, aztán 30 mp-enként. */
const infiniteReconnect: signalR.IRetryPolicy = {
  nextRetryDelayInMilliseconds(retryContext) {
    const steps = [0, 2000, 5000, 10000, 15000, 30000];
    return steps[Math.min(retryContext.previousRetryCount, steps.length - 1)];
  },
};

function isLifecycleDisconnect(message: string): boolean {
  return (
    /being frozen/i.test(message) ||
    /WebSocket closed with status code:\s*1006/i.test(message) ||
    /Failed to start the connection.+1006/i.test(message)
  );
}

/** Chrome tab-freeze / 1006 ne legyen piros Error — a kliens reconnectel. */
const hubLogger: signalR.ILogger = {
  log(level, message) {
    const text = String(message);
    if (isLifecycleDisconnect(text)) {
      if (isSignalRDebug()) console.info('[EJ SignalR] lifecycle', text);
      return;
    }
    if (isSignalRDebug() || level >= signalR.LogLevel.Error) {
      if (level >= signalR.LogLevel.Error) console.error(text);
      else console.log(text);
    }
  },
};

function delay(ms: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function createDebugHubProtocol(onInvocation: (target: string, args: unknown[]) => void): signalR.IHubProtocol {
  const inner = new signalR.JsonHubProtocol();
  return {
    name: inner.name,
    version: inner.version,
    transferFormat: inner.transferFormat,
    parseMessages(input, logger) {
      const messages = inner.parseMessages(input, logger);
      for (const msg of messages) {
        if (msg.type === signalR.MessageType.Invocation) {
          onInvocation(msg.target, msg.arguments || []);
        }
      }
      return messages;
    },
    writeMessage(message) {
      return inner.writeMessage(message);
    },
  };
}

class EventLiveService {
  private connection: signalR.HubConnection | null = null;
  private joinedEventId: number | null = null;
  /** Amíg az élő oldalon vagyunk, ezt tartjuk — onclose sem törli. */
  private desiredJoin: EventLiveJoin | null = null;
  private listenersBound = false;
  private connectInFlight: Promise<void> | null = null;
  private stopInFlight: Promise<void> | null = null;
  private stopRequested = false;
  private lastJoinAt = 0;
  private deniedJoinKey = '';
  private deniedAt = 0;
  /** 403: ez a csoportlista nem próbálkozik újra, amíg a kért nevek nem változnak. */
  private deniedGroups = '';

  get eventId(): number | null {
    return this.joinedEventId;
  }

  private liveChangeContext(): LiveChangeContext {
    const join = this.desiredJoin;
    const display = Boolean(join?.displayOnly || join?.displayToken || join?.includeDisplayGroup);
    return {
      eventId: join?.eventId ?? this.joinedEventId,
      eventUserId: join?.eventUserId ?? null,
      roleName: join?.roleName ?? null,
      ptaRefresh: display ? 'display' : join?.eventUserId != null ? 'userdata' : null,
      useDisplayToken: Boolean(join?.displayOnly || join?.displayToken),
    };
  }

  private setJoined(join: EventLiveJoin | null) {
    this.joinedEventId = join?.eventId ?? null;
    joinedEventIdRef.value = join?.eventId ?? null;
    joinedGroupsRef.value = join ? eventLiveGroupNames(join) : [];
    connectionIdRef.value = join != null ? this.connection?.connectionId || null : null;
    if (join) this.lastJoinAt = Date.now();
    this.refreshHubState();
  }

  private refreshHubState() {
    hubStateRef.value = this.connection?.state || signalR.HubConnectionState.Disconnected;
  }

  public async connectToEvent(join: EventLiveJoin, options?: { forceJoin?: boolean }): Promise<void> {
    const id = nullableNumericId(join.eventId);
    if (id == null) return;
    const next: EventLiveJoin = { ...join, eventId: id };
    if (this.stopInFlight) await this.stopInFlight;
    this.stopRequested = false;
    this.desiredJoin = next;

    if (this.connectInFlight) await this.connectInFlight;
    if (this.stopRequested) return;

    this.connectInFlight = this.connectToEventInner(next, options?.forceJoin === true);
    try {
      await this.connectInFlight;
    } finally {
      this.connectInFlight = null;
    }
  }

  private async connectToEventInner(join: EventLiveJoin, forceJoin: boolean): Promise<void> {
    let lastError: unknown = new Error('SignalR kapcsolat nem jött létre.');
    for (let attempt = 0; attempt < JOIN_RETRY_ATTEMPTS; attempt += 1) {
      if (this.stopRequested) return;
      try {
        await this.ensureConnection();
        if (this.connection?.state === signalR.HubConnectionState.Connected) {
          lastError = null;
          break;
        }
      } catch (err) {
        lastError = err;
        if (isAxiosNetworkError(err)) markNetworkFailure();
      }
      await delay(400 * (attempt + 1));
    }
    if (!this.connection || this.connection.state !== signalR.HubConnectionState.Connected) {
      throw lastError instanceof Error ? lastError : new Error('SignalR kapcsolat nem jött létre.');
    }
    const wantedGroups = groupsKey(join);
    const alreadyJoined =
      this.joinedEventId === join.eventId &&
      joinedGroupsRef.value.slice().sort().join('|') === wantedGroups &&
      wantedGroups !== '';
    if (!forceJoin && alreadyJoined) return;
    if (this.stopRequested) return;
    if (this.sameDeniedGroups(join)) return;
    await this.joinGroups(join);
  }

  public async startConnection() {
    await this.ensureConnection();
  }

  public stopConnection() {
    void this.stopConnectionAsync();
  }

  public async stopConnectionAsync(): Promise<void> {
    this.stopRequested = true;
    this.desiredJoin = null;
    this.setJoined(null);
    const connection = this.connection;
    this.connection = null;
    this.listenersBound = false;
    if (connection) {
      for (const action of [...SIGNALR_LIVE_ACTIONS, ...EXTRA_HUB_METHODS]) connection.off(action);
    }
    if (!connection || connection.state === signalR.HubConnectionState.Disconnected) return;
    logSignalR('stop', { connectionId: connection.connectionId });
    const stopping = connection.stop().catch(() => undefined);
    this.stopInFlight = stopping;
    try {
      await stopping;
    } finally {
      if (this.stopInFlight === stopping) this.stopInFlight = null;
    }
  }

  /** Előtér / online: reconnect + csoport-join, akkor is ha a socket „élőnek” látszik. */
  private sameDeniedGroups(join: EventLiveJoin): boolean {
    return joinDeniedRef.value === 403 && this.deniedGroups !== '' && this.deniedGroups === groupsKey(join);
  }

  public async resumeFromForeground(options?: { fromNative?: boolean }): Promise<void> {
    if (this.stopRequested || !this.desiredJoin) return;
    if (this.sameDeniedGroups(this.desiredJoin)) return;
    if (!options?.fromNative && typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    try {
      await this.connectToEvent(this.desiredJoin, { forceJoin: true });
    } catch (err) {
      console.error('SignalR előtér-csatlakozás sikertelen:', err);
    }
  }

  /** Watchdog: szakadt socket, hiányzó join, vagy 60 mp-es csendes rejoin. */
  public async resumeIfNeeded(): Promise<void> {
    if (this.stopRequested || !this.desiredJoin) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (this.sameDeniedGroups(this.desiredJoin)) return;
    if (
      this.deniedJoinKey &&
      this.deniedJoinKey === joinKey(this.desiredJoin) &&
      Date.now() - this.deniedAt < JOIN_DENIED_BACKOFF_MS
    ) {
      return;
    }
    const state = this.connection?.state;
    const staleJoin =
      this.joinedEventId == null || this.joinedEventId !== this.desiredJoin.eventId;
    const staleSocket = !state || state === signalR.HubConnectionState.Disconnected;
    const dueRejoin =
      state === signalR.HubConnectionState.Connected &&
      !staleJoin &&
      this.lastJoinAt > 0 &&
      Date.now() - this.lastJoinAt >= REJOIN_WHILE_CONNECTED_MS + Math.floor(Math.random() * 20_000);
    if (!staleSocket && !staleJoin && !dueRejoin) {
      this.refreshHubState();
      return;
    }
    try {
      await this.connectToEvent(this.desiredJoin, {
        forceJoin: staleJoin || dueRejoin || staleSocket,
      });
    } catch (err) {
      console.error('SignalR watchdog csatlakozás sikertelen:', err);
    }
  }

  private async ensureConnection(): Promise<void> {
    if (this.stopRequested) {
      throw new Error('SignalR leállítva.');
    }
    if (!this.connection) {
      let built: signalR.HubConnection | null = null;
      built = new signalR.HubConnectionBuilder()
        .withUrl(apiRootUrl(), {
          accessTokenFactory: () => accessToken(),
          // Azure Functions CORS does not send Allow-Credentials; the JS client
          // defaults to withCredentials: true and the browser then fails negotiate
          // with TypeError: Failed to fetch. Token goes in Authorization instead.
          withCredentials: false,
          transport:
            signalR.HttpTransportType.WebSockets |
            signalR.HttpTransportType.ServerSentEvents |
            signalR.HttpTransportType.LongPolling,
        })
        .withHubProtocol(
          createDebugHubProtocol((target, args) => {
            if (!built || this.connection !== built) return;
            logSignalR('wire', { target, args });
            if (KNOWN_HUB_METHODS.has(target)) return;
            recordSignalRInbound({
              method: target,
              action: target,
              eventId: this.joinedEventId,
              toStatusId: null,
              applied: false,
              note: 'unknown hub method — applying by payload Action',
            });
            applyLiveChange(target, coalesceHubPayload(target, args), this.joinedEventId, this.liveChangeContext());
          })
        )
        .withKeepAliveInterval(KEEP_ALIVE_MS)
        .withServerTimeout(SERVER_TIMEOUT_MS)
        .withAutomaticReconnect(infiniteReconnect)
        .configureLogging(isSignalRDebug() ? signalR.LogLevel.Trace : hubLogger)
        .build();
      this.connection = built;
      this.bindListeners(this.connection);
    }

    await this.waitUntilNotBusy();

    if (this.connection.state === signalR.HubConnectionState.Connected) return;

    if (this.connection.state === signalR.HubConnectionState.Disconnected) {
      await this.connection.start();
      logSignalR('connected', {
        connectionId: this.connection.connectionId,
        url: apiRootUrl(),
      });
      this.refreshHubState();
    }

    await this.waitUntilNotBusy();
    if (this.connection.state !== signalR.HubConnectionState.Connected) {
      throw new Error('SignalR kapcsolat nem jött létre.');
    }
  }

  private async waitUntilNotBusy(): Promise<void> {
    if (!this.connection) return;
    const deadline = Date.now() + CONNECT_WAIT_MS;
    while (
      this.connection.state === signalR.HubConnectionState.Connecting ||
      this.connection.state === signalR.HubConnectionState.Reconnecting
    ) {
      if (Date.now() > deadline) break;
      await delay(200);
    }
  }

  private bindListeners(connection: signalR.HubConnection) {
    if (this.listenersBound) return;
    this.listenersBound = true;

    const methods = [...SIGNALR_LIVE_ACTIONS, ...EXTRA_HUB_METHODS];
    for (const action of methods) {
      connection.on(action, (...args: unknown[]) => {
        if (this.connection !== connection) return;
        logSignalR(`hub ${action}`, args);
        applyLiveChange(action, coalesceHubPayload(action, args), this.joinedEventId, this.liveChangeContext());
      });
    }

    connection.onreconnecting(() => {
      if (this.connection !== connection) return;
      // Csak a jelzett állapot frissül (Reconnecting); a join-kezelést az onreconnected / watchdog végzi.
      this.refreshHubState();
    });
    connection.onreconnected(() => {
      if (this.connection !== connection) return;
      this.refreshHubState();
      logSignalR('reconnected', { connectionId: connection.connectionId });
      const join = this.desiredJoin;
      if (!join || this.stopRequested) return;
      this.setJoined(null);
      void this.joinGroups(join).catch((err) => {
        console.error('SignalR csoport újracsatlakozás sikertelen:', err);
      });
    });
    connection.onclose((err) => {
      if (this.connection !== connection) return;
      this.refreshHubState();
      logSignalR('closed', err?.message || 'ok');
      this.setJoined(null);
      if (this.stopRequested || !this.desiredJoin) return;
      window.setTimeout(() => {
        void this.resumeIfNeeded();
      }, 1000);
    });
  }

  private connectionStillHolds(connectionId: string): boolean {
    return (
      this.connection != null &&
      this.connection.state === signalR.HubConnectionState.Connected &&
      this.connection.connectionId === connectionId
    );
  }

  private async joinGroups(join: EventLiveJoin): Promise<void> {
    const groupNames = eventLiveGroupNames(join);
    const asksOrganizer = groupNames.some((name) => name.endsWith('_organizer'));
    const asksGamemaster = groupNames.some((name) => name.endsWith('_gamemaster'));
    if (asksOrganizer && asksGamemaster) {
      throw new Error('SignalR join: egy kapcsolat nem kérheti egyszerre az organizer és a gamemaster csoportot.');
    }
    if (join.displayOnly || join.displayToken) {
      if (groupNames.length !== 1 || !groupNames[0]?.endsWith('_display')) {
        throw new Error('SignalR join: a kijelző token csak a display csoportot kérheti.');
      }
    } else if (join.apChannels) {
      const allowed = groupNames.every((name) => /^event_\d+_(gamemaster|participant|display)$/.test(name));
      if (groupNames.length !== 1 || !allowed) {
        throw new Error('SignalR join: az Afterparty csak gamemaster, participant vagy display csoportot kérhet.');
      }
    } else if (join.opChannels) {
      const allowed = groupNames.every(
        (name) =>
          /^event_\d+_(organizer|gamemaster|gamer|display)$/.test(name) || /^event_\d+_user_\d+$/.test(name)
      );
      if (!groupNames.length || !allowed) {
        throw new Error('SignalR join: az Olimpub csak organizer, gamemaster, gamer, saját user vagy display csoportot kérhet.');
      }
    } else if (!join.displayOnly && (join.eventUserId == null || groupNames.length < 3)) {
      throw new Error('SignalR join: hiányzik a szerepkör, a gamer vagy a privát csoport (eventUserId).');
    }
    if (join.displayOnly && groupNames.length !== 1) {
      throw new Error('SignalR join: a TV csak a display csoportot kérheti.');
    }

    let lastError: unknown = new Error('Nincs SignalR connectionId.');
    for (let attempt = 0; attempt < JOIN_RETRY_ATTEMPTS; attempt += 1) {
      if (this.stopRequested) return;
      try {
        await this.ensureConnection();
      } catch (err) {
        lastError = err;
        if (isAxiosNetworkError(err)) markNetworkFailure();
        await delay(400 * (attempt + 1));
        continue;
      }
      const connectionId = this.connection?.connectionId;
      if (!connectionId || !this.connectionStillHolds(connectionId)) {
        lastError = new Error('SignalR kapcsolat nem él a join előtt.');
        await delay(400 * (attempt + 1));
        continue;
      }
      const body = { connectionId, groupNames };
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (join.displayToken) {
        headers['X-Pta-Display-Token'] = join.displayToken;
      }
      const guestToken = String(join.guestToken || '').trim();
      if (guestToken) {
        headers['X-Ap-Guest-Token'] = guestToken;
      }
      logSignalR('join POST', { ...body, attempt });
      try {
        // Vendégnél: a bejelentkezett JWT nem megy vele, és a 401 nem léptet ki senkit (az oldal kezeli).
        const response = await api.post(
          '/signalr/join',
          body,
          guestToken ? { headers, skipAuth: true, skipErrorNotify: true } : { headers }
        );
        logSignalR('join response', {
          status: response.status,
          data: response.data ?? null,
        });
        if (isJoinRejected(response.data)) {
          throw new Error('SignalR joinGroup elutasítva (invalid payload).');
        }
        const joinMeta = readJoinMeta(response.data);
        void import('src/stores/olimpub').then((mod) => {
          const noteJoin = mod.useOlimpubStore().noteJoinClock;
          if (typeof noteJoin === 'function') {
            noteJoin(join.eventId, joinMeta.stateVersion, joinMeta.serverUtcNow);
          }
        });
        if (!this.connectionStillHolds(connectionId)) {
          lastError = new Error('SignalR kapcsolat megszakadt a join közben.');
          this.setJoined(null);
          await delay(400 * (attempt + 1));
          continue;
        }
        this.setJoined(join);
        joinDeniedRef.value = null;
        this.deniedJoinKey = '';
        this.deniedGroups = '';
        for (const listener of joinListeners) {
          try {
            listener(join, joinMeta);
          } catch (err) {
            console.error('SignalR join listener hiba:', err);
          }
        }
        return;
      } catch (err) {
        lastError = err;
        if (isAxiosNetworkError(err)) markNetworkFailure();
        this.setJoined(null);
        const denied = authDeniedStatus(err);
        if (denied != null) {
          joinDeniedRef.value = denied;
          this.deniedJoinKey = joinKey(join);
          this.deniedAt = Date.now();
          if (denied === 403) this.deniedGroups = groupsKey(join);
          throw err;
        }
        await delay(500 * (attempt + 1));
      }
    }
    throw lastError;
  }
}

export const signalRService = new EventLiveService();

export async function connectToEventLive(join: EventLiveJoin): Promise<void> {
  await signalRService.connectToEvent(join);
}

export function disconnectEventLive(): void {
  signalRService.stopConnection();
}

function installEventLiveResume() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const onForeground = () => {
    if (document.visibilityState === 'hidden') return;
    void signalRService.resumeFromForeground();
  };
  document.addEventListener('visibilitychange', onForeground);
  document.addEventListener('resume', onForeground);
  window.addEventListener('pageshow', onForeground);
  window.addEventListener('focus', onForeground);
  window.addEventListener('online', onForeground);
  if (Capacitor.isNativePlatform()) {
    void App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void signalRService.resumeFromForeground({ fromNative: true });
    });
  }
  window.setInterval(() => {
    void signalRService.resumeIfNeeded();
  }, STALE_CHECK_MS);
}

installEventLiveResume();
