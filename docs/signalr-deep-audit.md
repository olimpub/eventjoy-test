# EventJoy SignalR & Valós idejű Olimpub/PTA Mélyaudit

**Audit dátuma:** 2026-12-11  
**Vizsgált forráskód-gyökerek:**
- **Frontend (Vue 3 / Quasar / Capacitor):** `C:\Users\user\Projects\eventjoy-test` (`src/`, `src-capacitor/`, `docs/`)
- **Backend (C# Azure Functions Isolated + SQL Stored Procedures):** `C:\Dev\VsCode\EventJoy.Api` (aktív git repo, `HEAD`: `536b35b`, v1.0.5)
  - *Megjegyzés:* A gépen található még egy üres Functions sablon `C:\Dev\VsCode\eventjoy-test` alatt (csak `Program.cs`, 2026-07-02), a tényleges, karbantartott C# és SQL forráskód a `C:\Dev\VsCode\EventJoy.Api` mappában található. Az adatbázis élő szerverbeli állapota (hogy az éles/teszt SQL szerveren pontosan a repóbeli `SQL/Procedures/*.sql` verzió fut-e) közvetlen SQL-kapcsolat nélkül **nem igazolt**; a megállapítások a repóban található tényleges C# és SQL forrásfájlokra épülnek.

---

## Vezetői összefoglaló (Kockázati mátrix)

| # | Audit terület | Súlyosság | Fő megállapítás röviden |
|---|---|---|---|
| **1** | Kliens oldali pontozás és csalási rés | **KRITIKUS** | A szerver elfogadja a kliens által küldött `Correct`, `Ratio` (clamp nélkül!) és `ElapsedMs` értékeket, ÉS belépéskor a teljes `OpEventQuestions` `CorrectJson`/`IsCorrect1..8` megoldáslistát leküldi a játékos telefonjára `StopQuestion` előtt. |
| **2** | Csoport-címzési (`event_{id}_*`) ellentmondások | **MAGAS** | Szervezők minden üzenetet 2× kapnak meg (`_organizer` automatikusan `_gamemaster`-t is kap `SignalREndpoints.cs`-ben, a SP pedig mindkettőbe küld). A `/signalr/join` nem ellenőrzi a jogosultságot `_organizer`/`_gamemaster`/`_user_*` csoportokra. Az `Op.React` feleslegesen megy `_gamer`-re; az `Op.SubmitAnswer` megkapja a `display`, de a store 1,5 mp múlva mégis teljes `GET`-et indít. |
| **3** | Vékony ping vs. Vastag payload & Thundering Herd | **KRITIKUS** | 100 játékosnál egyetlen `Op.StartQuestion` ~300–400 egyidejű HTTP kérést indít (<500 ms), egyetlen `Op.JoinTeam` pedig minden játékosnál 3 REST hívást + `Op.ConnectionsChanged` esetén N db Azure SignalR HEAD kérést. Az `Op.CastDisplay` eldobja a tartalmat a pingből. |
| **4** | Kivetítő (`Op.Show*` vs. `Op.CastDisplay`) duplikációk | **MAGAS** | Két párhuzamos állapot-tábla (`tblEventSettings.ScreenJson` + `DisplayCast.PayloadJson`), dupla REST+SignalR küldések (`ShowLobby`+`CastDisplay`, `ShowLeaderboard`+`CastDisplay` dupla `tblDisplayBoard` MERGE buggal), `Op.ShowLobby/Topics/Draw` nincs is regisztrálva `SIGNALR_LIVE_ACTIONS`-ben, és a `ShowDraw` lokálisan `Math.random()`-mal sorsol minden TV-n. |
| **5** | Óra-szinkronizáció (`AnswerStartedAtUtc` vs. kliens óra) | **MAGAS** | Sem a telefon, sem a TV nem számol szerver-kliens `clockOffsetMs`-t. ±5 mp telefonóra-eltérésnél vagy 5 mp-cel korábban zár le a beküldés, vagy 0 ms-os `ElapsedMs`-sel maximális sebességbónuszt/párbajgyőzelmet ad. `Op.PauseQuestion (Hold=false)` nem frissíti az `AnswerStartedAtUtc`-t a store-ban. |
| **6** | Vue életciklus, Memory Leak & Capacitor reconnect | **MAGAS** | `@capacitor/app` nincs telepítve, `App.addListener('appStateChange')` egyáltalán nem létezik (elavult Cordova `document` `resume`-ra támaszkodik). A `store.pingAt` single-slot bus miatt egyidejű pingek elvesznek. `signalrService.ts` `.on()` nem ellenőrzi `this.connection === connection`-t és nincs `.off()`. Több timer/blob URL cleanup hiányzik. `StateVersion`-t nem ad vissza a `/signalr/join`. |
| **7** | Egyéb modulok keveredése a Hubon | **KÖZEPES–MAGAS** | Egyetlen `eventHub` + Service Bus subscription (`signalr`) szolgálja ki az Olimpub + PTA + Core Event modulokat. A `SignalREndpoints.cs` PTA eseményeken is Olimpub táblákba ír (`OP.tblClientConnection`, `Module='op'` sor a `PTA.tblEventDisplayToken`-be). `Pta.SetSpecialPrizeWinner` nincs kezelve FE-ben. TeamCraft/SpeedMeeting csak brand (nincs SignalR kódjuk). |

---

## 1. Kliens oldali pontozás és csalási rés (KRITIKUS)

### 1.1. A válaszbeküldő REST végpont és a Vue hívási lánc

- **C# REST végpont:** `C:\Dev\VsCode\EventJoy.Api\OlimpubGameEndpoints.cs:36-183` — `[Function("OlimpubChangeGame")]`, `POST /api/op/game/change` (`ChangeGame` metódus).
  - A C# réteg kizárólag a JWT-t validálja (`OlimpubGameEndpoints.cs:39`), majd a nyers `requestBody`-t módosítás és szűrés nélkül adja tovább `@Json` paraméterként a `[OP].[spChangeGame]` tárolt eljárásnak (`OlimpubGameEndpoints.cs:49-71`). C# oldalon jelenleg **semmilyen** kiértékelés vagy időmérés nem történik.
- **SQL feldolgozás:** `C:\Dev\VsCode\EventJoy.Api\SQL\Procedures\OP.spChangeGame.sql:1121-1305` (`ELSE IF @Action = N'Op.SubmitAnswer'`).
- **Vue hívási lánc:**
  1. `src/modules/olimpub/components/OpPlayerStage.vue:408-455` (`judgeLocal()` és `send()`): A telefon böngészőjében/WebView-ban helyben kiszámolja a helyességet (`const correct = judgeLocal()`), azonnal kirajzolja a `verdict`-et, és `emit('submitted', { ..., Correct: correct, Ratio: correct ? 1 : 0 })` objektumot ad át. *(Mellékhatás: `multi`/`order`/`match`/`category` kérdéseknél a kliens csak bináris `1`/`0` `Ratio`-t küld, részpontszámot nem.)*
  2. `src/modules/olimpub/pages/PlayerPage.vue:1072-1096` (`onSubmitted()`): A telefon saját rendszerórájából kiszámolja az `elapsed`-et (`const elapsed = Math.max(0, Date.now() - (started ?? Date.now()));`, `PlayerPage.vue:1082`), majd meghívja a `submitOpAnswer(...)`-t (`PlayerPage.vue:1084-1091`), átadva a kliensoldali `correct`, `ratio` és `elapsedMs` értékeket.
  3. `src/modules/olimpub/opApi.ts:565-593` (`submitOpAnswer()`): Elküldi a `POST /op/game/change` kérést `Action: 'Op.SubmitAnswer'` értékkel, a `Payload`-ban `Items`, `Correct`, `Ratio`, `ElapsedMs` mezőkkel (`opApi.ts:587-590`).

### 1.2. Ellenőrzés: Elfogadja-e a szerver a kliens `Correct`, `Ratio` és `ElapsedMs` értékeit?

**IGEN — 100%-ban igazolt, aktív, triviálisan kihasználható csalási rés:**

1. **`ElapsedMs` (teljes kliens-bizalom, 0 szerveroldali ellenőrzés):**
   - `C:\Dev\VsCode\EventJoy.Api\SQL\Procedures\OP.spChangeGame.sql:1129`:
     `DECLARE @SUB_ElapsedMs INT = JSON_VALUE(@Json, '$.Payload.ElapsedMs');`
   - `OP.spChangeGame.sql:1165-1166`:
     `INSERT INTO [OP].[tblAnswer] (EventQuestionID, EventUserID, ReceivedAtUtc, ElapsedMs, ActiveFlg) VALUES (@SUB_EventQuestionID, @MyEventUserID2, @Now, @SUB_ElapsedMs, 1);`
   - Bár a tábla eltárolja a `ReceivedAtUtc` szerveridőt, a pontozás (`Op.StopQuestion`, `OP.spChangeGame.sql:838, 851-855, 858, 886-887`) **kizárólag** a kliens által beküldött `a.ElapsedMs` oszlopot használja!
   - Ráadásul `OP.spChangeGame.sql:853` és `872` a negatív `ElapsedMs < 0` értéket `1.0` maximális sebességbónuszként értékeli, `fastest` (párbaj) módban pedig a `MIN(ElapsedMs)` dönt (`OP.spChangeGame.sql:886-887`). Egy játékos `ElapsedMs: 1` (vagy `-1000`) beküldésével bármikor nyerhet.
2. **`Correct` és `Ratio` (kliens felülírja a szerveroldali kiértékelést, ráadásul nincs felső korlát!):**
   - `OP.spChangeGame.sql:1181-1185`:
     ```sql
     DECLARE @CorrectFlg BIT = JSON_VALUE(@Json, '$.Payload.Correct');
     DECLARE @Ratio DECIMAL(12,4) = JSON_VALUE(@Json, '$.Payload.Ratio');

     IF (@CorrectFlg IS NULL OR @CorrectFlg = 0) AND (@Ratio IS NULL OR @Ratio = 0)
        AND EXISTS (SELECT 1 FROM [OP].[tblAnswerItem] WHERE AnswerID = @AnsId)
     ```
   - A szerveroldali ellenőrző blokk (`OP.spChangeGame.sql:1185-1267`) **CSAK akkor fut le**, ha a kliens `Correct = 0/null` ÉS `Ratio = 0/null` értéket küldött!
   - Ha bárki HTTP proxyból / böngésző konzolból `{ "EventQuestionID": 123, "Items": [], "Correct": true, "Ratio": 1.0, "ElapsedMs": 1 }` kérést küld, a szerver a `1185`-ös ágat átugorja és feltétel nélkül rögzíti `CorrectFlg = 1, Ratio = 1.0` értékkel (`OP.spChangeGame.sql:1278`).
   - **További súlyosbítás:** A `@Ratio` (`DECIMAL(12,4)`) nincs `0.0..1.0` közé korlátozva SQL-ben! Ha valaki `Ratio: 9999` értéket küld, `tblShadowScore` (`OP.spChangeGame.sql:851`) és `fastest` `BestRawS` (`OP.spChangeGame.sql:887`) közvetlenül megszorozza `9999`-cel!
   - Megjegyzés: A repóban létezik egy `[OP].[fnCalculateAnswerRatio]` függvény (`C:\Dev\VsCode\EventJoy.Api\SQL\Procedures\OP.fnCalculateAnswerRatio.sql:5-97`), de a `[OP].[spChangeGame]` **egyáltalán nem hívja meg**, és `freetext` esetén csak egyszerű `LIKE` vizsgálatot tartalmaz (ékezet/fuzzy normalizálás nélkül, míg a Vue `src/modules/olimpub/freetextMatch.ts` fejlettebb egyezést használ).

### 1.3. Ellenőrzés: Leküldi-e a szerver a helyes választ a telefonra a `StopQuestion` előtt?

**IGEN — HÁROM külön csatornán szivárog ki a helyes válasz `StopQuestion` (sőt `StartQuestion`) előtt:**

1. **Szivárgás #1 — Teljes kérdésbank megoldásokkal belépéskor (`GET /api/op/event/{id}`):**
   - A játékos oldal belépéskor (`src/modules/olimpub/pages/PlayerPage.vue:1175` -> `store.startPlayerSync`, `src/stores/olimpub.ts:650-654, 666-667`) és minden reconnectnél (`PlayerPage.vue:1180`, `resetFullSync`) **scope paraméter nélkül** hívja a `GET /api/op/event/{id}` végpontot (`src/modules/olimpub/opApi.ts:199-203`).
   - A backend `C:\Dev\VsCode\EventJoy.Api\OlimpubDataEndpoints.cs:223-259` meghívja `[OP].[spGetEventData]`.
   - `C:\Dev\VsCode\EventJoy.Api\SQL\Procedures\OP.spGetEventData.sql:104-132`:
     - Ha `@Scope` nem `'live'` (vagyis `NULL`, ami az alapértelmezett!), a `104`-es `IF` igaz marad játékosnak és kivetítőnek is -> **az este összes kérdése (a `pending` jövőbeli kérdések is!) kimegy** a játékos telefonjára!
     - A `129-132`. sorban a `CorrectJson` **KIZÁRÓLAG `qt.Code = 'no_options'` típusnál** van elrejtve (`NULL`):
       ```sql
       CASE WHEN (@IsQM = 0 AND @IsOrg = 0 AND qt.Code = 'no_options') THEN NULL
            ELSE (SELECT OptionID, MatchOptionID, SortIndex, TextValue FROM [OP].[tblQuestionCorrectAnswer] WHERE QuestionID = q.id FOR JSON PATH)
       END AS CorrectJson
       ```
     - Minden `single`, `multi`, `order`, `match`, `category` és `freetext` kérdés teljes megoldása (`CorrectJson`, `Correct`, valamint `OlimpubDataEndpoints.cs:305-325, 644-734` által kilapított `IsCorrect1..8`, illetve `freetext`-nél `Answer1` szinonimák) **nyílt JSON-ban megérkezik a játékos eszközére még a játék kezdete előtt**.
2. **Szivárgás #2 — A `SortIndex` sorrend önmagában elárulja a megoldást (`order`, `match`, `category`):**
   - Még a `OpLive` és `Op.StartQuestion` „megoldás nélküli” kérdéslapjában is (`OP.spGetEventData.sql:195-204`, `OP.spChangeGame.sql:2002-2032`) az `Answers`, `Matches` és `Options` tömbök `ORDER BY qo.SortIndex ASC` sorrendben mennek ki.
   - `order` típusnál az `Answers` tömb sorrendje maga a helyes sorrend (`OpPlayerStage.vue:417`), `match`/`category` típusnál pedig `Answers[i]` helyes párja/kategóriája `Matches[i]` (`OpPlayerStage.vue:423, 432`). A keverést jelenleg kizárólag a telefon JS kódja végzi (`OpPlayerStage.vue:372-391`).
3. **Szivárgás #3 — `DisplayCast` dataset szivárgás:**
   - `src/modules/olimpub/components/OpQuizmasterHome.vue:1295-1297` (`questionCast`) a `Corrects` és `CorrectText` mezőket akkor is elküldi a `POST /op/game/change` (`Op.CastDisplay`) kérésben, ha `showCorrect: false`.
   - `OP.spChangeGame.sql:345-352` ezt elmenti az `[OP].[DisplayCast].PayloadJson`-ba, a `GET /api/op/event/{id}` (`OP.spGetEventData.sql:246-247`) pedig játékosoknak is változatlanul visszaadja a `DisplayCast` rekordot.

### 1.4. Pontos terv: Hol kell áthelyezni a kiértékelést és az időmérést C# szerver oldalra?

- **C# kiértékelő és időmérő réteg (új service + meglévő végpont):**
  - `C:\Dev\VsCode\EventJoy.Api\OlimpubGameEndpoints.cs` — `ChangeGame(...)` (`37-183. sor`):
    - Ha `data.Action == "Op.SubmitAnswer"`, a C# végpont (egy új, külön `OlimpubAnswerEvaluator` helper/service osztályon keresztül) **még `[OP].[spChangeGame]` hívása előtt** vagy annak kiváltásával:
      1. **Eldobja** a kliens JSON-ből a `Correct`, `Ratio`, `ElapsedMs` mezőket.
      2. Lekéri DB-ből az `eq.AnswerStartedAtUtc`, `eq.TimeSec`, `eq.ClockPaused`, `eq.ClockLeftMs`, `q.id`, `qt.Code`, `tblQuestionOption` és `tblQuestionCorrectAnswer` sorokat.
      3. **Szerveroldali időmérés:** `serverElapsedMs = (int)Math.Clamp((DateTime.UtcNow - eq.AnswerStartedAtUtc).TotalMilliseconds, 0, eq.TimeSec * 1000)` (a hálózati késleltetésre max. konfigurálható pl. 1000 ms elfogadási türelmi ablakkal a `TimeSec * 1000` felett, utána elutasítás).
      4. **Szerveroldali kiértékelés C#-ban** (`single`, `multi`, `order`, `match`, `category`, `freetext`): a `src/modules/olimpub/freetextMatch.ts` Unicode/ékezet/szóköz/fuzzy egyeztetési logikáját C#-ba portolva pontos `CorrectFlg` (`bool`) és `Ratio` (`decimal` `0.0000..1.0000`) értéket számít kizárólag a kliens `Items` tömbje és a DB `tblQuestionCorrectAnswer` alapján.
      5. A kiszámított `@ServerElapsedMs`, `@ServerCorrectFlg`, `@ServerRatio` értékeket dedikált, megbízható paraméterként adja át `[OP].[spChangeGame]`-nek (vagy egy dedikált `[OP].[spSubmitAnswer]` SP-nek), és a HTTP 200 válaszban visszaadja `{ ReturnValue: 1, Correct: ..., Ratio: ... }` (vagy csak `StopQuestion` utáni publikálásnál, ha a helyszíni megsúgást is gátolni kell).
- **Megoldás-szűrés (anti-leak) C# és SQL oldalon:**
  - `C:\Dev\VsCode\EventJoy.Api\SQL\Procedures\OP.spGetEventData.sql:104-147` és `C:\Dev\VsCode\EventJoy.Api\OlimpubDataEndpoints.cs:298-352, 644-734`: `@IsQM = 0 AND @IsOrg = 0` esetén az `OpEventQuestions` dataset **ne tartalmazzon** `pending` kérdéseket és **soha** ne tartalmazzon `CorrectJson`, `Correct`, `IsCorrect1..8`, freetext `Answer1` mezőket (és a `@Scope` ne legyen megkerülhető elhagyással!).
  - `OlimpubDataEndpoints.cs` / `OP.spChangeGame.sql:1964-2032`: `order`, `match`, `category` típusoknál a kiküldött opciók sorrendjét szerveroldalon determinisztikus (kérdésID+eventID seedelt) keveréssel küldje, a megoldás pedig kizárólag `OptionID`/`MatchOptionID` alapon értékelődjön ki.
  - `src/modules/olimpub/components/OpQuizmasterHome.vue:1295-1297`: `showCorrect !== true` esetén üres `corrects: []`, `correctText: ''` menjen a `DisplayCast`-ba.

---

## 2. Csoport-címzési (`event_{id}_*`) ellentmondások

### 2.1. Minden `Op.*` SignalR esemény célcsoport-mátrixa (C# + SQL)

| Esemény (`EventName`) | Forrás (fájl:sor) | `organizer` | `gamemaster` | `gamer` | `display` | Megjegyzés / Hiba |
|---|---|:---:|:---:|:---:|:---:|---|
| `Op.StartQuestion`, `Op.StartExtraQuestion`, `Op.NextQuestion`, `Op.ReopenQuestion` | `OP.spChangeGame.sql:2114-2121` | ✅ | ✅ | ✅ | ✅ | Szervező 2× kapja (lásd 2.2). |
| `Op.StartClock`, `Op.PauseClock`, `Op.PauseQuestion`, `Op.StopQuestion`, `Op.StopExtraQuestion` | `OP.spChangeGame.sql:2114-2121` | ✅ | ✅ | ✅ | ✅ | Szervező 2× kapja. |
| `Op.ShowLobby`, `Op.ShowTopics`, `Op.ShowDraw`, `Op.ShowLeaderboard`, `Op.CastDisplay` | `OP.spChangeGame.sql:2114-2121` | ✅ | ✅ | ⚠️ ✅ | ✅ | **Feleslegesen megy `_gamer`-re!** `Show*` minden telefonon 3 REST hívást (`refreshLobby`) indít (`PlayerPage.vue:991-1008`). |
| `Op.SetPlayerFace` | `OP.spChangeGame.sql:2114-2121` | ⚠️ ✅ | ⚠️ ✅ | ✅ | ⚠️ ✅ | Csak a játékosnak szólna, mégis megy TV-re/QM-re. |
| `Op.SetCurrent`, `Op.StartRound`, `Op.CloseRound`, `Op.PublishRound`, `Op.ResetRound`, `Op.SetRoundTip`, `Op.UpdateRound`, `Op.KaraokeSet`, `Op.StartExtra`, `Op.StopExtra`, `Op.ResetExtra` | `OP.spChangeGame.sql:2114-2121` | ✅ | ✅ | ✅ | ✅ | Szervező 2× kapja; minden kliensen 220 ms-os GET-et indít (`olimpub.ts:523-529`). |
| `Op.AdjustTeam` | `OP.spChangeGame.sql:2114-2121` | ✅ | ✅ | ⚠️ ✅ | ⚠️ ✅ | Kézi pontozás feleslegesen megy minden játékosra/TV-re (Mozaik rossz tipp kivételével). |
| `Op.JoinTeam`, `Op.LeaveTeam`, `Op.ClearTeamMembers` | `OP.spChangeGame.sql:2114-2121` (+ `1544-1546`, `1625-1627`, `1670-1672`) | ✅ (+`ConnectionsChanged`) | ✅ (+`ConnectionsChanged`) | ⚠️ ✅ | ✅ | Minden egyes `JoinTeam` kimegy az ÖSSZES `_gamer`-nek -> O(N²) HTTP vihar! |
| `Op.MosaicBuzz`, `Op.MosaicJudge` | `OP.spChangeGame.sql:2114-2121` | ✅ | ✅ | ✅ | ✅ | Rendben mind a 4 csoportba (kivéve szervező 2× duplikáció). |
| **`Op.SubmitAnswer`** | `OP.spChangeGame.sql:1296-1299` | ✅ | ✅ | ❌ | ✅ | A komment (`1283`) tévesen „mind a 4 csoportba”-t ír, a kód helyesen kihagyja a `_gamer`-t. **Display megkapja!** |
| **`Op.React`** | `OP.spChangeGame.sql:1749-1753` | ✅ | ✅ | ❌⚠️ ✅ | ✅ | **Display megkapja!** Viszont a `_gamer` csoport teljesen felesleges (a telefon semmit nem csinál vele, `PlayerPage.vue:1000` eldobja). |
| `Op.DisconnectDisplays` | `OP.spChangeGame.sql:1732-1735` | ❌ (`ConnectionsChanged`) | ❌ (`ConnectionsChanged`) | ❌ | ✅ | Helyes célzás. |
| `Op.Presence` | `SignalREndpoints.cs:321-326` | ✅ | ✅ | ❌ | ✅ | Közvetlenül C#-ból megy join-kor (offline→online váltáskor). |
| `Op.ConnectionsChanged` | `SignalRManagementHelper.cs:155-159` + `OP.spChangeGame.sql:1544,1625,1670,1734` | ✅ | ✅ | ❌ | ❌ | Szervező 2× kapja (lásd 2.2); a throttle csak in-memory `ConcurrentDictionary` (`SignalRManagementHelper.cs:18, 110-134`), több Azure Functions példánynál nem globális! |

### 2.2. Kritikus csoport-tagsági és jogosultsági hibák (`SignalREndpoints.cs`)

1. **Dupla kézbesítés minden szervezőnek (`SignalREndpoints.cs:490-514`):**
   - A `JoinGroup` metódus minden `event_{id}_organizer` csatlakozás mellé **automatikusan** hozzáadja az `event_{id}_gamemaster` csoportot is (`SignalREndpoints.cs:498-505`; ugyanígy `_contributor` → `_gamemaster` `490-497` és `_qm` → `_gamemaster` `506-513`).
   - Ezzel párhuzamosan `src/utils/eventEnter.ts:95-99` (`includeGamemaster: true`) és `src/services/signalrService.ts:73-75` már kliensoldalon is kéri mindkettőt QM nézetben.
   - Mivel a backend (`OP.spChangeGame.sql`, `SignalREndpoints.cs:321-326`, `SignalRManagementHelper.cs:155-159`) **mindkét** csoportra külön Service Bus üzenetet publikál, **minden szervező minden SignalR eseményt kétszer kap meg**, és a Service Bus + `SignalRRouterFunction` is 2× fut le feleslegesen. A frontend csak tünetileg próbálja ezt elnyelni (`src/stores/olimpub.ts:113-122`, 150 ms-os `isDuplicatePing` szűrővel).
2. **Jogosultság-ellenőrzés hiánya a `/signalr/join` végponton (`SignalREndpoints.cs:126-189`):**
   - A `JoinGroup` csak az `_display` csoportra futtat adatbázis-jogosultságellenőrzést (`SignalREndpoints.cs:149-188`), illetve display-token esetén tiltja a többi csoportot (`131-138`).
   - Egy egyszerű belépett játékos (érvényes JWT-vel, `userId != null`) **semmilyen szerepkör-ellenőrzés nélkül** csatlakozhat bármely esemény `event_{id}_organizer`, `event_{id}_gamemaster`, `event_{id}_contributor` vagy más játékos `event_{id}_user_{MAS_ID}` csoportjába!

### 2.3. Külön vizsgálat: `Op.SubmitAnswer` és `Op.React` a `display` csoporton

- **Megkapja-e a `display` csoport az `Op.SubmitAnswer`-t?** **IGEN** (`OP.spChangeGame.sql:1299`), és a `src/modules/olimpub/pages/DisplayPage.vue:768-779` közvetlenül ebből frissíti a kivetítőn látható `answerCount` / `rosterCount` sávot.
- **Megkapja-e a `display` csoport az `Op.React`-ot?** **IGEN** (`OP.spChangeGame.sql:1753`), és a `DisplayPage.vue:780-788` -> `OpDisplayQuestion.vue:390-397` közvetlenül ebből indítja a repülő emojit.
- **Küld-e feleslegesen teljes `Op.CastDisplay` csomagot a backend vagy a QM minden válasznál?**
  - **NEM:** sem a backend (`OP.spChangeGame.sql:1121-1305`), sem a QM frontend (`OpQuizmasterHome.vue:1958-1982`) nem küld `Op.CastDisplay`-t válaszbeérkezéskor vagy reakciókor.
  - **VISZONT a frontend store felesleges teljes GET-et indít `Op.SubmitAnswer` után!**
    - `src/stores/olimpub.ts:511-521`: `Op.SubmitAnswer` érkezésekor a `notePing` **1500 ms múlva `this.loadGame(eventId)` (`GET /api/op/event/{id}`)** hívást ütemez be mind a kivetítőn, mind a QM-en! Mivel a `DisplayPage.vue` nem hív `startPlayerSync`-et, a TV ilyenkor **1,5 másodpercenként teljes kérdésbankot tartalmazó `GET /api/op/event/{id}`-t** húz le, miközben az `AnswerCount` már megérkezett a pingben!
    - Ráadásul a QM oldalon a `src/modules/olimpub/components/OpQuizmasterStage.vue:553-564` még **egy külön 4 másodperces `setInterval`-lal** is folyamatosan pollingolja a `store.loadGame(eventId)`-t minden futó kérdés közben.

---

## 3. „Vékony ping vs. Vastag payload” inkonzisztenciák és Thundering Herd veszély

### 3.1. Vastag vs. Vékony payload inkonzisztenciák a backendben és a Vue `if`-ágakban

| Kategória | Események (`OP.spChangeGame.sql`) | Tényleges SignalR payload | Frontend `if`-ág / kényszerített fallback |
|---|---|---|---|
| **Vastag (de duplázott)** | `Op.StartQuestion`, `Op.StartExtraQuestion`, `Op.NextQuestion`, `Op.ReopenQuestion` (`1964-2111`) | Teljes kérdéslap (`Prompt`, `Answers`, `Matches`, `Categories`, `Options`, `ImageUrl`, `AudioUrl`, `TimeSec`, `StateVersion`) — **minden mező 2×** (gyökérben ÉS `Payload`-ban!). | `DisplayPage.vue:715`: `if (next?.prompt \|\| next?.mediaUrl) apply(next); else resyncDisplay()`. `olimpub.ts:346-413`: ha van `Prompt`, lokálisan épít sort, **DE `olimpub.ts:523-529` utána mégis elindít egy 220 ms-os GET-et!** |
| **Vastag (de duplázott)** | `Op.ShowLobby` (`150-160`), `Op.ShowTopics` (`206-217`), `Op.ShowDraw` (`247-260`) | Teljes `Teams`/`Topics` lista (gyökér + `Payload`), de `ShowLobby` fallbackben nincs `ImageUrl`, `ShowTopics` fallbackben nincs `id` csak `RoundID`. | `DisplayPage.vue:757-762` rögtön renderel, **DE** `olimpub.ts:523-529` mégis indít 220 ms-os GET-et, és `PlayerPage.vue:991-1008` azonnali 3 REST hívást! |
| **Közepes / részleges** | `Op.StartClock` (`670-703`), `Op.PauseQuestion` (`756-781`), `Op.StopQuestion` (`928-957`), `Op.MosaicBuzz` (`1853-1888`) | Óra- és státuszmezők + `StateVersion` (gyökér + `Payload`). | `olimpub.ts:497-507`: `StartClock`, `PauseQuestion`, `MosaicBuzz` nem indít GET-et, **de `StopQuestion` igen** (`220 ms` + `PlayerPage.vue:1006` azonnal!). |
| **Vékony (csonkított!)** | **`Op.CastDisplay`** (`354-391`) | Bár a BE elmenti a teljes `PayloadJson`-t `OP.DisplayCast`-ba (`347`), a SignalR ping **eldobja** a `Prompt`, `Rows`, `Topics`, `Teams`, `ShowCorrect`, `Corrects`, `RevealMode`, `Nonce` mezőket! Csak `Face`, `Screen`, `StateVersion`, óra/mozaik mezők mennek ki. | `DisplayPage.vue:580-588, 617-637`: `isThinCast()` / `if (next?.face === 'question' && !next.prompt)` -> `scheduleFullCast(250)` -> `GET /api/op/event/{id}`. `PlayerPage.vue:532-549` kommentje is rögzíti: *„A CastDisplay ping a BE-ben vékony”*. |
| **Vékony (csak ID + StateVersion)** | `Op.JoinTeam` (`1525-1534`), `Op.LeaveTeam` (`1607-1615`), `Op.StartRound` (`472-480`), `Op.CloseRound` (`1095-1103`), `Op.PublishRound` (`1111-1119`), `Op.ResetRound` (`1584-1592`), `Op.ShowLeaderboard` (`445-458`), `Op.AdjustTeam` (`1492-1502`), `Op.StartExtra`/`StopExtra`/`ResetExtra` (`1947-1957`) | Csak ID-k (`TeamID`, `EventUserID`, `RoundID`, `Board`) + `StateVersion`. `JoinTeam`-ben nincs `Nickname`/`MemberCount`; `StartExtra`-ban még `ExtraGameId` sincs! | `olimpub.ts:523-529`: **minden kliensen** 220 ms múlva `GET /api/op/event/{id}`. `DisplayPage.vue:548-565` `ShowLeaderboard`-nál 1400 ms késleltetett `resyncDisplay()`. |

*Megjegyzés:* A frontend több akcióban küld `ExpectedStateVersion` mezőt (`src/modules/olimpub/opApi.ts:625-627`), de a jelenlegi `C:\Dev\VsCode\EventJoy.Api\SQL\Procedures\OP.spChangeGame.sql` ezt **egyáltalán nem olvassa és nem ellenőrzi** (optimistic concurrency nem működik).

### 3.2. Thundering Herd számszerűsítése (`Op.StartQuestion` és `Op.JoinTeam`)

Tételezzünk fel egy átlagos kocsmai estet: **N = 100 játékos + 2 QM/szervező + 2 kivetítő (104 aktív SignalR kliens)**.

#### A) Mi történik egyetlen `Op.StartQuestion` (vagy `Op.NextQuestion` / `Op.ReopenQuestion`) kiküldésekor?
1. A szerver elküldi a vastag `Op.StartQuestion` pinget **mind a 4 csoportba** (`OP.spChangeGame.sql:2116-2120` — 4 Service Bus üzenet -> 104+2 kézbesítés).
2. **Mind a 100 játékos telefonján (`src/modules/olimpub/pages/PlayerPage.vue:991-1008`):**
   - A `watch(() => store.pingAt, ...)` kizárási listájában (`995-1002`) **nincs benne** az `Op.StartQuestion`!
   - Ezért **0 ms késleltetéssel, azonnal** lefut a `refreshLobby()` (`PlayerPage.vue:1027-1070`), amely **3 egymást követő REST kérést** indít **mind a 100 telefonon**:
     1. `GET /api/event/join-preview/{uid}` (`1034`, ha a `uid` ismert)
     2. `GET /api/op/current` (`1051` — minden telefonon!)
     3. `GET /api/op/event/{id}?scope=live` (`1060` — minden telefonon!)
3. **Mind a 104 kliensen (`src/stores/olimpub.ts:522-529`):**
   - Mivel `Op.StartQuestion` nincs az `olimpub.ts:498-505` skip-listájában, **220 ms múlva** elindul a `store.loadGame(eventId)` -> `GET /api/op/event/{id}`!
   - A 100 játékosnál ha a `refreshLobby()`-ból indított `loadGame` (`1060`) épp még fut a 220. ms-nál, a `loadInflight` mechanizmus (`olimpub.ts:625-640`) beállítja a `slot.dirty = true`-t, ami a befejezés után **MÉG EGY** `GET /api/op/event/{id}?scope=live` kérést indít el!
4. **Ha a kérdés lokálisan nem rajzolható ki (`inQuestionGap`):** `PlayerPage.vue:1214-1232` további 700 ms-onkénti teljes (`resetFullSync`) `GET /api/op/event/{id}` pollingot indít (max 20×).
5. **Eredmény egyetlen kérdésindításra (N = 100 játékosnál):** **~304–404 egyidejű HTTP kérés (< 500 ms alatt)** az Azure Functions + SQL Database felé — annak ellenére, hogy az `Op.StartQuestion` SignalR üzenet már tartalmazta a teljes kérdéslapot!

#### B) Mi történik egyetlen `Op.JoinTeam` (csapatba lépés) esetén?
1. 1 játékos csapatot választ -> `POST /api/op/game/change` (`Op.JoinTeam`).
2. A backend kiküldi `Op.JoinTeam`-et **mind a 4 csoportba** (`OP.spChangeGame.sql:2116-2120`) + `Op.ConnectionsChanged`-et `_gamemaster` és `_organizer` csoportba (`1544-1546`).
3. **Mind a 100 játékos telefonján (`PlayerPage.vue:991-1008` + `olimpub.ts:523-529`):**
   - 100× azonnali `refreshLobby()` (`join-preview` + `GET /api/op/current` + `GET /api/op/event/{id}?scope=live`) + 220 ms múlva `loadGame` (`dirty = true` miatti ismétléssel) + a belépő játékos saját `onJoinTeam` `loadGame`-je (`PlayerPage.vue:1167`).
4. **QM / Szervező oldalon:**
   - `OpQuizmasterStage.vue:1461-1462`: `loadTeams()` -> `GET /api/op/event/{id}` (teljes).
   - `OpQuizmasterConnections.vue:246-247`: `Op.ConnectionsChanged` -> `GET /api/op/connections/{eventId}`, amely a backendben (`OlimpubDataEndpoints.cs:129-136`) **minden egyes aktív `ConnectionId`-ra párhuzamos HTTP HEAD kérést indít az Azure SignalR Management REST API felé** (100 játékosnál 100 külső HTTP kérés 1 DB lekérdezés előtt!).
5. **Kivetítőkön (D = 2):** `olimpub.ts:523-529` -> 2× teljes `GET /api/op/event/{id}` (kérdésekkel együtt!).
6. **O(N²) robbanás:** Ha este 7-kor **100 játékos 30 másodperc alatt** belép a csapatokba (100 db `Op.JoinTeam`), az **~30 000+ egyidejű REST/SQL kérés** és több ezer Azure SignalR REST HEAD hívás keletkezését okozza (a 1000 ms-os throttle ellenére is több tíz `GetConnections` fut le)!

---

## 4. Kivetítő (display) duplikációk (`Op.Show*` vs. `Op.CastDisplay`)

### 4.1. Architekturális átfedések C#/SQL és Vue oldalon

1. **Két párhuzamos állapotforrás ugyanarra a kivetítőre:**
   - Az SQL backend **mindkét táblát egyszerre írja felül** minden `Op.Show*` (`ShowLobby` `OP.spChangeGame.sql:141-148`, `ShowTopics` `197-204`, `ShowDraw` `238-245`, `ShowLeaderboard` `436-443`), minden `Op.CastDisplay` (`338-352`) és minden kérdésindítás (`2067-2074`) során:
     - `[OP].[tblEventSettings].Screen` + `ScreenJson`
     - `[OP].[DisplayCast].Face` + `PayloadJson`
   - A `GET /api/op/event/{id}` (`OP.spGetEventData.sql:154-156, 246-247`; `OlimpubDataEndpoints.cs:373-409`) **mindkettőt** visszaküldi (`OpLive.Screen`/`ScreenPayload` ÉS `DisplayCast.Face`/`Payload`).
   - A `DisplayPage.vue:805-868` (`resyncDisplay`) emiatt bonyolult elsőbbségi heurisztikával próbálja eldönteni, hogy `OpLive.Screen`-ből építsen kérdést vagy `game.displayCast`-ból (`OP.DisplayCast`) vegye a képernyőt.
2. **Dupla REST + dupla SignalR hívás a QM-től ugyanarra a képernyőváltásra:**
   - **Lobby (`OpQuizmasterHome.vue:1692-1718`, `projectLobby`):** Előbb elküldi `Op.ShowLobby`-t (`1698`), majd `.then()`-ben rögtön utána `Op.CastDisplay` (`Face: 'lobby'`, `1707-1715`) hívást indít kizárólag a `Next` (`No`, `Total`, `TypeCode`) mező elmentéséért (2 REST + 8 SignalR üzenet, és a második felülírja a `DisplayCast`-ot).
   - **Eredménytábla (`OpQuizmasterHome.vue:1509-1533`, `1562-1608`, `1646-1660`):** `projectStandings()`, `projectRoundCast()` és `enterCeremony()` előbb meghívja `showOpLeaderboard` (`Op.ShowLeaderboard`), majd azonnal `publishBoard`/`publish` (`Op.CastDisplay`, `Face: 'results'`) hívást indít!
     - **Súlyos SQL dupla-MERGE hiba:** Mind az `Op.ShowLeaderboard` (`OP.spChangeGame.sql:410-422`), mind az `Op.CastDisplay` `IF @Face = 'results'` ága (`OP.spChangeGame.sql:306-336`) lefuttatja a teljes `[OP].[spGetLeaderboard]` + `MERGE INTO [OP].[tblDisplayBoard]` műveletet!
     - `projectRoundCast()` (`OpQuizmasterHome.vue:1568` vs `1596-1608`): Az `Op.ShowLeaderboard` `Board: 'raw', RoundId: roundId` paraméterrel fut (`opApi.ts:328`), a rögtön utána küldött `publish()` viszont **nem ad meg `board` és `roundId` mezőt** (`OpQuizmasterHome.vue:1596-1608`), ezért a `commandToCastPayload` `Board: 'quiz'`-t küld (`opDisplayChannel.ts:281`), `RoundID` nélkül -> a második `MERGE` hibás `tblDisplayBoard` kulcsot (`quiz` a `raw:r{id}` helyett) frissít!
     - A két egymást követő ping villanásának elfedésére a TV oldalon `DisplayPage.vue:561-565` egy `1400 ms`-os `scheduleFullCast(1400)` hackkel késlelteti az `Op.ShowLeaderboard` feldolgozását.
3. **Sorsolás (`Op.ShowDraw`) szinkronizálatlansága:**
   - `OP.spChangeGame.sql:223-224` támogatná a `WinnerRoundID` és `WinnerTitle` mezőket, de `OpQuizmasterHome.vue:1420-1424` nem küldi el őket, `DisplayPage.vue:659` pedig kliensoldalon `Math.random()`-mal választ nyertest — így több kivetítőn eltérő győztes pörög ki!
4. **Regisztrálatlan `Op.Show*` SignalR metódusok:**
   - `Op.ShowLobby`, `Op.ShowTopics`, `Op.ShowDraw` **hiányoznak** a `SIGNALR_LIVE_ACTIONS` listából (`src/utils/eventChange.ts:414-461`) és az `OP_ACTION_BARE` regexből (`480`). Kizárólag a `signalrService.ts:426-442` `createDebugHubProtocol` ismeretlen-metódus fallbackjén keresztül működnek!

### 4.2. Mezőnév-eltérések tételes listája

| Fogalom | Backend (SQL / C#) variánsok | Frontend (Vue / TS) variánsok | Kockázat / Konkrét hibaforrás |
|---|---|---|---|
| **Forduló ID** | `RoundID`, `RoundId`, `roundId` (`OP.spChangeGame.sql:309-313, 396-400, 429-430, 452-453`; `OlimpubDataEndpoints.cs:385, 454`) | `RoundID`, `RoundId`, `roundId` (`opApi.ts:291, 293, 326, 328, 622-623`; `opDisplayChannel.ts:289-290, 344`) | `opApi.ts:293, 328` `quiz`/`raw` esetén csak `RoundId`-t küld, `games`-nél mindkettőt; a `ShowTopics` fallback (`OP.spChangeGame.sql:170`) `RoundID`-t ad `id` nélkül, amit `opDisplayChannel.ts:241` nem olvas ki (a `title` lesz az `id`). |
| **Képernyő / Face** | `Face`, `Screen`, `DisplayState`, `State` (`OP.spChangeGame.sql:356-357, 426-427, 449-450`; `OP.spGetEventData.sql:154-155`) | `Face`, `face`, `Screen`, `DisplayState` (`opApi.ts:351-354`; `opDisplayChannel.ts:283-284, 337`) | `ShowLeaderboard` gyökérben `State: 'leaderboard'`, `Screen: 'results'`, `Payload`-ban `Face: 'results'`. |
| **Kérdés ID** | `EventQuestionID`, `EventQuestionId`, `QuestionID`, `QuestionId`, `ExtraQuestionID`, `ExtraQuestionId`, `ActiveEventQuestionID`, `FocusedEventQuestionID` (`OP.spChangeGame.sql:484-489, 639-643, 707-713, 1123-1128`; `OP.spGetEventData.sql:159-161`) | Mind a 6 kulcsot egyszerre küldi (`opApi.ts:546-550, 583-586, 617-619`) | Felesleges payload-duzzadás, `StartClock` pl. `EventQuestionId`-t is elfogad (`641`), míg `StartQuestion` nem (`484-489`). |
| **Extra játék ID** | `ExtraGameId`, `extraGameId`, `ExtraGameID` (`OP.spChangeGame.sql:314-318, 401-405`; `OlimpubDataEndpoints.cs:451`) | `ExtraGameId`, `extraGameId`, `ExtraGameID` (`opDisplayChannel.ts:291-292, 341`) | Inkonzisztens casing (`Id` vs `ID`). |
| **Mozaik: tippelő neve** | `TipName` / `tipName` (`CastDisplay`, `OP.spChangeGame.sql:284, 365`), `Nickname` / `TipName` (`MosaicBuzz`, `1858-1859`), `MosaicTipName` (`OP.spGetEventData.sql:207`) | `TipName`, `tipName`, `Nickname`, `nickname`, `Name`, `MosaicTipName` (`olimpub.ts:257-259, 465`; `opData.ts:1489, 1547`) | 3 különböző elnevezési konvenció ugyanarra az adatra. |
| **Mozaik: tippelő csapata** | `TipTeam` / `tipTeam` (`OP.spChangeGame.sql:285, 366`), `TeamName` / `TipTeam` (`1856-1857`), `MosaicTipTeam` (`OP.spGetEventData.sql:208`) | `TipTeam`, `tipTeam`, `TeamName`, `teamName`, `MosaicTipTeam` (`olimpub.ts:254-256, 471`; `opData.ts:1490, 1548`) | 3 különböző elnevezési konvenció. |
| **Mozaik: blokkolt / szünet** | `MosaicBlocked` / `mosaicBlocked` / `Blocked` (`OP.spChangeGame.sql:286-290`), `ClockHold` / `clockHold` / `Hold` / `hold` (`268-273, 1861-1862`), `ClockPaused` (`680, 760`) | `ClockHold`, `Hold`, `ClockPaused`, `MosaicBlocked`, `Blocked` (`opData.ts:1474, 1518`; `OpQuizmasterHome.vue:1947, 1953`) | Külön `ClockPaused` (DB), `Hold` (`PauseQuestion`), `ClockHold` + `MosaicBlocked` (`CastDisplay`). |
| **Mozaik: kiesett csapatok** | `MosaicOutTeamIds` / `mosaicOutTeamIds` (`OP.spChangeGame.sql:291-294, 820, 1484`), `MosaicOutTeamIdsJson` (`OP.spGetEventData.sql:217` -> `OlimpubDataEndpoints.cs:356` átnevezi) | `MosaicOutTeamIds`, `mosaicOutTeamIds`, `outTeamIds`, `OutTeamIds` (`olimpub.ts:481`; `opData.ts:1480`) | JSON string vs. tömb normalizálási kényszer több helyen. |
| **Hátralévő idő (ms)** | `ClockLeftMs`, `clockLeftMs`, `LeftMs`, `leftMs` (`OP.spChangeGame.sql:274-279, 720-723, 761-762, 1766-1769`) | `ClockLeftMs`, `clockLeftMs`, `LeftMs`, `leftMs`, `RemainingMs` (`olimpub.ts:250`; `opData.ts:1544`) | `Op.PauseQuestion` mindkettőt küldi, `Op.StartQuestion` csak `ClockLeftMs`-t. |

---

## 5. Óra-szinkronizáció (`AnswerStartedAtUtc` vs. kliens óra)

### 5.1. Visszaszámláló számítása a telefonon (`PlayerPage.vue`) és a TV-n (`DisplayPage.vue` + `OpDisplayQuestion.vue`)

1. **Játékos telefonja (`src/modules/olimpub/pages/PlayerPage.vue`):**
   - `PlayerPage.vue:158, 1200-1202`: 200 ms-onként frissíti `nowMs.value = Date.now()`-t (a telefon helyi rendszerórája!).
   - `PlayerPage.vue:665`: `answerStartedMs = parseOpUtcMs(game.value.live.AnswerStartedAtUtc)` — ez a **szerver UTC ideje** (`OP.spChangeGame.sql:654, 678` `SYSUTCDATETIME()`).
   - `PlayerPage.vue:710-723` (`playRemainingSec`):
     ```ts
     return Math.max(0, total - (nowMs.value - started) / 1000);
     ```
     **Közvetlenül kivonja a szerver UTC időbélyegét (`started`) a kliens rendszerórájából (`nowMs.value`) — semmilyen `serverTimeOffsetMs` (NTP-szerű drift-kompenzáció) nincs a kódbázisban!**
   - `PlayerPage.vue:1081-1089` (`onSubmitted`): Az `ElapsedMs`-t ugyanígy számolja: `Math.max(0, Date.now() - (started ?? Date.now()))`.
   - `PlayerPage.vue:678-686` (`skipQuizRead`): A 3 mp-es felolvasó nézet átugrásánál is `Date.now() - startedAtMs > QUIZ_READ_MS + 2500` szerepel.
   - **Szünet (`Op.PauseQuestion`, `Hold = true`):** `PlayerPage.vue:719-721, 744-749` a relatív `ClockLeftMs / 1000` értéket mutatja -> szünet alatt immunis az óraeltérésre.
   - **Folytatás (`Op.PauseQuestion`, `Hold = false`) — KÜLÖN BUG:**
     - A backend (`OP.spChangeGame.sql:742-753`) új `AnswerStartedAtUtc`-t számol (`DATEADD(MILLISECOND, -ElapsedMs, @NowUtc)`) és kiküldi a pingben (`763, 777`).
     - A `src/stores/olimpub.ts:432-437` azonban **CSAK `Op.StartClock`-nál** frissíti `live.AnswerStartedAtUtc`-t — `Op.PauseQuestion`-nél megtartja a régi `prevGame?.live.AnswerStartedAtUtc`-t! Így folytatáskor a telefon vagy a Mozaik `mosaicResume` mellékhatásán (`PlayerPage.vue:974-976`, `760-762`) fut tovább, vagy a következő GET visszahozza az új szerver UTC-t és visszaugrik a driftelt órára.
2. **TV / Kivetítő (`src/modules/olimpub/pages/DisplayPage.vue` + `OpDisplayQuestion.vue`):**
   - `Op.StartClock` (`DisplayPage.vue:719-731`): `endsAt = Date.parse(AnswerStartedAtUtc) + timeSec * 1000` (szerver UTC alapú végpont!).
   - `OpDisplayQuestion.vue:347-357`: `const left = Math.max(0, props.clockEndsAt - Date.now());` -> **szerver UTC alapú `clockEndsAt` mínusz TV kliens `Date.now()`!**
   - `Op.PauseQuestion` (`DisplayPage.vue:739-750`): `hold = false` esetén `clockEndsAt: Date.now() + left` (relatív a TV órájához), de a következő `resyncDisplay()` (`DisplayPage.vue:825-840`) ismét a szerver `AnswerStartedAtUtc`-vel írja felül!
   - `Op.CastDisplay` (`OpQuizmasterHome.vue:1950`, `OpQuizmasterStage.vue:714, 768`): a QM készülékének saját `Date.now() + answerMs` értékét küldi el `ClockEndsAt`-ként -> itt a **QM órája és a TV órája** közötti eltérés adódik össze!

### 5.2. Mi történik konkrétan 3–5 másodperces telefonóra-eltérésnél?

| Eltérés iránya | Mi történik a kódban (`PlayerPage.vue`, `OpPlayerStage.vue`, `OP.spChangeGame.sql`)? |
|---|---|
| **Telefon +5 mp-cel ELŐBB jár** (`clientNow = serverUtc + 5000 ms`) | 1) `Op.StartClock`-kor `(nowMs - started) / 1000` azonnal `+5s` -> egy 10 mp-es párbaj **`5 mp`-ről**, egy 20 mp-es kvíz **`15 mp`-ről** indul (`PlayerPage.vue:722`).<br>2) **5 mp-cel hamarabb `remainingSec <= 0` lesz** -> `OpPlayerStage.vue:614` (`locked.value = true`) és `OpPlayerStage.vue:441` **lezárja a Küldés gombot**, miközben a szerveren még 5 mp hátravan!<br>3) Ha 2 mp alatt válaszol, `ElapsedMs = 7000 ms` megy be (`PlayerPage.vue:1082`) -> igazságtalanul kevesebb sebességbónusz, biztos párbaj-vereség.<br>4) `skipQuizRead` (`PlayerPage.vue:685`) idő előtt átugorhatja a felolvasó nézetet. |
| **Telefon −5 mp-cel KÉSÉSben van** (`clientNow = serverUtc − 5000 ms`) | 1) `Op.StartClock`-kor `(nowMs - started) / 1000 = -5s` -> `PlayerPage.vue:722` `20 - (-5) = 25 mp`-et számol; az időkeret 5 mp-ig 100%-on ragad (`PlayerPage.vue:920`).<br>2) A kérdés lejárta után még 5 mp-ig aktívnak látszik a Küldés gomb, rányomva a szerver `50032` hibát dob (`OP.spChangeGame.sql:1133`).<br>3) **KRITIKUS PASSZÍV CSALÁS:** Ha a játékos 0–5 mp között válaszol, `Date.now() - started <= 0`, így `Math.max(0, ...)` miatt **`ElapsedMs = 0` megy a szerverre** (`PlayerPage.vue:1082, 1089`)! A késő telefonóra automatikusan maximális (+30%) sebességbónuszt és minden párbajgyőzelmet garantál! |
| **TV órája ±5 mp-cel eltér** | `OpDisplayQuestion.vue:348` (`clockEndsAt - Date.now()`) miatt a kivetítő 5 mp-cel hamarabb nullázódik le vagy 5 mp-cel tovább számol a QM lezárása után. |

