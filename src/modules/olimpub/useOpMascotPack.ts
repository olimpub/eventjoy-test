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
const CACHE_STORAGE_NAME = 'op-mascots-v1';
const MAX_MODULE_PACKS = 2;

let sharedManifest: MascotManifest | null = null;
let sharedManifestUrl = '';
let sharedManifestAt = 0;
let sharedConfig: OpMascotsConfig | null = null;
let sharedConfigAt = 0;

type OpMascotPackLogEvent =
  | 'start'
  | 'reuse-memory'
  | 'reuse-cache'
  | 'ready'
  | 'partial'
  | 'error'
  | 'reset';

export type OpMascotReactionReadiness = { loaded: number; expected: number };
export type OpMascotPackReadiness = Record<ReactionKey, OpMascotReactionReadiness>;
export type OpMascotPackStatusExtended = OpMascotPackStatus | 'partial';

type ModuleCachedPack = {
  cacheKey: string;
  manifestKey: string;
  assetVersion: string;
  blobs: Map<string, Blob>;
  urls: Map<string, string>;
  status: OpMascotPackStatusExtended;
  loadDone: number;
  loadTotal: number;
};

const modulePackByKey = new Map<string, ModuleCachedPack>();
const modulePackLru: string[] = [];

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

function moduleCacheKey(manifestKey: string, assetVersion: string) {
  return `${manifestKey}::${assetVersion}`;
}

function logPackEvent(
  event: OpMascotPackLogEvent,
  extra?: { reason?: string; manifestKey?: string | null; status?: OpMascotPackStatusExtended }
) {
  console.info('[OP mascot] pack', {
    event,
    reason: extra?.reason,
    manifestKey: extra?.manifestKey ?? undefined,
    status: extra?.status,
  });
}

function touchModuleLru(cacheKey: string) {
  const idx = modulePackLru.indexOf(cacheKey);
  if (idx >= 0) modulePackLru.splice(idx, 1);
  modulePackLru.push(cacheKey);
  while (modulePackLru.length > MAX_MODULE_PACKS) {
    const evictKey = modulePackLru.shift();
    if (evictKey) evictModulePack(evictKey, 'lru');
  }
}

function revokeUrlMap(urls: Map<string, string>) {
  for (const url of urls.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* ignore */
    }
  }
}

function evictModulePack(cacheKey: string, reason = 'evict') {
  const row = modulePackByKey.get(cacheKey);
  if (!row) return;
  revokeUrlMap(row.urls);
  modulePackByKey.delete(cacheKey);
  const idx = modulePackLru.indexOf(cacheKey);
  if (idx >= 0) modulePackLru.splice(idx, 1);
  logPackEvent('reset', { reason, manifestKey: row.manifestKey, status: row.status });
}

