/**
 * Afterparty vendég (közönség) azonosítás a telefonon.
 * - DeviceId: állandó UUID a localStorage-ban (eszközönként egy).
 * - Vendég token + becenév: eseményenként a localStorage-ban.
 * A becenevet a szerver (AP.Guests) tárolja, nem a PlayerDevicePass.
 */
import { Capacitor } from '@capacitor/core';
import type { Router } from 'vue-router';

const DEVICE_KEY = 'ap_device_id';
const GUEST_KEY_PREFIX = 'ap_guest:';
/** Natív (Capacitor) appban nincs használható http origin: a QR / link a publikus appra mutat. */
const PUBLIC_APP_FALLBACK = 'https://app.eventjoy.hu';

export interface ApGuestRecord {
  token: string;
  nickname: string;
  expiresAtUtc: string | null;
}

function makeUuid(): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Állandó eszközazonosító (localStorage). Ha a tároló nem elérhető, a munkamenetre memóriában marad. */
let memoryDeviceId = '';
export function getApDeviceId(): string {
  try {
    const existing = String(localStorage.getItem(DEVICE_KEY) || '').trim();
    if (existing) return existing;
    const created = makeUuid();
    localStorage.setItem(DEVICE_KEY, created);
    return created;
  } catch {
    if (!memoryDeviceId) memoryDeviceId = makeUuid();
    return memoryDeviceId;
  }
}

function guestKey(eventId: number): string {
  return `${GUEST_KEY_PREFIX}${eventId}`;
}

export function readApGuest(eventId: number): ApGuestRecord | null {
  try {
    const raw = localStorage.getItem(guestKey(eventId));
    if (!raw) return null;
    const rec = JSON.parse(raw) as Partial<ApGuestRecord> | null;
    if (!rec || typeof rec !== 'object') return null;
    const token = String(rec.token || '').trim();
    const nickname = String(rec.nickname || '').trim();
    if (!token && !nickname) return null;
    return { token, nickname, expiresAtUtc: rec.expiresAtUtc ? String(rec.expiresAtUtc) : null };
  } catch {
    return null;
  }
}

export function saveApGuest(eventId: number, record: ApGuestRecord) {
  try {
    localStorage.setItem(guestKey(eventId), JSON.stringify(record));
  } catch {
    /* privát mód: a token a munkamenetre a store-ban él */
  }
}

/** Lejárt / érvénytelen token törlése; a becenév marad (csendes újracsatlakozáshoz). */
export function dropApGuestToken(eventId: number) {
  const rec = readApGuest(eventId);
  if (!rec) return;
  saveApGuest(eventId, { ...rec, token: '' });
}

export function clearApGuest(eventId: number) {
  try {
    localStorage.removeItem(guestKey(eventId));
  } catch {
    /* ignore */
  }
}

/** Publikus telefonos oldal abszolút URL-je (a router history módja szerint). */
export function apPhoneAbsoluteUrl(router: Router, eventId: number | string): string {
  const href = router.resolve({ name: 'afterparty-phone', params: { id: String(eventId) } }).href;
  const webOrigin =
    typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol) && !Capacitor.isNativePlatform();
  const origin = webOrigin ? window.location.origin : PUBLIC_APP_FALLBACK;
  return new URL(href, `${origin}/`).href;
}