**Megoldási irány:** `ServerUtcNow` (vagy HTTP `Date` / dedikált `ServerNowUtc` mező a `/signalr/join` és `GET /op/event/{id}` válaszban, + `RemainingMs` relatív mező az `Op.StartClock` / `Op.PauseQuestion` pingekben) alapján kliensoldali `clockOffsetMs = serverUtcMs - Date.now()` kiszámítása, és **minden** visszaszámláló `Date.now() + clockOffsetMs` (vagy monoton `performance.now()` + `RemainingMs`) használata.

---

## 6. Vue életciklus, Memory Leak és Capacitor mobil reconnect hibák

### 6.1. Összes SignalR `.on(...)`, event bus, DOM listener és interval feliratkozás leltára

*Megjegyzés a felépítésről:* A kódbázisban a SignalR `connection.on(...)` feliratkozásokat egyetlen singleton szerviz (`src/services/signalrService.ts`) végzi, a Vue komponensek pedig Pinia `store.pingAt` watcherekkel (amelyeket a Vue `setup()` scope automatikusan eltakarít unmountkor) vagy egyedi callback-buszokkal (`onEventLiveJoined`, `onPtaShowDisplayPing`, `onPtaDeskDisplayDirty`, `onStoredDisplayCommand`) csatlakoznak. Az alábbi táblázat **pirossal (🔴)** jelöli a hiányzó cleanupokat és életciklus-hibákat, **zölddel (🟢)** a helyesen takarított helyeket:

| Állapot | Fájl és sorszám | Feliratkozás / Timer típusa | Cleanup (`onUnmounted` / `.off()` / `clear*`) állapota |
|---|---|---|---|
| 🔴 **HIBA** | `src/services/signalrService.ts:483-520`, `346-362` | `connection.on(action, ...)` (~55 metódus `bindListeners`-ben) | **Nincs `.off(...)` hívás** `stopConnectionAsync()`-nál, ÉS a `.on()` callback (`489-496`) **nem ellenőrzi `this.connection === connection`-t** (szemben az `onreconnected`/`onclose`-szal `500, 511`) -> leálló régi kapcsolat még küldhet eseményt az aktív store-ba! |
| 🔴 **HIBA** | `src/services/signalrService.ts:623-645` | 7 globális `addEventListener` (`visibilitychange`, `resume`, `pageshow`, `focus`, `online`, `pagehide`, `beforeunload`) + `window.setInterval(..., 20_000)` top-level side effectként | **Nincs cleanup / idempotencia-guard** -> HMR alatt duplázódik minden listener és watchdog interval! Ráadásul az `online` eseményre `boot/network-status.ts:19,28` is meghívja `resumeFromForeground()`-ot (dupla reconnect hívás). |
| 🔴 **HIBA** | `src/stores/olimpub.ts:38, 131-156, 221-300, 513-529` | Modulszintű `pingReloadTimers` Map + single-slot `pingAt = Date.now()` event bus | 1) `pingReloadTimers` **soha nincs törölve** oldalelhagyáskor (`stopPlayerSync` nem törli -> árva `GET /op/event/{id}` fut le kilépés után!).<br>2) Single-slot `pingAt` (`Date.now()`): 1 ms-on belül vagy 1 Vue tickben érkező 2 ping esetén az első elveszik vagy a `watch(() => store.pingAt)` meg sem hívódik! |
| 🔴 **HIBA** | `src/modules/olimpub/pages/PlayerPage.vue:530, 545, 1234-1238` | `mosaicReleaseTimer = window.setTimeout(...)` (`tick` és `gapTimer` törölve van, `mosaicReleaseTimer` NEM!) | **`mosaicReleaseTimer` hiányzik az `onUnmounted`-ból (`1234-1238`)** -> komponens elhagyása után lefuthat `releaseMosaicHoldIfPlaying`. |
| 🔴 **HIBA** | `src/modules/olimpub/components/OpQuizmasterStage.vue:612-628, 831-833, 887-889, 1269, 1508-1512` | `URL.createObjectURL(blob)` (`628`), `pointermove/up/cancel` (`831, 887`), `spawnReact` `setTimeout` (`1269`), `tickTimer` + `countTimer` (`558, 773`) | `tickTimer` és `countTimer` törölve (`1510-1511`), **DE `dropLocalAudio()` (`URL.revokeObjectURL`) hiányzik az `onUnmounted`-ból** (blob memory leak!), és a `spawnReact` timeout + húzás közbeni `pointer*` listenerek nincsenek őrizve unmountra. |
| 🔴 **HIBA** | `src/modules/olimpub/components/OpQuizmasterHome.vue:1365, 1690` | `sentTimer = window.setTimeout(...)`, `standingsTimer` | `standingsTimer` törölve (`1690`), **`sentTimer` hiányzik az `onUnmounted`-ból**. |
| 🔴 **HIBA** | `src/modules/profitability/ptaDisplayApi.ts:161-162` | Top-level `new BroadcastChannel('ptaDisplayCommand')` | Soha nincs `.close()` hívva (modul-singleton, HMR-nél szivárog). *(Az `onStoredDisplayCommand`, `onPtaShowDisplayPing`, `onPtaDeskDisplayDirty` visszaad unsubscribe függvényt.)* |
| 🔴 **FIGYELMEZTETÉS** | `src/boot/error-log.ts:52,72,95`, `src/boot/network-status.ts:28`, `src/boot/google-auth.ts:16`, `src/utils/networkStatus.ts:47,50` | App-szintű `window.addEventListener` (`error`, `unhandledrejection`, `online`, `offline`) | Nincs `removeEventListener` (boot/app-élettartamúak; production SPA-ban 1× futnak, HMR alatt duplázódnak; `boot/network-status.ts:28` és `signalrService.ts:637` ütközik `online`-on). |
| 🟢 **OK** | `src/modules/olimpub/useOpLiveResync.ts:60-70` | `onEventLiveJoined(...)` + `setInterval(check, 10_000)` | `onUnmounted`-ban hívja `stopJoined()` + `clearInterval(timer)`. |
| 🟢 **OK** | `src/modules/olimpub/pages/DisplayPage.vue:701, 886, 954, 963-972` | `useOpLiveResync`, `watch(pingAt)`, `fullCastTimer`, `drawTimer`, `revealTimer`, `standingTimer` | `onUnmounted`-ban minden timer tisztítva (`963-972`), Vue watcherek automatikusan szűnnek meg. |
| 🟢 **OK** | `src/modules/olimpub/components/OpDisplayQuestion.vue:328, 357, 399-406` | `setInterval` (`80ms`), `restart` timeout, `alive` flag a floater timeoutokhoz | `onUnmounted`-ban `alive = false; stop();` (`403-406`). |
| 🟢 **OK** | `src/modules/olimpub/components/OpQuizmasterConnections.vue:242, 252-266` | `watch(pingAt)`, `tickTimer` (`15s`), `pollTimer` (`30s`) | `onUnmounted`-ban `clearInterval(tickTimer)` + `clearInterval(pollTimer)` (`263-266`). |
| 🟢 **OK** | `src/modules/olimpub/components/OpQuestionPreview.vue:128, 153` | `demoTick` `setInterval(200)` | `onUnmounted(stopDemo)`. |
| 🟢 **OK** | `src/modules/profitability/pages/DisplayPage.vue:1472-1516` | `onPtaShowDisplayPing`, `onStoredDisplayCommand`, `onPtaDeskDisplayDirty`, `fullscreenchange`, `pageTimer`, `feedPollTimer`, `ResizeObserver` | Mindegyik feliratkozás és timer pontosan takarítva `onUnmounted`-ban (`1498-1516`). |
| 🟢 **OK** | `src/pages/EventDetailPage.vue:1051-1126` | `ticketScanPoll`, `opStatusPoll` | Mindkettő törölve `onUnmounted`-ban (`1121, 1125`). |
| 🟢 **OK** | `src/layouts/MainLayout.vue:229-235` + `src/utils/eventCatalogRefresh.ts:43-57` | `visibilitychange` + `resume` | `onBeforeUnmount`-ban `stopCatalogRefresh?.()` hívja a `removeEventListener`-eket. |
| 🟢 **OK** | `src/components/layout/CatalogPullRefresh.vue:130-135`, `src/composables/useImmersiveChrome.ts:68-79` | `pointermove`, `fullscreenchange` | Párosítva `removeEventListener`-rel `onUnmounted`-ban. |