async function openMascotCacheStorage(): Promise<Cache | null> {
  try {
    if (typeof caches === 'undefined') return null;
    return await caches.open(CACHE_STORAGE_NAME);
  } catch {
    return null;
  }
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

async function fetchBlobFromNetwork(url: string): Promise<Blob> {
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

async function fetchBlobCached(
  url: string,
  onDiskHit?: () => void
): Promise<Blob> {
  const cache = await openMascotCacheStorage();
  if (cache) {
    try {
      const hit = await cache.match(url);
      if (hit) {
        const blob = await hit.blob();
        if (blob.size > 0) {
          onDiskHit?.();
          return blob;
        }
      }
    } catch {
      /* hálózatra esünk */
    }
  }

  const blob = await fetchBlobFromNetwork(url);
  if (cache && blob.size > 0) {
    try {
      await cache.put(url, new Response(blob.slice()));
    } catch {
      /* opcionális cache írás */
    }
  }
  return blob;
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

function pathsForMascot(mascot: MascotManifest['mascots'][number]): string[] {
  const clips = collectMascotAssets(mascot);
  const avatarPaths = [mascot.avatar?.profile, mascot.avatar?.full].filter(Boolean) as string[];
  return [...new Set([...clips.map((c) => c.path), ...avatarPaths])];
}

const ALL_REACTIONS: ReactionKey[] = ['waiting', 'hurry', 'correct', 'wrong'];

function emptyReadiness(): OpMascotPackReadiness {
  return {
    waiting: { loaded: 0, expected: 0 },
    hurry: { loaded: 0, expected: 0 },
    correct: { loaded: 0, expected: 0 },
    wrong: { loaded: 0, expected: 0 },
  };
}

function reactionReadinessForMascot(
  mascot: MascotManifest['mascots'][number],
  urls: Map<string, string>
): OpMascotPackReadiness {
  const out = emptyReadiness();
  for (const key of ALL_REACTIONS) {
    const clips = mascot.reactions?.[key] ?? [];
    const expected = clips.length;
    const loaded = clips.filter((clip) => clip.path && urls.has(clip.path)).length;
    out[key] = { loaded, expected };
  }
  return out;
}

function resolvePackStatus(
  mascot: MascotManifest['mascots'][number],
  urls: Map<string, string>
): OpMascotPackStatusExtended {
  const readiness = reactionReadinessForMascot(mascot, urls);
  const hasClip = (key: ReactionKey) => readiness[key].loaded >= 1;
  if (!hasClip('correct') || !hasClip('wrong')) return 'error';
  if (ALL_REACTIONS.every((key) => hasClip(key))) return 'ready';
  return 'partial';
}

async function deleteDiskCacheForMascot(
  config: OpMascotsConfig,
  manifest: MascotManifest,
  mascotId: string
) {
  const cache = await openMascotCacheStorage();
  if (!cache) return;
  const mascot = manifest.mascots.find((row) => row.id === mascotId);
  if (!mascot) return;
  const paths = pathsForMascot(mascot);
  await Promise.all(
    paths.map(async (path) => {
      const url = resolveMascotAssetUrl(config.baseUrl, manifest.assetVersion, path);
      try {
        await cache.delete(url);
      } catch {
        /* ignore */
      }
    })
  );
}

export function useOpMascotPack() {
  const status = ref<OpMascotPackStatusExtended>('idle');
  const manifestKey = ref<string | null>(null);
  const posterFallback = ref('');
  const blobByPath = shallowRef(new Map<string, Blob>());
  const objectUrls = shallowRef(new Map<string, string>());
  let loadGen = 0;
  let attachedCacheKey: string | null = null;

  const loadDone = ref(0);
  const loadTotal = ref(0);
  const loadRatio = computed(() =>
    loadTotal.value > 0 ? Math.min(1, loadDone.value / loadTotal.value) : 0
  );

  const readiness = computed((): OpMascotPackReadiness => {
    const key = manifestKey.value;
    if (!key || !sharedManifest) return emptyReadiness();
    const mascot = sharedManifest.mascots.find((row) => row.id === key);
    if (!mascot) return emptyReadiness();
    return reactionReadinessForMascot(mascot, objectUrls.value);
  });

  function detachInstance() {
    attachedCacheKey = null;
    blobByPath.value = new Map();
    objectUrls.value = new Map();
  }

  function attachModulePack(row: ModuleCachedPack) {
    attachedCacheKey = row.cacheKey;
    manifestKey.value = row.manifestKey;
    blobByPath.value = row.blobs;
    objectUrls.value = row.urls;
    status.value = row.status;
    loadDone.value = row.loadDone;
    loadTotal.value = row.loadTotal;
    touchModuleLru(row.cacheKey);
  }

  function resetPack(reason = 'component-reset') {
    loadGen += 1;
    logPackEvent('reset', {
      reason,
      manifestKey: manifestKey.value,
      status: status.value,
    });
    detachInstance();
    manifestKey.value = null;
    status.value = 'idle';
    loadDone.value = 0;
    loadTotal.value = 0;
  }

  async function invalidatePackForManifest(manifestKeyRaw: string) {
    const trimmed = String(manifestKeyRaw || '').trim();
    if (!trimmed) return;
    for (const key of [...modulePackByKey.keys()]) {
      if (key.startsWith(`${trimmed}::`)) evictModulePack(key, 'invalidate');
    }
    if (attachedCacheKey?.startsWith(`${trimmed}::`)) {
      detachInstance();
      manifestKey.value = null;
      status.value = 'idle';
      loadDone.value = 0;
      loadTotal.value = 0;
    }
    try {
      const config = await loadConfig();
      const manifest = config ? await loadManifest(config) : null;
      if (config && manifest) await deleteDiskCacheForMascot(config, manifest, trimmed);
    } catch {
      /* opcionális disk cache törlés */
    }
    logPackEvent('reset', { reason: 'invalidate', manifestKey: trimmed, status: status.value });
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

  function pickReactionBlobUrl(reaction: ReactionKey, pickSeed = 0): string | null {
    const key = manifestKey.value;
    if (!key || !sharedManifest) return null;
    const mascot = sharedManifest.mascots.find((row) => row.id === key);
    const clips = mascot?.reactions?.[reaction];
    if (!clips?.length) return null;
    const clip = clips[Math.abs(Math.floor(pickSeed)) % clips.length];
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

  async function prefetchAllClips(
    nextManifestKey: string | null,
    options?: { force?: boolean }
  ): Promise<void> {
    const gen = ++loadGen;
    detachInstance();
    const trimmed = String(nextManifestKey || '').trim();
    if (!trimmed) {
      manifestKey.value = null;
      status.value = 'error';
      logPackEvent('error', { reason: 'empty-manifest-key', manifestKey: null, status: 'error' });
      return;
    }

    try {
      const config = await loadConfig();
      if (gen !== loadGen) return;
      if (!config?.baseUrl) {
        status.value = 'error';
        logPackEvent('error', { reason: 'no-config', manifestKey: trimmed, status: 'error' });
        return;
      }

      const manifest = await loadManifest(config);
      if (gen !== loadGen) return;
      if (!manifest) {
        status.value = 'error';
        logPackEvent('error', { reason: 'no-manifest', manifestKey: trimmed, status: 'error' });
        return;
      }

      const mascot = manifest.mascots.find((row) => row.id === trimmed);
      if (!mascot) {
        status.value = 'error';
        logPackEvent('error', { reason: 'mascot-missing', manifestKey: trimmed, status: 'error' });
        return;
      }

      const cacheKey = moduleCacheKey(trimmed, manifest.assetVersion);
      manifestKey.value = trimmed;

      if (!options?.force) {
        const cached = modulePackByKey.get(cacheKey);
        if (cached && (cached.status === 'ready' || cached.status === 'partial')) {
          if (gen !== loadGen) return;
          attachModulePack(cached);
          logPackEvent('reuse-memory', { manifestKey: trimmed, status: cached.status });
          return;
        }
      } else {
        evictModulePack(cacheKey, 'force');
        await deleteDiskCacheForMascot(config, manifest, trimmed);
      }

      markLoading();
      logPackEvent('start', { reason: options?.force ? 'force' : undefined, manifestKey: trimmed, status: 'loading' });

      const paths = pathsForMascot(mascot);
      loadTotal.value = paths.length;
      loadDone.value = 0;

      const nextBlobs = new Map<string, Blob>();
      const nextUrls = new Map<string, string>();
      let diskHits = 0;

      await runPool(paths, FETCH_CONCURRENCY, async (path) => {
        if (gen !== loadGen) return;
        try {
          const url = resolveMascotAssetUrl(config.baseUrl, manifest.assetVersion, path);
          const blob = await fetchBlobCached(url, () => {
            diskHits += 1;
          });
          if (gen !== loadGen) return;
          nextBlobs.set(path, blob);
          nextUrls.set(path, URL.createObjectURL(blob));
        } catch {
          /* Egyedi klip hiba: a többi folytatódik. */
        } finally {
          if (gen === loadGen) loadDone.value += 1;
        }
      });

      if (gen !== loadGen) {
        revokeUrlMap(nextUrls);
        return;
      }

      const packStatus = resolvePackStatus(mascot, nextUrls);
      const entry: ModuleCachedPack = {
        cacheKey,
        manifestKey: trimmed,
        assetVersion: manifest.assetVersion,
        blobs: nextBlobs,
        urls: nextUrls,
        status: packStatus,
        loadDone: loadDone.value,
        loadTotal: loadTotal.value,
      };

      const prev = modulePackByKey.get(cacheKey);
      if (prev && prev !== entry) evictModulePack(cacheKey, 'replace');
      modulePackByKey.set(cacheKey, entry);
      touchModuleLru(cacheKey);
      attachModulePack(entry);

      if (diskHits > 0) {
        logPackEvent('reuse-cache', {
          reason: `${diskHits}/${paths.length}`,
          manifestKey: trimmed,
          status: packStatus,
        });
      }
      logPackEvent(packStatus === 'ready' ? 'ready' : packStatus === 'partial' ? 'partial' : 'error', {
        manifestKey: trimmed,
        status: packStatus,
      });
    } catch {
      if (gen !== loadGen) return;
      status.value = 'error';
      logPackEvent('error', { reason: 'prefetch-exception', manifestKey: trimmed, status: 'error' });
    }
  }

  onUnmounted(() => {
    resetPack('unmount');
  });

  return {
    status,
    manifestKey,
    loadDone,
    loadTotal,
    loadRatio,
    readiness,
    waitingBlobUrl,
    posterUrl,
    prefetchAllClips,
    markLoading,
    getBlobUrl,
    pickReactionBlobUrl,
    setPosterFallback,
    resetPack,
    invalidatePackForManifest,
  };
}