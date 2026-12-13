# Afterparty audio worker – teljes tutorial

## Miért kell?

A DJ pult csak **blobból (Local)** játszik. A szerver (Azure) nem tud YouTube-ról letölteni, mert a YouTube blokkolja az Azure IP-t. Ezért van egy **lokális worker**: egy Windows-gépen fut (a te lakossági IP-ddel), és háttérben letölti, feltölti a hiányzó hangokat.

```
DJ pult: YouTube-keresés → találat → setlistre kerül (AP.Tracks: SourceType=YouTube + VideoId, "hang letöltésre vár")
                                                  │
                         (percenként) ◄───────────┘
Lokális worker:  DB lekérdezés → yt-dlp letöltés (pontos videó) → blob feltöltés → AP.Tracks.SourceType = Local
                                                  │
DJ pult: frissítés (F5) → a szám Local → játszható
```

Két feladatot lát el:

| Mód | Mit dolgoz fel | Mikor |
|---|---|---|
| **Event** (mindig) | `AP.Tracks`: YouTube + VideoId + nincs `LocalFilePath` → `ap-media/{EventId}/{TrackId}.mp3` | A DJ keresés → setlist után, 1–2 percen belül |
| **Katalógus** (opcionális) | `AP.CatalogTracks`: nincs `MediaBlobUrl` → `ytsearch1:"Előadó - Cím"` → `ap-media/catalog/{Id}.mp3` | Ha a `config.json`-ban `CatalogBackfill = true`, vagy kézzel |

A worker **teszt és éles** környezetet is figyeli (a `dual-environment` szabály szerint), mindkettőnek a saját DB-jébe és blobjába ír.

> **Fontos:** a gépnek az esemény alatt **be kell lennie kapcsolva, internettel és be kell lennie jelentkezve** a Windows-felhasználónak. A worker futás közben nem engedi elaludni a gépet. Ha a gép ki van kapcsolva, a számok nem töltődnek le, és a DJ pulton „hang letöltésre vár” marad.

---

## 1. Előfeltételek (egyszer)

| Mi | Hogyan |
|---|---|
| Windows 10/11, PowerShell 5.1 | Alapból megvan |
| Internet | A YouTube-hoz és az Azure-hoz |
| Azure fiók az EventJoy előfizetésen | Kell a storage kulcsok olvasásához (egyszeri `az login`) |
| SQL felhasználó (írási joggal az `AP.Tracks` és `AP.CatalogTracks` táblán) | Pl. `eventjoyapi`; a jelszót kérd el a rendszergazdától, vagy lásd a 2. lépés 2. opcióját |
| A frontend repó | A scriptek a `scripts\ap-audio\` mappában vannak |

Az **Azure CLI**-t, a **yt-dlp**-t és az **ffmpeg**-et a setup telepíti, kézzel nem kell.

## 2. Telepítés (egyszer) – `setup.ps1`

PowerShell ablakban a repó gyökerében:

```powershell
cd C:\Users\user\Projects\eventjoy-test
.\scripts\ap-audio\setup.ps1
```

Mit kérdez / csinál:

1. Ellenőrzi az Azure CLI-t, ha nincs, `winget`-tel telepíti (utána **nyiss új PowerShell ablakot** és futtasd újra).
2. `az login` – a böngészőben jelentkezz be.
3. Bekéri az SQL felhasználót és jelszót (a jelszó nem látszik gépeléskor).
   - Ha a backend repó `local.settings.apptest.json` fájlja megvan a gépen, kérdezés nélkül is átveheti:
     `.\scripts\ap-audio\setup.ps1 -ImportSqlFromLocalSettings`
4. Teszteli a kapcsolatot és a jogosultságot mindkét DB-n (`UPDATE AP.Tracks`, `UPDATE AP.CatalogTracks`). Ha valamelyik `0`, nincs írási jog – kérj jogot.
5. Lekéri a storage kulcsokat (`eventjoyappteststorage`, `eventjoyteststorage`), és ellenőrzi az `ap-media` konténert.
6. Letölti a `yt-dlp.exe`-t és az `ffmpeg.exe`-t.
7. Elmenti a beállításokat.

Csak az egyik környezethez: `.\scripts\ap-audio\setup.ps1 -Environments Prod`

### Hova kerül minden?

Minden a repón **kívül** van, ezért nem kerülhet be a git-be:

```
%LOCALAPPDATA%\EventJoyAudio\
  config.json      ← az összes beállítás (jelszó és storage kapcsolatok DPAPI-val titkosítva)
  tools\           ← yt-dlp.exe, ffmpeg.exe, ffprobe.exe
  logs\            ← worker-YYYYMMDD.log (14 napig)
  state.json       ← újrapróbálási számlálók
  heartbeat.json   ← utolsó futás jelzése
  bin\             ← a service által használt scriptek másolata