### 6.2. Capacitor mobil képernyőzár / feloldás (`appStateChange`) és `onreconnected` audit

1. **🔴 `@capacitor/app` és `App.addListener('appStateChange')` TELJESEN HIÁNYZIK!**
   - `package.json` és `src-capacitor/package.json` ellenőrizve: csak `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/ios` (`^5.0.0`) van telepítve; **`@capacitor/app` nincs a projektben**, `App.addListener('appStateChange', ...)` sehol nem fordul elő!
   - A `signalrService.ts:633-637` és `eventCatalogRefresh.ts:50-51` ehelyett a régi Cordova-féle `document.addEventListener('resume', ...)` eseményre és webes `visibilitychange` / `focus` eseményekre épít. Capacitor 5 natív Android/iOS alkalmazásban a `document` `resume` esemény nem emittálódik megbízhatóan; iOS WKWebView és Android Doze képernyőzár feloldása után a WebSocket zombi állapotban maradhat a következő 20 mp-es watchdogig (`STALE_CHECK_MS = 20_000`, `signalrService.ts:198`).
2. **🔴 `pagehide` végleg megölheti az automatikus újracsatlakozást (`signalrService.ts:629-639`):**
   - `onLeavePage` (`629-632`): ha mobilon háttérbe küldéskor `pagehide` tüzel `event.persisted === false`-szal, meghívja `signalRService.stopConnection()`-t, amely `stopRequested = true` és `desiredJoin = null` állapotba állítja a szervizt (`347-348`). Feloldáskor `resumeFromForeground()` (`366`: `if (this.stopRequested || !this.desiredJoin) return;`) **soha többé nem csatlakozik újra**!
