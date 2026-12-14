import { defineStore } from 'pinia';
import { nullableNumericId } from 'src/utils/apiPayload';
import { useAuthStore } from 'src/stores/auth';
import { AP_YT_IMPORT_VIA_SERVER } from 'src/modules/afterparty/apFlags';
import {
  apChange,
  createdTrackId,
  fetchApCatalog,
  fetchApEvent,
  fetchApLookups,
  fetchApPool,
  importApCatalog,
  importApYouTubeToSetlist,
  setApGuestToken,
  submitApWish,
  uploadApTrackFile,
  type ApCatalogImportRow,
  type ApYouTubeImportParams,
  type ApTrackUploadMeta,
} from 'src/modules/afterparty/apApi';
import {
  asWishChange,
  enrichSetlistItemForPlay,
  mapWithCounts,
  mergePingBody,
  patchItemCounts,
  patchSetlistItemPlayback,
  playableHttpUrl,
  readSession,
  readSetlistItem,
  readSetlistPlaybackPatch,
  readWish,
  readWishVote,
  sortWishes,
  upsertWish,
  versionJump,
  type ReactionMaps,
} from 'src/modules/afterparty/apState';
import type {
  ApCallerRole,
  ApCatalogLookups,
  ApCatalogSearchParams,
  ApCatalogTrack,
  ApPoolItem,
  ApReactionValue,
  ApSession,
  ApSetlistItem,
  ApSubmitWishPayload,
  ApWish,
  ApWishVoteValue,
} from 'src/modules/afterparty/types';

function myUserId(): number | null {
  return useAuthStore().currentUserId;
}

function emptyMaps(): ReactionMaps {
  return { reactionByItem: {}, wishVoteByItem: {}, pathByItem: {} };
}

