export type ReactionKey = 'waiting' | 'hurry' | 'correct' | 'wrong';

export interface MascotClip {
  id: string;
  path: string;
  sizeBytes: number;
}

export interface MascotItem {
  id: string;
  number: number;
  slug: string;
  displayName: string;
  avatar: {
    profile: string | null;
    full: string | null;
  };
  reactions: Record<ReactionKey, MascotClip[]>;
}

export interface MascotManifest {
  schemaVersion: string;
  assetVersion: string;
  generatedAt: string;
  videoSpec: {
    width: number;
    height: number;
    aspectRatio: string;
    fps: number;
    durationSec: number;
    codec: string;
    container: string;
    muted: boolean;
    background: string;
  };
  mascotCount: number;
  totalClips: number;
  totalVideoBytes: number;
  mascots: MascotItem[];
}

export interface OpMascotsConfig {
  baseUrl: string;
  manifestUrl: string;
  defaultManifestKey: string;
}

export type OpMascotPackStatus = 'idle' | 'loading' | 'ready' | 'error';