3. **⚠️ `onreconnected` és `StateVersion` ellenőrzés:**
   - **Olimpubon lehúzza-e az aktuális játékállapotot feloldás / reconnect után?**
     - Ha a kapcsolat újracsatlakozik (`signalrService.ts:499-509`, `onreconnected`) vagy előtérbe jön (`365-373`, `resumeFromForeground` -> `forceJoin: true`), a `joinGroups` sikerénél elsütődnek a `joinListeners`-ek (`587-593`).
     - A `useOpLiveResync.ts:61-63` erre meghívja a nézet `reload()`-ját (`PlayerPage.vue:1178-1182`, `DisplayPage.vue:954`, `OpQuizmasterHome.vue:2021`), így **igen**, az Olimpub nézetek lehúzzák a `GET /api/op/event/{id}` állapotot.
   - **Ellenőrzi-e a `StateVersion`-t?** **NEM!**
     - `C:\Dev\VsCode\EventJoy.Api\SignalREndpoints.cs:248, 422, 517`: A C# `/api/signalr/join` lekérdezi a DB-ből a `@StateVersion`-t, de a HTTP 200 választ **üres törzzsel** adja vissza (`req.CreateResponse(HttpStatusCode.OK)`), nem adja vissza a `StateVersion`-t!
     - Emiatt a kliens **vak módon minden egyes `focus` / `visibilitychange` / 120 mp-es `REJOIN_WHILE_CONNECTED_MS` (`signalrService.ts:199, 390-394`) rejoinnál újrahúzza a teljes játékállapotot** (PlayerPage-en `resetFullSync` miatt a teljes kérdésbankot + `join-preview` + `/op/current`-et is!), akkor is, ha a `StateVersion` változatlan maradt!
   - **PTA (ProfitAbility) oldalakon NINCS reconnect resync:**
     - `src/modules/profitability/pages/DisplayPage.vue` és `GamePage.vue` nem használ `onEventLiveJoined`-ot, így képernyőzár/reconnect után a kimaradt `Pta.*` események nem szinkronizálódnak azonnal (csak a `roundstand` 4 mp-es pollja vagy manuális frissítés segít).