export const useAfterpartyStore = defineStore('afterparty', {
  state: () => ({
    eventId: null as number | null,
    callerRole: null as ApCallerRole | null,
    session: null as ApSession | null,
    nowPlaying: null as ApSetlistItem | null,
    setlist: [] as ApSetlistItem[],
    recentlyPlayed: [] as ApSetlistItem[],
    pendingWishes: [] as ApWish[],
    wishes: [] as ApWish[],
    myWishCount: 0,
    serverUtcNow: '',
    stateVersion: 0,
    versionReady: false,
    loaded: false,
    loading: false,
    error: '',
    reactionByItem: {} as Record<number, ApReactionValue | null>,
    pathByItem: {} as Record<number, string>,
    wishVoteByItem: {} as Record<number, boolean>,
    voteByWish: {} as Record<number, ApWishVoteValue | null>,
    /** Vendég mód (X-Ap-Guest-Token). DJ / kivetítő betöltésnél null. */
    guestToken: null as string | null,
    guestNickname: '',
    resyncNonce: 0,
    highlightWishId: null as number | null,
    catalog: [] as ApCatalogTrack[],
    catalogTotal: 0,
    catalogLoading: false,
    catalogLookups: null as ApCatalogLookups | null,
    poolItems: [] as ApPoolItem[],
    poolLoading: false,
  }),

  getters: {
    status: (state) => state.session?.Status ?? null,
    crossfadeSeconds: (state) => state.session?.CrossfadeSeconds ?? 6,
    /** Szavazható (nyitott) kívánságok: CSAK a `Pending` státuszúak. Az elfogadottak nem szavazhatók. */
    openWishes: (state): ApWish[] => state.wishes.filter((wish) => wish.Status === 'Pending'),
    /**
     * „Felkerült a listára”: elfogadott kérések, amelyek setlist-eleme még nem szólt le / nincs átugorva.
     * A setlist elem státusza az irányadó (AcceptedFromWishId), ennek hiányában a kérés ResolvedSetlistStatus-a.
     */
    listedWishes(state): ApWish[] {
      const items = [state.nowPlaying, ...state.setlist].filter((item): item is ApSetlistItem => item != null);
      return state.wishes.filter((wish) => {
        if (wish.Status !== 'Accepted') return false;
        const item = items.find((row) => row.AcceptedFromWishId === wish.Id);
        const status = item?.Status ?? wish.ResolvedSetlistStatus;
        return status !== 'Played' && status !== 'Skipped';
      });
    },
    maps(state): ReactionMaps {
      const pathByItem: Record<number, string> = { ...state.pathByItem };
      const rows = [state.nowPlaying, ...state.setlist, ...state.recentlyPlayed];
      for (const row of rows) {
        const path = row?.LocalFilePath;
        if (path && playableHttpUrl(path)) pathByItem[row.Id] = path;
      }
      return {
        reactionByItem: state.reactionByItem,
        wishVoteByItem: state.wishVoteByItem,
        pathByItem,
      };
    },
  },

  actions: {
    reset(eventId: number | null) {
      this.eventId = eventId;
      this.callerRole = null;
      this.session = null;
      this.nowPlaying = null;
      this.setlist = [];
      this.recentlyPlayed = [];
      this.pendingWishes = [];
      this.wishes = [];
      this.myWishCount = 0;
      this.serverUtcNow = '';
      this.stateVersion = 0;
      this.versionReady = false;
      this.loaded = false;
      this.loading = false;
      this.error = '';
      this.reactionByItem = {};
      this.pathByItem = {};
      this.wishVoteByItem = {};
      this.voteByWish = {};
      this.guestNickname = '';
      this.highlightWishId = null;
      this.catalog = [];
      this.catalogTotal = 0;
      this.catalogLookups = null;
      this.poolItems = [];
    },

    rememberItems(items: Array<ApSetlistItem | null>) {
      for (const item of items) {
        if (!item) continue;
        this.reactionByItem[item.Id] = item.MyReaction;
        this.wishVoteByItem[item.Id] = item.MyWishVote;
        const path = item.LocalFilePath;
        if (path && playableHttpUrl(path)) this.pathByItem[item.Id] = path;
      }
    },

    enrichSetlistItemForPlay(item: ApSetlistItem): ApSetlistItem {
      return enrichSetlistItemForPlay(item, {
        pathByItem: this.maps.pathByItem,
        catalog: this.catalog,
        poolItems: this.poolItems,
      });
    },

    patchSetlistPlayback(patch: NonNullable<ReturnType<typeof readSetlistPlaybackPatch>>) {
      if (patch.localFilePath) this.pathByItem[patch.itemId] = patch.localFilePath;
      this.nowPlaying = patchSetlistItemPlayback(this.nowPlaying, patch);
      this.setlist = this.setlist.map(
        (row) => patchSetlistItemPlayback(row, patch) || row
      );
      this.recentlyPlayed = this.recentlyPlayed.map(
        (row) => patchSetlistItemPlayback(row, patch) || row
      );
      this.rememberItems([this.nowPlaying, ...this.setlist, ...this.recentlyPlayed]);
    },

    rememberWishes(items: ApWish[]) {
      for (const wish of items) this.voteByWish[wish.Id] = wish.MyVote;
    },

    adoptSnapshot(snapshot: Awaited<ReturnType<typeof fetchApEvent>>) {
      this.eventId = snapshot.EventId;
      this.callerRole = snapshot.CallerRole;
      this.session = snapshot.Session;
      this.nowPlaying = snapshot.NowPlaying;
      this.setlist = snapshot.Setlist;
      this.recentlyPlayed = snapshot.RecentlyPlayed;
      this.pendingWishes = sortWishes(snapshot.PendingWishes);
      this.wishes = sortWishes(snapshot.Wishes);
      this.myWishCount = snapshot.MyWishCount;
      if (snapshot.GuestNickname) this.guestNickname = snapshot.GuestNickname;
      this.serverUtcNow = snapshot.ServerUtcNow;
      this.reactionByItem = {};
      this.pathByItem = {};
      this.wishVoteByItem = {};
      this.voteByWish = {};
      this.rememberItems([snapshot.NowPlaying, ...snapshot.Setlist, ...snapshot.RecentlyPlayed]);
      this.rememberWishes([...snapshot.PendingWishes, ...snapshot.Wishes]);
      const version = snapshot.StateVersion || snapshot.Session?.StateVersion || 0;
      if (version) this.stateVersion = version;
      this.versionReady = true;
      this.loaded = true;
      this.error = '';
    },

    /** Vendég mód be/ki: a vendég token a store minden AP hívására (GET / change / keresés) ráíródik. */
    useGuest(token: string | null, nickname = '') {
      const next = String(token || '').trim() || null;
      this.guestToken = next;
      this.guestNickname = next ? nickname.trim() || this.guestNickname : '';
      setApGuestToken(next);
    },

    /**
     * Teljes snapshot betöltés. `silent`: nincs loading állapot, és sikertelen betöltés nem írja felül
     * a már betöltött nézetet (nincs `error`). Csendes betöltésnél a lejátszási állapot védett:
     * elavult (alacsonyabb StateVersion-ű) snapshot nem íródik vissza, így egy késve érkező GET
     * nem léptetheti vissza a now-playing sort (és vele a DJ deck-et).
     * `quiet`: a hálózati / szerver hiba nem toastol (háttér-polling).
     */
    async load(
      eventId: number,
      options?: {
        displayToken?: string | null;
        silent?: boolean;
        quiet?: boolean;
        guestToken?: string | null;
        guestNickname?: string;
      }
    ) {
      if (this.eventId !== eventId) this.reset(eventId);
      // Minden betöltés explicit módot állít be: DJ / kivetítő hívás kiveszi az esetleges vendég tokent.
      this.useGuest(options?.guestToken ?? null, options?.guestNickname ?? '');
      const silent = options?.silent === true;
      if (!silent) this.loading = true;
      try {
        const snapshot = await fetchApEvent(eventId, {
          displayToken: options?.displayToken,
          quiet: options?.quiet,
        });
        if (silent && this.loaded && this.versionReady && this.eventId === eventId) {
          const version = snapshot.StateVersion || snapshot.Session?.StateVersion || 0;
          if (version && version < this.stateVersion) return;
        }
        this.adoptSnapshot(snapshot);
      } catch (error) {
        if (!silent || !this.loaded) {
          this.error = error instanceof Error ? error.message : 'Az afterparty nem tölthető be.';
          this.loaded = true;
        }
        throw error;
      } finally {
        if (!silent) this.loading = false;
      }
    },

    noteVersion(next: number) {
      if (!next) return;
      if (!this.versionReady) {
        this.stateVersion = next;
        this.versionReady = true;
        return;
      }
      if (next < this.stateVersion) return;
      if (next === this.stateVersion) return;
      const gap = versionJump(this.stateVersion, next);
      this.stateVersion = next;
      if (this.session) this.session = { ...this.session, StateVersion: next };
      if (gap) this.resyncNonce += 1;
    },

    replaceSetlist(body: Record<string, unknown>, preserve: boolean) {
      const maps = preserve ? this.maps : emptyMaps();
      const role = this.callerRole;
      const now =
        body.NowPlaying == null ? null : readSetlistItem(body.NowPlaying, preserve ? maps : null, role);
      const setlist = Array.isArray(body.Setlist)
        ? body.Setlist.map((row) => readSetlistItem(row, preserve ? maps : null, role)).filter(
            (row): row is ApSetlistItem => row != null
          )
        : this.setlist;
      const recent = Array.isArray(body.RecentlyPlayed)
        ? body.RecentlyPlayed.map((row) => readSetlistItem(row, preserve ? maps : null, role)).filter(
            (row): row is ApSetlistItem => row != null
          )
        : this.recentlyPlayed;
      if (hasList(body, 'NowPlaying')) this.nowPlaying = now;
      if (Array.isArray(body.Setlist)) this.setlist = setlist;
      if (Array.isArray(body.RecentlyPlayed)) this.recentlyPlayed = recent;
      this.rememberItems([this.nowPlaying, ...this.setlist, ...this.recentlyPlayed]);
    },

    applyWishRow(change: ReturnType<typeof asWishChange>, wish: ApWish) {
      const mine = myUserId();
      if (change === 'Rejected') {
        const existing =
          this.pendingWishes.find((row) => row.Id === wish.Id) || this.wishes.find((row) => row.Id === wish.Id);
        this.pendingWishes = this.pendingWishes.filter((row) => row.Id !== wish.Id);
        this.wishes = this.wishes.filter((row) => row.Id !== wish.Id);
        const mineByUser = existing != null && mine != null && existing.RequestedByUserId === mine;
        const mineAsGuest =
          existing != null &&
          this.guestToken != null &&
          this.guestNickname !== '' &&
          existing.RequestedByName.trim().toLowerCase() === this.guestNickname.trim().toLowerCase();
        if (mineByUser || mineAsGuest) {
          this.myWishCount = Math.max(0, this.myWishCount - 1);
        }
        return;
      }
      if (change === 'Accepted') {
        // Az elfogadott kérés kikerül a nyitott (szavazható) listából; a `wishes`-ben marad, hogy a
        // telefonon a „Felkerült a listára” sáv mutathassa (`listedWishes`). Nem szavazható.
        this.pendingWishes = this.pendingWishes.filter((row) => row.Id !== wish.Id);
        this.wishes = upsertWish(this.wishes, { ...wish, Status: 'Accepted', CanVote: false });
        this.voteByWish[wish.Id] = wish.MyVote;
        return;
      }
      if (wish.Status === 'Pending') {
        this.pendingWishes = upsertWish(this.pendingWishes, wish);
        this.wishes = upsertWish(this.wishes, wish);
      } else if (wish.Status === 'Accepted' || wish.CanVote) {
        this.pendingWishes = this.pendingWishes.filter((row) => row.Id !== wish.Id);
        this.wishes = upsertWish(this.wishes, wish);
      } else {
        this.pendingWishes = this.pendingWishes.filter((row) => row.Id !== wish.Id);
        this.wishes = this.wishes.filter((row) => row.Id !== wish.Id);
      }
      this.voteByWish[wish.Id] = wish.MyVote;
      this.patchWishVoteOnSetlist(wish.Id, wish.VoteCount);
    },

    patchWishVoteOnSetlist(wishId: number, voteCount: number) {
      const paint = (item: ApSetlistItem | null) => {
        if (!item || item.AcceptedFromWishId !== wishId) return item;
        return { ...item, WishVoteCount: voteCount };
      };
      this.nowPlaying = paint(this.nowPlaying);
      this.setlist = this.setlist.map((item) => paint(item) || item);
      this.recentlyPlayed = this.recentlyPlayed.map((item) => paint(item) || item);
    },

    notePing(eventId: number, method: string, raw: unknown) {
      if (this.eventId != null && this.eventId !== eventId) return;
      const body = mergePingBody(raw);
      const version = Number(body.StateVersion);
      const hub = String(method || '');
      if (hub === 'Ap.State') {
        if (Number.isFinite(version) && this.versionReady && version < this.stateVersion) return;
        const session = readSession(body.Session);
        if (session) this.session = session;
        if (Number.isFinite(version)) this.noteVersion(version);
        return;
      }
      if (hub === 'Ap.Setlist') {
        if (Number.isFinite(version) && this.versionReady && version < this.stateVersion) return;
        this.replaceSetlist(body, true);
        if (Number.isFinite(version)) this.noteVersion(version);
        return;
      }
      if (hub === 'Ap.Wish') {
        if (Number.isFinite(version) && this.versionReady && version < this.stateVersion) return;
        const change = asWishChange(body.ChangeType);
        const wish = readWish(body.Wish, this.voteByWish, this.callerRole);
        if (change && wish) this.applyWishRow(change, wish);
        if (Number.isFinite(version)) this.noteVersion(version);
        return;
      }
      if (hub === 'Ap.Reaction') {
        if (Number.isFinite(version) && this.versionReady && version < this.stateVersion) return;
        const id = nullableNumericId(body.SetlistItemId);
        const like = Number(body.LikeCount);
        const dislike = Number(body.DislikeCount);
        if (id != null && Number.isFinite(like) && Number.isFinite(dislike)) {
          this.nowPlaying = patchItemCounts(this.nowPlaying, id, like, dislike);
          this.setlist = mapWithCounts(this.setlist, id, like, dislike);
          this.recentlyPlayed = mapWithCounts(this.recentlyPlayed, id, like, dislike);
        }
        if (Number.isFinite(version)) this.noteVersion(version);
      }
    },

    paintReaction(setlistItemId: number, value: ApReactionValue | null) {
      this.reactionByItem[setlistItemId] = value;
      const paint = (item: ApSetlistItem | null) => {
        if (!item || item.Id !== setlistItemId) return item;
        return { ...item, MyReaction: value };
      };
      this.nowPlaying = paint(this.nowPlaying);
      this.setlist = this.setlist.map((item) => paint(item) || item);
      this.recentlyPlayed = this.recentlyPlayed.map((item) => paint(item) || item);
    },

    applyMutation(payload: Record<string, unknown>) {
      const version = Number(payload.StateVersion);
      const reactionId = nullableNumericId(payload.SetlistItemId);
      if (reactionId != null && (payload.MyReaction !== undefined || payload.LikeCount != null)) {
        const like = Number(payload.LikeCount);
        const dislike = Number(payload.DislikeCount);
        if (Number.isFinite(like) && Number.isFinite(dislike)) {
          this.nowPlaying = patchItemCounts(this.nowPlaying, reactionId, like, dislike);
          this.setlist = mapWithCounts(this.setlist, reactionId, like, dislike);
          this.recentlyPlayed = mapWithCounts(this.recentlyPlayed, reactionId, like, dislike);
        }
        if (payload.MyReaction !== undefined) {
          const value = payload.MyReaction == null || payload.MyReaction === 'Clear' ? null : payload.MyReaction;
          this.paintReaction(
            reactionId,
            value === 'Like' || value === 'Dislike' ? value : null
          );
        }
      }
      const wishId = nullableNumericId(payload.WishId);
      if (wishId != null && payload.MyVote !== undefined && (payload.Score != null || payload.VoteCount != null)) {
        const myVote = readWishVote(payload.MyVote);
        const votes = Number(payload.Score ?? payload.VoteCount) || 0;
        const likes = Number(payload.LikeCount);
        const dislikes = Number(payload.DislikeCount);
        this.voteByWish[wishId] = myVote;
        const paint = (row: ApWish) =>
          row.Id === wishId
            ? {
                ...row,
                MyVote: myVote,
                Score: votes,
                VoteCount: votes,
                LikeCount: Number.isFinite(likes) ? likes : row.LikeCount,
                DislikeCount: Number.isFinite(dislikes) ? dislikes : row.DislikeCount,
              }
            : row;
        this.pendingWishes = sortWishes(this.pendingWishes.map(paint));
        this.wishes = sortWishes(this.wishes.map(paint));
        this.patchWishVoteOnSetlist(wishId, votes);
      }
      const playback = readSetlistPlaybackPatch(payload);
      if (playback) this.patchSetlistPlayback(playback);
      const created = readWish(payload.Wish, this.voteByWish, this.callerRole);
      if (created) {
        // A saját kérés számlálóját a `change('Ap.SubmitWish')` növeli (SignalR sorrendtől függetlenül).
        this.applyWishRow('Created', created);
      }
      if (payload.Session) {
        const session = readSession(payload.Session);
        if (session) this.session = session;
      }
      if (
        Array.isArray(payload.Setlist) ||
        Array.isArray(payload.RecentlyPlayed) ||
        hasList(payload, 'NowPlaying')
      ) {
        this.replaceSetlist(payload, true);
      }
      if (Number.isFinite(version) && version > this.stateVersion) {
        this.stateVersion = version;
        this.versionReady = true;
      }
    },

    async change(action: string, payload: Record<string, unknown>, options?: { quiet?: boolean }) {
      const id = this.eventId;
      if (id == null) throw new Error('Hiányzó esemény.');
      const result = await apChange(id, action, payload, options);
      this.applyMutation(result);
      if (action === 'Ap.SubmitWish' && result.Wish) this.myWishCount += 1;
      return result;
    },

    /** Közönség: Ap.SubmitWish (katalógus / Deezer / kézi). A saját kérés számlálója és a lista azonnal frissül. */
    async submitWish(payload: ApSubmitWishPayload) {
      const id = this.eventId;
      if (id == null) throw new Error('Hiányzó esemény.');
      const result = await submitApWish(id, payload);
      this.applyMutation(result);
      if (result.Wish) this.myWishCount += 1;
      return result;
    },

    /**
     * DJ: szöveges kívánság elfogadása `AutoResolve`-val. A szerver előbb a katalógusban keres (letöltött hang → Local),
     * különben várakozó számot hoz létre AudioSearchQuery-vel, amit a helyi audio worker tölt le.
     */
    async acceptWishAuto(wish: ApWish): Promise<{ outcome: 'catalog' | 'queued'; result: Record<string, unknown> }> {
      const result = await this.change('Ap.AcceptWish', { WishId: wish.Id, AutoResolve: true });
      const itemId = nullableNumericId(result.SetlistItemId);
      const known =
        itemId != null &&
        (this.nowPlaying?.Id === itemId || this.setlist.some((row) => row.Id === itemId));
      if (itemId != null && !known && this.eventId != null) {
        await this.load(this.eventId, { silent: true });
      }
      const local = playableHttpUrl(String(result.LocalFilePath ?? '')) != null;
      const outcome = local || String(result.SourceType ?? '') === 'Local' ? 'catalog' : 'queued';
      return { outcome, result };
    },

    async ensureCatalogLookups() {
      if (this.catalogLookups) return this.catalogLookups;
      this.catalogLookups = await fetchApLookups();
      return this.catalogLookups;
    },

    async searchCatalog(
      params: ApCatalogSearchParams | string = {},
      opts?: { append?: boolean }
    ) {
      const id = this.eventId;
      if (id == null) return;
      const options: ApCatalogSearchParams =
        typeof params === 'string' ? { q: params } : { take: 80, ...params };
      this.catalogLoading = true;
      try {
        const page = await fetchApCatalog(id, options);
        this.catalog = opts?.append ? [...this.catalog, ...page.items] : page.items;
        this.catalogTotal = page.total;
      } finally {
        this.catalogLoading = false;
      }
    },

    async loadPool() {
      const id = this.eventId;
      if (id == null) return;
      this.poolLoading = true;
      try {
        this.poolItems = await fetchApPool(id);
      } finally {
        this.poolLoading = false;
      }
    },

    markCatalogInPool(catalogTrackId: number, inPool: boolean) {
      this.catalog = this.catalog.map((row) =>
        row.Id === catalogTrackId ? { ...row, InEventPool: inPool } : row
      );
    },

    async addCatalogToPool(catalogTrackId: number) {
      const id = this.eventId;
      if (id == null) throw new Error('Hiányzó esemény.');
      await apChange(id, 'Ap.AddCatalogToPool', { CatalogTrackId: catalogTrackId });
      this.markCatalogInPool(catalogTrackId, true);
      await this.loadPool();
    },

    async removeFromPool(poolItemId: number, catalogTrackId?: number) {
      const id = this.eventId;
      if (id == null) throw new Error('Hiányzó esemény.');
      const result = await apChange(id, 'Ap.RemoveFromPool', { PoolItemId: poolItemId });
      const removedCatalog = catalogTrackId ?? nullableNumericId(result.CatalogTrackId);
      if (removedCatalog != null) this.markCatalogInPool(removedCatalog, false);
      await this.loadPool();
    },

    async reorderPool(orderedPoolItemIds: number[]) {
      const id = this.eventId;
      if (id == null) throw new Error('Hiányzó esemény.');
      await apChange(id, 'Ap.ReorderPool', { OrderedPoolItemIds: orderedPoolItemIds });
      await this.loadPool();
    },

    async addPoolToSetlist(poolItemId: number) {
      const result = await this.change('Ap.AddPoolToSetlist', { PoolItemId: poolItemId });
      const itemId = nullableNumericId(result.SetlistItemId);
      const known =
        itemId != null &&
        (this.nowPlaying?.Id === itemId || this.setlist.some((row) => row.Id === itemId));
      if (itemId != null && !known && this.eventId != null) {
        await this.load(this.eventId, { silent: true });
      }
      await this.loadPool();
      return result;
    },

    async addCatalogToSetlist(catalogTrackId: number) {
      const result = await this.change('Ap.AddCatalogToSetlist', { CatalogTrackId: catalogTrackId });
      const itemId = nullableNumericId(result.SetlistItemId);
      const known =
        itemId != null &&
        (this.nowPlaying?.Id === itemId || this.setlist.some((row) => row.Id === itemId));
      if (itemId != null && !known && this.eventId != null) {
        await this.load(this.eventId, { silent: true });
      }
      return result;
    },

    /**
     * Kívánság elfogadása a DJ által választott forrással: ha nincs a forrásnak megfelelő esemény-track,
     * létrehozza (`Ap.CreateTrack`, explicit `SourceType`), majd `Ap.AcceptWish` a `TrackId`-val.
     */
    async acceptWishWithSource(
      wish: ApWish,
      option: {
        source: 'Local' | 'Spotify' | 'YouTube';
        trackId: number | null;
        localFilePath: string | null;
        spotifyTrackId: string | null;
        youTubeVideoId: string | null;
      },
      names: { title: string; artist: string }
    ) {
      let trackId = option.trackId;
      if (trackId == null) {
        const created = await this.change('Ap.CreateTrack', {
          Title: names.title,
          Artist: names.artist || undefined,
          SourceType: option.source,
          LocalFilePath: option.source === 'Local' ? option.localFilePath : undefined,
          SpotifyTrackId: option.source === 'Spotify' ? option.spotifyTrackId : undefined,
          YouTubeVideoId: option.source === 'YouTube' ? option.youTubeVideoId : undefined,
        });
        trackId = createdTrackId(created);
      }
      const result = await this.change('Ap.AcceptWish', {
        WishId: wish.Id,
        TrackId: trackId ?? undefined,
        Title: names.title,
        Artist: names.artist || undefined,
        LocalFilePath: trackId == null && option.source === 'Local' ? option.localFilePath : undefined,
      });
      const itemId = nullableNumericId(result.SetlistItemId);
      const known =
        itemId != null &&
        (this.nowPlaying?.Id === itemId || this.setlist.some((row) => row.Id === itemId));
      if (itemId != null && !known && this.eventId != null) {
        await this.load(this.eventId, { silent: true });
      }
      return result;
    },

    async importCatalogRows(rows: ApCatalogImportRow[], mode: 'upsert' | 'skip' = 'upsert') {
      const id = this.eventId;
      if (id == null) throw new Error('Hiányzó esemény.');
      const result = await importApCatalog(id, rows, mode);
      return result;
    },

    async createAndAdd(payload: Record<string, unknown>) {
      const created = await this.change('Ap.CreateTrack', payload);
      const trackId = createdTrackId(created);
      if (trackId == null) return created;
      return this.change('Ap.AddTrackToSetlist', { TrackId: trackId });
    },

    /** YouTube találat → szerveren MP3 → Local track a setlistre (opcionálisan kívánság elfogadásával). */
    async importYouTubeToSetlist(params: ApYouTubeImportParams) {
      const id = this.eventId;
      if (id == null) throw new Error('Hiányzó esemény.');
      if (!AP_YT_IMPORT_VIA_SERVER) return this.queueYouTubeToSetlist(params);
      const result = await importApYouTubeToSetlist(id, params);
      await this.load(id, { silent: true });
      return result;
    },

    /**
     * YouTube találat mentése letöltés nélkül: AP.Tracks (YouTube + VideoId) -> setlist (kívánság elfogadásával).
     * A hangfájlt később a lokális fetch-ap-event-audio.ps1 tölti fel (SourceType -> Local).
     */
    async queueYouTubeToSetlist(params: ApYouTubeImportParams) {
      const videoId = String(params.videoId || '').trim();
      if (!videoId) throw new Error('Hiányzó YouTube azonosító.');
      const title = String(params.title || '').trim().slice(0, 250) || 'YouTube szám';
      const artist = String(params.artist || '').trim().slice(0, 250);
      const created = await this.change('Ap.CreateTrack', {
        Title: title,
        Artist: artist || undefined,
        SourceType: 'YouTube',
        YouTubeVideoId: videoId,
      });
      const trackId = createdTrackId(created);
      if (trackId == null) throw new Error('A szám mentése nem sikerült.');
      const wishId = nullableNumericId(params.wishId);
      const result =
        wishId != null
          ? await this.change('Ap.AcceptWish', { WishId: wishId, TrackId: trackId })
          : await this.change('Ap.AddTrackToSetlist', { TrackId: trackId });
      await this.load(this.eventId as number, { silent: true });
      return result;
    },

    async clearSetlist() {
      const id = this.eventId;
      if (id == null) throw new Error('Hiányzó esemény.');
      const itemIds = new Set<number>();
      if (this.nowPlaying) itemIds.add(this.nowPlaying.Id);
      for (const row of this.setlist) itemIds.add(row.Id);
      for (const row of this.recentlyPlayed) itemIds.add(row.Id);
      const result = await this.change('Ap.ClearSetlist', {});
      this.nowPlaying = null;
      this.setlist = [];
      this.recentlyPlayed = [];
      for (const rowId of itemIds) {
        delete this.reactionByItem[rowId];
        delete this.pathByItem[rowId];
        delete this.wishVoteByItem[rowId];
      }
      await this.load(id, { silent: true });
      return result;
    },

    async uploadLocalTrack(file: File, meta: ApTrackUploadMeta = {}) {
      const id = this.eventId;
      if (id == null) throw new Error('Hiányzó esemény.');
      const result = await uploadApTrackFile(id, file, meta);
      this.applyMutation(result.envelope);
      return result;
    },
  },
});

function hasList(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key);
}

export function applyApLivePing(eventId: number, method: string, raw: unknown) {
  useAfterpartyStore().notePing(eventId, method, raw);
}