```

A titkosított mezők (`SqlPasswordEnc`, `ConnEnc`) **csak ennek a Windows-felhasználónak és ennek a gépnek** olvashatók. Másik gépen újra kell futtatni a setupot.

### Beállítások (`config.json`)

| Kulcs | Alap | Jelentés |
|---|---|---|
| `PollSeconds` | 45 | Hány másodpercenként nézi a DB-t |
| `RetryMinutes` | 10 | Hibás szám újrapróbálása: `RetryMinutes × próbálkozás` perc múlva |
| `MaxAttempts` | 5 | Ennyi hiba után feladja a számot (`ResetState` törli) |
| `MaxAgeDays` | 14 | Csak az utolsó N nap számait dolgozza fel |
| `MaxMinutes` / `MaxMegabytes` | 15 / 20 | Hosszabb vagy nagyobb szám kimarad (a backend 20 MB-os limitje miatt) |
| `CatalogBackfill` | `false` | `true`: a hiányzó katalógus-hangokat is folyamatosan pótolja (menetenként `CatalogBatch` db) |
| `CookiesFromBrowser` | üres | Ha a YouTube a saját IP-ről is rákérdez: `chrome`, `edge` vagy `firefox` |
| `Environments[].Enabled` | `true` | Egy környezet ki/be kapcsolása |

Módosítás után: `.\scripts\ap-audio\service.ps1 -Action Restart`. A `*Enc` mezőket ne írd át.

## 3. Kipróbálás kézzel (még nincs service)

```powershell
# Mi vár letöltésre? (semmit nem módosít)
.\scripts\fetch-ap-event-audio.ps1 -Env Prod -Preview

# Letöltés + feltöltés egyetlen menetben
.\scripts\fetch-ap-event-audio.ps1 -Env Prod            # vagy -Env Test / -Env Both, -EventId 113