---

## 7. Egyéb modulok keveredése a Hubon

### 7.1. Mely modulok használnak SignalR-t a kódban?

- **Olimpub (`Op.*`):** `OlimpubGameEndpoints.cs` (`[OP].[spChangeGame]`), `SignalREndpoints.cs` (`Op.Presence`), `SignalRManagementHelper.cs` (`Op.ConnectionsChanged`).
- **ProfitAbility (`Pta.*`):** `EventEndpoints.cs:514-547` (`[EJ].[spChangeEvent]`): `Pta.ReplaceDraw`, `Pta.SeatFinal`, `Pta.SetScoreCount`, `Pta.SetPlayerGrouping`, `Pta.SetSpecialPrizeWinner`, `Pta.SetRoundStatus`, `Pta.CloseRound`, `Pta.PublishRound`, `Pta.SetDeskResults`, `Pta.ClaimDesk`, `Pta.PatchDesk`, `Pta.Reset`, `Pta.ShowDisplay`.
- **Core EventJoy (`Event.*`, `EventUser.*`):** `EventEndpoints.cs` (`[EJ].[spChangeEvent]`): `Event.SetStatus`, `EventUser.SetStatus`, `EventUser.Apply`, `EventUser.Remove`, `EventUser.PatchContact`.
- **TeamCraft és SpeedMeeting:** Ellenőrizve (`docs/api-contracts.md:7`, `src/modules/`, `C:\Dev\VsCode\EventJoy.Api\*.cs`): **csak brand / UI szinten szerepelnek, önálló backend vagy SignalR eseményük jelenleg nincs.**

