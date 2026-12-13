# Helyi indítás terminálból

Két külön terminál kell. Először a backend, utána a frontend.

A backend nincs ebben a repóban. A Functions projekt: `C:\Dev\VsCode\EventJoy.Api`. A frontend ennek a workspace-nek a gyökere.

## Backend

Szükséges: .NET SDK 10 (`global.json`: 10.0.301, `rollForward: latestFeature`) és Azure Functions Core Tools 4. A `local.settings.json` a projekt gyökerében legyen meg. A host a benne lévő kapcsolatokkal a teszt SQL-t, a Service Bus-t és az Azure SignalR-t használja. Ezeket a fájl értékeit ne másold ki sehova.

```powershell
cd C:\Dev\VsCode\EventJoy.Api
func start
```

A host a `http://127.0.0.1:7071` címen figyel. Kész, ha a kimenetben megjelent a Functions lista és a port.

Leállítás: `Ctrl+C` abban a terminálban.

Ha a `func` parancs ismeretlen, telepítsd a [Azure Functions Core Tools 4](https://learn.microsoft.com/azure/azure-functions/functions-run-local) csomagot, majd nyiss új terminált.

C# módosítás után állítsd le a hostot, és indítsd újra a `func start` paranccsal. SQL eljárás változás (például `SQL/Procedures/OP.spChangeGame.sql`) a fájl mentésétől még nem fut az adatbázison: azt a teszt SQL-en külön kell alkalmazni.

## Frontend

A dev szerver a `.env.development.local` fájlból olvassa az API címét (gitignore – nem kerül a repóba).

### Mód A — lokális FE + **éles** API (Afterparty / éles adat)

```text
VITE_API_URL=https://api.eventjoy.hu/api
```

- **Nincs szükség** `func start`-ra. A hívások közvetlenül `https://api.eventjoy.hu/api`-ra mennek.
- Az éles Function App CORSában szerepel: `http://localhost:9000`.
- **Figyelem:** éles adatbázis (`eventjoy-test`). Teszt eseményeket óvatosan.
- Spotify Connect lokálisan: a dev szerver **`127.0.0.1:9000`**-en indul; a Spotify Dashboardon legyen:
  `http://127.0.0.1:9000/spotify-callback` (a `localhost` **nem** megengedett).
- Éles Spotify callback: `https://app.eventjoy.hu/spotify-callback` (deployolt app).

### Mód B — lokális FE + lokális Functions (klasszikus)

```text
VITE_API_URL=http://localhost:7071/api
```

`localhost` és `127.0.0.1` böngészőből az axios egyenesen ezt a címet hívja. A `quasar.config.js` `/api` proxyja (`http://127.0.0.1:7071`) akkor kell, ha a lapot nem loopback hostról nyitod meg, például a gép IP-jéről telefonról. A Functions CORS: `http://localhost:9000`.

**Ha nincs `VITE_API_URL` a `.env.development.local`-ban**, a kliens alapból a **teszt API-t** hívja: `https://apitest.eventjoy.hu/api` (`src/boot/axios.ts`). Ilyenkor **nem kell** `func start` — a YouTube import, katalógus, SignalR mind az **Azure** `eventjoy-apptest-api` Function Appon fut.

Az Afterparty **YouTube hang import** (`POST …/ap/youtube/import-setlist`) a szerveren **`yt-dlp` + `ffmpeg`** binárisokat igényel. Ha a válasz: *„A YouTube hangletöltő (yt-dlp) nem elérhető ezen a szerveren”*, az **apitest / éles** deploy hiányos — nem lokális FE hiba. Javítás: `C:\Dev\VsCode\EventJoy.Api\scripts\publish-api-dual-env.ps1` (`-Target Test` és/vagy `-Target Prod`; a script letölti a Linux `tools/`-t és zip deployol).

```powershell
cd C:\Users\user\Projects\eventjoy-test
npm install
npm run dev
```

Az `npm run dev` a `quasar dev` parancs. A felület a `http://localhost:9000` címen nyílik meg.

Leállítás: `Ctrl+C` a frontend terminálban.

## Sorrend

**Mód A (éles API):** csak `npm run dev` → `http://localhost:9000`, Networkben `api.eventjoy.hu`.

**Mód B (lokális API):**

1. Backend terminál: `func start`, várd meg a `7071`-es portot.
2. Frontend terminál: `npm run dev`.
3. Böngésző: `http://localhost:9000`.

## Afterparty hangok (lokális audio worker)

A szerver nem tud YouTube-ról letölteni (Azure IP blokk). Egy lokális worker tölti le és tölti fel a hiányzó hangokat (event + katalógus).
Teljes leírás: [docs/ap-audio-worker.md](ap-audio-worker.md). Gyorsindítás: `scripts\ap-audio\setup.ps1` majd `scripts\ap-audio\service.ps1 -Action Install`.

## Kettős környezet deploy (Step 2 — Azure Functions)

Backend módosításnál mindkét Azure Functions környezetet és adatbázist párosan kell frissíteni:

- **Teszt:** `eventjoy-apptest-api` (**West Europe**, RG: `eventjoy-apptest_group`, API: `https://apitest.eventjoy.hu/api`, DB: `eventjoy-apptest`, git ág: `test`)
- **Éles:** `eventjoy-test-api` (**Canada Central**, RG: `eventjoy-test-api_group`, API: `https://api.eventjoy.hu/api`, DB: `eventjoy-test`, git ág: `main`)

1. Idempotens SQL migrációk mindkét DB-re: `scripts\apply-ap-sql-dual-env.ps1` (ebben a repóban).
2. Backend zip deploy (vagy GitHub Actions push `test` + `main` ágakra): `C:\Dev\VsCode\EventJoy.Api\scripts\publish-api-dual-env.ps1` (próbafuttatás: `-DryRun`, cél: `-Target Both|Test|Prod`).