# Katalógus: mit találna? / letöltés
.\scripts\fetch-ap-catalog-audio.ps1 -Env Both -Preview -Limit 10
.\scripts\fetch-ap-catalog-audio.ps1 -Env Both -Limit 10
.\scripts\fetch-ap-catalog-audio.ps1 -Env Prod -Ids 42 -Url "https://www.youtube.com/watch?v=..."   # rossz találat javítása
```

A `-DryRun` letölt, de nem tölt fel és nem ír DB-be.

## 4. Folyamatos futtatás („service”) – `service.ps1`

Windows **Ütemezett feladatként** fut (`EventJoy-AP-Audio-Worker`), bejelentkezéskor indul, rejtetten, és ha leáll, 1 percen belül újraindul.

```powershell
.\scripts\ap-audio\service.ps1 -Action Install     # telepítés + indítás
.\scripts\ap-audio\service.ps1 -Action Status      # állapot, függő számok, utolsó log sorok
.\scripts\ap-audio\service.ps1 -Action Logs -Follow
.\scripts\ap-audio\service.ps1 -Action Restart     # config módosítás után
.\scripts\ap-audio\service.ps1 -Action Stop
.\scripts\ap-audio\service.ps1 -Action Run         # látható ablakban futtatás (hibakereséshez)
.\scripts\ap-audio\service.ps1 -Action ResetState  # feladott számok újrapróbálása
.\scripts\ap-audio\service.ps1 -Action Uninstall   # eltávolítás (config, logok megmaradnak)
```

A `Status` kimenete:

- **Heartbeat** zöld, ha az utolsó menet 3 percen belül volt. Piros: a worker nem fut.
- **letöltésre vár**: hány event-szám és hány katalógus-szám nincs még meg.

> Ha frissíted a scripteket a repóban, futtasd újra az `Install` akciót (a service a `bin\` másolatból fut).

> Korlát: a feladat a Windows-felhasználó **bejelentkezésekor** indul (DPAPI miatt). Ha bejelentkezés nélkül kell futnia (pl. szerver), állítsd be az automatikus bejelentkezést, vagy futtasd a feladatot jelszóval a Feladatütemezőben („Run whether user is logged on or not”).

## 5. Esemény napi menet (step by step)

1. **Előző nap:** `service.ps1 -Action Status` – zöld heartbeat, `event szám = 0`.
   A katalógus hiányzó hangjait érdemes előre pótolni: `fetch-ap-catalog-audio.ps1 -Env Both -Limit 25`.
2. **Esemény alatt:** a DJ a kívánságoknál / keresőben megkeres egy számot, a találatra kattint → a szám a setlistre kerül *„hang letöltésre vár”* jelzéssel.
3. A worker 1–2 percen belül letölti és feltölti (`Status` / `Logs -Follow`).
4. A DJ **frissíti az oldalt (F5)** → a szám *Local*, játszható. (A lejátszás addig blokkolt: a YouTube lejátszó le van tiltva.)
5. **Esemény után:** `Status`, a logban nézd meg az esetleges hibákat.

> Ha nem akarsz percekig várni: kérj meg a DJ-t, hogy a számokat **előre** vegye fel a setlistre, vagy futtasd kézzel `fetch-ap-event-audio.ps1 -Env Prod` – ez azonnal lefut.

## 6. Hibaelhárítás

| Tünet | Ok / megoldás |
|---|---|
| `Nincs config` | Futtasd a `setup.ps1`-et. |
| Setup: `FIGYELEM: nincs UPDATE joga` | Az SQL felhasználónak kell írási jog az `AP.Tracks` / `AP.CatalogTracks` táblán. |
| `Sign in to confirm you're not a bot` (log) | A YouTube a te IP-det is kérdezi: a configban `"CookiesFromBrowser": "chrome"` (be kell legyen jelentkezve YouTube-ba abban a böngészőben), majd `Restart`. |
| `Tul nagy` / hossz-szűrő | A szám > 15 perc vagy > 20 MB. Rövidebb verziót keress, vagy töltsd fel kézzel (Hozzáadás → Új szám → Feltöltés). |
| `LETOLTES HIBA ... video unavailable` | A videó régióhoz kötött vagy törölt – másik találatot válassz a DJ-vel. |
| Heartbeat piros | A gép aludt / nincs bejelentkezve / a feladat leállt: `service.ps1 -Action Restart`, ha nem megy: `Run`. |
| A szám sokáig „hang letöltésre vár” | `Status` → feladott-e (5 hiba után igen): `ResetState`, `Logs`. |
| `az` ismeretlen a setupban | Nyiss új PowerShell ablakot telepítés után. |
| Új gép | Futtasd ott a `setup.ps1`-et és az `Install`-t. Egyszerre **csak egy gépen** fusson worker (különben ugyanazt a számot kétszer töltenék). |

## 7. Biztonság

- A jelszó és a storage kapcsolatok a `config.json`-ban **DPAPI-val titkosítva** vannak, a repóba nem kerül semmi.
- A worker csak a saját rekordjait módosítja: `UPDATE AP.Tracks … WHERE Id = @id AND (LocalFilePath IS NULL …)` és `UPDATE AP.CatalogTracks SET MediaBlobUrl`.
- Letöltött fájlok ideiglenesen a `work\cache` mappába kerülnek, menetenként törlődnek.