### 7.2. Konkrét ütközési pontok a közös Hub / connection / store rétegben

1. **PTA joinok beleírnak az Olimpub adatbázis-tábláiba (`C:\Dev\VsCode\EventJoy.Api\SignalREndpoints.cs:192-476`)!**
   - A `JoinGroup` (`POST /api/signalr/join`) nem ellenőrzi az esemény típusát (`OPFlg`).
   - Mivel a PTA frontend (`signalrService.ts:78`) **minden** PTA felhasználót beléptet az `event_{id}_gamer` csoportba is, `SignalREndpoints.cs:192-356` **PTA eseményeken is** beszúr `[OP].[tblClientConnection]` rekordokat és `Op.ConnectionsChanged` pingeket küld ki!
   - Még súlyosabb: ha egy PTA szervező JWT-vel megnyitja a PTA kivetítőt (`event_{id}_display`), `SignalREndpoints.cs:384-405` **`Module = 'op'` értékkel szúr be rekordot a `[PTA].[tblEventDisplayToken]` táblába** (`394-395. sor`)!
2. **Közös `X-Pta-Display-Token` és `sessionStorage` kulcsok az Olimpub és PTA kivetítők között:**
   - `src/modules/olimpub/pages/DisplayPage.vue:198-203` közvetlenül importálja `src/modules/profitability/ptaDisplayApi.ts`-t (`ptaDisplayToken:{id}`, `ptaDisplayId:{id}`, `X-Pta-Display-Token` header). A `signalrService.ts:118` mindig a `localStorage.getItem('token')`-t részesíti előnyben `displayAccessToken`-nel szemben, és a `router/index.ts:109-120` a `profitability-display` / `olimpub-display` route-okat speciális kivétellel kezeli, míg a Display komponensek `onUnmounted`-ban leállíthatják a közös singleton kapcsolatot (`DisplayPage.vue:968-971`, `profitability/pages/DisplayPage.vue:1508-1512`).
3. **Olimpub vs. PTA csoport-felismerési race `event_details` oldalon (`src/utils/eventEnter.ts:81-87`):**
   - Ha az `eventStore.events` még üres (pl. mélylink/reload `event_details`-re), `isOlimpubEventType(...)` és `getOpSettingsForEvent(id)` hamis (`op = false`), ezért `resolveEventLiveJoin` PTA-s csatornákkal (`opChannels: false`, `participant` + `gamer` + `user_*`) hívja a `connectToEventLive`-ot egy Olimpub eseményre — ha nincs `eventUserId`, a `signalrService.ts:539-541` kivételt dob!
4. **Monolitikus `SIGNALR_LIVE_ACTIONS` + hiányzó és aszinkron `applyLiveChange` útvonalak (`src/utils/eventChange.ts:414-461, 761-1033`):**
   - Egyetlen 46 elemű globális lista köti be minden kliensre az összes `Event.*`, `Pta.*` és `Op.*` listenert.
   - Több éles backend esemény **hiányzik** a `SIGNALR_LIVE_ACTIONS` tömbből (`Op.ShowLobby`, `Op.ShowTopics`, `Op.ShowDraw`, `Op.PauseClock`, `Op.SetRoundTip`, `Op.UpdateRound`, `Pta.SetSpecialPrizeWinner`, `Pta.SetPlayerGrouping`, `EventUser.PatchContact`), amelyek csak a `signalrService.ts:426-442` debug-protokoll fallbackjén esnek be.
   - **`Pta.SetSpecialPrizeWinner` és `EventUser.PatchContact` egyáltalán nincs lekezelve `applyLiveChange`-ben** (`eventChange.ts:761-1033`) -> az `unhandled action` (`1032`) sorra futnak!
   - `eventChange.ts:943, 991, 1009, 1025` dinamikus `import(...)`-tal kezeli a `Pta.ShowDisplay`, `Pta.SetDeskResults`, `Pta.PatchDesk` és az összes `Op.*` üzenetet, míg az `Event.SetStatus` szinkron fut -> gyors egymásutáni üzeneteknél felborulhat a végrehajtási sorrend.
5. **Közös Service Bus topic subscription és egyetlen SignalR Hub (`SignalRRouterFunction.cs:27-29`):**
   - Minden modul ugyanazon a `communication` topic `signalr` subscriptionjén és az egyetlen `eventHub` hubon osztozik. Egy nagy Olimpub kvíz válasz/reakció/join hulláma közvetlenül késleltetheti a párhuzamosan zajló PTA rendezvények valós idejű értesítéseit.

---

## 8. Kockázat szerint rangsorolt javítási terv

Minden lépés önállóan, regresszió nélkül telepíthető a **`backend -> docs/api-contracts.md -> frontend`** munkafolyamattal.

### 1. lépés (KRITIKUS — Biztonság / Anti-cheat): Szerveroldali válaszkiértékelés, szerveroldali `ElapsedMs` és megoldás-szűrés
- **Backend (`C:\Dev\VsCode\EventJoy.Api`):**
  1. Új `OlimpubAnswerEvaluator` C# szolgáltatás (a `src/modules/olimpub/freetextMatch.ts` logikájának C# portjával együtt), amelyet `OlimpubGameEndpoints.ChangeGame` (`Op.SubmitAnswer`) hív meg: a kliens `Correct`, `Ratio`, `ElapsedMs` mezőit figyelmen kívül hagyja, szerveroldali `DateTime.UtcNow - eq.AnswerStartedAtUtc` időt mér (`0..TimeSec*1000` clamp + max 1000 ms grace window), és `0.0000..1.0000` `Ratio` + `CorrectFlg` értéket számít `tblQuestionCorrectAnswer` alapján.
  2. `OP.spChangeGame.sql` (`Op.SubmitAnswer`): csak a C#-ból átadott szerver-paramétereket (`@ServerElapsedMs`, `@ServerCorrectFlg`, `@ServerRatio`) írja `OP.tblAnswer`-be, JSON-ból tilos kiolvasni őket. A HTTP 200 válasz adja vissza `{ ReturnValue: 1, Correct, Ratio }` (vagy konfigurálhatóan csak `StopQuestion` utáni verdikt).
  3. `OP.spGetEventData.sql:104-147` és `OlimpubDataEndpoints.cs:298-352, 644-734`: `@IsQM = 0 AND @IsOrg = 0` esetén **tiltsa le** a `pending` kérdéseket és **minden típusnál** a `CorrectJson` / `IsCorrect1..8` / `freetext Answer1` mezőket (függetlenül a `@Scope` paramétertől!); `order`/`match`/`category` opciók determinisztikus szerveroldali keverése.
- **`docs/api-contracts.md`:** `POST /api/op/game/change` (`Op.SubmitAnswer`) kérésből `Correct`, `Ratio`, `ElapsedMs` kivezetése (opcionálisan ignoráltként jelölve átmenetileg), HTTP válasz kiegészítése `Correct` és `Ratio` mezőkkel; `GET /api/op/event/{id}` játékos/display szerződés frissítése (`CorrectJson` soha nem jön le).
- **Frontend (`C:\Users\user\Projects\eventjoy-test`):**
  - `src/modules/olimpub/components/OpPlayerStage.vue` (`judgeLocal()` kivezetése éles módban), `PlayerPage.vue` (`onSubmitted`), `opApi.ts` (`submitOpAnswer` csak `Items`-et és `EventQuestionID`-t küld; verdikt a szerver válaszból vagy `StopQuestion` után).
  - `OpQuizmasterHome.vue:1295-1297`: `showCorrect !== true` esetén üres `corrects`/`correctText` küldése `DisplayCast`-ba.

