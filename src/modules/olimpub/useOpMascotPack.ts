import axios from 'axios';
import { computed, onUnmounted, ref, shallowRef } from 'vue';
import { resolveOpMascotsConfig } from './opApi';
import type {
  MascotClip,
  MascotManifest,
  OpMascotPackStatus,
  OpMascotsConfig,
  ReactionKey,
} from './mascotTypes';

const MANIFEST_STALE_MS = 5 * 60 * 1000;
const FETCH_CONCURRENCY = 5;
const FETCH_RETRIES = 2;

let sharedManifest: MascotManifest | null = null;
let sharedManifestUrl = '';
let sharedManifestAt = 0;
let sharedConfig: OpMascotsConfig | null = null;
let sharedConfigAt = 0;

export function resolveMascotAssetUrl(
  baseUrl: string,
  assetVersion: string,
  relativePath: string
): string {
  const root = baseUrl.replace(/\/$/, '');
  const path = relativePath.replace(/^\//, '');
  const url = `${root}/${path}`;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}v=${encodeURIComponent(assetVersion)}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function normalizeManifest(raw: unknown): MascotManifest | null {
  const row = asRecord(raw);
  if (!row || !Array.isArray(row.mascots)) return null;
  return raw as MascotManifest;
}

async function loadConfig(): Promise<OpMascotsConfig | null> {
  const fresh = sharedConfig && Date.now() - sharedConfigAt < MANIFEST_STALE_MS;
  if (fresh && sharedConfig) return sharedConfig;
  const next = await resolveOpMascotsConfig();
  sharedConfig = next;
  sharedConfigAt = Date.now();
  return next;
}

async function loadManifest(config: OpMascotsConfig): Promise<MascotManifest | null> {
  const url = String(config.manifestUrl || '').trim();
  if (!url) return null;
  const fresh =
    sharedManifest &&
    sharedManifestUrl === url &&
    Date.now() - sharedManifestAt < MANIFEST_STALE_MS;
  if (fresh && sharedManifest) return sharedManifest;
  const response = await axios.get(url, { timeout: 30_000 });
  const manifest = normalizeManifest(response.data);
  if (!manifest) return null;
  sharedManifest = manifest;
  sharedManifestUrl = url;
  sharedManifestAt = Date.now();
  return manifest;
}

async function fetchBlobWithRetry(url: string): Promise<Blob> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= FETCH_RETRIES; attempt += 1) {
    try {
      const response = await axios.get(url, {
        responseType: 'blob',
        timeout: 60_000,
      });
      if (response.data instanceof Blob && response.data.size > 0) return response.data;
      throw new Error('Üres válasz');
    } catch (error) {
      lastError = error;
      if (attempt < FETCH_RETRIES) {
        await new Promise((r) => window.setTimeout(r, 400 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

async function runPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>) {
  let index = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      await worker(current);
    }
  });
  await Promise.all(runners);
}

function collectMascotAssets(mascot: MascotManifest['mascots'][number]): MascotClip[] {
  const keys: ReactionKey[] = ['waiting', 'hurry', 'correct', 'wrong'];
  const list: MascotClip[] = [];
  for (const key of keys) {
    const bag = mascot.reactions?.[key];
    if (Array.isArray(bag)) list.push(...bag);
  }
  return list;
}

export function useOpMascotPack() {
  const status = ref<OpMascotPackStatus>('idle');
  const manifestKey = ref<string | null>(null);
  const posterFallback = ref('');
  const blobByPath = shallowRef(new Map<string, Blob>());
  const objectUrls = shallowRef(new Map<string, string>());
  let loadGen = 0;

  function revokeAllObjectUrls() {
    for (const url of objectUrls.value.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore */
      }
    }
    objectUrls.value = new Map();
  }

  const loadDone = ref(0);
  const loadTotal = ref(0);
  const loadRatio = computed(() =>
    loadTotal.value > 0 ? Math.min(1, loadDone.value / loadTotal.value) : 0
  );

  function resetPack() {
    loadGen += 1;
    revokeAllObjectUrls();
    blobByPath.value = new Map();
    manifestKey.value = null;
    status.value = 'idle';
    loadDone.value = 0;
    loadTotal.value = 0;
  }

  function setPosterFallback(url: string) {
    posterFallback.value = String(url || '').trim();
  }

  function blobUrlForPath(path: string): string | null {
    return objectUrls.value.get(path) ?? null;
  }

  function getBlobUrl(reaction: ReactionKey, clipId: string): string | null {
    const key = manifestKey.value;
    if (!key || !sharedManifest) return null;
    const mascot = sharedManifest.mascots.find((row) => row.id === key);
    if (!mascot) return null;
    const clip = mascot.reactions?.[reaction]?.find((row) => row.id === clipId);
    if (!clip?.path) return null;
    return blobUrlForPath(clip.path);
  }

  const waitingBlobUrl = computed(() => {
    const key = manifestKey.value;
    if (!key || !sharedManifest) return null;
    const mascot = sharedManifest.mascots.find((row) => row.id === key);
    const waiting = mascot?.reactions?.waiting?.[0];
    if (!waiting?.path) return null;
    return blobUrlForPath(waiting.path);
  });

  const posterUrl = computed(() => {
    const key = manifestKey.value;
    if (posterFallback.value) return posterFallback.value;
    if (!key || !sharedManifest || !sharedConfig) return '';
    const mascot = sharedManifest.mascots.find((row) => row.id === key);
    const fullPath = mascot?.avatar?.full;
    if (!fullPath) return '';
    return resolveMascotAssetUrl(sharedConfig.baseUrl, sharedManifest.assetVersion, fullPath);
  });

  function markLoading() {
    status.value = 'loading';
    loadDone.value = 0;
    loadTotal.value = 0;
  }

  async function prefetchAllClips(nextManifestKey: string | null): Promise<void> {
    const gen = ++loadGen;
    revokeAllObjectUrls();
    blobByPath.value = new Map();
    markLoading();

    const trimmed = String(nextManifestKey || '').trim();
    if (!trimmed) {
      manifestKey.value = null;
      status.value = 'error';
      return;
    }

    manifestKey.value = trimmed;

    try {
      const config = await loadConfig();
      if (gen !== loadGen) return;
      if (!config?.baseUrl) {
        status.value = 'error';
        return;
      }

      const manifest = await loadManifest(config);
      if (gen !== loadGen) return;
      if (!manifest) {
        status.value = 'error';
        return;
      }

      const mascot = manifest.mascots.find((row) => row.id === trimmed);
      if (!mascot) {
        status.value = 'error';
        return;
      }

      const clips = collectMascotAssets(mascot);
      const avatarPaths = [mascot.avatar?.profile, mascot.avatar?.full].filter(Boolean) as string[];
      const pathSet = new Set<string>([...clips.map((c) => c.path), ...avatarPaths]);
      const paths = [...pathSet];
      loadTotal.value = paths.length;
      loadDone.value = 0;

      const nextBlobs = new Map<string, Blob>();
      const nextUrls = new Map<string, string>();

      await runPool(paths, FETCH_CONCURRENCY, async (path) => {
        if (gen !== loadGen) return;
        const url = resolveMascotAssetUrl(config.baseUrl, manifest.assetVersion, path);
        const blob = await fetchBlobWithRetry(url);
        if (gen !== loadGen) return;
        nextBlobs.set(path, blob);
        nextUrls.set(path, URL.createObjectURL(blob));
        loadDone.value += 1;
      });

      if (gen !== loadGen) {
        for (const url of nextUrls.values()) URL.revokeObjectURL(url);
        return;
      }

      blobByPath.value = nextBlobs;
      objectUrls.value = nextUrls;
      status.value = 'ready';
    } catch {
      if (gen !== loadGen) return;
      status.value = 'error';
    }
  }

  onUnmounted(() => {
    resetPack();
  });

  return {
    status,
    manifestKey,
    loadDone,
    loadTotal,
    loadRatio,
    waitingBlobUrl,
    posterUrl,
    prefetchAllClips,
    markLoading,
    getBlobUrl,
    setPosterFallback,
    resetPack,
  };
}