### 2. lépés (KRITIKUS — Skálázhatóság): Thundering Herd felszámolása (`Op.StartQuestion`, `Op.JoinTeam`, `Op.SubmitAnswer`) és `StateVersion` visszaadása
- **Backend:**
  1. `OP.spChangeGame.sql`: `Op.JoinTeam` és `Op.LeaveTeam` pingbe kerüljön be `Nickname`, `MemberCount`, `Online` (ne kelljen miatta GET-elni); `Op.JoinTeam`/`LeaveTeam`/`Show*`/`CastDisplay` ne menjen `_gamer`-re (kivéve ha Mozaik hold/tipp, amely menjen dedikált `Op.MosaicBuzz`/`Op.MosaicJudge` pinggel).
  2. `SignalREndpoints.cs:517`: A `POST /api/signalr/join` HTTP 200 válasz adjon vissza JSON body-t: `{ ReturnValue: 1, StateVersion: stateVersion, ServerUtcNow: DateTimeOffset.UtcNow }`.
  3. `OP.spChangeGame.sql`: Az `Op.StartQuestion` / `Op.StartClock` / `Op.StopQuestion` payloadok duplázott gyökér+`Payload` struktúrájának egységesítése és `ExpectedStateVersion` opcionális ellenőrzése.
  4. `OlimpubDataEndpoints.cs:129-154` (`GetConnections`): Az N db külső Azure SignalR HEAD kérés ne fusson le minden `Op.ConnectionsChanged`-re (helyette TTL-es `LastSeenUtc` + max 10–15 mp-es szerveroldali cache).
- **`docs/api-contracts.md`:** `/api/signalr/join` válaszséma (`StateVersion`, `ServerUtcNow`), `Op.JoinTeam`/`Op.LeaveTeam` bővített ping séma, `Op.SubmitAnswer` (no-GET) viselkedés dokumentálása.
- **Frontend:**
  - `src/modules/olimpub/pages/PlayerPage.vue:991-1008`: Törölni kell a minden pingre azonnali `refreshLobby()` (`join-preview` + `/op/current` + `loadGame`) hívást! Státusz-frissítés csak `Event.SetStatus`-ra vagy `StateVersion` gap esetén fusson.
  - `src/stores/olimpub.ts:497-530`: Ha `Op.StartQuestion`/`NextQuestion`/`ReopenQuestion` hozta a kérdéslapot és nincs `versionGap`, **ne indítson** 220 ms-os `loadGame`-et; `Op.SubmitAnswer` **ne indítson** 1,5 mp-es `loadGame`-et (`DisplayPage` és `OpQuizmasterStage` használja a ping `AnswerCount`/`RosterCount` mezőit; `OpQuizmasterStage.vue:553-564` 4 mp-es pollingja csak szakadt hub tartalékaként fusson!).
  - `Op.JoinTeam`/`LeaveTeam` lokális delta-frissítése a store-ban GET nélkül.
  - `signalrService.ts` + `useOpLiveResync.ts`: `/signalr/join` válaszából kapott `StateVersion` összehasonlítása a helyi `live.StateVersion`-nel — csak eltérés esetén induljon `GET /api/op/event/{id}` (jitterelt 0–800 ms késleltetéssel a tömeges reconnect szétterítésére).

### 3. lépés (MAGAS — Biztonság és Hub izoláció): `/signalr/join` jogosultság-ellenőrzés, dupla `_organizer`/`_gamemaster` megszüntetése és modul-szeparáció
- **Backend:**
  1. `SignalREndpoints.cs:126-189`: Minden csoportra (`_organizer`, `_gamemaster`, `_contributor`, `_gamer`, `_participant`, `_user_{id}`) kötelező DB jogosultság-ellenőrzés a JWT `userId` alapján!
  2. `SignalREndpoints.cs:490-514`: Az automatikus `_organizer -> _gamemaster` csoport-duplázás megszüntetése (vagy a küldő oldalon egységes `event_{id}_staff` csoport bevezetése), hogy szervezők ne kapjanak minden üzenetet 2×.
  3. `SignalREndpoints.cs:192-476`: `OPFlg = 1` ellenőrzés az Olimpub `OP.tblClientConnection` / `Op.Presence` / `Module = 'op'` SQL ágak elé, hogy PTA események soha ne szennyezzék az Olimpub táblákat és a `PTA.tblEventDisplayToken`-t.
  4. `OP.spChangeGame.sql:1749-1753`: `Op.React` levétele a `_gamer` csoportról (csak `_display`, `_gamemaster`, `_organizer`).
- **`docs/api-contracts.md`:** `POST /api/signalr/join` jogosultsági szabályai és csoportmátrix (OP vs. PTA) rögzítése.
- **Frontend:**
  - `src/utils/eventEnter.ts:81-108` és `signalrService.ts:62-86`: Megbízható modul-felismerés (ne essen vissza PTA-ra, ha `eventStore.events` üres) és a duplikált `includeGamemaster` igazítása a backend csoportszabályaihoz.
  - `src/utils/eventChange.ts:414-461, 761-1033`: Hiányzó események (`Op.ShowLobby/Topics/Draw`, `Pta.SetSpecialPrizeWinner`, `Pta.SetPlayerGrouping`, `EventUser.PatchContact`) felvétele a `SIGNALR_LIVE_ACTIONS`-be és handler bekötése; dinamikus `import()` lecserélése statikus vagy sorrendtartó hívásra.

### 4. lépés (MAGAS — Kivetítő egységesítés): `Op.Show*` és `Op.CastDisplay` konszolidáció + mezőnevek egységesítése
- **Backend:**
  1. `OP.spChangeGame.sql`: Egyetlen kanonikus kivetítő-tároló (`OP.DisplayCast` vagy `tblEventSettings.ScreenJson`, ne kettő párhuzamosan). Az `Op.CastDisplay` vagy teljes/szükséges payloadot küldjön ki a `display` csoportnak (vagy egységes `Op.DisplayUpdated` esemény), ne csonkítsa le a tartalmat.
  2. `Op.ShowLeaderboard` vs. `Op.CastDisplay (Face='results')` dupla `tblDisplayBoard` MERGE megszüntetése (csak egy akció végezze a snapshot mentését!).
  3. `Op.ShowDraw`: a sorsolás győztesét (`WinnerRoundID`, `WinnerTitle`) szerveroldalon determinálja a `spChangeGame` (ne minden TV böngészője külön `Math.random()`-mal).
  4. Mezőnevek kanonizálása: egyetlen casing mindenhol (`RoundID`, `EventQuestionID`, `ExtraGameId`, `ClockLeftMs`, `ClockPaused`, `MosaicTipName`, `MosaicTipTeam`, `MosaicOutTeamIds`).
- **`docs/api-contracts.md`:** Egységesített kivetítő parancs-séma (egyetlen kanonikus mezőnév-készlet, elavult aliasok kivezetési terve).
- **Frontend:**
  - `OpQuizmasterHome.vue`: dupla hívások (`ShowLobby` + `CastDisplay`, `ShowLeaderboard` + `CastDisplay`) összevonása egyetlen REST műveletbe.
  - `DisplayPage.vue`: 1400 ms-os `ShowLeaderboard` hack és `Math.random()` sorsolás eltávolítása; `opDisplayChannel.ts` alias-rengetegének letisztítása.

### 5. lépés (MAGAS — Óra-pontosság): Szerver-kliens óra-offset (`clockOffsetMs`) és `PauseQuestion` szinkron javítása
- **Backend:**
  1. `ServerUtcNow` mező beillesztése a `/api/signalr/join` és `GET /api/op/event/{id}` válaszokba, valamint `RemainingMs` mező az `Op.StartClock` és `Op.PauseQuestion` SignalR üzenetekbe.
- **`docs/api-contracts.md`:** `ServerUtcNow` és `RemainingMs` szerződés dokumentálása.
- **Frontend:**
  1. Központi `serverClock.ts` segédmodul (`clockOffsetMs = serverUtcMs - Date.now()`, RTT/2 korrekcióval) használata `PlayerPage.vue:722`, `DisplayPage.vue:722` és `OpDisplayQuestion.vue:348` visszaszámlálóiban (`nowMs = Date.now() + getClockOffsetMs()`, vagy `performance.now()` + `RemainingMs`).
  2. `src/stores/olimpub.ts:432-437`: `Op.PauseQuestion` (`Hold=false`) esetén a store frissítse a `live.AnswerStartedAtUtc` mezőt a pingből.
  3. `OpQuizmasterHome.vue:1950`: QM ne saját `Date.now()` alapú `ClockEndsAt`-et küldjön a TV-nek, hanem relatív `ClockLeftMs`-t vagy szerver-offsettel korrigált időpontot.

### 6. lépés (MAGAS — Mobil stabilitás és Memory Leak-ek): Capacitor `@capacitor/app` + SignalR/Vue életciklus javítások
- **Backend:** Nincs kötelező módosítás (a 2. lépésben hozzáadott `/signalr/join` `StateVersion` válasz elegendő).
- **`docs/api-contracts.md`:** Mobil háttér/előtér reconnect és `StateVersion`-alapú feltételes resync folyamat rögzítése.
- **Frontend (`src/` és `src-capacitor/`):**
  1. **`@capacitor/app` telepítése** (`package.json` és `src-capacitor/package.json`) és `App.addListener('appStateChange', ({ isActive }) => ...)` bekötése a `signalrService.ts`-be (`resumeFromForeground()` hívás `isActive === true` esetén) és az `eventCatalogRefresh.ts`-be.
  2. **`signalrService.ts` hardening:**
     - `pagehide` (`638`) ne törölje véglegesen a `desiredJoin`-t háttérbe küldéskor (csak valódi route elhagyáskor / `router.afterEach`-ben), különben mobilon nem tud visszacsatlakozni!
     - `connection.on(...)` callbackbe (`489`) `if (this.connection !== connection) return;` őr és `stopConnectionAsync()`-nál `.off(...)` hívások.
     - Dupla `online` listener (`boot/network-status.ts:28` vs `signalrService.ts:637`) összevonása; HMR-biztos guard `installEventLiveResume()`-re.
  3. **Store és komponens cleanupok:**
     - `src/stores/olimpub.ts`: single-slot `pingAt = Date.now()` kiváltása növekvő sorszámos esemény-sorral / callback-busz feliratkozással (ne vesszenek el egyidejű pingek!), valamint `pingReloadTimers` törlése `stopPlayerSync()`-ben.
     - Hiányzó `onUnmounted` cleanupok pótlása: `PlayerPage.vue` (`mosaicReleaseTimer`), `OpQuizmasterStage.vue` (`dropLocalAudio()` + `pointer*` / `spawnReact` guard), `OpQuizmasterHome.vue` (`sentTimer`).
     - PTA nézetek (`profitability/pages/DisplayPage.vue`, `GamePage.vue`) bekötése `onEventLiveJoined`-ra reconnect utáni resynchez.
