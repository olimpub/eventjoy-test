# EventJoy API contracts

Single source of truth a jelenlegi kliens és a dokumentált Azure Functions szerződés alapján.

Ez a workspace a Vue/Quasar/Capacitor kliens (`src/`, `src-capacitor/`) és a SQL szkriptek (`scripts/`). C# Azure Functions forrás nincs a repóban. A route-ok azok, amelyeket a kliens hív (`src/boot/axios.ts` base URL már tartalmazza az `/api` prefixet; a publikus host teszt `https://apitest.eventjoy.hu/api`, éles `https://api.eventjoy.hu/api`, helyi Functions `http://127.0.0.1:7071`).

TeamCraft és SpeedMeeting csak brand a kliensben, külön REST moduljuk nincs. Stripe / Payments végpont a kliensben nincs. Számla csak az `EventUsers[].InvoiceID` mező.

Közös boríték, amit a kliens olvas (`src/utils/apiPayload.ts`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "OK",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "OK" }],
  "Result2": {}
}
```

`ReturnValue < 0` hiba, a toast a `ReturnDescription`. A datasetek lehetnek a gyökéren vagy `Result2` / `Data` alatt; a kliens összefésüli őket. Auth header: `Authorization: Bearer <jwt>`, kivéve a `skipAuth` hívásokat. PTA/OP kijelző: `X-Pta-Display-Token`.

---

## 1. REST API Endpoints

85 route. Az `/event/change`, az `/op/game/change` és az `/ap/session/change` egy-egy route, az akciók a body `Action` mezőjében vannak.

### Auth

#### `POST /api/auth/check-identity`

Request:

```json
{ "IdentityValue": "user@example.com" }
```

Response (a login csak ezt olvassa):

```json
{ "Result2": { "StatusID": 1 } }
```

`StatusID === 4` felfüggesztett fiók.

#### `POST /api/auth/request-otp`

Request: e-mail vagy telefon, szóköz nélkül.

```json
{ "EmailAddress": "user@example.com" }
```

```json
{ "PhoneNumber": "+36301234567" }
```

Sikerre a kliens nem olvas body-t. Hiba: `Result1.ReturnDescription`.

#### `POST /api/auth/password-login`

Request:

```json
{
  "IdentityValue": "user@example.com",
  "Password": "secret",
  "DeviceId": "uuid",
  "DeviceName": "EventJoy WebApp"
}
```

Response:

```json
{ "Result2": { "Token": "<jwt>" } }
```

#### `POST /api/auth/register`

Ugyanaz a body és a `Result2.Token` válasz, mint a password-login, jelszóval, OTP nélkül a kliens szemszögéből.

#### `POST /api/auth/verify-otp`

Request:

```json
{
  "IdentityValue": "user@example.com",
  "ValidationCode": "123456",
  "DeviceId": "uuid",
  "DeviceName": "EventJoy WebApp"
}
```

Response: `{ "Result2": { "Token": "<jwt>" } }`.

#### `POST /api/auth/social-login`

Request:

```json
{
  "Provider": "Google",
  "ProviderId": "provider-subject",
  "EmailAddress": "user@example.com",
  "FirstName": "Anna",
  "LastName": "Kiss",
  "DeviceId": "uuid",
  "DeviceName": "EventJoy WebApp"
}
```

Response: `{ "Result2": { "Token": "<jwt>" } }`.

#### `POST /api/auth/link-social`

Belépett session. Nem cserél tokent.

```json
{
  "Provider": "Google",
  "ProviderId": "provider-subject",
  "EmailAddress": "user@example.com",
  "FirstName": "Anna",
  "LastName": "Kiss"
}
```

Response: ugyanaz a számla-dataset, mint `GET /api/user/data` (`User`, `SocialLogins`, …).

#### `POST /api/auth/unlink-social`

```json
{ "Provider": "Google" }
```

Response: számla-dataset, mint a link-social.

#### `POST /api/auth/device-join`

`skipAuth`. Olimpub helyszíni belépés.

```json
{
  "DeviceId": "uuid",
  "DeviceName": "EventJoy WebApp",
  "Nickname": "Anna",
  "EventUID": "event-uid"
}
```

`Nickname` és `EventUID` csak akkor megy, ha van érték.

Response:

```json
{
  "Token": "<jwt>",
  "EventID": 40,
  "EventUserID": 120,
  "Nickname": "Anna"
}
```

#### `POST /api/auth/player-pass`

Szervező vagy játékmester. Egy játékos belépője.

```json
{ "EventID": 40, "EventUserID": 120, "Rotate": false }
```

Response:

```json
{ "PassToken": "token", "ExpiresAtUtc": "2026-12-11T18:00:00Z" }
```

#### `POST /api/auth/player-device-join`

`skipAuth`.

```json
{
  "PassToken": "token",
  "DeviceId": "uuid",
  "DeviceName": "EventJoy WebApp"
}
```

Response:

```json
{
  "Token": "<jwt>",
  "EventID": 40,
  "EventUserID": 120,
  "CheckedIn": true
}
```

### User

#### `GET /api/user/data`

Request: nincs body. A kliens ezeket a result seteket olvassa:

`User`, `Notifications`, `ChatThreads`, `EventTypePreferences`, `LabelPreferences`, `Settings`, `LoginIdentifiers`, `BillingAddress`, `MasterDataVersion`, `UserOrganizations`, `MaterialTypes`, `OwnedEventTypeIDs`, `SocialLogins`.

`User` mezők, amelyeket a kliens név szerint olvas: `FirstName`, `LastName`, `EmailAddress` / `Email`, `IsSysadmin` / `SysAdminFlg`.

#### `POST /api/user/save`

```json
{
  "FirstName": "Anna",
  "LastName": "Kiss",
  "EmailAddress": "user@example.com",
  "Email": "user@example.com",
  "User": { "FirstName": "Anna", "LastName": "Kiss", "EmailAddress": "user@example.com" },
  "UserOrganizations": [],
  "BillingAddress": [],
  "LoginIdentifiers": []
}
```

Join névmentés csak `{ "FirstName", "LastName" }`. Response: számla-dataset, mint a GET.

### Master

#### `GET /api/master/data`

Dataset kulcsok, amelyeket a store beolvas: `EventTypes`, `EventTypeGroups`, `NotificationTypes`, `RoleTypes`, `Roles`, `LoginIdentifierTypes`, `UserStatuses`, `ChatThreadTypes`, `EventStatuses`, `EventUserStatuses`, `EventUserFlowTemplates`, `EventUserFlowTemplateSteps`, `EventUserStatusFlows`, `TicketTypes`, `MaterialTypes`, `OrganizationUserTypes`, `PtaGameTypes`, `PtaGameTypeRounds`, `PtaPairModes`, `PtaEventRoundStatuses`, `PtaExtraPrizes`, `PtaChampionships`.

### Event

#### `GET /api/event/data`

A store datasetjei: `Events`, `EventUsers`, `Tickets`, `EventPrograms`, `EventRoles` / `Roles`, `RoleTickets`, `OpSettings`, `OpSettingKabalas`, `OpTeams`, `OpKabalas`, `OpKabalaAssets`, `EventSettings`, `EventDesks`, `EventRounds`, `EventRoundDesks`, `EventPlayers`, `GameSchedules`, `EventPrizes`, `EventSpecialPrizes`.

Esemény sor, amit a normalizáló név szerint olvas (a többi oszlop megmarad):

```json
{
  "id": 40,
  "EventTypeID": 43,
  "EventStatusID": 2,
  "PrevEventStatusID": 1,
  "PendingApprovalID": null,
  "EventImageUrl": null,
  "EventUID": "uid",
  "ContactOrganizerID": null,
  "ContactName": "",
  "ContactEmail": "",
  "ContactPhone": ""
}
```

`EventUsers[]` sor:

```json
{
  "id": 120,
  "EventID": 40,
  "EventRoleID": 1,
  "EventTicketID": 8,
  "InvoiceID": null,
  "EventUserStatusID": 3,
  "UserID": 9,
  "EventUserUID": "guid",
  "PrevEventUserStatusID": 2,
  "Rating": null,
  "RatingComment": null,
  "Nickname": null
}
```

#### `GET /api/event/userdata/{eventUserId}`

Ugyanazok a datasetek, plusz `Users` és `EventUsers` / résztvevő névmezők: `FirstName`, `LastName`, `EmailAddress`, `PhoneNumber`, `Nickname`. PTA játékos sor extra: `EventPlayerID`, `ScoreCountFlg`, `TeamName`, `CompanyName`, `OrganizationName`, `RegionName`, `FinalPoint`, `FinalTruckPoint`, `FinalPosition`.

#### `POST /api/event/save`

`spSaveEvent(@Json)`. Body (`src/utils/eventSave.ts`):

```json
{
  "EventID": null,
  "Event": {
    "Title": "Est",
    "Description": "",
    "EventTypeID": 43,
    "EventStatusID": 1,
    "EventUID": "uid",
    "StartAtUtc": "2026-12-11T17:00:00.000Z",
    "EndAtUtc": "2026-12-11T20:00:00.000Z",
    "OnlineFlg": false,
    "OnlineURL": null,
    "EventLocationID": 3,
    "Capacity": 40,
    "PublicFlg": false,
    "ActiveFlg": true,
    "EventImageUrl": null,
    "ContactOrganizerID": null,
    "ContactName": "Anna Kiss",
    "ContactEmail": "user@example.com",
    "ContactPhone": "+36301234567"
  },
  "Location": { "id": 3 },
  "Labels": [{ "id": 1, "Name": "klub" }],
  "Roles": [{ "TempId": "r1", "RoleID": 1, "ActiveFlg": true }],
  "Tickets": [{
    "TempId": "t1",
    "Code": "PLAYER",
    "TicketName": "Játékos",
    "Description": "",
    "Price": 0,
    "CurrencyCode": "HUF",
    "Capacity": null,
    "RegistrationStartAtUtc": "2026-12-01T00:00:00.000Z",
    "RegistrationEndAtUtc": "2026-12-11T18:00:00.000Z",
    "TemplateID": null,
    "ActiveFlg": true
  }],
  "RoleTickets": [{ "RoleTempId": "r1", "TicketTempId": "t1" }],
  "PtaSettings": null,
  "PtaPrizes": [],
  "PtaSpecialPrizes": [],
  "OpSettings": null
}
```

Új helyszín `Location` objektum `id` nélkül: `LocationName`, `PostalCode`, `City`, `AddressLine1`, `CountryCode`. Online eseménynél `Location` null.

`PtaSettings`, ha a típus PTA: `GameTypeID`, `PairModeID`, `ChampionshipID`, `ChampionshipFlg`, `Category`, `Point1`–`Point4`, `MaxParticipants`, `OrganizationGrpFlg`, `TeamGrpFlg`, `RegionGrpFlg`, `CompanyGrpFlg`, `PhotoUploadMandatoryFlg`, `ExtraPrizeFlg`, `ShowUserPositionFlg`.

`OpSettings`, ha Olimpub: `DeskCountHint`, `MaxTeamSize`, `PlannedDurationMin`, `ShadowAwardFlg`, `TopicIds`, `ExtraGameIds`, `KabalaIds`.

Response:

```json
{ "ReturnValue": 1, "ReturnDescription": "OK", "EventID": 31 }
```

A kliens az `EventID` / `id` mezőt olvassa. `ReturnValue > 1` esetén az érték maga az új `EventID`.

#### `POST /api/event/content/save`

```json
{
  "EventID": 40,
  "Programs": [
    { "id": null, "ProgramDateTime": "2026-12-11T18:00:00.000Z", "ProgramName": "Nyitás" }
  ]
}
```

Siker: `ReturnValue >= 0`. A kliens utána `GET /api/event/data`.

#### `POST /api/event/change`

Egy élő művelet. Nem a varázsló snapshot.

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "OK",
  "EventID": 40,
  "Action": "Event.SetStatus",
  "EventUserID": 120
}
```

`EventUserID` csak ott jön, ahol a művelet sort érint. A kliens utána GET-el, a proc nem ad teljes userdata snapshotot.

| Action | Payload |
|---|---|
| `Event.SetStatus` | `{ "ToStatusID": 3, "PrevStatusID": 2 }` |
| `EventUser.SetStatus` | `{ "ToStatusID": 5, "PrevStatusID": 4, "EventUserID": 120 }` vagy `EventUserUID`, vagy `EventUserIDs: number[]` |
| `EventUser.SetRating` | `{ "EventUserID": 120, "Rating": 5, "RatingComment": "jó" }` — `Rating: null` törlés, akkor a comment is null |
| `EventUser.PatchContact` | `{ "EventUserID": 120, "LastName": "Kiss", "FirstName": "Anna", "Email": "a@b.hu", "Phone": "+3630" }` |
| `Pta.Reset` | `{ "ToStatusID": 2 }` |
| `Pta.ReplaceDraw` | `Desks`, `Rounds`, `RoundDesks`, `Players`, `Schedules` — lásd alább |
| `Pta.ClaimDesk` | `{ "EventRoundDeskID": 9, "GameMasterUserID": 4 }` — `null` = leadás |
| `Pta.SetDeskResults` | `{ "EventRoundDeskID": 9, "Seats": [{ "PlayerID": 1, "Amount": 10, "OnTrack": 1, "Position": 1, "ResultPoint": 4 }] }` |
| `Pta.PatchDesk` | `{ "EventRoundDeskID": 9, "SName": "Lezárva", "PhotoUrl": "https://..." }` — csak a kitöltött mező megy |
| `Pta.SetRoundStatus` | `{ "EventRoundID": 7, "ToStatusID": 3 }` |
| `Pta.CloseRound` | `{ "EventRoundID": 7, "ToStatusID": 4 }` |
| `Pta.PublishRound` | `{ "EventRoundID": 7, "ToStatusID": 5 }` |
| `Pta.SetScoreCount` | `{ "EventPlayerID": 11, "ScoreCountFlg": true }` |
| `Pta.SetPlayerGrouping` | `{ "EventUserID": 120, "OrganizationName": "", "TeamName": "", "CompanyName": "", "RegionName": "" }` — csak a küldött kulcsok |
| `Pta.SetSpecialPrizeWinner` | `{ "PrizeKind": "surprise", "WinnerEventPlayerID": 11 }` — `PrizeKind`: `surprise` vagy `weighted` |
| `Pta.SeatFinal` | `{ "EventRoundID": 7, "EventRoundDeskID": 9, "Seats": [{ "PlayerID": 11, "ColorHex": "#fff", "ColorIndex": 0, "SeatNo": 1 }] }` |
| `Pta.ShowDisplay` | `{ "State": "leaderboard", "View": "leaderboard", "Scope": "total", "RoundId": 7, "GroupKey": null, "Place": null, "Paused": false }` |

`Pta.ShowDisplay` `State` / `View`: `idle`, `leaderboard`, `seating`, `ceremony`, `roundstand`, `prize`. `Scope`: `total` vagy csoportkulcs. Díjnál `RoundId` a nyertes player id, `GroupKey` a `PrizeKind`.

`Pta.ReplaceDraw` payload váz:

```json
{
  "Desks": [{ "TempId": "d1", "DeskNumber": 1, "DeskNo": 1, "DName": "1. asztal", "GameMasterUserID": null, "ActiveFlg": true }],
  "Rounds": [{ "TempId": "r1", "RoundID": 1, "EventRoundStatusID": 1, "NoOfDesks": 4, "OrderIndex": 1, "RName": "1. forduló", "ActiveFlg": true }],
  "RoundDesks": [{ "TempId": "rd1", "DeskTempId": "d1", "RoundTempId": "r1", "GameMasterUserID": null, "SName": "Kisorsolva", "ActiveFlg": true }],
  "Players": [{ "TempId": "p1", "EventUserID": 120, "UserID": 9, "ReserveFlg": false, "ScoreCountFlg": true, "Name": "Anna", "TeamName": null, "CompanyName": null, "OrganizationName": null, "RegionName": null, "ActiveFlg": true }],
  "Schedules": [{ "TempId": "s1", "RoundDeskTempId": "rd1", "PlayerTempId": "p1", "ColorIndex": 0, "ColorHex": "#e53935", "SeatNo": 1, "ActiveFlg": true }]
}
```

#### `POST /api/event/invite/import`

```json
{
  "EventID": 40,
  "Invitations": [{
    "Vezetéknév": "Kiss",
    "Keresztnév": "Anna",
    "Email-cím": "a@b.hu",
    "Telefonszám": "+36301234567",
    "Szerepkör": "Játékos",
    "Jegy": "Játékos",
    "OrganizationName": "",
    "TeamName": "",
    "RegionName": "",
    "CompanyName": ""
  }]
}
```

A csoportmezők csak akkor mennek, ha a sor játékos és a csoportosítás be van kapcsolva. Response: `ReturnDescription` szöveg.

#### `POST /api/event/invite/walkin`

```json
{
  "EventID": 40,
  "LastName": "Kiss",
  "FirstName": "Anna",
  "Email": "a@b.hu",
  "Phone": "+36301234567",
  "OrganizationName": "",
  "TeamName": "",
  "RegionName": "",
  "CompanyName": ""
}
```

Response: `ReturnDescription`.

#### `GET /api/event/join/{eventUid}`

`skipAuth`. Response:

```json
{
  "EventUID": "uid",
  "EventID": 40,
  "Title": "Est",
  "CheckInOpen": true,
  "EventStatusName": "Játék"
}
```

`Title` helyett a kliens elfogadja az `EventName` vagy `Name` mezőt is.

#### `POST /api/event/join`

```json
{ "EventUID": "uid" }
```

Response, amit a kliens olvas: `EventID`, `EventUserID`, `ReturnDescription`.

#### `GET /api/invite/{uid}`

A parser az `Invite` / gyökér sorából olvassa: `LastName`, `EventID`, `EventTitle` / `Title`, `RoleName`. A nyers payload megmarad.

### Event materials

#### `GET /api/event/{eventId}/materials`

`Materials[]` (vagy `Data`):

```json
{
  "EventMaterialID": 1,
  "MaterialID": 2,
  "PublicName": "Szabály",
  "FileName": "szabaly.pdf",
  "ContentType": "application/pdf",
  "SizeInBytes": 1200,
  "MaterialTypeID": 1,
  "MaterialTypeName": "Dokumentum",
  "MaterialTypeCode": "doc",
  "IsActive": true,
  "BlobUrl": "https://...",
  "DownloadUrl": "https://...",
  "CreatedAt": "2026-12-11T10:00:00Z",
  "Roles": [{ "EventMaterialID": 1, "EventRoleID": 3, "RoleName": "Játékos" }]
}
```

#### `GET /api/event/{eventId}/materials/upload-url`

Query: `fileName`, `contentType`, `sizeInBytes`.

```json
{ "SasUrl": "https://....blob.core.windows.net/...?sig=", "BlobUrl": "https://....blob.core.windows.net/..." }
```

A fájl PUT a `SasUrl`-re megy, Functions body nélkül, header `x-ms-blob-type: BlockBlob`.

#### `POST /api/event/{eventId}/materials`

```json
{
  "FileName": "szabaly.pdf",
  "BlobUrl": "https://...",
  "ContentType": "application/pdf",
  "SizeInBytes": 1200,
  "PublicName": "Szabály",
  "MaterialTypeID": 1,
  "EventRoleIDs": [3]
}
```

#### `GET /api/event/{eventId}/materials/{eventMaterialId}/file`

Bináris stream, ha nincs `BlobUrl`.

#### `POST /api/event/{eventId}/materials/file`

Nyers fájl body, `Content-Type` a fájl típusa. Query: `fileName`. Response: `{ "BlobUrl": "https://..." }`. Eseménykép.

### SignalR join (HTTP, nem hub invoke)

#### `POST /api/signalr/join`

A hub URL a Functions API gyökér (negotiate ugyanott, JWT vagy AP vendég token az access token factoryból, `withCredentials: false`). Hitelesítés: `Authorization: Bearer <jwt>`, VAGY kijelző token (`X-Pta-Display-Token`, ill. JWT hiányában `Authorization: Bearer <display-token>`), VAGY Afterparty vendég token (`X-Ap-Guest-Token`, ill. JWT/display token hiányában `Authorization: Bearer <guest-token>` vagy `?guestToken=<guest-token>`).

Request:

```json
{
  "connectionId": "connection-id",
  "groupNames": ["event_40_organizer", "event_40_gamer", "event_40_user_120"]
}
```

**Viselkedés és jogosultság-ellenőrzés:**

- A szerver **all-or-nothing** módon, DB-alapon ellenőriz minden kért csoportnevet a `groupNames` listából (a duplikált csoportnevek deduplikálva). Ha bármelyik kért csoport érvénytelen vagy jogosulatlan, a teljes kérés elutasításra kerül, egyetlen csoport-hozzárendelés és presence/connection frissítés sem történik.
- **Nincs automatikus másodlagos csoport-hozzáadás:** a connection kizárólag a `groupNames`-ben kért ÉS jogosult csoportokba kerül be (`_organizer`, `_contributor` és `_qm` NEM adja hozzá automatikusan az `event_{id}_gamemaster` csoportot).
- **OP (`OPFlg = 1`) vs. nem-OP (`OPFlg = 0`, PTA / Afterparty / egyéb) join mellékhatások:**
  - **OlimPub (`EJ.tblEventType.OPFlg = 1`):** sikeres jogosultság-ellenőrzés után az `event_{id}_gamer` és `event_{id}_display` csatlakozások rögzítik a kapcsolatot az `OP.tblClientConnection` (játékosnál az `OP.tblTeamMember.LastSeenUtc`) táblában, valamint kiküldik az `Op.Presence` (offline → online átmenetkor) és `Op.ConnectionsChanged` SignalR pingeket; JWT-s kivetítő-beszúrásnál a `PTA.tblEventDisplayToken.Module` értéke `'op'`.
  - **Nem-OlimPub (`OPFlg = 0`, pl. PTA / Afterparty):** csak a jogosultság-ellenőrzés, a SignalR csoport-hozzárendelés és a `Groups` / `StateVersion` (`0`) / `ServerUtcNow` válasz fut; **nem** ír `OP.tblClientConnection` sorokat, **nem** küld `Op.Presence` és `Op.ConnectionsChanged` pinget, és JWT-s `event_{id}_display` beszúrásnál a `PTA.tblEventDisplayToken.Module` mező nem `'op'` (hanem `'pta'`).
- Olimpub csoportok: `event_{id}_organizer` | `gamemaster` | `gamer` | `display`. PTA TV: csak `event_{id}_display`. Afterparty csoportok: DJ/szervező `event_{id}_gamemaster` (NEM `_organizer`, dupla kézbesítés elkerülésére), közönség `event_{id}_participant`, kivetítő `event_{id}_display`.

**Csoportnevek és DB jogosultsági szabályok (`EJ.tblEventUser` / `EJ.tblEventRole` / `EJ.tblRole`, `ActiveFlg = 1`):**

| Csoportnév minta | Jogosultsági szabály |
|---|---|
| `event_{id}_display` | Érvényes, nem lejárt display token (`PTA.tblEventDisplayToken`, `EventID = id`), VAGY érvényes JWT szervező / játékmester (`RoleTypeID IN (1, 2)` vagy `RoleID = 7`) szerepkörrel az eseményen. Csak display tokennel (`JWT` nélkül) csatlakozó kliens kizárólag a saját `event_{id}_display` csoportjába léphet; minden más csoport `403`. |
| `event_{id}_organizer` | Érvényes JWT + az esemény szervezője (`RoleTypeID = 1`, vagy `organizer`/`host`/`owner` kód / `Organizer`/`Szervező`/`Házigazda`/`Tulajdonos` név). |
| `event_{id}_gamemaster` | Érvényes JWT + játékmester / kvízmester / DJ (`RoleID = 7` vagy `RoleTypeID = 2` vagy gamemaster/quizmaster/qm/staff/dj szerep) vagy szervező (`RoleTypeID = 1`) az eseményen. |
| `event_{id}_contributor` | Érvényes JWT + közreműködő (`RoleTypeID = 2`, vagy contributor/staff/game_master szerep) az eseményen. |
| `event_{id}_gamer` | Érvényes JWT + aktív `EJ.tblEventUser` rekord a userhez az adott `EventID`-n. |
| `event_{id}_participant` | Érvényes JWT + aktív `EJ.tblEventUser` rekord a userhez az adott `EventID`-n, VAGY érvényes, nem lejárt Afterparty vendég token (`AP.Guests`, `EventId = id`, `ActiveFlg = 1`). Csak vendég tokennel (`JWT` nélkül) csatlakozó kliens kizárólag a saját `event_{id}_participant` csoportjába léphet; minden más csoport `403`. |
| `event_{id}_user_{eventUserId}` | Érvényes JWT + a megadott `eventUserId` az adott `EventID`-n a JWT `userId`-hoz tartozó saját, aktív `EJ.tblEventUser` sor (idegen `EventUserID` tiltva). |
| Bármely más / ismeretlen csoportnév | Mindig elutasítva (`403 Forbidden`). |

**Response sémák:**

- **HTTP `200 OK`** (minden kért csoport jogosult és hozzáadva):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "OK",
  "Groups": ["event_40_organizer"],
  "StateVersion": 12,
  "ServerUtcNow": "2026-12-11T09:15:30.123Z"
}
```

`StateVersion`: a csatlakozott esemény aktuális `OP.tblEventSettings.StateVersion` értéke; nem OlimPub eseménynél vagy hiányzó OP state esetén `0`. `ServerUtcNow`: szerveroldali ISO-8601 UTC időbélyeg (`yyyy-MM-ddTHH:mm:ss.fffZ`).

- **HTTP `400 Bad Request`** (hiányzó `connectionId`, üres `groupNames`, hibás JSON):

```json
{
  "ReturnValue": -1,
  "ReturnDescription": "Érvénytelen kérés: connectionId és legalább egy csoportnév kötelező."
}
```

- **HTTP `401 Unauthorized`** (nincs érvényes JWT és nincs érvényes display token):

```json
{
  "ReturnValue": -1,
  "ReturnDescription": "Érvénytelen vagy lejárt hitelesítési token."
}
```

- **HTTP `403 Forbidden`** (bármely kért csoport jogosulatlan vagy ismeretlen, ill. display token tiltott csoportra próbál csatlakozni — nincs csendes siker):

```json
{
  "ReturnValue": -1,
  "ReturnDescription": "Nincs jogosultságod a következő SignalR csoporthoz való csatlakozáshoz: event_40_organizer"
}
```

Elutasítás, amit a kliens invalidnak vesz: `ok` / `Success` false, vagy `Message` / `Error` / `ReturnDescription` tartalmazza az `invalid` szót. 401 és 403 nem próbálkozik újra 120 másodpercig.

### ProfitAbility (PTA)

#### `GET /api/pta/rounds/{roundId}/available-statuses`

```json
{
  "CurrentStatusID": 2,
  "CurrentStatusName": "Kisorsolva",
  "CanUndoCurrent": true,
  "AvailableNextStatuses": [{ "StatusID": 3, "StatusName": "Folyamatban" }]
}
```

A next lista kulcsa lehet `AvailableNextStatuses`, `NextStatuses` vagy `Statuses`. Egy elem: `StatusID` / `Id`, `StatusName` / `SName` / `Name`.

#### `POST /api/pta/rounds/{roundId}/status`

```json
{ "newStatusId": 3, "NewStatusId": 3, "ToStatusID": 3 }
```

Siker: `ReturnValue` boríték, extra mezőt a kliens nem olvas.

#### `POST /api/pta/rounds/{roundId}/status/rollback`

Body: `{}`. Siker: boríték.

#### `POST /api/pta/display-token`

```json
{ "EventID": 40, "Module": "pta" }
```

`Module` lehet `op` is a sessionnél.

```json
{
  "EventID": 40,
  "Pin": "1234",
  "Token": "<display-jwt>",
  "ExpiresAtUtc": "2026-12-11T22:00:00Z",
  "Url": "/profitability/event/40/display"
}
```

#### `POST /api/pta/display-session`

```json
{ "EventID": 40, "Module": "pta", "Pin": "1234" }
```

```json
{
  "EventID": 40,
  "Token": "<display-jwt>",
  "DisplayID": 2,
  "ExpiresAtUtc": "2026-12-11T22:00:00Z"
}
```

#### `GET /api/pta/display/{eventId}`

Header: `X-Pta-Display-Token`, ha a TV tokennel nézi. A válasz a PTA datasheet datasetjei plusz `PtaDisplayState`:

```json
{
  "State": "leaderboard",
  "Scope": "total",
  "RoundId": 7,
  "GroupKey": null,
  "Place": null,
  "Paused": false,
  "PrizeKind": null,
  "WinnerId": null
}
```

### OlimPub

#### `GET /api/op/master`

`OpKabalas` (csak `ActiveFlg = 1`) és `OpTopics` katalógus (SQL: `[OP].[spGetMasterData]`).

- **Auth:** `Authorization: Bearer <jwt>` (normál vagy OlimPub device-join JWT).
- **Státuszkódok:** `200 OK`, `401 Unauthorized`, `500 Internal Server Error`.
- **Kabala `ManifestKey`:** `OP.tblKabala.ManifestKey VARCHAR(64) NULL` (migráció: `SQL/Scripts/op-kabala-manifestkey.sql`), a CDN `manifest.json` `mascots[].id` kulcsára mutat (pl. `"01_Zodrobi"`, `"07_Panda"`). A 25 kabala `Name -> ManifestKey` leképezés **nincs automatikusan seedelve** a migrációban — a mezőt sysadmin tölti ki; kitöltés előtt `null`.

Response (`200 OK`):

```json
{
  "OpKabalas": [
    {
      "id": 1,
      "Name": "Ződrobi",
      "ActiveFlg": true,
      "ManifestKey": "01_Zodrobi",
      "Assets": [
        {
          "id": 10,
          "Slot": "profile",
          "Kind": "image",
          "BlobUrl": "https://eventjoyteststorage.blob.core.windows.net/op-media/kabala/profile/abc12345.webp",
          "Mime": "image/webp",
          "SizeInBytes": 12345
        }
      ]
    }
  ],
  "OpTopics": [
    {
      "id": 1,
      "Name": "Zene",
      "ActiveFlg": true
    }
  ]
}
```

Kabala sor mezői: `id` (`number`), `Name` (`string`), `ActiveFlg` (`boolean`), `ManifestKey` (`string | null`), `Assets[]` (`Slot`: `profile` | `full`, `Kind`: `image` | `animation`, `BlobUrl`, `Mime`, `SizeInBytes`).

#### `GET /api/op/mascots/config`

OlimPub kabala animáció CDN konfiguráció (`FE_BE_INTEGRACIOS_SPECIFIKACIO.md` §4.1–4.3, §7.5). A kliens ebből szerzi be a `manifest.json` és a klip-URL-ek alapcímét újrabuildelés nélkül.

- **Auth:** `Authorization: Bearer <jwt>` (ugyanaz a JWT minta, mint a többi játékos `/op/` végponton; normál és device-join JWT is érvényes).
- **App setting kulcsok (`EventJoy.Api` / Azure Functions):**
  - `MascotCdnBaseUrl` *(kötelező a `200 OK` válaszhoz)* — a `kabalak` konténer nyilvános alap URL-je (a backend levágja az esetleges záró `/`-t; pl. teszt: `https://eventjoyteststorage.blob.core.windows.net/kabalak`, apptest: `https://eventjoyappteststorage.blob.core.windows.net/kabalak`).
  - `MascotDefaultId` *(opcionális, alapértelmezett: `"01_Zodrobi"`)* — alapértelmezett `ManifestKey` kulcs.
- **Státuszkódok:**
  - `200 OK`:
    ```json
    {
      "baseUrl": "https://eventjoyappteststorage.blob.core.windows.net/kabalak",
      "manifestUrl": "https://eventjoyappteststorage.blob.core.windows.net/kabalak/manifest.json",
      "defaultManifestKey": "01_Zodrobi"
    }
    ```
  - `401 Unauthorized`:
    ```json
    {
      "ReturnValue": -1,
      "ReturnDescription": "Érvénytelen vagy lejárt bejelentkezési token!"
    }
    ```
  - `503 Service Unavailable` *(ha a `MascotCdnBaseUrl` app setting nincs beállítva vagy üres; a kliens visszaesik a statikus OP kabala képekre)*:
    ```json
    {
      "ReturnValue": -1,
      "ReturnDescription": "A kabala CDN nincs konfigurálva (MascotCdnBaseUrl hiányzik)."
    }
    ```

#### `GET /api/op/event/{eventId}`

Query: opcionális `scope=live`. Auth: JWT (`Authorization: Bearer <jwt>`) vagy kivetítő token (`X-Pta-Display-Token`).

Visszaadott gyökér mezők és datasetek (`scope=live` esetén is megmarad a gyökér `ServerUtcNow`): `ServerUtcNow` (szerveroldali ISO-8601 UTC időbélyeg `yyyy-MM-ddTHH:mm:ss.fffZ`, `DateTime.UtcNow`), `OpSettings`, `OpTeams`, `OpTeamMembers`, `OpRounds`, `OpEventQuestions` (játékos/kivetítő esetén `scope=live`-nál elhagyva), `OpLive`, `DisplayCast`, `OpPenalties`.

Gyökér response váz:

```json
{
  "ServerUtcNow": "2026-12-11T18:00:00.123Z",
  "OpSettings": { "EventID": 40, "StateVersion": 12 },
  "OpTeams": [],
  "OpTeamMembers": [],
  "OpRounds": [],
  "OpEventQuestions": [],
  "OpLive": { "Screen": "question", "AnswerStartedAtUtc": "2026-12-11T17:59:55.000Z" },
  "DisplayCast": { "Face": "question", "Payload": {} },
  "OpPenalties": []
}
```

- **Kvízmester / szervező (`@IsQM = 1` vagy `@IsOrg = 1`):** minden kérdést (`pending`, `active`, `stopped`) és teljes megoldásmezőt (`CorrectJson`, `Correct`, `IsCorrect1..8`, `freetext`/`no_options` `Answer1`, kanonikus `SortIndex` sorrendű `Options`/`OptionsJson`) megkap. Kérdés mentéskor a POST ugyanazt a lapos sort küldi vissza, plusz `EventID`.
- **Nem-QM és nem-szervező (játékos / kivetítő, `@IsQM = 0` ÉS `@IsOrg = 0`):**
  - A `scope` paraméter elhagyása nem kerüli meg a szűrést.
  - `OpEventQuestions` és `OpLive` **nem tartalmaz `pending` (még nem aktuális) kérdéseket**.
  - Egyetlen kérdéstípusnál sem tartalmaz `CorrectJson`, `Correct`, `IsCorrect1..8`, `IsCorrect`, `Synonyms` mezőket; `freetext` és `no_options` kérdéseknél `Options`/`OptionsJson` `null`, `Answer1..8` elhagyva, `Answers`/`Matches`/`Categories` üres tömb (`[]`).
  - `order`, `match`, `category` kérdéseknél a kiküldött `Options`/`OptionsJson`, `Answers`/`Answer1..8`, `Matches`/`Match1..8`, `Categories` sorrendje determinisztikus szerverkeverés (`eventId + questionId` seed, újraindexelt `SortIndex: 1..N`, megőrzött DB `OptionID` `id`-val), nem a megoldás `SortIndex` sorrendje. `category` esetén a `right` opciók kategórianév szerint deduplikálva mennek ki (egy érvényes DB `id`-val kategóriánként).
  - `DisplayCast.Payload` és `OpLive.ScreenPayload` aktív kérdés közben vagy `ShowCorrect !== true` esetén nem tartalmaz `Corrects`/`CorrectText`/`Correct`/`CorrectJson`/`IsCorrect*`/`Synonyms` mezőket, és a fenti szerverkeverést alkalmazza.

Példa `OpEventQuestions[]` sor játékosnak (`order`/`match`/`category` determinisztikusan keverve, megoldásmezők nélkül):

```json
{
  "id": 101,
  "EventQuestionID": 101,
  "EventID": 40,
  "RoundID": 5,
  "QuestionID": 88,
  "SortIndex": 1,
  "StatusCode": "active",
  "TimeSec": 20,
  "ClockPaused": false,
  "Prompt": "Párosítsd az országokat a fővárosukkal!",
  "TypeCode": "match",
  "Options": [
    { "id": 302, "ListType": "left", "Value": "Franciaország", "SortIndex": 1 },
    { "id": 301, "ListType": "left", "Value": "Magyarország", "SortIndex": 2 },
    { "id": 401, "ListType": "right", "Value": "Budapest", "SortIndex": 1 },
    { "id": 402, "ListType": "right", "Value": "Párizs", "SortIndex": 2 }
  ],
  "OptionsJson": [
    { "id": 302, "ListType": "left", "Value": "Franciaország", "SortIndex": 1 },
    { "id": 301, "ListType": "left", "Value": "Magyarország", "SortIndex": 2 },
    { "id": 401, "ListType": "right", "Value": "Budapest", "SortIndex": 1 },
    { "id": 402, "ListType": "right", "Value": "Párizs", "SortIndex": 2 }
  ],
  "Answer1": "Franciaország",
  "Answer2": "Magyarország",
  "Match1": "Budapest",
  "Match2": "Párizs",
  "Answers": ["Franciaország", "Magyarország"],
  "Matches": ["Budapest", "Párizs"],
  "Categories": []
}
```

**`OpLive` saját válasz és interlude mezők (`OP.spGetEventData`):**

Az egysoros `OpLive` dataset a hitelesített játékos (`@MyEventUserID`) saját válaszállapotát az aktuálisan releváns kérdésre adja vissza: `es.Screen = 'interlude'` esetén az `es.ScreenJson`-ból kiolvasott `InterludeEventQuestionID`-re (támogatva az `EventQuestionID` / `ExtraQuestionID` kulcsokat), egyébként az aktív forduló (normál `main_quiz` vagy extra játék) fókuszált `eq.id` kérdésére. **Késleltetett kiértékelés:** `MyAnswerCorrect` és `MyAnswerRatio` kizárólag lezárt (`StatusCode IN ('stopped', 'closed')`) kérdésnél töltődik ki — aktív (`active`) vagy `pending` kérdésnél akkor is `null`, ha a játékos már beküldte a válaszát (`MyAnswerSubmitted = true`). Nem-QM / nem-szervező játékos `GET` soha nem kap `CorrectJson`, `SubmittedTotal`, `CorrectTotal` vagy `FastestNickname` mezőket a kérdéssorokban / `OpLive` mezőkben.

| Mező | SQL típus | JSON típus | Viselkedés |
|---|---|---|---|
| `InterludeEventQuestionID` | `INT NULL` | `number \| null` | `es.Screen = 'interlude'` esetén `JSON_VALUE(es.ScreenJson, '$.EventQuestionID')` (fallback: `$.EventQuestionId`, `$.ExtraQuestionID`, `$.ExtraQuestionId`, `$.Payload.EventQuestionID`, `$.Payload.ExtraQuestionID`); egyébként `null`. |
| `MyAnswerSubmitted` | `BIT` | `boolean` | `true`, ha `@MyEventUserID` feloldott, és a cél kérdésre (`COALESCE(InterludeEventQuestionID, eq.id)`) létezik az adott `@EventID`-hez tartozó aktív `OP.tblAnswer` sor (`EventUserID = @MyEventUserID`, `ActiveFlg = 1`) — aktív és lezárt kérdésnél egyaránt; egyébként `false`. |
| `MyAnswerCorrect` | `BIT NULL` | `boolean \| null` | Csak lezárt kérdésnél (`eq.StatusCode IN ('stopped', 'closed')`) töltődik ki: `true`, ha `MyAnswerSubmitted = true` és `CorrectFlg = 1` (`Ratio IS NULL OR Ratio >= 1.0000`); `false`, ha `MyAnswerSubmitted = true` és hibás/részleges. Aktív (`active`) vagy `pending` kérdésnél, hiányzó válasznál vagy `@MyEventUserID IS NULL` esetén (pl. kivetítő token) mindig `null`. |
| `MyAnswerRatio` | `DECIMAL(5,4) NULL` | `number \| null` | A játékos `OP.tblAnswer.Ratio` értéke (`0.0000`..`1.0000`), ha `MyAnswerSubmitted = true` **és** a cél kérdés lezárt (`StatusCode IN ('stopped', 'closed')`); egyébként `null`. |

Példa `OpLive` részlet hitelesített játékosnál aktív (még nem lezárt) beküldött kérdésnél:

```json
{
  "OpLive": {
    "StateVersion": 41,
    "Screen": "question",
    "EventQuestionID": 456,
    "QuestionStatus": "active",
    "InterludeEventQuestionID": null,
    "MyAnswerSubmitted": true,
    "MyAnswerCorrect": null,
    "MyAnswerRatio": null
  }
}
```

Példa `OpLive` részlet hitelesített játékosnál lezárt (`stopped`) kérdésnél vagy `interlude` képernyőn:

```json
{
  "OpLive": {
    "StateVersion": 42,
    "Screen": "interlude",
    "DisplayState": "interlude",
    "EventQuestionID": 457,
    "InterludeEventQuestionID": 456,
    "MyAnswerSubmitted": true,
    "MyAnswerCorrect": true,
    "MyAnswerRatio": 1.0000,
    "ScreenPayload": {
      "Screen": "interlude",
      "Face": "interlude",
      "EventQuestionID": 456,
      "CorrectAnswerText": "Budapest",
      "ShowCorrect": true
    }
  }
}
```

Ha nincs aktív/fókuszált kérdés és `OpLive.Screen !== "interlude"`, akkor `InterludeEventQuestionID`, `MyAnswerCorrect` és `MyAnswerRatio` értéke `null`, `MyAnswerSubmitted` pedig `false`. Ugyanez igaz, ha a játékos nem adott be választ, vagy kivetítő tokennél (`@MyEventUserID IS NULL`). Extra játékoknál (`duel_speed`, `fast_5`, stb.) ugyanez a szabály érvényes: az aktív/lezárt extra kérdés `eq.id` / `InterludeEventQuestionID` alapján aktív állapotban `MyAnswerCorrect`/`MyAnswerRatio` `null`, lezárás (`stopped`) után kitöltött.

#### `GET /api/op/leaderboard/{eventId}`

Query: `board`. Kijelzőn a kiosk header. A sorokat a leaderboard store olvassa; a pont a backend összesítése.

#### `GET /api/op/questions/{eventId}`

Szervezői kérdésbank. Lapos kérdéssorok.

#### `POST /api/op/questions/import`

```json
{ "EventID": 40, "Questions": [] }
```

Response: `{ "Inserted": 12 }` plusz a beszúrt kérdéssorok és a kör id-k (`OpRounds` / `Rounds` vagy a kérdéssor `RoundID`).

#### `POST /api/op/question/save`

Lapos `OpEventQuestions` sor + `EventID`. A kliens a kicsomagolt objektumot adja vissza, fix mezőlistát nem vár a mentés válaszában.

#### `POST /api/op/round/generate`

```json
{ "EventID": 40, "TopicID": 2, "Mode": "mixed", "RoundSortIndex": 1 }
```

Response: kicsomagolt objektum.

#### `POST /api/op/game/change`

```json
{ "EventID": 40, "Action": "Op.SetCurrent", "Payload": {} }
```

Siker: boríték, a kliens a kicsomagolt objektumot adja tovább. Akciók és payloadok, amelyeket a kliens küld:

| Action | Payload |
|---|---|
| `Op.SetCurrent` | `{ "Current": true }` |
| `Op.SetPlayerFace` | `{ "Face": "idle" }` — `idle`, `lobby`, `results` |
| `Op.LeaveTeam` | `{}` |
| `Op.ClearTeamMembers` | `{}` vagy `{ "EventUserID": 120 }` |
| `Op.DisconnectDisplays` | `{}` vagy `{ "DisplayID": 2 }` |
| `Op.PauseQuestion` | `{ "EventQuestionID": 1, "QuestionId": 1, "QuestionID": 1, "ExtraQuestionID": null, "Hold": true, "LeftMs": 8000 }` |
| `Op.React` | `{ "Glyph": "👏" }` |
| `Op.SubmitAnswer` | `{ "Kind": "round", "EventQuestionID": 1, "QuestionId": 1, "QuestionID": 1, "Items": [{ "OptionID": 10, "MatchOptionID": 20, "SortIndex": 1, "TextValue": "..." }] }` — extra körnél `Kind: "extra"` és `ExtraQuestionId`. A régi kliensek által esetleg küldött `Correct`, `Ratio`, `ElapsedMs` mezőket a szerver **figyelmen kívül hagyja**. |
| `Op.JoinTeam` | `{ "TeamID": 3, "KabalaID": 1 }` — `KabalaID` opcionális |
| `Op.StartQuestion` / `Op.StopQuestion` / `Op.NextQuestion` / `Op.ReopenQuestion` / `Op.CloseRound` / `Op.ResetRound` / `Op.StartRound` / `Op.StartClock` | `EventQuestionID`, `QuestionId`, `QuestionID`, ha van kérdés; `RoundID` / `RoundId`; `ExpectedStateVersion`, ha > 0 |
| `Op.ResetExtra` | ugyanaz a live-control payload |
| `Op.StartExtra` / `Op.StopExtra` | live-control + extra azonosító a hívó extra mezőiben |
| `Op.StartExtraQuestion` / `Op.StopExtraQuestion` | `{ "ExtraQuestionId": 1, "ExtraQuestionID": 1, "Kind": "extra" }` |
| `Op.MosaicBuzz` | `{ "ExtraQuestionID": 1, "Hold": true, "LeftMs": 5000, "TeamID": 3, "TeamName": "Piros", "Nickname": "Anna", "EventUserID": 120 }` |
| `Op.ShowLobby` | `{ "Teams": [...], "Next": { "No": 1, "Total": 10, "TypeCode": "single" } }` — `Teams` opcionális (hiányában DB fallback); `Next` megadható a `Payload.Next` vagy a gyökér `Next` mezőben is (`no`/`total`/`typeCode` aliasokkal), kanonikusan mentődik `ScreenJson`-ba és `DisplayCast`-ba, így nem kell külön `Op.CastDisplay`. |
| `Op.ShowTopics` | `{ "Kind": "quiz", "Topics": [...] }` — `Topics` opcionális (hiányában DB aktív fordulók `RoundID`-val). |
| `Op.ShowDraw` | `{ "Kind": "quiz", "Topics": [...], "WinnerRoundID": 5, "WinnerTitle": "Történelem" }` — ha `WinnerRoundID` ÉS `WinnerTitle` is hiányzik / üres, a szerver egyszer sorsol a `Topics`-ból (vagy aktív DB fordulókból), elmenti és ugyanazt küldi ki minden kliensnek; ha a kliens megadja a nyertest, változtatás nélkül azt használja. |
| `Op.ShowLeaderboard` | `{ "Board": "quiz", "RoundID": 5, "ExtraGameId": null, "Title": "Összesített" }` — `Title` opcionális (`title` alias; gyökérben is elfogadott), bemeneti aliasok: `board`, `RoundId`, `roundId`, `extraGameId`, `ExtraGameID`. **Kizárólag ez az akció** futtatja az `[OP].[tblDisplayBoard]` `MERGE` műveletet, majd a ranglista `Rows[]` (`Name`, `Team`, `Points`, `PreviousPoints`, `Place`) tömböt elmenti `ScreenJson`/`DisplayCast.PayloadJson`-ba és vastag SignalR pingben is kiküldi. |
| `Op.ShowInterlude` | Normál kvíz: `{ "EventQuestionID": 456 }` (aliasok: `EventQuestionId`, `QuestionID`, `QuestionId`). Extra (szerver): `{ "Kind": "extra", "ExtraQuestionID": 789 }` — a **QM kliens** ezt kizárólag **Párbaj** (`duel_speed` / EG1) Folytatásnál küldi; **színpad** (`manual_display`, Mozaik EG2, Karaoke EG3 stb.) körökön szándékosan **nem** hívja (lobby marad). Ha az ID hiányzik, a szerver a legutóbbi `stopped` aktív kérdést veszi. **`no_options`** no-op. Sikeres hívásnál párosított **NOW** vs **ALL-TIME**, `CorrectAnswerText` / `ShowCorrect`, extra ágon `FastestRecordBroken` és `Next.ExtraQuestionID`, majd `Screen = "interlude"`, `Face = "interlude"`, `DisplayCast` és vastag `Op.ShowInterlude` SignalR ping. |
| `Op.CastDisplay` | vastag vetítési parancs mezői (`Face` + face-specifikus tartalom + óra/mozaik mezők: `ClockPhase`: `play`/`paused`/`read`/`done`, `ClockHold`/`Hold`, `ClockLeftMs`, `ClockTotalMs`, `RoundID`, `EventQuestionID`, `MosaicTipName`, `MosaicTipTeam`, `MosaicBlocked`, `MosaicOutTeamIds` JSON tömb). A teljes normalizált `Payload` kerül `DisplayCast.PayloadJson`-ba és a SignalR pingbe is (gyökér + `Payload`, extra strip nélkül). Óra-only frissítésnél (`Face = "question"`, `Prompt`/`Rows`/`Teams`/`Topics`/`Title` nélkül) csak az óra/mozaik mezők mennek ki. `Face = "interlude"` is elfogadott (`Op.ShowInterlude` kanonikus sémája). **`Face = "results"` NEM futtat `spGetLeaderboard` / `tblDisplayBoard` `MERGE`-et** (a `MERGE` kizárólag `Op.ShowLeaderboard`-nál fut). |
| `Op.AdjustTeam` | a kvízmester színpad által küldött csapat-korrekció |
| `Op.ResetEvent` | `{ "Confirm": "RESET" }` — QM / Szervező jogosultság (`RoleTypeID IN (1, 2)` vagy `RoleID = 7`), **case-sensitive** pontos `"RESET"` kötelező (`ExpectedStateVersion` nem kell). Egy tranzakcióban alaphelyzetbe állítja az esemény teljes OP játékállapotát és lekapcsolja az összes játékos + kijelző kapcsolatot (részletes séma lent). |

**`Op.ResetEvent` (`POST /api/op/game/change`) — teljes OlimPub esemény visszaállítása:**

- **Jogosultság:** csak kvízmester / szervező (`RoleTypeID IN (1, 2)` vagy `RoleID = 7`), ugyanaz a jogosultsági út mint más `Op.*` QM vezérlők.
- **Validáció:** `Payload.Confirm` pontosan `"RESET"` (case-sensitive). Eltérés vagy hiány esetén `HTTP 400 BadRequest` (`{ "ReturnValue": -1, "ReturnDescription": "..." }`), semmi nem törlődik és `StateVersion` nem nő. `ExpectedStateVersion` nem szükséges.
- **Request:**

```json
{
  "EventID": 40,
  "Action": "Op.ResetEvent",
  "Payload": {
    "Confirm": "RESET"
  }
}
```

- **Response (`HTTP 200 OK`):**

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "Az esemény alaphelyzetbe állítva.",
  "EventID": 40,
  "StateVersion": 15,
  "Counts": {
    "Rounds": 5,
    "Answers": 120,
    "Scores": 48,
    "TeamMembersCleared": 18,
    "TeamsDeleted": 0,
    "ConnectionsDropped": 20,
    "EventUsersDeleted": 14,
    "EventUsersDeactivated": 2,
    "EventUsersSkipped": 0
  },
  "Result2": {
    "EventID": 40,
    "StateVersion": 15,
    "Counts": {
      "Rounds": 5,
      "Answers": 120,
      "Scores": 48,
      "TeamMembersCleared": 18,
      "TeamsDeleted": 0,
      "ConnectionsDropped": 20,
      "EventUsersDeleted": 14,
      "EventUsersDeactivated": 2,
      "EventUsersSkipped": 0
    }
  }
}
```

- **Mit állít vissza / töröl (kizárólag az adott `EventID` OP adatai, egy tranzakcióban):**
  - Minden forduló (`OP.spResetRoundData` — kvíz + extra játékok): `OP.tblAnswerItem`, `OP.tblAnswer`, `OP.tblQuestionScore`, `OP.tblShadowScore`, `OP.tblRoundScore`, `OP.tblShadowRoundScore`, `OP.tblEventQuestionRecap`, `OP.tblQuestionReaction`, `OP.tblQuestionReactionLog` törlése; `OP.tblPenalty` minden aktív sor inaktiválása (`ActiveFlg = 0`); `OP.tblEventQuestion` státusz `pending`, óra/mozaik mezők NULL, EQ statisztikák `0`, `SyncFlg = 0`; `OP.tblRound` `RoundStatusID = pending`, `FocusedEventQuestionID = NULL`. (`Counts.Scores` = törölt score sorok + inaktivált `tblPenalty` sorok száma.)
  - Esemény-szintű OP állapot: `OP.tblEventSettings` (`Screen = "idle"`, `PlayerFace = "idle"`, `ScreenJson = NULL`, `AnswerStartedAtUtc = NULL`, `StateVersion = StateVersion + 1`; a konfigurációs oszlopok `DeskCountHint`, `MaxTeamSize`, `PlannedDurationMin`, `ShadowAwardFlg`, `CurrentFlg` megmaradnak), `OP.DisplayCast` törlése, `OP.tblDisplayBoard` törlése, `OP.tblBonusProof` törlése.
  - Csapatok / játékosok: az `OP.tblTeam` fix kabala-csapat sorok **megmaradnak** (`TeamsDeleted: 0`), minden csapattag kikerül (`OP.tblTeamMember` `ActiveFlg = 0`, `LastSeenUtc = NULL`).
  - **Játékos résztvevők (`EJ.tblEventUser`, Játékos szerepkör):** a reset eltávolítja őket az eseményről — törli, vagy ha védett adat kapcsolódik hozzájuk (számla / jegy / AP stb.), `ActiveFlg = 0`-ra állítja. Számlálók a `Counts`-ban: `EventUsersDeleted`, `EventUsersDeactivated`, `EventUsersSkipped` (a kliens opcionálisként olvassa, hiányzó mező = régi szerver). A shadow (egyéni) eredménylista csak aktív csapattagot vagy shadow pontot listáz.
  - **Kliens (FE):** az `Op.EventReset` után a játékos telefonja „Az esemény újraindult — Csatlakozz újra” állapotot mutat, **automatikusan nem csatlakozik újra**; a „Csatlakozás újra” gomb a szokásos belépési folyamatot indítja (OP eszköz-token: `/olimpub/join` → `POST /auth/device-join`; bejelentkezett játékos: `/join/:eventUid` → `POST /event/join` → `EJ.spJoinEvent`), ami **új** `EventUserID`-t hoz létre. A kvízmester / szervező / kijelző nem érintett.
  - Kapcsolatok: `OP.tblClientConnection` összes `gamer` + `display` kapcsolat törlése, `PTA.tblEventDisplayToken` (`Module = 'op'`) `TokenActiveFlg = 0`, `OP.tblDisplayToken` `ActiveFlg = 0`; SQL siker után a Function lezárja a SignalR kapcsolatokat (`event_{EventID}_gamer` és `event_{EventID}_display`, `reason=EventReset`) és invalidálja a connections cache-t.
  - SignalR: `Op.EventReset` (mind a 4 OP csoport: `_gamer`, `_gamemaster`, `_organizer`, `_display`) + `Op.ConnectionsChanged` (`_gamemaster`, `_organizer`, throttle nélkül).
- **Mit NEM érint:** a kvízmester / szervező / kijelző `EJ.tblEventUser` sorai, jegyek, számlák, Stripe, `OP.tblQuestion` all-time statisztikák, `OP.tblQuestionStatsSeedBackup`, törzsadatok (`OP.tblKabala*`, `OP.tblTopic`, `OP.tblQuestion*`), esemény beállítások (`OP.tblEventSettingTopic`, `OP.tblEventSettingKabala`, `OP.tblMedia`, `OP.tblTeam` fix kabala sorok, fordulók/kérdéssor struktúrája), más események adatai, `AP.*` (Afterparty) táblák.

**Kivetítő (`Show*` és `CastDisplay`) `POST /api/op/game/change` request body példák:**

`Op.ShowLobby` (`Next` cue-val — `Payload.Next` vagy gyökér `Next` egyaránt elfogadott):

```json
{
  "EventID": 40,
  "Action": "Op.ShowLobby",
  "Payload": {
    "Teams": [{ "TeamID": 3, "id": 3, "KabalaID": 1, "Name": "Piros", "MemberCount": 4, "Members": [] }],
    "Next": { "No": 1, "Total": 10, "TypeCode": "single" }
  }
}
```

`Op.ShowDraw` — szerveroldali egyszeri sorsolás (nincs `WinnerRoundID` / `WinnerTitle`, a szerver sorsol a `Topics`-ból vagy aktív DB fordulókból és elmenti):

```json
{
  "EventID": 40,
  "Action": "Op.ShowDraw",
  "Payload": {
    "Kind": "quiz",
    "Topics": [
      { "RoundID": 5, "Title": "Történelem" },
      { "RoundID": 6, "Title": "Zene" }
    ]
  }
}
```

`Op.ShowDraw` — kliens által megadott nyertes (a szerver változtatás nélkül menti és küldi ki):

```json
{
  "EventID": 40,
  "Action": "Op.ShowDraw",
  "Payload": {
    "Kind": "quiz",
    "Topics": [
      { "RoundID": 5, "Title": "Történelem" },
      { "RoundID": 6, "Title": "Zene" }
    ],
    "WinnerRoundID": 6,
    "WinnerTitle": "Zene"
  }
}
```

`Op.ShowLeaderboard` (egyetlen hely, ahol `[OP].[tblDisplayBoard]` `MERGE` fut; `RoundId`/`roundId`, `extraGameId`/`ExtraGameID`, `title` aliasok elfogadottak; a szerver a `#TempBoard` + `MERGE` eredményéből generálja a `Rows[]` tömböt):

```json
{
  "EventID": 40,
  "Action": "Op.ShowLeaderboard",
  "Payload": {
    "Board": "raw",
    "RoundID": 5,
    "ExtraGameId": null,
    "Title": "1. forduló állása"
  }
}
```

`Op.ShowInterlude` — lezárt kérdés összefoglaló képernyő (`Screen`/`Face`: `"interlude"`; normál kvíz: `Payload.EventQuestionID`; extra payload: Párbaj / `duel_speed` — a QM kliens `manual_display` színpad körökön nem hívja; `no_options` no-op):

```json
{
  "EventID": 40,
  "Action": "Op.ShowInterlude",
  "Payload": {
    "EventQuestionID": 456
  }
}
```

**Face `"interlude"` séma** (`ScreenJson` / `DisplayCast.Payload` / `Op.ShowInterlude` SignalR gyökér + `Payload`; `GET /api/op/event/{id}` → `OpLive.ScreenPayload` ha `OpLive.Screen === "interlude"`). Párosított `Now` (esemény / `OP.tblEventQuestion`) vs `AllTime` (örökranglista / `OP.tblQuestion`, `SyncFlg = 0` esetén a még nem merge-elt aktuális EQ-val kiegészítve) blokkok a TV 4-box elrendezéshez, az emberi nyelven olvasható megoldás (`CorrectAnswerText` + `ShowCorrect` JSON `boolean`, inline az interlude összefoglalóban; az `OlimpubDisplayPayloadNormalizer` átengedi és kanonizálja) + visszafelé kompatibilis lapos mezők:

```json
{
  "Screen": "interlude",
  "Face": "interlude",
  "EventQuestionID": 456,
  "QuestionID": 88,
  "RoundID": 12,
  "SortIndex": 3,
  "QuestionNo": 3,
  "RoundQuestionCount": 10,
  "TopicName": "Történelem",
  "TypeCode": "single",
  "TypeLabel": "Egyválasztós",
  "CorrectAnswerText": "Budapest",
  "ShowCorrect": true,
  "AnsweredCount": 24,
  "CorrectCount": 18,
  "CorrectPct": 75.00,
  "RosterCount": 28,
  "FastestEventUserID": 901,
  "FastestNickname": "Peti",
  "FastestTeamName": "Kék Oroszlán",
  "FastestElapsedMs": 2340,
  "FastestElapsedSec": 2.340,
  "Fastest": {
    "EventUserID": 901,
    "Nickname": "Peti",
    "TeamName": "Kék Oroszlán",
    "ElapsedMs": 2340,
    "ElapsedSec": 2.340
  },
  "Now": {
    "SubmittedTotal": 24,
    "CorrectTotal": 18,
    "CorrectPct": 75.00,
    "FastestElapsedSec": 2.340,
    "FastestNickname": "Peti",
    "FastestTeamName": "Kék Oroszlán",
    "Fastest": {
      "ElapsedSec": 2.340,
      "ElapsedMs": 2340,
      "Nickname": "Peti",
      "TeamName": "Kék Oroszlán"
    },
    "Reactions": {
      "Heart": 5,
      "Laugh": 3,
      "Fire": 7,
      "Sad": 1,
      "Poop": 0
    },
    "ReactHeart": 5,
    "ReactLaugh": 3,
    "ReactFire": 7,
    "ReactSad": 1,
    "ReactPoop": 0
  },
  "AllTime": {
    "SubmittedTotal": 120,
    "CorrectTotal": 84,
    "CorrectPct": 70.00,
    "FastestElapsedSec": 1.850,
    "FastestNickname": "Anna",
    "FastestTeamName": "Piros Rókák",
    "Fastest": {
      "ElapsedSec": 1.850,
      "ElapsedMs": 1850,
      "Nickname": "Anna",
      "TeamName": "Piros Rókák"
    },
    "Reactions": {
      "Heart": 22,
      "Laugh": 14,
      "Fire": 31,
      "Sad": 4,
      "Poop": 2
    },
    "ReactHeart": 22,
    "ReactLaugh": 14,
    "ReactFire": 31,
    "ReactSad": 4,
    "ReactPoop": 2
  },
  "GlobalAnsweredTotal": 72,
  "GlobalCorrectTotal": 51,
  "GlobalCorrectPct": 70.83,
  "Global": {
    "AnsweredTotal": 72,
    "CorrectTotal": 51,
    "CorrectPct": 70.83
  },
  "NextEventQuestionID": 457,
  "NextTypeCode": "order",
  "NextTypeLabel": "Sorrendező",
  "Next": {
    "EventQuestionID": 457,
    "No": 4,
    "Total": 10,
    "TypeCode": "order",
    "TypeLabel": "Sorrendező"
  },
  "Reactions": [
    { "Glyph": "🔥", "Count": 7 },
    { "Glyph": "❤️", "Count": 5 },
    { "Glyph": "😂", "Count": 3 },
    { "Glyph": "😢", "Count": 1 }
  ],
  "TopReaction": { "Glyph": "🔥", "Count": 7 },
  "ComputedAtUtc": "2026-12-12T10:15:30.1230000+00:00",
  "StateVersion": 42
}
```

- **Helyes válasz mezők (`CorrectAnswerText` és `ShowCorrect`):**
  - `CorrectAnswerText` (`string | null`): emberi nyelven olvasható megoldás kérdéstípusonként formázva:
    - `single` / `multi`: vesszővel elválasztott helyes opcióértékek `SortIndex ASC` sorrendben (pl. `"Budapest"`, `"Párizs, Berlin, Róma"`).
    - `order`: nyíllal elválasztott sorrend a helyes `SortIndex ASC` szerint (pl. `"1848 → 1914 → 1956"`).
    - `match`: pontosvesszővel elválasztott bal–jobb párok bal oldali `SortIndex ASC` sorrendben (pl. `"Magyarország → Budapest; Franciaország → Párizs"`).
    - `category`: pontosvesszővel elválasztott kategóriacsoportok a legkorábbi bal oldali `SortIndex ASC` sorrendjében (pl. `"Gyümölcs: Alma, Banán; Zöldség: Répa"`).
    - `freetext`: az elsődleges megjelenítési szöveg a `|` elválasztó előtt (`TextValue`, fallback `Option.Value`), több sor esetén vesszővel elválasztva.
    - `null`, ha a kérdéshez nincs nem üres helyes válasz beállítva.
  - `ShowCorrect` (JSON `boolean`, SQL `BIT`): `true`, ha `CorrectAnswerText` elérhető (nem `null` és nem üres), egyébként `false`. (Inline jelenik meg az interlude összefoglalóban, nem külön reveal képernyő.)
- **Statisztika életciklus (normál `main_quiz`, nem-`no_options` kérdések):**
  - `Op.SubmitAnswer` + `Op.React`: `Op.SubmitAnswer` HTTP 200 válasza kizárólag `{ "ReturnValue": 1, "ReturnDescription": "Sikeres válaszadás" }` (soha nem tartalmaz `MyAnswerCorrect`, `MyAnswerRatio`, `Correct` vagy `Ratio` mezőt, és a SignalR broadcast sem). Az első beküldött válasz végleges (újraküldés HTTP `400` `ErrorCode: "ALREADY_ANSWERED"`, SQL `50034`). Minden első válaszbeküldés és minden reakció növeli/frissíti az `OP.tblEventQuestion` statisztikáit (`SubmittedTotal`, `CorrectTotal` ha `CorrectFlg = 1 AND Ratio >= 1.0`, `FastestElapsedSec`/`FastestNickname`/`FastestTeamName`, `ReactHeart`/`ReactLaugh`/`ReactFire`/`ReactSad`/`ReactPoop`). Minden `Op.React` számít (`OP.tblQuestionReactionLog` + EQ számláló), az `OP.tblQuestionReaction` egyedi `(EventQuestionID, EventUserID)` UPSERT érintetlen marad.
  - `Op.StopQuestion` / `Op.StopExtraQuestion`: **nem** vált `interlude` képernyőre és **nem** küld `Op.ShowInterlude` pinget; normál kvíznél biztosítja, hogy az `OP.tblEventQuestion` statisztikák naprakészek legyenek, és `OP.tblEventQuestionRecap` pillanatfelvételt ment.
  - `Op.CloseRound`: a `SyncFlg = 0` normál `OP.tblEventQuestion` sorokat összevonja `OP.tblQuestion`-be (`MIN` leggyorsabb logikával), majd `SyncFlg = 1`-re állítja.
  - `Op.ResetRound` / `Op.ReopenQuestion`: nullázza az érintett `OP.tblEventQuestion` statisztikákat és `SyncFlg = 0`-ra állítja (és törli a recap/reakció/reakció-log sorokat); az `OP.tblQuestion` érintetlen marad.

`Op.CastDisplay` — teljes (vastag) vetítési kérés (`Face = "results"` NEM futtat `tblDisplayBoard` `MERGE`-et; a szerver a teljes normalizált objektumot menti DB-be és küldi ki SignalR-on extra strip nélkül):

```json
{
  "EventID": 40,
  "Action": "Op.CastDisplay",
  "Payload": {
    "Face": "question",
    "Kind": "quiz",
    "RoundID": 5,
    "EventQuestionID": 101,
    "Title": "Történelem",
    "Prompt": "Melyik évben volt a mohácsi csata?",
    "SortLabel": "3 / 10",
    "Type": "single",
    "Answers": ["1526", "1456", "1848", "1956"],
    "Matches": [],
    "Categories": [],
    "MediaUrl": "",
    "TimeSec": 30,
    "ClockPhase": "play",
    "ClockHold": false,
    "ClockLeftMs": 30000,
    "ClockTotalMs": 30000,
    "AnswerCount": 0,
    "RosterCount": 24,
    "ShowCorrect": false,
    "Corrects": [],
    "CorrectText": "",
    "Nonce": 1733900000000
  }
}
```

`Op.CastDisplay` — óra-only / mozaik frissítés (`Face = "question"`, `Prompt`/`Rows`/`Teams`/`Topics`/`Title` nélkül — a TV a meglévő `question` commandra merge-eli):

```json
{
  "EventID": 40,
  "Action": "Op.CastDisplay",
  "Payload": {
    "Face": "question",
    "RoundID": 5,
    "EventQuestionID": 101,
    "ClockPhase": "paused",
    "ClockHold": true,
    "ClockLeftMs": 12500,
    "ClockTotalMs": 30000,
    "MosaicTipName": "Anna",
    "MosaicTipTeam": "Piros",
    "MosaicBlocked": false,
    "MosaicOutTeamIds": [4, 7]
  }
}
```

**`Op.CastDisplay` kötelező / elvárt mezők `Face` szerint (GET nélküli TV renderhez):**

| `Face` | Kötelező / renderhez használt mezők (`Payload` és SignalR gyökér) |
|---|---|
| `question` (teljes) | `Face`, `Screen`, `StateVersion`, `Prompt`, `Type`, `Answers[]` (és `Matches[]` / `Categories[]` típustól függően), `Title`, `SortLabel`, `MediaUrl`, `TimeSec`, `ClockPhase`, `ClockHold`/`Hold`, `ClockLeftMs`, `ClockTotalMs`, `RoundID`, `EventQuestionID`, opcionálisan `AnswerCount`, `RosterCount`, `ShowCorrect`, `Corrects[]`, `CorrectText`, mozaiknál `MosaicTipName`, `MosaicTipTeam`, `MosaicBlocked`, `MosaicOutTeamIds[]`, `Nonce` |
| `question` (óra-only) | `Face: "question"`, `Screen: "question"`, `StateVersion`, `ClockPhase`, `ClockHold`/`Hold`, `ClockLeftMs`, `ClockTotalMs` (opcionálisan `RoundID`, `EventQuestionID`, `MosaicTipName`, `MosaicTipTeam`, `MosaicBlocked`, `MosaicOutTeamIds[]`) — `Prompt` hiányában a TV a meglévő commandra merge-el |
| `results` | `Face`, `Screen`, `StateVersion`, `Board`, `Rows[]` (`Name`, `Team`, `Points`, `PreviousPoints`, `Place`), `Title`, opcionálisan `RoundID`, `ExtraGameId`, `ScoreScope`/`Scope`, `RevealMode`, `RevealCount`, `RevealEveryMs`, `RevealStartedAt`, `PodiumStep`, `Sample`, `ScoreDecimals`, `Nonce` |
| `lobby` | `Face`, `Screen`, `StateVersion`, `Teams[]` (`id`/`TeamID`, `Name`, `ImageUrl`, `Members[]`), opcionálisan `Next` (`No`, `Total`, `TypeCode`), `Title`, `Nonce` |
| `topics` | `Face`, `Screen`, `StateVersion`, `Kind`, `Topics[]` (`RoundID`, `Title`/`Name`), opcionálisan `Title`, `Nonce` |
| `draw` | `Face`, `Screen`, `StateVersion`, `Kind`, `Topics[]`, `WinnerRoundID`, `WinnerTitle`, opcionálisan `Title`, `Nonce` |
| `interlude` | `Face`, `Screen`, `StateVersion`, `EventQuestionID`, `QuestionID`, `RoundID`, `SortIndex`, `QuestionNo`, `RoundQuestionCount`, `TopicName`, `TypeCode`, `TypeLabel`, `CorrectAnswerText`, `ShowCorrect`, `Now` (`SubmittedTotal`, `CorrectTotal`, `CorrectPct`, `FastestElapsedSec`, `FastestNickname`, `FastestTeamName`, `Fastest`, `Reactions: { Heart, Laugh, Fire, Sad, Poop }`, `ReactHeart..ReactPoop`), `AllTime` (ugyanaz a tükörséma), `AnsweredCount`, `CorrectCount`, `CorrectPct`, `RosterCount`, `FastestNickname`, `FastestTeamName`, `FastestElapsedMs`, `FastestElapsedSec`, `Fastest`, `GlobalCorrectPct`, `Global`, `NextEventQuestionID`, `NextTypeCode`, `NextTypeLabel`, `Next`, `Reactions[]`, `TopReaction`, `ComputedAtUtc` |
| `rules` | Egyoldalas ikonos plakát: `Face`, `StateVersion`, `Nonce`, `Title`, `Subtitle`, `Variant`, `Tiles[]` (max 3), `Scoring`, opcionális `Flow[]` (max 6); `Screen` opcionális (QM kliens nem küldi). Elavult, de a TV tolerálja: `Sections[]`, `Step`, `StepCount`. Részletes séma és példa közvetlenül alább. |
| `join` / `idle` | `Face`, `Screen`, `StateVersion`, opcionálisan `Title`, `Nonce` |

**`Op.CastDisplay` — `Face: "rules"` (játékszabály plakát, OlimPub QM → kijelző):**

A QM kliens egyoldalas, ikonos vetítési „plakátot” küldi (`Variant` és `Tiles` / `Scoring` / `Flow` alapján). A szerver a payloadot **opak** módon tárolja (`DisplayCast.PayloadJson`) és ugyanígy továbbítja SignalR-on; **nincs szerveroldali séma vagy whitelist** — ez kizárólag **kliens↔kijelző** szerződés. A kijelző **PascalCase** és **camelCase** aliasokat is elfogad.

| Mező | Típus | Megjegyzés |
|---|---|---|
| `Face` | `"rules"` | kötelező |
| `Screen` | string | opcionális; a QM kliens általában nem küldi |
| `StateVersion` | number | változatlan |
| `Nonce` | number | változatlan |
| `Title` | string | pl. `"Játékszabály"` |
| `Subtitle` | string | pl. `"Fő kvíz · Téma"` |
| `Variant` | enum | `main_quiz` \| `duel` \| `fast_5` \| `mozaik` \| `karaoke` \| `manual` |
| `Tiles` | tömb (max 3) | `{ Icon: string, Label: string, Value?: string }` — `Icon`: Material Symbols név (pl. `"sym_r_timer"`); `Label`: 2–3 szó; `Value`: opcionális nagy szám/szó (pl. `"30 mp"`) |
| `Scoring` | objektum | `{ Badges[]: { Icon, Label, Value? }, Podium?: { Heading?: string, Places[]: { Place: number, Points: string \| number } }, TieNote?: boolean }` |
| `Flow` | tömb (max 6), opcionális | `{ Icon: string, Label: string }` — vékony ikonsor a képernyő alján |

**Elavult mezők** (a QM kliens már nem küldi; régi `DisplayCast` / cache állapotnál a TV még tolerálhatja): `Sections[]` (`Heading`, `Lines[]` string sorok, opcionális `Icon`), `Step`, `StepCount`.

Példa `Payload` (request `POST /api/op/game/change` és SignalR gyökér / `Payload`):

```json
{
  "Face": "rules",
  "StateVersion": 7,
  "Title": "Játékszabály",
  "Subtitle": "Fő kvíz · Történelem",
  "Variant": "main_quiz",
  "Tiles": [
    { "Icon": "sym_r_timer", "Label": "Válaszidő", "Value": "30 mp" },
    { "Icon": "sym_r_groups", "Label": "Csapatmód", "Value": "Igen" },
    { "Icon": "sym_r_lightbulb", "Label": "Tippek", "Value": "3" }
  ],
  "Scoring": {
    "Badges": [
      { "Icon": "sym_r_speed", "Label": "Sebesség", "Value": "+2" },
      { "Icon": "sym_r_check_circle", "Label": "Helyes", "Value": "1" }
    ],
    "Podium": {
      "Heading": "Pontok",
      "Places": [
        { "Place": 1, "Points": 3 },
        { "Place": 2, "Points": 2 },
        { "Place": 3, "Points": 1 }
      ]
    },
    "TieNote": true
  },
  "Flow": [
    { "Icon": "sym_r_play_arrow", "Label": "Indítás" },
    { "Icon": "sym_r_quiz", "Label": "Kérdések" },
    { "Icon": "sym_r_emoji_events", "Label": "Eredmény" }
  ],
  "Nonce": 1733900000000
}
```

**`Op.SubmitAnswer` szerveroldali szabályok és válasz-séma:**

- **Időmérés:** szerveroldali `UtcNow - AnswerStartedAtUtc`, `[0, TimeSec * 1000]` közé szorítva, a felső határ felett legfeljebb `1000 ms` elfogadási türelemmel (`TimeSec * 1000`-re szorítva); efelett HTTP `400` lejárt-kérdés hiba (`{ "ReturnValue": -1, "ReturnDescription": "A kérdés már le van zárva vagy nem is aktív!" }`). Szünetelő vagy el nem indított óránál HTTP `400` (`{ "ReturnValue": -1, "ReturnDescription": "A kérdés szünetel vagy még felolvasás alatt van!" }`).
- **Kiértékelés:** kizárólag a beküldött `Items` és a DB `tblQuestionCorrectAnswer` / `tblQuestionOption` alapján; `Ratio` mindig `[0.0000, 1.0000]` közé szorítva. Strukturált típusok (`single`, `multi`, `order`, `match`, `category`) `OptionID` / `MatchOptionID` (és `order`-nél `SortIndex`) alapon értékelődnek; `freetext` NFD Unicode ékezet-eltávolítással, kisbetűsítéssel, szóköz-összevonással és Levenshtein/fuzzy/token egyezéssel. A pontozás (`Op.StopQuestion`) a szerveren tárolt `ElapsedMs` / `CorrectFlg` / `Ratio` oszlopokat használja (negatív `ElapsedMs` nem ad `1.0` sebességbónuszt).
- **Első válasz végleges (normál és extra kérdésekre egyaránt):** ha a játékosnak (`@CallerEventUserID`) már van `ActiveFlg = 1` válasza az adott `EventQuestionID`-re (`OP.tblAnswer`, tranzakción belüli `UPDLOCK, HOLDLOCK` védelemmel), az SP `THROW 50034`-et dob, és a korábbi válasz, statisztika és pontozás érintetlen marad. HTTP `400 BadRequest` válasz:

```json
{
  "ReturnValue": -1,
  "ErrorCode": "ALREADY_ANSWERED",
  "ReturnDescription": "Már beküldtél választ erre a kérdésre!"
}
```

- **HTTP 200 válasz (`Op.SubmitAnswer`, csak a beküldő kliens):** kizárólag `{ "ReturnValue": 1, "ReturnDescription": "Sikeres válaszadás" }` — **soha** nem tartalmaz `MyAnswerCorrect` vagy `MyAnswerRatio` mezőt (és SignalR broadcastba sem megy kiértékelés). A saját eredmény (`MyAnswerCorrect`, `MyAnswerRatio`) csak a kérdés lezárása (`StatusCode = 'stopped'`) után válik olvashatóvá a `GET /api/op/event/{id}` `OpLive` datasetben.

```json
{ "ReturnValue": 1, "ReturnDescription": "Sikeres válaszadás" }
```

- **HTTP 200 válasz (egyéb `Op.*` akciók):**

```json
{ "ReturnValue": 1, "ReturnDescription": "Sikeres művelet" }
```

#### `GET /api/op/connections/{eventId}`

Csak kvízmester / szervező (a jogosultság-ellenőrzés minden híváson lefut). A válasz és az Azure SignalR Management élőség-ellenőrzés eseményenként **12 másodperces** (10–15 s tartományon belüli) szerveroldali cache-t használ, így a `LastSeenUtc` és az `Online` (valamint a belőlük számolt `DeviceCount`/`ConnectionCount`/`Totals`) mezők legfeljebb 12 másodperces késleltetéssel cache-eltek lehetnek; a JSON séma változatlan.

```json
{
  "Players": [{
    "EventUserID": 120,
    "Nickname": "Anna",
    "TeamID": 3,
    "TeamName": "Piros",
    "Online": true,
    "DeviceCount": 1,
    "LastSeenUtc": "2026-12-11T18:00:00Z"
  }],
  "Displays": [{
    "DisplayID": 2,
    "Label": "Kijelző 1",
    "Online": true,
    "ConnectionCount": 1,
    "ConnectedAtUtc": "2026-12-11T17:50:00Z",
    "LastSeenUtc": "2026-12-11T18:00:00Z"
  }],
  "Totals": { "PlayersOnline": 1, "PlayersInTeams": 1, "DisplaysOnline": 1 }
}
```

A kliens a játékoslistát `Players` / `OpPlayers` / `Result1`, a kijelzőket `Displays` / `OpDisplays` / `Result2` alatt is elfogadja.

#### `GET /api/op/current`

`skipAuth`. Az aktuális Olimpub esemény, ha van `CurrentFlg`.

#### `GET /api/op/media/upload-url`

Query: `eventId`, `fileName`, `kind` (`image` | `audio`), `contentType`, `sizeInBytes`.

```json
{ "MediaKey": "key", "SasUrl": "https://...", "BlobUrl": "https://..." }
```

#### `POST /api/op/media`

```json
{
  "EventID": 40,
  "MediaKey": "key",
  "Kind": "image",
  "BlobUrl": "https://...",
  "ContentHash": "sha",
  "Mime": "image/jpeg",
  "SizeInBytes": 1000,
  "FileName": "kerdes.jpg",
  "QuestionID": 1,
  "Slot": "image"
}
```

Response elem: `MediaKey`, `Kind`, `FileName`, `Mime`, `SizeInBytes`, `ContentHash`, `BlobUrl`.

#### `GET /api/op/media/manifest/{eventId}`

`Items` / `OpMedia` / `Media` / `Data`: ugyanaz a média elem.

#### `POST /api/op/media/delete`

```json
{ "EventID": 40, "MediaKey": "key" }
```

### Afterparty (AP)

Zenei és közösségi utóbuli modul meglévő eseményhez kötve. Minden válasz a szabványos EventJoy borítékot adja vissza (`ReturnValue`, `ReturnDescription`, `Result1`, `Result2`), hibánál `ReturnValue = -1` és magyar `ReturnDescription`.

**Elsődleges MP3 katalógus-blob és YouTube fallback lejátszási irány (katalógus / pool → setlist, Step 1):**

- Katalógusból (`Ap.AddCatalogToSetlist`) vagy esemény poolból (`Ap.AddPoolToSetlist`) setlistbe helyezett számoknál a szerver az alábbi elsőbbségi sorrendet alkalmazza:
  1. **MP3 katalógus blob (`Local` — ELSŐDLEGES):** ha az `AP.CatalogTracks.MediaBlobUrl` mező ki van töltve (migráció: [scripts/ap-afterparty-catalog-mediabloburl.sql](../scripts/ap-afterparty-catalog-mediabloburl.sql)), a szerver `SourceType: "Local"`, `LocalFilePath: <MediaBlobUrl>` értékkel veszi fel a számot, és **átugorja** a YouTube Data API v3 hívást.
  2. **YouTube fallback (`YouTube`):** ha `MediaBlobUrl` üres (`NULL`), a szerver YouTube videót keres az alábbi sorrendben:
     - Kérés `Payload.YouTubeVideoId` (opcionális kézi felülírás).
     - `AP.CatalogTracks.YouTubeVideoId` adatbázis-gyorsítótár (migráció: [scripts/ap-afterparty-catalog-youtube-videoid.sql](../scripts/ap-afterparty-catalog-youtube-videoid.sql)).
     - Opcionális élő YouTube Data API v3 (`search.list`, `part=id&type=video&maxResults=1&fields=items/id/videoId`) feloldás az `ApYouTubeApiKey` (fallback: `YouTubeApiKey`) környezeti változóval (`AfterpartyYouTubeResolver`). Sikeres feloldáskor a `YouTubeVideoId` visszaíródik az `AP.CatalogTracks` táblába (`WHERE YouTubeVideoId IS NULL`).
  3. **Szöveges fallback (`Text`):** ha sem `MediaBlobUrl`, sem YouTube videó nincs, a kérés nem dob hibát — `"SourceType": "Text"`, `"LocalFilePath": null`, `"YouTubeVideoId": null` értékkel veszi fel a számot.
- A `GET /api/ap/tracks/upload-url` + `SourceType: "Local"` végpont továbbra is elérhető egyedi/manuális hangfájl feltöltésekhez (`/ap-media/{EventID}/...`), a katalógus MP3-ak pedig `/ap-media/catalog/{id}.mp3` útvonalon élnek.
- Az `Ap.SubmitWish` és `Ap.CreateTrack` / `Ap.AddTrackToSetlist` link-felismerése (`AfterpartyLinkParser`) változatlanul determinisztikus URL-elemzés marad (külső API hívás nélkül).

- **Vendég keresési sorrend (Afterparty közönség számkérés):**
  1. `GET /api/ap/catalog` — helyi MP3 törzskatalógus (`AlreadyOn` jelzővel, `MediaBlobUrl` / `LocalFilePath` nélkül).
  2. `GET /api/ap/music/search` — Deezer metaadat-kereső proxy (`api.deezer.com`, 4s timeout, nincs retry, 24h memória cache, 60s hiba-cache, 12/10 perc eszközönkénti rate limit, variáns-összevonás, `AlreadyOn`). A Deezer kizárólag metaadat-kereső, nem üzleti/lejátszási logika.
  3. Kézi beküldés — `POST /api/ap/session/change` (`Action: "Ap.SubmitWish"`, `Source: "Manual"`, `Title` 2–200 karakter, opcionális `Artist`).
  - Vendég / nem-DJ közönség **nem** hívhat YouTube keresést (`GET /api/ap/youtube/search` → `403 GuestYouTubeSearchDisabled`). DJ / szervező YouTube keresése változatlan + 24h SQL cache.
- **Audio Worker (`yt-dlp` / `ytsearch1:`) SQL lekérdezési feltétel (`AP.Tracks`):**
  ```sql
  WHERE SourceType = N'YouTube'
    AND (LocalFilePath IS NULL OR LocalFilePath = N'')
    AND ActiveFlg = 1
    AND (YouTubeVideoId IS NOT NULL OR AudioSearchQuery IS NOT NULL)
  ```
  Ha `YouTubeVideoId IS NULL` és `AudioSearchQuery IS NOT NULL`, a worker `ytsearch1:<AudioSearchQuery>` kereséssel tölti le a hangfájlt és tölti vissza a `LocalFilePath` (és opcionálisan `YouTubeVideoId`) mezőt.

**Hitelesítési fejlécek / paraméterek (JWT vs. AP Vendég token vs. Display token):**

- **DJ / Szervező / Játékmester és bejelentkezett Közönség (vagy `device-join`):** `Authorization: Bearer <jwt>`.
  - Bejelentkezett eseménytagok működése változatlan. `device-join` tokenből a `DeviceId` claim automatikusan `DeviceKey`-ként kerül kiolvasásra (opcionális fallback: `X-Device-Key` header). Ha a `device-join` token `EventId` claimje másik eseményhez tartozik, a végpont `403 Forbidden`-t ad.
- **Afterparty Vendég (`POST /api/ap/guest/join` által kiadott `apg_...` opak token, `AP.Guests`):**
  - Átadás módja (elsőbbségi sorrendben, ha nincs érvényes User JWT):
    1. Header: `X-Ap-Guest-Token: <guest-token>` *(ajánlott)*
    2. Header fallback: `Authorization: Bearer <guest-token>`
    3. Query paraméter fallback: `?guestToken=<guest-token>`
  - **Szigorúan korlátozott hatókör:** kizárólag a saját `EventId`-jához tartozó Afterparty közönség-műveletekhez használható:
    - `GET /api/ap/event/{eventId}` (`CallerRole: "audience"`, `LocalFilePath: null`)
    - `POST /api/ap/session/change` — kizárólag `Ap.SetReaction`, `Ap.SubmitWish`, `Ap.SetWishVote`, `Ap.ToggleWishVote` (minden DJ akció → `403 Forbidden`)
    - `GET /api/ap/catalog` (`LocalFilePath` / `MediaBlobUrl` / `SourceFileName` nélkül, `AlreadyOn`-nal)
    - `GET /api/ap/music/search` (Deezer proxy, rate limit 12/10 perc + 24h memória cache + `AlreadyOn`)
    - `POST /api/signalr/join` — kizárólag a saját `event_{EventId}_participant` csoport
  - `GET /api/ap/youtube/search` vendég tokennel (és nem-DJ közönség JWT-vel) → **`403 Forbidden` (`Code: "GuestYouTubeSearchDisabled"`)**.
  - Más esemény `EventId`-jára → `403 Forbidden`. Nem-AP végpontokon és DJ-specifikus AP végpontokon (`upload-url`, `pool`, `playback-hint`, `youtube/import-setlist`, `spotify/*`, `tracks/{eventId}`) elutasítva (`401 Unauthorized` / `403 Forbidden`).
- **Kivetítő (Display — csak olvasás, `GET /api/ap/event/{eventId}` és SignalR `event_{EventId}_display`):** `X-Pta-Display-Token: <display-token>` (vagy JWT/vendég token hiányában `Authorization: Bearer <display-token>`). Mutációs végpontot (`POST /api/ap/session/change`) display token nem hívhat (`401 Unauthorized`).

**Pontos adatbázis enum stringek (kis-/nagybetű érzékeny kanonikus értékek):**

| Mező | Tárolt és visszaadott értékek |
|---|---|
| `Session.Status` | `"Draft"` \| `"Active"` \| `"Paused"` \| `"Ended"` |
| `Track.SourceType` | `"Local"` \| `"Spotify"` \| `"YouTube"` \| `"Text"` |
| `Wish.SourceType` (`Source`) | `"Catalog"` \| `"Deezer"` \| `"Manual"` \| `"Local"` \| `"Spotify"` \| `"YouTube"` \| `"Text"` |
| `SetlistItem.Status` | `"Queued"` \| `"Playing"` \| `"Played"` \| `"Skipped"` \| `"Held"` |
| `TrackReaction.Value` / `SetlistItem.MyReaction` | `"Like"` \| `"Dislike"` \| `null` (nincs / törölve) |
| `WishVote.Value` / `Wish.MyVote` / `SetlistItem.MyWishVote` | `"Like"` \| `"Dislike"` \| `null` (nincs / visszavonva; display esetén mindig `null`) |
| `Wish.Status` | `"Pending"` \| `"Accepted"` \| `"Rejected"` |
| `AlreadyOn` / `Where` (duplikátum) | `"Setlist"` \| `"Wishlist"` \| `null` |
| `CallerRole` (`GET /api/ap/event/{eventId}`) | `"dj"` \| `"audience"` \| `"display"` |

**AP strukturált hibakódok (`Code` a válasz gyökerében ÉS `Result2.Code` alatt is):**

| HTTP | `Code` | Mikor fordul elő | Extra `Result2` mezők |
|---|---|---|---|
| `400` | `InvalidNickname` | `POST /api/ap/guest/join` — trimmelt becenév hossza nem `2..20` karakter | `Code` |
| `409` | `NicknameTaken` | `POST /api/ap/guest/join` — a becenév már foglalt az eseményen (kis-/nagybetű érzéketlenül, más `DeviceId`-n) | `Code` |
| `400` | `WishLimit` | `Ap.SubmitWish` — a felhasználó/vendég elérte a `MaxWishesPerUser` (alapértelmezett `3`) limitet (`Pending` + `Accepted` számít; `Rejected` nem számít) | `Code`, `MaxWishesPerUser`, `CurrentWishCount` |
| `409` | `AlreadyListed` | `Ap.SubmitWish` — a szám már fent van az aktív setlisten (`Playing`/`Queued`/`Held`) vagy a nyitott kívánságlistán (`Pending`) `YouTubeVideoId`, `SpotifyTrackId`, `ExternalId`, `TrackId`, `CatalogTrackId`, normalizált `artist+title` vagy előadó nélküli normalizált `title` alapján | `Code`, `Where` (`"Setlist"` \| `"Wishlist"`), `ExistingSetlistItemId`, `ExistingWishId` |
| `403` | `GuestYouTubeSearchDisabled` | `GET /api/ap/youtube/search` — vendég token vagy nem-DJ közönség próbált YouTube keresést hívni | `Code` |
| `429` | `MusicSearchRateLimited` | `GET /api/ap/music/search` — eszközönkénti rate limit túllépve (alapértelmezett `12` kérés / `10` perc, `Retry-After` headerrel) | `Code`, `RetryAfterSeconds`, `Limit`, `WindowMinutes` |
| `503` | `MusicSearchUnavailable` | `GET /api/ap/music/search` — Deezer API nem elérhető / timeout (~4s, 60s hiba-cache) | `Code` |
| `429` / `503` | `YouTubeQuota` | `GET /api/ap/youtube/search` (DJ/szervező) — `503`: YouTube Data API kvóta kimerült vagy nincs konfigurálva; `429`: upstream YouTube rate limit | `Code` |

**Saját reakció és szavazat felismerése a kliensben:**

- Minden `NowPlaying`, `NextUp`, `Setlist[]` és `RecentlyPlayed[]` elemen:
  - `MyReaction`: `"Like"` | `"Dislike"` | `null` (display esetén mindig `null`).
  - Ha a tétel kívánságból került be (`AcceptedFromWishId != null`), `Setlist[]` / `NowPlaying` / `NextUp` soron a `WishLikeCount`, `WishDislikeCount`, `WishScore`, `WishVoteCount` (`= WishScore`, kompatibilitási mező) és `MyWishVote` (`"Like"` | `"Dislike"` | `null`) mezők is szerepelnek.
- Minden `PendingWishes[]` és `Wishes[]` elemen:
  - `LikeCount` (int), `DislikeCount` (int), `Score` (`LikeCount - DislikeCount`, lehet negatív), `VoteCount` (`= Score`, kompatibilitási mező).
  - `MyVote`: `"Like"` | `"Dislike"` | `null` (display esetén mindig `null`).
  - `CanVote`: `true` (`Pending`, vagy `Accepted` és a kapcsolódó setlist elem még `Queued`/`Held`), különben `false`.
  - Rendezés: `Score DESC, CreatedAt ASC, Id ASC` (`Pending` elemek előre sorolva).
- `LocalFilePath` kizárólag `CallerRole === "dj"` (SignalR-ben `event_{id}_gamemaster`) esetén tartalmazza az elérési utat; `audience` (`_participant`) és `display` (`_display`) esetén mindig `null`.

#### `POST /api/ap/guest/join`

`skipAuth` (nyílt belépés). Névtelen helyszíni vendég regisztráció/visszacsatlakozás egy esemény Afterparty moduljához (`[AP].[spJoinGuest]`, `[AP].[Guests]`).

Request:

```json
{
  "EventId": 40,
  "DeviceId": "550e8400-e29b-41d4-a716-446655440000",
  "Nickname": "Peti"
}
```

Szabályok:
- `EventId`: kötelező, aktív esemény (`404 Not Found`, ha nem létezik).
- `DeviceId`: kötelező, trimmelve + kisbetűsítve tárolódik (`max 128` karakter).
- **Ugyanaz a `DeviceId` ugyanazon az eseményen:** mindig a korábban elmentett `Nickname`-et és meglévő tokent adja vissza (`Rejoined: true`), a lejáratot frissíti (sliding TTL, alapértelmezett `7` nap, `ApGuestTokenTtlDays`). Újracsatlakozáskor a `Nickname` mező el is hagyható.
- **Új `DeviceId`:** `Nickname` trimmelve **2–20 karakter** (`400 Bad Request`, `Code: "InvalidNickname"`), és egyedi az eseményen belül (`409 Conflict`, `Code: "NicknameTaken"`).

Response (`200 OK`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "Sikeres csatlakozás.",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "Sikeres csatlakozás." }],
  "Result2": {
    "GuestId": 12,
    "EventId": 40,
    "DeviceId": "550e8400-e29b-41d4-a716-446655440000",
    "Nickname": "Peti",
    "Token": "apg_9f1a...",
    "GuestToken": "apg_9f1a...",
    "ExpiresAtUtc": "2026-12-20T21:00:00Z",
    "CallerRole": "audience",
    "IsGuest": true,
    "Rejoined": false
  }
}
```

Response (`409 Conflict` — foglalt becenév):

```json
{
  "ReturnValue": -1,
  "ReturnDescription": "Ez a becenév már foglalt ezen az eseményen. Válassz másikat!",
  "Code": "NicknameTaken",
  "Result1": [{ "ReturnValue": -1, "ReturnDescription": "Ez a becenév már foglalt ezen az eseményen. Válassz másikat!" }],
  "Result2": { "Code": "NicknameTaken" }
}
```

#### `GET /api/ap/event/{eventId}`

Auth: `Authorization: Bearer <jwt>` (DJ vagy bejelentkezett résztvevő) VAGY `X-Ap-Guest-Token: <guest-token>` / `Authorization: Bearer <guest-token>` / `?guestToken=` (vendég, `CallerRole: "audience"`) VAGY `X-Pta-Display-Token: <display-token>` (kivetítő, `CallerRole: "display"`, csak olvasás).
Visszaadja az esemény aktuális (vagy legutóbbi lezárt) afterparty szesszióját, az épp játszott számot (`NowPlaying`), a következő soron lévő számot (`NextUp`), a teljes aktív setlistet (`Setlist`), a legutóbb lejátszott számokat (`RecentlyPlayed`) és a kívánságokat (`PendingWishes`, `Wishes`) a hívó saját reakcióival/szavazataival. Kivetítő (`display`) esetén is teljes `Setlist` (`NowPlaying`, `NextUp`, várakozó számok) és `PendingWishes`/`Wishes` érkezik, `LocalFilePath: null`, `MyReaction: null`, `MyVote: null` értékekkel.

Response (`200 OK`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "OK",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "OK" }],
  "Result2": {
    "ServerUtcNow": "2026-12-11T21:00:00.123Z",
    "EventId": 40,
    "CallerRole": "audience",
    "IsGuest": true,
    "GuestNickname": "Peti",
    "Session": {
      "Id": 1,
      "EventId": 40,
      "Status": "Active",
      "AllowReactions": true,
      "AllowWishes": true,
      "AllowWishVotes": true,
      "MaxWishesPerUser": 3,
      "CrossfadeSeconds": 6,
      "StateVersion": 14,
      "CreatedAt": "2026-12-11T20:00:00+00:00",
      "StartedAt": "2026-12-11T20:05:00+00:00",
      "EndedAt": null,
      "UpdatedAt": "2026-12-11T20:59:00+00:00"
    },
    "NowPlaying": {
      "Id": 10,
      "SessionId": 1,
      "TrackId": 5,
      "SortOrder": 1,
      "Status": "Playing",
      "LikeCount": 14,
      "DislikeCount": 1,
      "Locked": false,
      "AcceptedFromWishId": null,
      "StartedAt": "2026-12-11T20:58:00+00:00",
      "PlayedAt": null,
      "CreatedAt": "2026-12-11T20:01:00+00:00",
      "Title": "Levels",
      "Artist": "Avicii",
      "Bpm": 126,
      "Genre": "House",
      "Era": "2010s",
      "EnergyScore": 90,
      "SourceType": "Local",
      "LocalFilePath": null,
      "SpotifyTrackId": null,
      "YouTubeVideoId": null,
      "AudioSearchQuery": null,
      "DurationSeconds": 199,
      "WishLikeCount": null,
      "WishDislikeCount": null,
      "WishScore": null,
      "WishVoteCount": null,
      "MyReaction": "Like",
      "MyWishVote": null
    },
    "NextUp": {
      "Id": 11,
      "SessionId": 1,
      "TrackId": 8,
      "SortOrder": 2,
      "Status": "Queued",
      "LikeCount": 3,
      "DislikeCount": 0,
      "Locked": true,
      "AcceptedFromWishId": 41,
      "Title": "One More Time",
      "Artist": "Daft Punk",
      "SourceType": "Spotify",
      "LocalFilePath": null,
      "SpotifyTrackId": "0DiWol3AO6WpXZgp0goxAV",
      "YouTubeVideoId": null,
      "AudioSearchQuery": null,
      "WishLikeCount": 7,
      "WishDislikeCount": 1,
      "WishScore": 6,
      "WishVoteCount": 6,
      "MyReaction": null,
      "MyWishVote": "Like"
    },
    "Setlist": [
      {
        "Id": 10,
        "SessionId": 1,
        "TrackId": 5,
        "SortOrder": 1,
        "Status": "Playing",
        "LikeCount": 14,
        "DislikeCount": 1,
        "Locked": false,
        "AcceptedFromWishId": null,
        "Title": "Levels",
        "Artist": "Avicii",
        "SourceType": "Local",
        "LocalFilePath": null,
        "MyReaction": "Like",
        "MyWishVote": null
      },
      {
        "Id": 11,
        "SessionId": 1,
        "TrackId": 8,
        "SortOrder": 2,
        "Status": "Queued",
        "LikeCount": 3,
        "DislikeCount": 0,
        "Locked": true,
        "AcceptedFromWishId": 41,
        "Title": "One More Time",
        "Artist": "Daft Punk",
        "SourceType": "Spotify",
        "LocalFilePath": null,
        "SpotifyTrackId": "0DiWol3AO6WpXZgp0goxAV",
        "YouTubeVideoId": null,
        "WishLikeCount": 7,
        "WishDislikeCount": 1,
        "WishScore": 6,
        "WishVoteCount": 6,
        "MyReaction": null,
        "MyWishVote": "Like"
      }
    ],
    "RecentlyPlayed": [],
    "PendingWishes": [
      {
        "Id": 42,
        "SessionId": 1,
        "TrackId": null,
        "CatalogTrackId": null,
        "RawQuery": "https://music.youtube.com/watch?v=dQw4w9WgXcQ",
        "SourceType": "Deezer",
        "ExternalId": "deezer:14879161",
        "SpotifyTrackId": null,
        "YouTubeVideoId": null,
        "RequestedByUserId": null,
        "RequestedByName": "Peti",
        "Status": "Pending",
        "LikeCount": 6,
        "DislikeCount": 1,
        "Score": 5,
        "VoteCount": 5,
        "ResolvedSetlistItemId": null,
        "ResolvedSetlistStatus": null,
        "CreatedAt": "2026-12-11T20:20:00+00:00",
        "TrackTitle": "Never Gonna Give You Up",
        "TrackArtist": "Rick Astley",
        "MyVote": "Like",
        "CanVote": true
      }
    ],
    "Wishes": [],
    "MyWishCount": 1
  }
}
```

Megjegyzés: `Wishes` tartalmazza az összes szavazható kívánságot (`Pending` + azokat az `Accepted` kívánságokat, amelyek setlist eleme még `Queued` vagy `Held`); `PendingWishes` ennek a `Status === "Pending"` részhalmaza `Score DESC, CreatedAt ASC, Id ASC` sorrendben. `NextUp` a setlist első `Queued` eleme (vagy `null`). Ha az eseményhez még nincs szesszió, `Session: null`, `NowPlaying: null`, `NextUp: null`, a tömbök üresek.

#### `GET /api/ap/tracks/{eventId}`

Auth: `Authorization: Bearer <jwt>` (csak DJ / szervező / játékmester; nem DJ esetén `403 Forbidden`).
Query (opcionális): `q` (szöveges keresés címre, előadóra, műfajra), `sourceType` (`Local` | `Spotify` | `YouTube` | `Text`). Visszaadja az eseményhez tartozó és globális (`EventId = null`) zenei katalógust (max 200 sor).

Response (`200 OK`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "OK",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "OK" }],
  "Result2": {
    "EventId": 40,
    "Tracks": [
      {
        "Id": 5,
        "EventId": 40,
        "Title": "Levels",
        "Artist": "Avicii",
        "Bpm": 126,
        "Genre": "House",
        "Era": "2010s",
        "EnergyScore": 90,
        "SourceType": "Local",
        "LocalFilePath": "https://<account>.blob.core.windows.net/ap-media/40/a1b2c3d4-aud.mp3",
        "SpotifyTrackId": null,
        "YouTubeVideoId": null,
        "AudioSearchQuery": null,
        "DurationSeconds": 199,
        "CreatedAt": "2026-12-11T19:00:00+00:00"
      }
    ]
  }
}
```

#### `GET /api/ap/tracks/upload-url` *(egyedi feltöltés — katalógus DJ flow-ban elavult)*

Helyi hangfájl (MP3/WAV) közvetlen böngészős feltöltéséhez ad ideiglenes, csak írásra jogosító Azure Blob SAS URL-t az `ap-media` konténerbe (tükrözve a `GET /api/op/media/upload-url` mintáját, külön regisztrációs tábla nélkül). **Megjegyzés:** katalógus/pool elemek setlistbe helyezéséhez a Local MP3 feltöltés elavult alapértelmezettként — helyette az automatikus YouTube feloldás (`SourceType: "YouTube"`) az elsődleges DJ folyamat; ez a végpont egyedi, manuálisan feltöltött hangfájlokhoz marad meg.

- **Auth:** `Authorization: Bearer <jwt>` — DJ jogosultság (`AP.spChangeAfterparty` `@IsDJ` szabálya szerint: `RoleTypeID IN (1, 2)`, `RoleID = 7`, vagy `Role.Code`: `organizer`, `Owner`, `host`, `game_master`, `gamemaster`, `quizmaster`, `qm`, `staff`, `contributor`, `dj`). Érvénytelen token → `401 Unauthorized`, nem DJ → `403 Forbidden`.
- **Query paraméterek:**
  - `eventId` *(kötelező)* — pozitív egész eseményazonosító (`long`).
  - `fileName` *(opcionális)* — eredeti fájlnév (pl. `avicii-levels.mp3`).
  - `contentType` *(kötelező)* — engedélyezett MIME típusok: `audio/mpeg`, `audio/mp3`, `audio/wav`, `audio/x-wav`.
  - `sizeInBytes` *(opcionális)* — fájlméret bájtban, **maximum 20 MB** (`20 971 520` bájt).
- **Hibaválaszok (`400` / `401` / `403`):** szabványos boríték `ReturnValue = -1`, `Result2 = null`.

Response (`200 OK`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "OK",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "OK" }],
  "Result2": {
    "MediaKey": "a1b2c3d4-aud.mp3",
    "SasUrl": "https://<account>.blob.core.windows.net/ap-media/40/a1b2c3d4-aud.mp3?sv=...&sp=w&sig=...",
    "BlobUrl": "https://<account>.blob.core.windows.net/ap-media/40/a1b2c3d4-aud.mp3"
  }
}
```

- **Blob elérési út és SAS:**
  - Konténer: `ap-media` (`AzureWebJobsStorage`, automatikus `CreateIfNotExistsAsync`).
  - Blob név: `{eventId}/{mediaKey}`, ahol `mediaKey = <8 karakteres GUID>-aud.<ext>` (`.mp3` vagy `.wav`).
  - SAS jogosultság: **csak írás (`Write`)**, érvényesség ~15 perc (`UtcNow - 5m` → `UtcNow + 15m`).
- **Feltöltési és regisztrációs folyamat (nincs új SQL tábla):**
  1. `GET /api/ap/tracks/upload-url?eventId=40&fileName=levels.mp3&contentType=audio/mpeg&sizeInBytes=5242880`
  2. Közvetlen feltöltés Azure Blob-ba JWT **nélkül**: `PUT <SasUrl>` (`x-ms-blob-type: BlockBlob`, `Content-Type: <contentType>`, nyers fájl body).
  3. Regisztráció a katalógusba: `POST /api/ap/session/change` → `Action: "Ap.CreateTrack"` (vagy inline `Ap.AddTrackToSetlist` / `Ap.AcceptWish`), `SourceType: "Local"`, `LocalFilePath: "<BlobUrl>"` (**SAS query string nélkül**).
- **URL keményítés (`AP.spChangeAfterparty`):** `SourceType = "Local"` és nem üres `LocalFilePath` esetén (`Ap.CreateTrack`, `Ap.AddTrackToSetlist` inline track, `Ap.AcceptWish` auto-track) a szerver csak az EventJoy tárhelyhez tartozó (`/ap-media/{EventID}/{file}` **vagy** `/ap-media/catalog/{file}`, `AzureWebJobsStorage` vagy opcionális `ApMediaBlobHost` app setting alapján várt host) SAS-mentes blob URL-t fogadja el. Külső URL, más esemény path-ja, almappa vagy SAS paraméter → `400 Bad Request`, `ReturnValue: -1`, `ReturnDescription: "Csak feltöltött EventJoy hangfájl engedélyezett"`.
- **Container ACL & CORS megjegyzés (böngészős feltöltés és `<audio>` lejátszás):**
  - Az `op-media` konténerhez hasonlóan a böngésző a SAS nélküli `BlobUrl`-ről játssza le a hangfájlt; ehhez az `ap-media` konténeren névtelen blob-olvasás (**`PublicAccessType.Blob`** — *Anonymous read access for blobs only*) szükséges (a végpont új konténer létrehozásakor `PublicAccessType.Blob`-ot kér, tiltott Storage Account beállítás esetén privátra esik vissza).
  - Az Azure Storage Blob Service **CORS** beállításában engedélyezni kell a frontend originjeit (`PUT`, `GET`, `HEAD`, `OPTIONS`; kérés headerek: `content-type`, `x-ms-blob-type`, `x-ms-version`, `range`; válasz headerek: `content-length`, `content-range`, `accept-ranges`, `etag`).

#### `GET /api/ap/catalog` *(Phase A)*

Globális Afterparty zenei törzskatalógus (`AP.CatalogTracks`) keresése, rendezése és lapozása (SQL: [scripts/ap-afterparty-catalog-phase-a.sql](../scripts/ap-afterparty-catalog-phase-a.sql), bővítő migrációk: [scripts/ap-afterparty-catalog-popularity-filename.sql](../scripts/ap-afterparty-catalog-popularity-filename.sql), [scripts/ap-afterparty-catalog-youtube-videoid.sql](../scripts/ap-afterparty-catalog-youtube-videoid.sql), cél DB: **`eventjoy-apptest` és `eventjoy-test`** — mindig párosan, lásd `scripts/apply-ap-sql-dual-env.ps1` és `.cursor/rules/dual-environment.mdc`).

- **Auth:**
  - **DJ / Szervező / Játékmester / Sysadmin:** `Authorization: Bearer <jwt>` — teljes válasz (beleértve `MediaBlobUrl`, `SourceFileName`, és `eventId` esetén `InEventPool`, `AlreadyOn`).
  - **Közönség (bejelentkezett eseménytag JWT + kötelező `eventId`) és AP Vendég (`X-Ap-Guest-Token` / `Authorization: Bearer <guest-token>` / `?guestToken=`):** engedélyezett! Vendég tokennél `eventId` elhagyásakor automatikusan a token eseményét használja (idegen `eventId` → `403 Forbidden`). Nem-DJ hívó esetén a válasz **nem tartalmazza** a `LocalFilePath`, `MediaBlobUrl` és `SourceFileName` mezőket, viszont minden elemen szerepel az `AlreadyOn` (`"Setlist"` \| `"Wishlist"` \| `null`) jelző.
  - Érvénytelen token → `401 Unauthorized`, jogosulatlan → `403 Forbidden`, nem létező `eventId` → `404 Not Found`.
- **Query paraméterek (mind opcionális):**
  - `q` — szöveges keresés előadóra, címre, `"Artist - Title"`, korszak/műfaj magyar megnevezésre.
  - `era` — `AP.CatalogEras.Code` szűrő (`Retro` | `Seventies` | `Eighties` | `Nineties` | `TwoThousands` | `TwentyTens` | `TwentyTwenties`).
  - `genre` — `AP.CatalogGenres.Code` szűrő (`Pop` | `Rock` | `Dance` | `HipHop` | `RnB` | `Metal` | `Alternative` | `Electronic` | `Latin` | `Folk` | `Jazz` | `Other`).
  - `hungarian` — `true` | `false` | `all` (alapértelmezett: `all`; `1`/`0` is elfogadott).
  - `sort` — `artist` (alapértelmezett: `Artist ASC, Title ASC, Id ASC`) | `popularity` (`PopularityScore DESC` — `NULL` értékek a végén — majd `Artist ASC, Title ASC, Id ASC`). Érvénytelen érték → `400 Bad Request`.
  - `skip` — lapozási eltolás (alapértelmezett: `0`, min `0`).
  - `take` — oldalméret (alapértelmezett: `50`, max `200`).
  - `eventId` — opcionális eseményazonosító; ha megadott, minden elem tartalmazza az `InEventPool` (`boolean`) mezőt (`AP.EventTrackPool` alapján).

Response (`200 OK`, `eventId=40&sort=popularity` megadásakor):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "OK",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "OK" }],
  "Result2": {
    "Total": 2,
    "Items": [
      {
        "Id": 2,
        "Artist": "Queen",
        "Title": "Don't Stop Me Now",
        "IsHungarian": false,
        "EraCode": "Seventies",
        "EraLabelHu": "70-es évek",
        "GenreCode": "Rock",
        "GenreLabelHu": "Rock",
        "PopularityScore": 96,
        "SourceFileName": "Queen - Don't Stop Me Now.mp3",
        "MediaBlobUrl": "https://eventjoyappteststorage.blob.core.windows.net/ap-media/catalog/2.mp3",
        "InEventPool": false
      },
      {
        "Id": 1,
        "Artist": "Neoton Família",
        "Title": "Santa Maria",
        "IsHungarian": true,
        "EraCode": "Eighties",
        "EraLabelHu": "80-as évek",
        "GenreCode": "Pop",
        "GenreLabelHu": "Pop",
        "PopularityScore": 88,
        "SourceFileName": "Neoton Família - Santa Maria.mp3",
        "MediaBlobUrl": "https://eventjoyappteststorage.blob.core.windows.net/ap-media/catalog/1.mp3",
        "InEventPool": true
      }
    ]
  }
}
```

Megjegyzések:
- `eventId` paraméter elhagyásakor az `InEventPool` és `AlreadyOn` kulcs nem szerepel az `Items[]` objektumokban.
- `AlreadyOn`: `"Setlist"` (szerepel az aktív setlisten: `Playing`/`Queued`/`Held`) | `"Wishlist"` (szerepel a `Pending` kívánságok között) | `null`. Egyezés: `CatalogTrackId`, `YouTubeVideoId` vagy normalizált `Artist + Title`.
- `PopularityScore`: `number | null` (`0..100`, SQL `TINYINT NULL`).
- `SourceFileName` és `MediaBlobUrl`: **kizárólag DJ / sysadmin válaszban szerepel**; vendég és nem-DJ közönség válaszból elhagyva (`LocalFilePath` / `MediaBlobUrl` nélkül).

#### `GET /api/ap/music/search`

Deezer metaadat-kereső proxy (`https://api.deezer.com/search/track`) Afterparty vendégek és bejelentkezett eseménytagok számára (`AfterpartyMusicSearchEndpoints.SearchAfterpartyMusic`). A Deezer kizárólag keresési metaadat-forrás (nem üzleti/lejátszási logika). A vendég keresési sorrend 2. lépése a helyi katalógus (`GET /api/ap/catalog`) után és a kézi megadás (`Ap.SubmitWish`, `Source: "Manual"`) előtt.

- **Auth:**
  - AP Vendég token: `X-Ap-Guest-Token: <guest-token>` / `Authorization: Bearer <guest-token>` / `?guestToken=<guest-token>` (`eventId` elhagyásakor automatikusan a token eseményét használja; idegen `eventId` → `403 Forbidden`)
  - VAGY `Authorization: Bearer <jwt>` (bejelentkezett aktív eseménytag vagy DJ/szervező/sysadmin)
  - Érvénytelen token → `401 Unauthorized`, nem eseménytag → `403 Forbidden`, nem létező `eventId` → `404 Not Found`.
- **Query paraméterek:**
  - `eventId` *(JWT esetén kötelező, kivéve `device-join` token; vendég tokennél opcionális)* — pozitív egész eseményazonosító.
  - `q` (alias: `query`, *kötelező*, trimmelve **min `2`, max `100` karakter**, HTML/vezérlőkarakter-szűrve) — keresőkifejezés.
  - `limit` *(opcionális, alapértelmezett `10`, max `15`)* — visszakapott találatok száma.
- **Deezer proxy és cache:**
  - Dedikált `HttpClient` **`~4s` timeouttal, retry nélkül**.
  - **24 órás memória cache** normalizált keresőkifejezésre (`ApMusicSearchCacheHours`, alapértelmezett `24`).
  - **60 másodperces negatív (hiba) cache** Deezer kiesés/timeout/API-hiba esetén (`ApMusicSearchErrorCacheSeconds`, alapértelmezett `60`) → `503 Service Unavailable`, `Code: "MusicSearchUnavailable"`.
  - **Variáns-összevonás:** `Remix`, `Live`, `Remastered` / `Remaster`, `Radio Edit`, `Karaoke`, `Cover`, `Instrumental` utótagok (zárójelben, szögletes zárójelben vagy kötőjel után) összevonásra kerülnek; csoportonként a **legrövidebb tiszta cím** marad meg.
  - **`CoverUrl`:** `album.cover_medium`, szigorúan csak `https://` séma (egyébként `null`).
  - **`AlreadyOn`:** mindig frissen számolva az esemény aktív szessziójára (`AP.fnNormalizeTrackKey` / `AfterpartyTrackNormalizer` logika, megegyezik az `Ap.SubmitWish` duplikátum-ellenőrzésével).
- **Rate limit (eszközönként, nem-DJ hívóknak):** alapértelmezett **`12` keresés / `10` perc** csúszó ablakban. Konfigurálható app settings: `ApMusicSearchRateLimitCount` (default `12`), `ApMusicSearchRateLimitWindowMinutes` (default `10`). Túllépéskor `429 Too Many Requests` + `Retry-After` header + `Code: "MusicSearchRateLimited"`.

Response (`200 OK`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "OK",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "OK" }],
  "Result2": {
    "EventId": 40,
    "Query": "Avicii Levels",
    "FromCache": false,
    "Items": [
      {
        "Artist": "Avicii",
        "Title": "Levels",
        "DurationSeconds": 199,
        "CoverUrl": "https://cdn-images.dzcdn.net/images/cover/abc123/250x250-000000-80-0-0.jpg",
        "ExternalId": "deezer:14879161",
        "AlreadyOn": "Setlist"
      }
    ]
  }
}
```

Response (`429 Too Many Requests` — rate limit):

```json
{
  "ReturnValue": -1,
  "ReturnDescription": "Túl sok zenei keresés rövid időn belül (max 12 / 10 perc). Próbáld újra később!",
  "Code": "MusicSearchRateLimited",
  "Result1": [{ "ReturnValue": -1, "ReturnDescription": "Túl sok zenei keresés rövid időn belül (max 12 / 10 perc). Próbáld újra később!" }],
  "Result2": {
    "Code": "MusicSearchRateLimited",
    "RetryAfterSeconds": 120,
    "Limit": 12,
    "WindowMinutes": 10
  }
}
```

Response (`503 Service Unavailable` — Deezer nem elérhető):

```json
{
  "ReturnValue": -1,
  "ReturnDescription": "A zenei kereső jelenleg nem elérhető. Próbáld újra később, vagy add meg kézzel a szám címét!",
  "Code": "MusicSearchUnavailable",
  "Result1": [{ "ReturnValue": -1, "ReturnDescription": "A zenei kereső jelenleg nem elérhető. Próbáld újra később, vagy add meg kézzel a szám címét!" }],
  "Result2": {
    "Code": "MusicSearchUnavailable"
  }
}
```

#### `GET /api/ap/youtube/search`

YouTube Data API v3 videókeresés Afterparty eseményhez (`AfterpartyYouTubeEndpoints.SearchAfterpartyYouTube`). **Kizárólag DJ / szervező / játékmester / sysadmin JWT-vel hívható** — vendég token és nem-DJ közönség JWT elutasításra kerül (`403 Forbidden`, `Code: "GuestYouTubeSearchDisabled"`).

- **Auth:**
  - `Authorization: Bearer <jwt>` — DJ / szervező / játékmester / sysadmin jogosultság az adott `eventId`-n (változatlan működés + 24h SQL cache).
  - AP Vendég token (`X-Ap-Guest-Token` / `Authorization: Bearer <guest-token>` / `?guestToken=`) vagy nem-DJ eseménytag JWT → **`403 Forbidden`, `Code: "GuestYouTubeSearchDisabled"`**.
  - Érvénytelen token → `401 Unauthorized`, nem eseménytag → `403 Forbidden`.
- **Query paraméterek:**
  - `eventId` *(kötelező)* — pozitív egész eseményazonosító.
  - `q` (alias: `query`, *kötelező*, max `200` karakter) — keresőkifejezés.
  - `maxResults` *(opcionális, alapértelmezett `10`, max `20`)* — találatok száma.
- **24 órás SQL cache:** normalizált lekérdezés (`trim`, többszörös szóköz összevonása, kisbetű) + `maxResults` alapján SQL gyorsítótár (`[AP].[YouTubeSearchCache]`, konfigurálható `ApYouTubeSearchCacheHours`, default `24`). Cache találat esetén nem hívja a YouTube Data API-t (`FromCache: true`), de az `AlreadyOn` jelző mindig frissen, az esemény aktuális állapota alapján számolódik.
- **YouTube kvóta / API hiba:** konfiguráció hiánya vagy YouTube kvóta kimerülése → `503 Service Unavailable` (upstream `429` esetén `429 Too Many Requests`), `Code: "YouTubeQuota"`.

Response (`200 OK`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "OK",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "OK" }],
  "Result2": {
    "EventId": 40,
    "Query": "Avicii Levels",
    "FromCache": false,
    "Items": [
      {
        "VideoId": "_ovdm2yX4MA",
        "Title": "Avicii - Levels",
        "Artist": "Avicii",
        "ParsedTitle": "Levels",
        "ChannelTitle": "AviciiOfficialVEVO",
        "DurationSeconds": 199,
        "Duration": "3:19",
        "ThumbnailUrl": "https://i.ytimg.com/vi/_ovdm2yX4MA/mqdefault.jpg",
        "AlreadyOn": "Setlist"
      }
    ]
  }
}
```

Response (`403 Forbidden` — vendég / nem-DJ hívó):

```json
{
  "ReturnValue": -1,
  "ReturnDescription": "Vendégként a YouTube keresés nem elérhető. Használd a katalógust vagy a zenei keresőt!",
  "Code": "GuestYouTubeSearchDisabled",
  "Result1": [{ "ReturnValue": -1, "ReturnDescription": "Vendégként a YouTube keresés nem elérhető. Használd a katalógust vagy a zenei keresőt!" }],
  "Result2": {
    "Code": "GuestYouTubeSearchDisabled"
  }
}
```

Megjegyzés: a `POST /api/ap/youtube/import-setlist` (MP3 letöltés + feltöltés) továbbra is **kizárólag DJ JWT**-vel hívható (vendég tokennel `401 Unauthorized`).

#### `GET /api/ap/catalog/lookups` *(Phase A)*

Korszak (`AP.CatalogEras`) és műfaj (`AP.CatalogGenres`) törzsadat-listák `SortOrder` szerint rendezve.

- **Auth:** nyílt olvasás (JWT nem kötelező).

Response (`200 OK`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "OK",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "OK" }],
  "Result2": {
    "Eras": [
      { "Code": "Retro", "LabelHu": "Retro", "SortOrder": 10 },
      { "Code": "Seventies", "LabelHu": "70-es évek", "SortOrder": 20 },
      { "Code": "Eighties", "LabelHu": "80-as évek", "SortOrder": 30 },
      { "Code": "Nineties", "LabelHu": "90-es évek", "SortOrder": 40 },
      { "Code": "TwoThousands", "LabelHu": "2000-es évek", "SortOrder": 50 },
      { "Code": "TwentyTens", "LabelHu": "2010-es évek", "SortOrder": 60 },
      { "Code": "TwentyTwenties", "LabelHu": "2020-as évek", "SortOrder": 70 }
    ],
    "Genres": [
      { "Code": "Pop", "LabelHu": "Pop", "SortOrder": 10 },
      { "Code": "Rock", "LabelHu": "Rock", "SortOrder": 20 },
      { "Code": "Dance", "LabelHu": "Dance", "SortOrder": 30 },
      { "Code": "HipHop", "LabelHu": "Hip-Hop", "SortOrder": 40 },
      { "Code": "RnB", "LabelHu": "R&B", "SortOrder": 50 },
      { "Code": "Metal", "LabelHu": "Metál", "SortOrder": 60 },
      { "Code": "Alternative", "LabelHu": "Alternatív", "SortOrder": 70 },
      { "Code": "Electronic", "LabelHu": "Elektronikus", "SortOrder": 80 },
      { "Code": "Latin", "LabelHu": "Latin", "SortOrder": 90 },
      { "Code": "Folk", "LabelHu": "Folk / Népzene", "SortOrder": 100 },
      { "Code": "Jazz", "LabelHu": "Jazz", "SortOrder": 110 },
      { "Code": "Other", "LabelHu": "Egyéb", "SortOrder": 120 }
    ]
  }
}
```

#### `GET /api/ap/catalog/{catalogTrackId}/playback-hint`

DJ előnézeti / lejátszási tipp egy adott `AP.CatalogTracks` elemhez (`catalogTrackId`: pozitív egész szám). Elsőbbségi sorrend:
1. Ha `AP.CatalogTracks.MediaBlobUrl` ki van töltve → azonnal `"SourceType": "Local"`, `"LocalFilePath": "<MediaBlobUrl>"`, `"MediaBlobUrl": "<MediaBlobUrl>"`, `"FromCache": true` (YouTube API hívás nélkül).
2. Különben ha `AP.CatalogTracks.YouTubeVideoId` cache ki van töltve → `"SourceType": "YouTube"`, `"YouTubeVideoId": "<id>"`, `"FromCache": true`.
3. Különben ha be van állítva az `ApYouTubeApiKey` (vagy `YouTubeApiKey`) környezeti változó, élőben feloldja a YouTube Data API v3 `search.list` segítségével és visszaírja a cache-be; találat hiányában `"SourceType": "Text"`.

- **Auth:** `Authorization: Bearer <jwt>` — DJ / szervező / játékmester (vagy sysadmin). Hiányzó/érvénytelen token → `401 Unauthorized`, nem DJ → `403 Forbidden`, nem található aktív katalógusszám → `404 Not Found`.
- **Query paraméterek (opcionális):**
  - `eventId` — opcionális eseményazonosító a DJ jogosultság eseményszintű ellenőrzéséhez (eszköz-token esetén kötelező és egyeznie kell a token `EventId` claimjével).

Response (`200 OK`, elsődleges `Local` MP3 katalógus blob):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "OK",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "OK" }],
  "Result2": {
    "CatalogTrackId": 1,
    "SourceType": "Local",
    "LocalFilePath": "https://eventjoyappteststorage.blob.core.windows.net/ap-media/catalog/1.mp3",
    "MediaBlobUrl": "https://eventjoyappteststorage.blob.core.windows.net/ap-media/catalog/1.mp3",
    "YouTubeVideoId": null,
    "FromCache": true
  }
}
```

Response (`200 OK`, fallback YouTube cache-ből vagy élő feloldással):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "OK",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "OK" }],
  "Result2": {
    "CatalogTrackId": 1,
    "SourceType": "YouTube",
    "LocalFilePath": null,
    "MediaBlobUrl": null,
    "YouTubeVideoId": "dQw4w9WgXcQ",
    "FromCache": true
  }
}
```

Response (`200 OK`, nincs `MediaBlobUrl`, nincs API kulcs vagy nincs YouTube találat):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "OK",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "OK" }],
  "Result2": {
    "CatalogTrackId": 1,
    "SourceType": "Text",
    "LocalFilePath": null,
    "MediaBlobUrl": null,
    "YouTubeVideoId": null,
    "FromCache": false
  }
}
```

#### `GET /api/ap/event/{eventId}/pool` *(Phase A)*

Az eseményhez összeállított DJ track pool (`AP.EventTrackPool`) lekérdezése `SortOrder ASC, PoolId ASC` sorrendben, katalógus-mezőkkel és `InSetlist` jelzéssel (ha az adott `CatalogTrackId` szerepel az esemény aktuális nyitott szessziójának setlistjében `Playing`/`Queued`/`Held`/`Played` státusszal).

- **Auth:** `Authorization: Bearer <jwt>` — DJ jogosultság az adott `eventId`-n (vagy sysadmin). Nem DJ → `403 Forbidden`, hiányzó/érvénytelen token → `401 Unauthorized`, nem létező esemény → `404 Not Found`.

Response (`200 OK`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "OK",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "OK" }],
  "Result2": {
    "EventId": 40,
    "SessionId": 1,
    "Items": [
      {
        "PoolId": 101,
        "CatalogTrackId": 1,
        "Artist": "Neoton Família",
        "Title": "Santa Maria",
        "IsHungarian": true,
        "EraCode": "Eighties",
        "EraLabelHu": "80-as évek",
        "GenreCode": "Pop",
        "GenreLabelHu": "Pop",
        "PopularityScore": 88,
        "SourceFileName": "Neoton Família - Santa Maria.mp3",
        "MediaBlobUrl": "https://eventjoyappteststorage.blob.core.windows.net/ap-media/catalog/1.mp3",
        "SortOrder": 1,
        "Notes": "Nyitó blokk",
        "CreatedAt": "2026-12-11T19:30:00+00:00",
        "InSetlist": false
      }
    ]
  }
}
```

#### `POST /api/ap/session/change`

Auth: `Authorization: Bearer <jwt>` (DJ vagy bejelentkezett eseménytag) VAGY AP Vendég token (`X-Ap-Guest-Token: <guest-token>` / `Authorization: Bearer <guest-token>` / `?guestToken=`, kizárólag a saját `EventId`-ra és csak `Ap.SetReaction`, `Ap.SubmitWish`, `Ap.SetWishVote`, `Ap.ToggleWishVote` akciókra; minden DJ akció `403 Forbidden`). Display token elutasítva `401`-gyel.
Közös kérés szerkezet:

```json
{
  "EventID": 40,
  "Action": "Ap.SetPlaying",
  "Payload": { "SetlistItemId": 10 }
}
```

**Akciók táblázata:**

| Action | Jogosultság | Payload | SignalR esemény |
|---|---|---|---|
| `Ap.EnsureSession` | DJ | `{ "Status"?: "Draft"\|"Active"\|"Paused", "AllowReactions"?: true, "AllowWishes"?: true, "AllowWishVotes"?: true, "MaxWishesPerUser"?: 3, "CrossfadeSeconds"?: 6 }` — visszaadja a nyitott szessziót, vagy újat hoz létre (`Ended` után is újat). | `Ap.State` |
| `Ap.UpdateSettings` | DJ | `{ "AllowReactions"?: bool, "AllowWishes"?: bool, "AllowWishVotes"?: bool, "MaxWishesPerUser"?: int, "CrossfadeSeconds"?: int\|null }` | `Ap.State` |
| `Ap.SetStatus` | DJ | `{ "Status": "Draft" \| "Active" \| "Paused" \| "Ended" }` — `Ended`-nél az épp `Playing` szám automatikusan `Played` lesz. | `Ap.State` (+ `Ap.Setlist`, ha `Playing` zárult) |
| `Ap.CreateTrack` | DJ | `{ "TrackId"?: 5, "Title": "Levels", "Artist"?: "Avicii", "Bpm"?: 126, "Genre"?: "House", "Era"?: "2010s", "EnergyScore"?: 90, "SourceType"?: "Local"\|"Spotify"\|"YouTube"\|"Text", "LocalFilePath"?: "https://<account>.blob.core.windows.net/ap-media/40/...", "Url"?: "https://...", "SpotifyTrackId"?: "...", "YouTubeVideoId"?: "...", "DurationSeconds"?: 199, "IsGlobal"?: false }` — `SourceType = "Local"` + `LocalFilePath` esetén csak az esemény `/ap-media/{EventID}/` vagy a globális `/ap-media/catalog/` EventJoy blob URL-je engedélyezett (SAS nélkül). | — |
| `Ap.AddTrackToSetlist` | DJ | `{ "TrackId": 5, "SortOrder"?: 2, "Locked"?: false }` VAGY inline track mezők (`Title`, `Artist`, `SourceType`, `LocalFilePath`, `Url`/`SpotifyTrackId`/`YouTubeVideoId`, `Bpm`, `Genre`, `Era`, `EnergyScore`, `DurationSeconds`). | `Ap.Setlist` |
| `Ap.ReorderSetlist` | DJ | `{ "OrderedItemIds": [10, 12, 11] }` VAGY `{ "Items": [{ "SetlistItemId": 12, "SortOrder": 2 }] }`. Zárolt (`Locked = true`) elem pozíciója nem módosítható feloldás nélkül. | `Ap.Setlist` |
| `Ap.SetPlaying` | DJ | `{ "SetlistItemId": 10 }` — az előzőleg `Playing` elem automatikusan `Played` állapotba kerül. | `Ap.Setlist` |
| `Ap.MarkPlayed` | DJ | `{ "SetlistItemId"?: 10, "AutoAdvance"?: false }` — `SetlistItemId` elhagyásakor az épp `Playing` elemet zárja; `AutoAdvance: true` elindítja a következő `Queued` elemet. | `Ap.Setlist` |
| `Ap.Skip` | DJ | `{ "SetlistItemId": 11, "AutoAdvance"?: false }` — `Locked = true` elem nem ugorható át. | `Ap.Setlist` |
| `Ap.SetHoldLock` (alias: `Ap.Hold`, `Ap.Lock`, `Ap.HoldLock`) | DJ | `{ "SetlistItemId": 11, "Hold"?: true\|false, "Locked"?: true\|false }` — `Hold: true` → `Held`, `Hold: false` → `Queued` (csak `Queued`/`Held` elemre). | `Ap.Setlist` |
| `Ap.DeleteSetlistItem` | DJ | `{ "SetlistItemId": 11 }` — `Playing` vagy `Locked = true` elem nem törölhető. | `Ap.Setlist` |
| `Ap.ClearSetlist` | DJ | `{}` — törli a nyitott szesszió összes `AP.SetlistItems` sorát (minden státusz, beleértve a `Playing`, `Locked`, `Played`, `Skipped` tételeket is); a kapcsolódó `AP.Wishes.ResolvedSetlistItemId` mezőket `NULL`-ra állítja (a kívánságok megmaradnak, `AP.TrackReactions` `ON DELETE CASCADE`). Visszatérés: `{ SessionId, StateVersion, DeletedCount }`. | `Ap.Setlist` |
| `Ap.AcceptWish` | DJ | `{ "WishId": 42, "TrackId"?: 5, "AutoResolve"?: true, "SortOrder"?: 3, "Title"?: "...", "Artist"?: "...", "LocalFilePath"?: "...", "Locked"?: false }` — elfogadja a `Pending` kívánságot és felveszi a setlistbe (`AcceptedFromWishId = WishId`). Explicit `TrackId` esetén a régi út változatlan. `TrackId` nélkül (`AutoResolve` alapértelmezett `true`): **(a)** katalógus-egyezés (`CatalogTrackId` vagy normalizált kulcs) + `MediaBlobUrl` → `SourceType: "Local"`, `LocalFilePath: <MediaBlobUrl>` (`AddCatalogToSetlist` logika); **(b)** különben `AP.Tracks` új sor `SourceType: "YouTube"`, `YouTubeVideoId: null`, `AudioSearchQuery: "{Artist} - {Title}"` (vagy csak `Title`), `LocalFilePath: null` a `ytsearch1:` audio workernek. | `Ap.Wish` + `Ap.Setlist` |
| `Ap.RejectWish` | DJ | `{ "WishId": 42 }` — `Pending` → `Rejected`. | `Ap.Wish` |
| `Ap.SetReaction` | Közönség (tag vagy AP vendég) | `{ "SetlistItemId": 10, "Value": "Like" \| "Dislike" \| null \| "Clear" }` — felhasználónként/eszközönként egy reakció; váltás felülírja az előzőt, `null`/`"Clear"` törli. Csak `Session.Status === "Active"` és `AllowReactions === true` esetén. | `Ap.Reaction` |
| `Ap.SubmitWish` | Közönség (tag vagy AP vendég) | `{ "Title": "Levels", "Artist"?: "Avicii", "CatalogTrackId"?: 2, "ExternalId"?: "deezer:14879161", "Source"?: "Catalog"\|"Deezer"\|"Manual" }` (visszafelé kompatibilis: `Query`/`RawQuery`/`Url`, `TrackId`, `YouTubeVideoId`/`VideoId`, `SpotifyTrackId`). `Title` kötelező `2..200` karakter (kivéve ha csak `CatalogTrackId`/legacy mező érkezik), `Artist` opcionális max `200` karakter. Szerveroldali trim, vezérlőkarakter- és HTML-tisztítás. `YouTubeVideoId` / `SpotifyTrackId` nélkül is elfogadott. Duplikátum-ellenőrzés aktív setlist (`Playing`/`Queued`/`Held`) és `Pending` kívánságlista ellen `ExternalId`, `YouTubeVideoId`, `SpotifyTrackId`, `TrackId`, `CatalogTrackId`, normalizált `artist+title` és előadó nélküli normalizált `title` alapján (`409 Conflict`, `Code: "AlreadyListed"`, `Where: "Setlist"\|"Wishlist"`). Limit: `MaxWishesPerUser` (alapértelmezett `3`, `Pending`+`Accepted` összesen, `Rejected` **nem** számít; `0` = korlátlan; túllépés → `400 Bad Request`, `Code: "WishLimit"`). Kezdő `LikeCount: 0, DislikeCount: 0, Score: 0, VoteCount: 0`. | `Ap.Wish` |
| `Ap.SetWishVote` | Közönség (tag vagy AP vendég) | `{ "WishId": 42, "Value": "Like" \| "Dislike" \| null }` (`"Clear"`/`"None"` is töröl). Felhasználónként/vendégenként egy szavazat (`AP.WishVotes.Value`); `Score = LikeCount - DislikeCount`, `VoteCount = Score` (lehet negatív). Engedélyezett `Pending` és `Accepted` (`Queued`/`Held`) kívánságokra. | `Ap.Wish` |
| `Ap.ToggleWishVote` *(kompatibilitási)* | Közönség (tag vagy AP vendég) | `{ "WishId": 42 }` — visszafelé kompatibilis `Like` toggle (`Like` → `null`, `null`/`Dislike` → `Like`). Válasza ugyanazt a bővített `{ LikeCount, DislikeCount, Score, VoteCount, MyVote }` szerkezetet adja. | `Ap.Wish` |
| `Ap.ImportCatalog` *(Phase A — **DJ-nek elavult Phase B1 óta**)* | Sysadmin *(DJ → `400`, elavult)* | `{ "Rows": [{ "Artist": "...", "Title": "...", "IsHungarian"?: true\|"igen"\|"magyar"\|1\|"HU", "Era"?: "80-as évek", "Genre"?: "Pop", "Popularity"?: 0..100\|null, "FileName"?: "ABBA - Dancing Queen.mp3" }], "Mode"?: "upsert"\|"skip" }` — **Phase B1 óta DJ jogosultsággal elutasítva (`ReturnValue: -1`, `400 Bad Request`), helyette a `POST /api/sysadmin/ap/catalog/import` végpont használandó.** Sysadmin JWT-vel visszafelé kompatibilis vékony wrapperként az `[AP].[spImportCatalog]` eljárást hívja. Visszatérés: `{ Imported, Skipped, Errors[] }`. | — |
| `Ap.AddCatalogToPool` *(Phase A)* | DJ | `{ "CatalogTrackId": 1, "SortOrder"?: 1, "Notes"?: "..." }` VAGY `{ "CatalogTrackIds": [1, 2], "Notes"?: "..." }` — idempotens (a már poolban lévő tételeket átugorja). Visszatérés: `{ EventId, AddedCount, SkippedCount, PoolIds[] }`. | — *(DJ GET-only pool refresh)* |
| `Ap.RemoveFromPool` *(Phase A)* | DJ | `{ "PoolItemId": 101 }` (alias: `PoolId`) VAGY `{ "CatalogTrackId": 1 }`. Visszatérés: `{ EventId, RemovedPoolItemId, CatalogTrackId }`. | — *(DJ GET-only pool refresh)* |
| `Ap.ReorderPool` *(Phase A)* | DJ | `{ "OrderedPoolItemIds": [102, 101] }` — az esemény pool sorrendjének frissítése (`1..N`). Visszatérés: `{ EventId, ReorderedCount }`. | — *(DJ GET-only pool refresh)* |
| `Ap.AddPoolToSetlist` *(Phase A + Step 1 Local primary)* | DJ | `{ "PoolItemId": 101, "SortOrder"?: 3, "Locked"?: false, "YouTubeVideoId"?: "dQw4w9WgXcQ" }` VAGY `{ "CatalogTrackId": 1, "SortOrder"?: 3, "Locked"?: false, "YouTubeVideoId"?: "dQw4w9WgXcQ" }` — nyitott szessziót igényel; ha `AP.CatalogTracks.MediaBlobUrl` ki van töltve → `SourceType = "Local"`, `LocalFilePath = MediaBlobUrl` (YouTube API kihagyva); különben YouTube feloldás (`Payload.YouTubeVideoId` → élő `ApYouTubeApiKey`/`YouTubeApiKey` keresés → `AP.CatalogTracks.YouTubeVideoId` cache + visszaírás) → `"YouTube"`, egyébként `"Text"`. | `Ap.Setlist` |
| `Ap.AddCatalogToSetlist` *(Phase A + Step 1 Local primary)* | DJ | `{ "CatalogTrackId": 2, "SortOrder"?: 4, "Locked"?: false, "YouTubeVideoId"?: "dQw4w9WgXcQ" }` — közvetlen katalógus → setlist shortcut (pool nélkül is); ugyanazt az elsőbbségi feloldást végzi (`MediaBlobUrl` → `SourceType: "Local"`, `LocalFilePath = MediaBlobUrl`, YouTube API kihagyva; különben `YouTube` fallback; egyébként `Text`). | `Ap.Setlist` |

**Request / Response JSON példák (`POST /api/ap/session/change`):**

1) `Ap.SetReaction` (Közönség):

```json
{
  "EventID": 40,
  "Action": "Ap.SetReaction",
  "Payload": { "SetlistItemId": 10, "Value": "Like" }
}
```

Response (`200 OK`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "Reakció mentve.",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "Reakció mentve." }],
  "Result2": {
    "SessionId": 1,
    "StateVersion": 15,
    "SetlistItemId": 10,
    "MyReaction": "Like",
    "LikeCount": 15,
    "DislikeCount": 1
  }
}
```

2) `Ap.SubmitWish` — siker (`200 OK`, Deezer / Catalog / Manual példa):

```json
{
  "EventID": 40,
  "Action": "Ap.SubmitWish",
  "Payload": {
    "Title": "Levels",
    "Artist": "Avicii",
    "ExternalId": "deezer:14879161",
    "Source": "Deezer"
  }
}
```

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "Kívánság beküldve!",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "Kívánság beküldve!" }],
  "Result2": {
    "SessionId": 1,
    "StateVersion": 16,
    "Wish": {
      "Id": 43,
      "SessionId": 1,
      "TrackId": null,
      "CatalogTrackId": null,
      "RawQuery": "Avicii - Levels",
      "SourceType": "Deezer",
      "ExternalId": "deezer:14879161",
      "SpotifyTrackId": null,
      "YouTubeVideoId": null,
      "RequestedByUserId": null,
      "RequestedByName": "Peti",
      "Status": "Pending",
      "LikeCount": 0,
      "DislikeCount": 0,
      "Score": 0,
      "VoteCount": 0,
      "ResolvedSetlistItemId": null,
      "CreatedAt": "2026-12-11T21:05:00+00:00",
      "TrackTitle": "Levels",
      "TrackArtist": "Avicii",
      "MyVote": null,
      "CanVote": true
    }
  }
}
```

3) `Ap.SubmitWish` — duplikált szám a setlisten vagy kívánságlistán (`409 Conflict`, `Code: "AlreadyListed"`):

```json
{
  "ReturnValue": -1,
  "ReturnDescription": "Ez a szám már szerepel a kívánságlistán — szavazz rá inkább!",
  "Code": "AlreadyListed",
  "Result1": [{ "ReturnValue": -1, "ReturnDescription": "Ez a szám már szerepel a kívánságlistán — szavazz rá inkább!" }],
  "Result2": {
    "Code": "AlreadyListed",
    "Where": "Wishlist",
    "ExistingWishId": 43,
    "ExistingSetlistItemId": null
  }
}
```

Setlist ütközés esetén `Where: "Setlist"`, `ExistingSetlistItemId: 12`, `ExistingWishId: 41 | null`, `ReturnDescription: "Ez a szám már szerepel a lejátszási listán!"`.

3b) `Ap.SubmitWish` — limit túllépés (`400 Bad Request`, `Code: "WishLimit"`, `Rejected` nem számít):

```json
{
  "ReturnValue": -1,
  "ReturnDescription": "Elérted a maximálisan beküldhető kívánságok számát ebben a szesszióban (3).",
  "Code": "WishLimit",
  "Result1": [{ "ReturnValue": -1, "ReturnDescription": "Elérted a maximálisan beküldhető kívánságok számát ebben a szesszióban (3)." }],
  "Result2": {
    "Code": "WishLimit",
    "MaxWishesPerUser": 3,
    "CurrentWishCount": 3
  }
}
```

4) `Ap.SetWishVote` (`200 OK`, és visszafelé kompatibilis `Ap.ToggleWishVote`):

```json
{
  "EventID": 40,
  "Action": "Ap.SetWishVote",
  "Payload": { "WishId": 43, "Value": "Like" }
}
```

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "Szavazat rögzítve.",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "Szavazat rögzítve." }],
  "Result2": {
    "SessionId": 1,
    "StateVersion": 17,
    "WishId": 43,
    "LikeCount": 5,
    "DislikeCount": 1,
    "Score": 4,
    "VoteCount": 4,
    "MyVote": "Like"
  }
}
```

5) `Ap.AcceptWish` (DJ, `200 OK`, `AutoResolve: true` — worker `AudioSearchQuery` sor):

```json
{
  "EventID": 40,
  "Action": "Ap.AcceptWish",
  "Payload": { "WishId": 43, "AutoResolve": true, "SortOrder": 2 }
}
```

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "Kívánság elfogadva és hozzáadva a setlisthez.",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "Kívánság elfogadva és hozzáadva a setlisthez." }],
  "Result2": {
    "SessionId": 1,
    "StateVersion": 18,
    "WishId": 43,
    "SetlistItemId": 12,
    "TrackId": 9,
    "CatalogTrackId": null,
    "SortOrder": 2,
    "SourceType": "YouTube",
    "LocalFilePath": null,
    "YouTubeVideoId": null,
    "AudioSearchQuery": "Avicii - Levels"
  }
}
```

Megjegyzés: ha a kívánság normalizált kulcsa egyezik egy `MediaBlobUrl`-lel rendelkező `AP.CatalogTracks` rekorddal, a válasz `SourceType: "Local"`, `LocalFilePath: "https://.../ap-media/catalog/<id>.mp3"`, `CatalogTrackId: <id>`, `AudioSearchQuery: null`. Ha `TrackId` explicit megadott, a meglévő `AP.Tracks` sort használja módosítás nélkül.

6) Szüneteltetett / lezárt szesszió közönség-mutáció elutasítása (`400 Bad Request`):

```json
{
  "ReturnValue": -1,
  "ReturnDescription": "Az afterparty jelenleg szünetel.",
  "Result1": [{ "ReturnValue": -1, "ReturnDescription": "Az afterparty jelenleg szünetel." }],
  "Result2": null
}
```

7) `Ap.ImportCatalog` *(Phase A, Phase B1 óta DJ-nek elavult — helyette `POST /api/sysadmin/ap/catalog/import`; sysadmin JWT-vel továbbra is `200 OK`)*:

```json
{
  "EventID": 40,
  "Action": "Ap.ImportCatalog",
  "Payload": {
    "Mode": "upsert",
    "Rows": [
      {
        "Artist": "ABBA",
        "Title": "Dancing Queen",
        "IsHungarian": false,
        "Era": "70-es",
        "Genre": "Pop",
        "Popularity": 95,
        "FileName": "ABBA - Dancing Queen.mp3"
      },
      {
        "Artist": "Neoton Família",
        "Title": "Santa Maria",
        "IsHungarian": "igen",
        "Era": "80-as évek",
        "Genre": "Pop",
        "Popularity": 88,
        "FileName": "Neoton Família - Santa Maria.mp3"
      }
    ]
  }
}
```

Sor séma (`Payload.Rows[]`):
- `Artist` *(kötelező, `string`, max 250)*
- `Title` *(kötelező, `string`, max 250)*
- `IsHungarian` *(opcionális, alapértelmezett `false`; elfogadott igaz értékek: `true`/`1`/`igen`/`magyar`/`HU` stb.)*
- `Era` *(opcionális, alias: `EraCode`; korszak kód vagy magyar/alias megnevezés)*
- `Genre` *(opcionális, alias: `GenreCode`; műfaj kód vagy magyar/alias megnevezés)*
- `Popularity` *(opcionális, alias: `PopularityScore`; `0..100` egész szám vagy `null` → `AP.CatalogTracks.PopularityScore`; `upsert` módban csak akkor írja felül, ha a sorban megadott)*
- `FileName` *(opcionális, alias: `SourceFileName`; `string | null`, max 260 karakter, pontos mp3 fájlnév a SetList mappában → `AP.CatalogTracks.SourceFileName`; `upsert` módban csak akkor írja felül, ha a sorban nem üres érték megadott)*

Response (`200 OK`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "Katalógus import befejezve.",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "Katalógus import befejezve." }],
  "Result2": {
    "Imported": 2,
    "Skipped": 0,
    "Errors": []
  }
}
```

8) `Ap.AddCatalogToPool` / `Ap.ReorderPool` / `Ap.RemoveFromPool` *(Phase A, DJ — `200 OK`)*:

```json
{
  "EventID": 40,
  "Action": "Ap.AddCatalogToPool",
  "Payload": { "CatalogTrackIds": [1, 2], "Notes": "Nyitó blokk" }
}
```

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "Katalógusszám(ok) hozzáadva az esemény pooljához.",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "Katalógusszám(ok) hozzáadva az esemény pooljához." }],
  "Result2": {
    "EventId": 40,
    "AddedCount": 2,
    "SkippedCount": 0,
    "PoolIds": [101, 102]
  }
}
```

9) `Ap.AddPoolToSetlist` / `Ap.AddCatalogToSetlist` *(Phase A + Step 1 Local primary, DJ — `200 OK`, SignalR `Ap.Setlist`)*:

Request (`Ap.AddPoolToSetlist` — ha `MediaBlobUrl` jelen van a katalógusban, elsődlegesen `Local` MP3 blob-ként veszi fel és a YouTube API-t nem hívja):

```json
{
  "EventID": 40,
  "Action": "Ap.AddPoolToSetlist",
  "Payload": {
    "PoolItemId": 101,
    "SortOrder": 3,
    "Locked": false
  }
}
```

Response (`Ap.AddPoolToSetlist`, `200 OK` — elsődleges `Local` MP3 blob; hiányában `YouTube` fallback vagy `"SourceType": "Text"`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "Pool szám hozzáadva a setlisthez.",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "Pool szám hozzáadva a setlisthez." }],
  "Result2": {
    "SessionId": 1,
    "StateVersion": 19,
    "SetlistItemId": 15,
    "TrackId": 22,
    "CatalogTrackId": 1,
    "PoolItemId": 101,
    "SortOrder": 3,
    "SourceType": "Local",
    "LocalFilePath": "https://eventjoyappteststorage.blob.core.windows.net/ap-media/catalog/1.mp3",
    "MediaBlobUrl": "https://eventjoyappteststorage.blob.core.windows.net/ap-media/catalog/1.mp3",
    "YouTubeVideoId": null
  }
}
```

Request (`Ap.AddCatalogToSetlist` — `MediaBlobUrl` hiányában opcionális `YouTubeVideoId` felülírással):

```json
{
  "EventID": 40,
  "Action": "Ap.AddCatalogToSetlist",
  "Payload": {
    "CatalogTrackId": 2,
    "SortOrder": 4,
    "Locked": false
  }
}
```

Response (`Ap.AddCatalogToSetlist`, `200 OK`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "Katalógusszám hozzáadva a setlisthez.",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "Katalógusszám hozzáadva a setlisthez." }],
  "Result2": {
    "SessionId": 1,
    "StateVersion": 20,
    "SetlistItemId": 16,
    "TrackId": 23,
    "CatalogTrackId": 2,
    "SortOrder": 4,
    "SourceType": "Local",
    "LocalFilePath": "https://eventjoyappteststorage.blob.core.windows.net/ap-media/catalog/2.mp3",
    "MediaBlobUrl": "https://eventjoyappteststorage.blob.core.windows.net/ap-media/catalog/2.mp3",
    "YouTubeVideoId": null
  }
}
```

Megjegyzés: ha az `AP.CatalogTracks.MediaBlobUrl` mező ki van töltve, a backend kihagyja a YouTube Data API hívást és `SourceType: "Local"`, `LocalFilePath: <MediaBlobUrl>` értékkel veszi fel a számot. Ha `MediaBlobUrl` üres és `Payload.YouTubeVideoId` nincs megadva, a backend `ApYouTubeApiKey` (fallback: `YouTubeApiKey`) segítségével keres (ha a katalógus `YouTubeVideoId` cache üres), és találatnál visszaírja az `AP.CatalogTracks.YouTubeVideoId` oszlopba. Ha egyik sem elérhető, hiba nélkül `"SourceType": "Text"`, `"LocalFilePath": null`, `"MediaBlobUrl": null`, `"YouTubeVideoId": null` készül.

10) `Ap.ClearSetlist` *(DJ — `200 OK`, SignalR `Ap.Setlist`)*:

Request:

```json
{
  "EventID": 40,
  "Action": "Ap.ClearSetlist",
  "Payload": {}
}
```

Response (`200 OK`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "Setlist kiürítve.",
  "Result1": [{ "ReturnValue": 1, "ReturnDescription": "Setlist kiürítve." }],
  "Result2": {
    "SessionId": 1,
    "StateVersion": 21,
    "DeletedCount": 12
  }
}
```

Response (`400 Bad Request` — nincs nyitott szesszió):

```json
{
  "ReturnValue": -1,
  "ReturnDescription": "Nincs nyitott afterparty szesszió.",
  "Result1": [{ "ReturnValue": -1, "ReturnDescription": "Nincs nyitott afterparty szesszió." }],
  "Result2": null
}
```

### Support tickets

#### `GET /api/tickets/metadata`

Jegy típusok a user portalhoz.

#### `GET /api/tickets`

`Tickets[]`: `TicketID`, `Subject` / `Title`, `Description`, `Category` / `TypeName`, `StatusID`, `StatusName`, `IsClosedState`, `TargetVersion`, `createdAt`, `updatedAt`.

#### `GET /api/tickets/{ticketId}`

A lista sora plusz kommentek: `CommentID`, `CommentText`, `UserID`, `AuthorFirstName`, `AuthorLastName`, `AuthorIsSysadmin`, `IsSystemMessage`, `createdAt`.

#### `POST /api/tickets`

A kliens PascalCase és camelCase kulcsot is küld:

```json
{
  "ticketTypeId": 1,
  "TicketTypeID": 1,
  "title": "Cím",
  "Title": "Cím",
  "description": "Szöveg",
  "Description": "Szöveg",
  "body": "Szöveg",
  "Body": "Szöveg"
}
```

Response id: `TicketID` / `ticketId` / `id`.

#### `POST /api/tickets/{ticketId}/comments`

A szöveg több kulcson megy: `body`, `Body`, `comment`, `Comment`, `commentText`, `CommentText`, `message`, `Message`.

#### `POST /api/tickets/{ticketId}/withdraw`

Body: `{}`.

### Logs és app verzió

#### `POST /api/logs/error`

```json
{
  "source": "Frontend",
  "severity": "Error",
  "urlOrAction": "/my-events",
  "errorMessage": "hiba",
  "stackTrace": null,
  "contextPayload": {},
  "clientInfo": {
    "userAgent": "",
    "language": "hu",
    "screenResolution": "390x844",
    "vueVersion": "3.3.4"
  }
}
```

`severity`: `Warning` | `Error` | `Fatal`.

#### `GET /api/app/versions`

`arraybuffer` válasz, a kliens szövegként dekódolja a verziólistát.

### Sysadmin

Lapozott listák közös válasza:

```json
{ "Data": [], "TotalCount": 0 }
```

A kliens `Data` / `Items` és `TotalCount` kulcsot olvas.

#### `GET /api/sysadmin/dashboard`

Query: `days` (üres string = nincs ablak).

```json
{
  "ErrorLogCount": 0,
  "DataChangeLogCount": 0,
  "OpenTicketsCount": 0,
  "InProgressTicketsCount": 0,
  "NewEventsCount": 0,
  "TotalActiveEventsCount": 0,
  "NewUsersCount": 0,
  "TotalUsersCount": 0,
  "EmailsSentSuccessfully": 0,
  "EmailsFailed": 0
}
```

#### `GET /api/sysadmin/users`

Query: `search`, `skip`, `take`. Sor: `Id` / `UserID`, `EmailAddress`, `FirstName`, `LastName`, `StatusID`, `IsSysadmin`, `createdAt`, `updatedAt`.

#### `PUT /api/sysadmin/users/{userId}`

```json
{ "FirstName": "Anna", "LastName": "Kiss", "StatusID": 1, "IsSysadmin": false }
```

#### `DELETE /api/sysadmin/users/{userId}/tokens`

Nincs body.

#### `POST /api/sysadmin/users/{userId}/impersonate`

Response: `{ "Token": "<jwt>" }`.

#### `GET /api/sysadmin/tickets`

Query a lista szűrői. Sor: `TicketID`, `ReporterUserID`, `ReporterFirstName`, `ReporterLastName`, `ReporterEmail`, `Subject`, `Description`, `Category`, `StatusID`, `StatusName`, `IsClosedState`, `TargetVersion`, `createdAt`, `updatedAt`.

#### `GET /api/sysadmin/tickets/masterdata`

`Statuses[]`: státusz id és név. `Flows[]`: engedett státuszváltások.

#### `GET /api/sysadmin/tickets/{ticketId}`

A lista sora + `Comments[]`: `CommentID`, `CommentText`, `UserID`, `AuthorFirstName`, `AuthorLastName`, `AuthorIsSysadmin`, `IsSystemMessage`, `createdAt`.

#### `PUT /api/sysadmin/tickets/{ticketId}/status`

```json
{ "StatusID": 2, "TargetVersion": "1.0.4" }
```

`TargetVersion` csak akkor megy, ha a hívó adja.

#### `POST /api/sysadmin/tickets/{ticketId}/comments`

```json
{ "CommentText": "válasz" }
```

#### `GET /api/sysadmin/logs/error`

Query: `search`, `source`, `userId`, `from`, `to`, `skip`, `take`. Sor: `ErrorID`, `UserID`, `UserName` / `FirstName`+`LastName`, `Source`, `Severity`, `UrlOrAction`, `ErrorMessage`, `StackTrace`, `ContextPayload_JSON`, `CreatedAt`.

#### `GET /api/sysadmin/logs/data-change`

Query: `tableName`, `userId`, `from`, `to`, `skip`, `take`. Sor: `LogID`, `TableName`, `RecordID`, `UserID`, `UserName`, `ActionType`, `OldData_JSON`, `NewData_JSON`, `CreatedAt`.

#### `GET /api/sysadmin/dictionaries`

`Tables[]` és mezőnevek a magyar felirathoz.

#### `GET /api/sysadmin/versions`

Verziók és `Items`.

#### `POST /api/sysadmin/versions`

```json
{
  "VersionID": 0,
  "VersionNumber": "1.0.4",
  "ReleaseDate": "2026-12-11",
  "Summary": null,
  "ActiveFlg": true,
  "Items": [{
    "ItemID": 0,
    "TicketID": null,
    "InternalReference": null,
    "ExternalReference": null,
    "Description": "szöveg",
    "ActiveFlg": true
  }]
}
```

`VersionID` / `ItemID` 0 = új sor.

#### `GET /api/sysadmin/olimpub/kabalas`

Minden kabala, az inaktív is (`[OP].[spAdminListKabala]`). Sor mezők: `id`, `Name`, `ActiveFlg`, `TeamCount`, `ManifestKey` (`string | null`, a CDN manifest kulcsa — sysadmin tölti ki, nincs automatikus seed), `Assets[]` (`Slot` `profile` | `full`, `Kind` `image` | `animation`, `BlobUrl`, `Mime`, `SizeInBytes`).

#### `GET /api/sysadmin/olimpub/kabalas/upload-url`

Write SAS, EventID nélkül, nem ír `OP.Media` sort. Válasz: `SasUrl`, `BlobUrl`.

#### `POST /api/sysadmin/olimpub/kabalas`

Kabala mentés: név, `ActiveFlg`, `Assets` a feltöltött `BlobUrl`-ökkel.

#### `GET /api/sysadmin/ap/catalog` *(Afterparty Phase B1)*

Globális Afterparty Zenetár (`AP.CatalogTracks`) sysadmin böngészése, keresése, rendezése és lapozása `EventID` megkötés nélkül (SQL: `[AP].[spSearchCatalog]` `@IsSysadmin = 1`-gyel; Phase B1 migráció: [scripts/ap-afterparty-sysadmin-catalog-b1.sql](../scripts/ap-afterparty-sysadmin-catalog-b1.sql)).

- **Auth:** `Authorization: Bearer <sysadmin-jwt>` (`JwtValidator.IsSysadmin` kötelező; nem sysadmin vagy érvénytelen token → `403 Forbidden`; nincs eszköz-token `EventID` korlátozás).
- **Query paraméterek (mind opcionális):**
  - `q` (alias: `query`) — szöveges keresés előadóra, címre, `"Artist - Title"`, korszak/műfaj magyar megnevezésre.
  - `era` — `AP.CatalogEras.Code` szűrő (`Retro` | `Seventies` | `Eighties` | `Nineties` | `TwoThousands` | `TwentyTens` | `TwentyTwenties`).
  - `genre` — `AP.CatalogGenres.Code` szűrő (`Pop` | `Rock` | `Dance` | `HipHop` | `RnB` | `Metal` | `Alternative` | `Electronic` | `Latin` | `Folk` | `Jazz` | `Other`).
  - `hungarian` — `true` | `false` | `all` (alapértelmezett: `all`; `1`/`0` is elfogadott).
  - `sort` — `artist` (alapértelmezett: `Artist ASC, Title ASC, Id ASC`) | `popularity` (`PopularityScore DESC`, `NULL` a végén, majd `Artist ASC, Title ASC, Id ASC`). Érvénytelen érték → `400 Bad Request`.
  - `skip` — lapozási eltolás (alapértelmezett: `0`, min `0`).
  - `take` — oldalméret (alapértelmezett: `50`, max `200`).
  - `eventId` — opcionális eseményazonosító kizárólag az `InEventPool` (`boolean`) jelzőhöz; elhagyásakor az `InEventPool` kulcs nem szerepel a sorokban. Nem létező `eventId` → `404 Not Found`.

Response (`200 OK`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "OK",
  "Data": {
    "Total": 2,
    "Items": [
      {
        "Id": 2,
        "Artist": "Queen",
        "Title": "Don't Stop Me Now",
        "IsHungarian": false,
        "EraCode": "Seventies",
        "EraLabelHu": "70-es évek",
        "GenreCode": "Rock",
        "GenreLabelHu": "Rock",
        "PopularityScore": 96,
        "SourceFileName": "Queen - Don't Stop Me Now.mp3",
        "MediaBlobUrl": "https://eventjoyappteststorage.blob.core.windows.net/ap-media/catalog/2.mp3"
      },
      {
        "Id": 1,
        "Artist": "Neoton Família",
        "Title": "Santa Maria",
        "IsHungarian": true,
        "EraCode": "Eighties",
        "EraLabelHu": "80-as évek",
        "GenreCode": "Pop",
        "GenreLabelHu": "Pop",
        "PopularityScore": 88,
        "SourceFileName": "Neoton Família - Santa Maria.mp3",
        "MediaBlobUrl": "https://eventjoyappteststorage.blob.core.windows.net/ap-media/catalog/1.mp3"
      }
    ]
  }
}
```

#### `GET /api/sysadmin/ap/catalog/lookups` *(Afterparty Phase B1)*

Korszak (`AP.CatalogEras`) és műfaj (`AP.CatalogGenres`) törzsadatok sysadmin felülethez (`[AP].[spGetCatalogLookups]`).

- **Auth:** `Authorization: Bearer <sysadmin-jwt>` (nem sysadmin vagy érvénytelen token → `403 Forbidden`).

Response (`200 OK`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "OK",
  "Data": {
    "Eras": [
      { "Code": "Retro", "LabelHu": "Retro", "SortOrder": 10 },
      { "Code": "Seventies", "LabelHu": "70-es évek", "SortOrder": 20 },
      { "Code": "Eighties", "LabelHu": "80-as évek", "SortOrder": 30 },
      { "Code": "Nineties", "LabelHu": "90-es évek", "SortOrder": 40 },
      { "Code": "TwoThousands", "LabelHu": "2000-es évek", "SortOrder": 50 },
      { "Code": "TwentyTens", "LabelHu": "2010-es évek", "SortOrder": 60 },
      { "Code": "TwentyTwenties", "LabelHu": "2020-as évek", "SortOrder": 70 }
    ],
    "Genres": [
      { "Code": "Pop", "LabelHu": "Pop", "SortOrder": 10 },
      { "Code": "Rock", "LabelHu": "Rock", "SortOrder": 20 },
      { "Code": "Dance", "LabelHu": "Dance", "SortOrder": 30 },
      { "Code": "HipHop", "LabelHu": "Hip-Hop", "SortOrder": 40 },
      { "Code": "RnB", "LabelHu": "R&B", "SortOrder": 50 },
      { "Code": "Metal", "LabelHu": "Metál", "SortOrder": 60 },
      { "Code": "Alternative", "LabelHu": "Alternatív", "SortOrder": 70 },
      { "Code": "Electronic", "LabelHu": "Elektronikus", "SortOrder": 80 },
      { "Code": "Latin", "LabelHu": "Latin", "SortOrder": 90 },
      { "Code": "Folk", "LabelHu": "Folk / Népzene", "SortOrder": 100 },
      { "Code": "Jazz", "LabelHu": "Jazz", "SortOrder": 110 },
      { "Code": "Other", "LabelHu": "Egyéb", "SortOrder": 120 }
    ]
  }
}
```

#### `POST /api/sysadmin/ap/catalog/import` *(Afterparty Phase B1)*

Globális Afterparty törzskatalógus (`AP.CatalogTracks`) közvetlen sysadmin importja `EventID` nélkül (`[AP].[spImportCatalog]` saját tranzakcióval).

- **Auth:** `Authorization: Bearer <sysadmin-jwt>` (nem sysadmin vagy érvénytelen token → `403 Forbidden`).

Request body (`application/json`):

```json
{
  "Mode": "upsert",
  "Rows": [
    {
      "Artist": "ABBA",
      "Title": "Dancing Queen",
      "IsHungarian": false,
      "Era": "70-es",
      "Genre": "Pop",
      "Popularity": 95,
      "FileName": "ABBA - Dancing Queen.mp3"
    },
    {
      "Artist": "Neoton Família",
      "Title": "Santa Maria",
      "IsHungarian": "igen",
      "Era": "80-as évek",
      "Genre": "Pop",
      "Popularity": 88,
      "FileName": "Neoton Família - Santa Maria.mp3"
    }
  ]
}
```

Mezők:
- `Mode` *(opcionális, alapértelmezett `"skip"`)*: `"upsert"` | `"skip"`. Érvénytelen érték → `400 Bad Request`.
- `Rows` *(kötelező tömb)*: soronként `Artist` *(kötelező, max 250)*, `Title` *(kötelező, max 250)*, `IsHungarian?` *(alapértelmezett `false`; `true`/`1`/`igen`/`magyar`/`HU` stb.)*, `Era?` *(alias: `EraCode`; korszak kód vagy magyar/alias név)*, `Genre?` *(alias: `GenreCode`; műfaj kód vagy magyar/alias név)*, `Popularity?` *(alias: `PopularityScore`; `0..100` egész vagy `null`)*, `FileName?` *(alias: `SourceFileName`; max 260 karakter)*. Egyediség kulcsa `Artist + Title` (`ActiveFlg = 1`); `upsert` módban a `PopularityScore` és `SourceFileName` csak akkor íródik felül, ha a sorban megadott.

Response (`200 OK`):

```json
{
  "ReturnValue": 1,
  "ReturnDescription": "Katalógus import befejezve.",
  "Data": {
    "Imported": 2,
    "Skipped": 0,
    "Errors": []
  }
}
```

Hibás sorok esetén a válasz `200 OK` marad a hibalistával (`Errors[]`: `{ RowIndex, Artist, Title, Error }`). Szerkezeti hiba (pl. hiányzó `Rows` vagy érvénytelen `Mode`) → `400 Bad Request`:

```json
{
  "ReturnValue": -1,
  "ReturnDescription": "Érvénytelen Mode érték (upsert vagy skip engedélyezett).",
  "Data": null
}
```

---

## 2. Azure SignalR Realtime Events

A kliens nem hív `hub.invoke`-ot. Minden kliens→szerver parancs a fenti REST-en megy (`POST /api/event/change`, `POST /api/op/game/change`, `POST /api/ap/session/change`, `POST /api/signalr/join`).

Irány: **Server -> Client**. A hub method neve az akció neve. A JSON lehet a change boríték, vagy csak a payload. A kliens mindkettőt elfogadja (`parseChangeMessage`).

```json
{
  "Action": "Event.SetStatus",
  "EventID": 40,
  "ToStatusID": 3,
  "PrevStatusID": 2
}
```

A `Payload` objektum, ha külön jön, összefésülődik. Több argumentum és JSON-string argumentum is összefésülődik.

46 feliratkozott method (`SIGNALR_LIVE_ACTIONS`) plusz a `Pta.SetPlayerGrouping`, amit a protocol minden invocationt továbbad az appliernek, akkor is, ha nincs előre `connection.on`. Összesen 47 alkalmazott esemény. További 10 szállítási alias ugyanerre a borítékra van kötve, saját payload nélkül: `Receive`, `ReceiveChange`, `EventChange`, `Notify`, `Send`, `Broadcast`, `Change`, `LiveChange`, `ReceiveNotification`, `ReceiveEventChange`.

### Event — Server -> Client

| Event | Payload, amit a kliens alkalmaz |
|---|---|
| `Event.SetStatus` | `EventID`, `ToStatusID` vagy `EventStatusID` vagy `ToStatusName` / `SName`, opcionális `PrevStatusID` |
| `EventUser.SetStatus` | `ToStatusID`, `EventUserID` vagy `EventUserUID` vagy `EventUserIDs`, opcionális `PrevStatusID` |
| `EventUser.Apply` | `EventID` kötelező, a payload a jelentkező sora |
| `EventUser.Remove` | `EventUserID` |
| `EventUser.PatchContact` | `EventID`, `Action`, `Payload`: `EventUserID`, `LastName`, `FirstName`, `Email`, `Phone`. A `[EJ].[spChangeEvent]` a kérés payloadját visszhangozza. Célcsoport a `EJ.tblEventActionRule` szerint; ha a szabálysor hiányzik, `organizer`, `contributor`, `participant` és `gamer`. |

### ProfitAbility — Server -> Client

| Event | Payload |
|---|---|
| `Pta.ReplaceDraw` | `EventID`. Asztalos adatlapon a kliens utána `GET /api/event/userdata/{id}`. Különben a payload `Desks` / `Rounds` / `Players` / `Schedules` |
| `Pta.SeatFinal` | `EventID`. Adatlapon GET userdata követi |
| `Pta.SetScoreCount` | `EventPlayerID`, `ScoreCountFlg` |
| `Pta.SetPlayerGrouping` | `EventID`, `EventUserID`, és a küldött `OrganizationName` / `TeamName` / `RegionName` / `CompanyName` |
| `Pta.SetSpecialPrizeWinner` | Célcsoport: `event_{id}_gamer`. Boríték: `EventID`, `Action`, `Payload`: `PrizeKind` (`surprise` vagy `weighted`), `WinnerEventPlayerID`. |
| `Pta.SetRoundStatus` | `EventRoundID` (vagy `RoundID`), `ToStatusID` |
| `Pta.CloseRound` | ugyanaz. Eredmény / Seat nem megy a játékosnak |
| `Pta.PublishRound` | ugyanaz. Személyes `Seat` / `Player` csak a user-csatornán; ha a payload tartalmazza, a kliens felfedi és újratölti a sheetet |
| `Pta.SetDeskResults` | `EventID`, `EventRoundDeskID`, `Seats[]` (`PlayerID`, `Amount`, `OnTrack`, `Position`, `ResultPoint`). Játékos szerep eldobja, amíg nincs publikálva |
| `Pta.ClaimDesk` | `EventID`, `EventRoundDeskID`, `GameMasterUserID` |
| `Pta.PatchDesk` | `EventID`, `EventRoundDeskID`, opcionális `PhotoUrl`, `SName` |
| `Pta.Reset` | `EventID`, `ToStatusID` |
| `Pta.ShowDisplay` | `EventID`, `State`, `View`, `Scope`, `RoundId`, `GroupKey`, `Place`, `Paused`, díjnál `PrizeKind`, `WinnerId` |

Csoportok: `event_{EventID}_organizer`, `event_{EventID}_contributor`, `event_{EventID}_participant`, `event_{EventID}_gamer`, `event_{EventID}_user_{EventUserID}`, TV: `event_{EventID}_display`.

### OlimPub — Server -> Client

Minden `Op.*` ping az olimpub store `notePing` függvényébe megy. Közös mezők, ha a szerver küldi: `EventID`, `Glyph`, `AnswerCount` / `SubmittedCount`, `RosterCount`, `Hold` / `ClockHold`, `RemainingMs` (kliens által preferált kanonikus maradék idő ms-ben; aliasok: `ClockLeftMs` / `LeftMs` — `LeftMs` aliasok a `CastDisplay` bemeneten és korábbi akcióknál maradnak, `Op.StartClock`/`Op.PauseQuestion` nem küld felesleges `LeftMs` duplikátumot), `AnswerStartedAtUtc`, `TeamID`, `TeamName`, `Nickname`, `EventUserID`, `MemberCount`, `Online`, `Face`, `ClockPhase`, `Correct` / `CorrectFlg`, `DisplayID`, `StateVersion`.

| Event | Mit olvas a kliens a pingből |
|---|---|
| `Op.StartQuestion` | start: `AnswerCount` nullázás, `EventQuestionID`, kérdéslap (`Prompt`, `TypeCode`, `TimeSec`, `Options`, `Answers`, `Matches`, `Categories`). `_gamer` és `_display` csoportokban `order`/`match`/`category` esetén a szerver determinisztikusan kevert (`eventId + questionId` seed) opciósorrendet küld (`SortIndex: 1..N`, DB `id` megőrzéssel); `_gamemaster` / `_organizer` a kanonikus sorrendet kapja. |
| `Op.StartClock` | Kanonikus payload (gyökér + `Payload`): `EventQuestionID`, `ActiveEventQuestionID`, `RoundID`, `Screen: "question"`, `QuestionStatus: "active"`, `StartedAtUtc`, `AnswerStartedAtUtc` (ISO-8601 UTC), `TimeSec`, `ClockPaused: false`, `Hold: false`, `ClockHold: false`, `RemainingMs` (`int`, `[0, TimeSec * 1000]` közé szorítva; friss indításkor `TimeSec * 1000` — kliens által preferált), `ClockLeftMs` (opcionális duplikátum, `RemainingMs`-sel azonos kanonikus érték; `LeftMs` nélkül), `StateVersion`. |
| `Op.StartRound` | start |
| `Op.StopQuestion` | `EventQuestionID`, `LeftMs`, `Screen: "question"`, `QuestionStatus: "stopped"` — **nem** interlude ping; recap mentés `tblEventQuestionRecap`-ba (lásd fenti `Op.ShowInterlude` / `StopQuestion` megjegyzés). |
| `Op.ReopenQuestion` | `EventQuestionID` (ugyanaz a csoportfüggő opciókeverés, mint `Op.StartQuestion`) |
| `Op.PauseQuestion` | Kanonikus payload (gyökér + `Payload`, `Op.PauseClock` azonos): `EventQuestionID`, `Hold` (`boolean`), `ClockHold` (`boolean`, `Hold`-dal azonos), `ClockPaused` (`boolean`), `RemainingMs` (`int`, `[0, TimeSec * 1000]` közé szorítva; `Hold = true` szünetnél a megfagyasztott/mentett maradék idő, `Hold = false` folytatásnál a `DATEADD` / `AnswerStartedAtUtc` újraszámítás utáni szerver szerinti maradék idő — kliens ezt használja), `ClockLeftMs` (opcionális duplikátum, `RemainingMs`-sel azonos érték; nincs felesleges `LeftMs` duplikátum — a `LeftMs` aliasok `CastDisplay`-nél maradnak mint eddig), `AnswerStartedAtUtc` (ISO-8601 UTC; `Hold = false` folytatáskor az újraszámított UTC időbélyeg), `StateVersion`. |
| `Op.NextQuestion` | `EventQuestionID` (ugyanaz a csoportfüggő opciókeverés, mint `Op.StartQuestion`) |
| `Op.CloseRound` | `RoundID` |
| `Op.ResetRound` | `RoundID` |
| `Op.EventReset` | Teljes esemény-visszaállítás (`Op.ResetEvent` akció után). Célcsoportok: `_gamer`, `_gamemaster`, `_organizer`, `_display` (kiegészítve `Op.ConnectionsChanged` pinggel `_gamemaster` és `_organizer` felé). Payload: `{ "Action": "Op.EventReset", "EventID": 40, "StateVersion": 15, "Payload": { "EventID": 40, "StateVersion": 15 } }`. |
| `Op.ResetExtra` | extra játék törlése |
| `Op.PublishRound` | `RoundID` |
| `Op.ShowLobby` | Kanonikus payload (gyökér + `Payload`): `Screen: "lobby"`, `Face: "lobby"`, `StateVersion`, `Teams[]`, opcionális `Next: { No, Total, TypeCode }` (ha a kérés `Payload.Next` vagy gyökér `Next` mezőben küldte; bemeneti aliasok: `next`, `no`, `total`, `typeCode`, `Type`, `type`). Mind a `ScreenJson`/`DisplayCast`, mind a SignalR ping gyökere és `Payload`-ja tartalmazza a `Next` objektumot. |
| `Op.ShowTopics` | Kanonikus payload (gyökér + `Payload`): `Screen: "topics"`, `Face: "topics"`, `Kind` (bemeneti alias: `kind`), `StateVersion`, `Topics[]` (`RoundID` kanonikus név; bemeneti aliasok: `topics`, `RoundId`, `roundId`). |
| `Op.ShowDraw` | Kanonikus payload (gyökér + `Payload`): `Screen: "draw"`, `Face: "draw"`, `Kind`, `WinnerRoundID`, `WinnerTitle`, `StateVersion`, `Topics[]` (bemeneti aliasok: `kind`, `topics`, `WinnerRoundId`, `winnerRoundId`, `winnerTitle`, `RoundId`, `roundId`). Hiányzó/üres nyertes esetén a szerver egyszer sorsol, elmenti `ScreenJson`/`DisplayCast`-ba, és minden kliens azonos `WinnerRoundID` + `WinnerTitle` párost kap (nincs kliensoldali `Math.random()` függőség). |
| `Op.ShowInterlude` | Vastag kanonikus payload (mint `Op.CastDisplay`): gyökér + `Payload` — `Screen: "interlude"`, `Face: "interlude"`, `StateVersion`, `EventQuestionID`, `QuestionID`, `RoundID`, `SortIndex`, `QuestionNo`, `RoundQuestionCount`, `TopicName`, `TypeCode`, `TypeLabel`, `CorrectAnswerText` (`string \| null`), `ShowCorrect` (JSON `boolean`), extra ágon `Kind: "extra"`, `ExtraQuestionID`, `FastestRecordBroken`, `Next.ExtraQuestionID` (QM kliens: extra hívás csak Párbaj; színpad körökön nem), párosított `Now` és `AllTime` objektumok (`SubmittedTotal`, `CorrectTotal`, `CorrectPct`, `FastestElapsedSec`, `FastestNickname`, `FastestTeamName`, `Fastest`, `Reactions: { Heart, Laugh, Fire, Sad, Poop }`, `ReactHeart..ReactPoop`), plusz lapos kompatibilitási mezők (`AnsweredCount`, `CorrectCount`, `CorrectPct`, `RosterCount`, `Fastest*`, `Global*`, `Next*`, `NextTypeLabel`, `Reactions[]`, `TopReaction`, `ComputedAtUtc`). `no_options` no-op (nincs ping). Célcsoportok: `_gamer`, `_gamemaster`, `_organizer`, `_display`. |
| `Op.ShowLeaderboard` | Vastag kanonikus payload (gyökér + `Payload`; gyökérben `State: "leaderboard"` is): `Screen: "results"`, `Face: "results"`, `Board`, `RoundID` (duplikált `RoundId` nélkül!), `ExtraGameId`, `Title` (ha a requestben szerepelt), `StateVersion`, `Rows[]` (`[{ Name, Team, Points, PreviousPoints, Place }]` sorrend szerint; `Team` a `shadow` boardnál a játékos kabala/csapatneve ha van, csapat-boardoknál `""`; `PreviousPoints` a `MERGE` utáni `tblDisplayBoard` érték). A `Rows[]` a `ScreenJson` és `DisplayCast.PayloadJson` mezőkbe is belekerül. Bemeneti aliasok: `board`, `RoundId`, `roundId`, `extraGameId`, `ExtraGameID`, `title`. **Kizárólag `Op.ShowLeaderboard` futtat `tblDisplayBoard` `MERGE`-et.** |
| `Op.CastDisplay` | Vastag ping (GET nélkül renderelhető) — a teljes normalizált `DisplayCast.PayloadJson` objektum a gyökérben ÉS `Payload` alatt is (extra strip nélkül), kötelező meta mezőkkel kiegészítve (`Action`, `EventID`, `Face`, `Screen`, `StateVersion`) és régi aliasok duplikálása nélkül: `RoundID` (alias: `RoundId`, `roundId`), `EventQuestionID` (alias: `EventQuestionId`, `QuestionId`), `ClockPhase` (`play`/`paused`/`read`/`done`), `ClockHold`, `Hold`, `ClockLeftMs` (alias: `clockLeftMs`, `LeftMs`, `leftMs` — `LeftMs` duplikátum nem megy ki!), `ClockTotalMs`, `MosaicTipName` (alias: `mosaicTipName`, `TipName`, `tipName`, `Nickname`, `nickname`), `MosaicTipTeam` (alias: `mosaicTipTeam`, `TipTeam`, `tipTeam`, `TeamName`, `teamName`), `MosaicBlocked`, `MosaicOutTeamIds` (JSON tömb, nem string; alias: `mosaicOutTeamIds`), valamint a `Face`-hez tartozó teljes tartalom (`question`: `Prompt`, `Title`, `Type`, `Answers[]`, `Matches[]`, `Categories[]`, `MediaUrl`, `TimeSec`, `SortLabel`, `AnswerCount`, `RosterCount`, `ShowCorrect`, `Corrects[]`, `CorrectText`; `results`: `Board`, `Rows[]`, `Title`, `Reveal*`, `PodiumStep`; `lobby`: `Teams[]`, `Next`; `topics`/`draw`: `Kind`, `Topics[]`, `WinnerRoundID`, `WinnerTitle`; `rules`: `Title`, `Subtitle`, `Variant`, `Tiles[]`, `Scoring`, opcionális `Flow[]` — elavult tolerált: `Sections[]`, `Step`, `StepCount`; `join`/`idle`: `Face`/`Screen`/`Title`). Óra-only frissítésnél (`Face = "question"`, `Prompt`/`Rows`/`Teams`/`Topics`/`Title` nélkül) a clock/mozaik mezők mennek ki, a TV a meglévő commandra merge-el. **`Face = "results"` NEM futtat `tblDisplayBoard` `MERGE`-et** (csak `Op.ShowLeaderboard`). |
| `Op.SubmitAnswer` | célcsoportok: `_gamemaster`, `_organizer`, `_display` (NEM megy `_gamer`-re). Payload: `{ "Action": "Op.SubmitAnswer", "EventID": 40, "EventQuestionID": 101, "StateVersion": 12, "AnswerCount": 5, "RosterCount": 24, "Payload": { "EventQuestionID": 101, "StateVersion": 12, "AnswerCount": 5, "RosterCount": 24 } }` — `Correct`, `Ratio` és választott opció nélkül. |
| `Op.React` | célcsoportok: `_gamemaster`, `_organizer`, `_display` (NEM megy `_gamer`-re). Payload: `{ "Action": "Op.React", "EventID": 40, "Glyph": "👏", "StateVersion": 12, "Payload": { "Glyph": "👏", "StateVersion": 12 } }` (`Glyph`) |
| `Op.Penalty` | büntetés ping |
| `Op.SetCurrent` | `Current` |
| `Op.JoinTeam` | célcsoportok: `_gamer`, `_gamemaster`, `_organizer`, `_display`. Delta payload: `{ "Action": "Op.JoinTeam", "EventID": 40, "TeamID": 3, "EventUserID": 120, "Nickname": "Anna", "MemberCount": 4, "Online": true, "StateVersion": 13, "Payload": { "TeamID": 3, "EventUserID": 120, "Nickname": "Anna", "MemberCount": 4, "Online": true, "StateVersion": 13 } }`. `MemberCount`: a csapat aktív létszáma a belépés után; `Online`: presence alapján (`tblTeamMember.LastSeenUtc` az utolsó 3 percen belül, belépéskor `true`). |
| `Op.LeaveTeam` | célcsoportok: `_gamer`, `_gamemaster`, `_organizer`, `_display`. Delta payload: `{ "Action": "Op.LeaveTeam", "EventID": 40, "TeamID": 3, "EventUserID": 120, "Nickname": "Anna", "MemberCount": 3, "Online": false, "StateVersion": 14, "Payload": { "TeamID": 3, "EventUserID": 120, "Nickname": "Anna", "MemberCount": 3, "Online": false, "StateVersion": 14 } }`. `TeamID`: az elhagyott csapat azonosítója (`null`, ha nem volt csapatban); `MemberCount`: az elhagyott csapat aktív létszáma távozás után (`0`, ha `TeamID` `null`); `Online`: `false` (a tag kikerül az aktív csapatrosterből). |
| `Op.ClearTeamMembers` | üres payload = mindenki; különben `EventUserID` |
| `Op.DisconnectDisplays` | `DisplayID` vagy null = mind |
| `Op.ConnectionsChanged` | a kapcsolatok képernyő újratölt |
| `Op.AdjustTeam` | `TeamID` és a korrekció mezői |
| `Op.MosaicJudge` | `Correct` / `CorrectFlg`, `TeamID` |
| `Op.MosaicBuzz` | `Hold: true`, `LeftMs`, `TeamID`, `TeamName`, `Nickname`, `EventUserID` |
| `Op.StartExtra` | extra start |
| `Op.StopExtra` | extra stop |
| `Op.StartExtraQuestion` | `ExtraQuestionID`, `Correct` reset |
| `Op.StopExtraQuestion` | `ExtraQuestionID` |
| `Op.SetPlayerFace` | `Face` |
| `Op.Presence` | `EventUserID`, `Nickname`, online jelzés |

Olimpub csoportok: `event_{EventID}_organizer`, `event_{EventID}_gamemaster`, `event_{EventID}_gamer`, `event_{EventID}_display`. Nincs `contributor`, `participant` és `user_{id}` csatorna.

**Vastag SignalR payload sémák (`Op.ShowLeaderboard` és `Op.CastDisplay`):**

`Op.ShowLeaderboard` (minden mező a gyökérben és `Payload` alatt is; `RoundID`, `ExtraGameId`, `Title` elmarad, ha `null`):

```json
{
  "EventID": 40,
  "Action": "Op.ShowLeaderboard",
  "State": "leaderboard",
  "Screen": "results",
  "Face": "results",
  "Board": "quiz",
  "RoundID": 5,
  "Title": "1. forduló állása",
  "StateVersion": 18,
  "Rows": [
    { "Name": "Piros", "Team": "", "Points": 12.0, "PreviousPoints": 8.0, "Place": 1 },
    { "Name": "Kék", "Team": "", "Points": 9.5, "PreviousPoints": 9.5, "Place": 2 }
  ],
  "Payload": {
    "Screen": "results",
    "Face": "results",
    "Board": "quiz",
    "RoundID": 5,
    "Title": "1. forduló állása",
    "StateVersion": 18,
    "Rows": [
      { "Name": "Piros", "Team": "", "Points": 12.0, "PreviousPoints": 8.0, "Place": 1 },
      { "Name": "Kék", "Team": "", "Points": 9.5, "PreviousPoints": 9.5, "Place": 2 }
    ]
  }
}
```

`Op.CastDisplay` — teljes vastag ping (pl. `Face: "question"`, a DB-be mentett teljes normalizált objektum a gyökérben és `Payload` alatt is + kötelező meta):

```json
{
  "Action": "Op.CastDisplay",
  "EventID": 40,
  "Face": "question",
  "Screen": "question",
  "StateVersion": 19,
  "RoundID": 5,
  "EventQuestionID": 101,
  "Title": "Történelem",
  "Prompt": "Melyik évben volt a mohácsi csata?",
  "SortLabel": "3 / 10",
  "Type": "single",
  "Answers": ["1526", "1456", "1848", "1956"],
  "Matches": [],
  "Categories": [],
  "MediaUrl": "",
  "TimeSec": 30,
  "ClockPhase": "play",
  "ClockHold": false,
  "Hold": false,
  "ClockLeftMs": 30000,
  "ClockTotalMs": 30000,
  "Nonce": 1733900000000,
  "Payload": {
    "Face": "question",
    "Screen": "question",
    "StateVersion": 19,
    "RoundID": 5,
    "EventQuestionID": 101,
    "Title": "Történelem",
    "Prompt": "Melyik évben volt a mohácsi csata?",
    "SortLabel": "3 / 10",
    "Type": "single",
    "Answers": ["1526", "1456", "1848", "1956"],
    "Matches": [],
    "Categories": [],
    "MediaUrl": "",
    "TimeSec": 30,
    "ClockPhase": "play",
    "ClockHold": false,
    "Hold": false,
    "ClockLeftMs": 30000,
    "ClockTotalMs": 30000,
    "Nonce": 1733900000000
  }
}
```

`Op.CastDisplay` — óra-only / mozaik ping (`Face: "question"`, tartalommezők nélkül — TV a meglévő commandra merge-eli):

```json
{
  "Action": "Op.CastDisplay",
  "EventID": 40,
  "Face": "question",
  "Screen": "question",
  "StateVersion": 20,
  "RoundID": 5,
  "EventQuestionID": 101,
  "ClockPhase": "paused",
  "ClockHold": true,
  "Hold": true,
  "ClockLeftMs": 12500,
  "ClockTotalMs": 30000,
  "MosaicTipName": "Anna",
  "MosaicTipTeam": "Piros",
  "MosaicBlocked": false,
  "MosaicOutTeamIds": [4, 7],
  "Payload": {
    "Face": "question",
    "Screen": "question",
    "StateVersion": 20,
    "RoundID": 5,
    "EventQuestionID": 101,
    "ClockPhase": "paused",
    "ClockHold": true,
    "Hold": true,
    "ClockLeftMs": 12500,
    "ClockTotalMs": 30000,
    "MosaicTipName": "Anna",
    "MosaicTipTeam": "Piros",
    "MosaicBlocked": false,
    "MosaicOutTeamIds": [4, 7]
  }
}
```

### Afterparty — Server -> Client

Az Afterparty modul az Azure Service Bus (`channel = "signalr"`) → `SignalRRouterFunction` → `eventHub` csatornát használja. Minden payload verziózott (`StateVersion`) és vastag/teljes sorokat tartalmaz, így a klienseknek **nem kell** SignalR esemény hatására `GET /api/ap/event/{eventId}` hívást indítaniuk (GET-vihar elkerülése; csak `StateVersion` rés vagy újracsatlakozás esetén szükséges resync).

**Csoportok (`POST /api/signalr/join`):**

- **DJ pult (Szervező / Játékmester / DJ):** `event_{EventID}_gamemaster` — a `SignalREndpoints.cs` mind az `IsOrganizer`, mind az `IsGameMaster` (beleértve a `dj` kódot/nevet) szerepet engedélyezi erre a csoportra, és nincs automatikus csoport-beágyazás. A szerver **NEM** publikál egyszerre `_organizer` és `_gamemaster` csoportra is (dupla kézbesítés elkerülése).
- **Közönség (bejelentkezett, `device-join` ÉS Afterparty vendég token):** `event_{EventID}_participant` — minden aktív `EJ.tblEventUser` ÉS minden érvényes `AP.Guests` vendég token (`X-Ap-Guest-Token` / `Authorization: Bearer <guest-token>` / `?guestToken=`) jogosult rá (kizárólag a saját esemény `_participant` csoportjára), és nem ír felesleges Olimpub presence rekordokat.
- **Kivetítő (Display):** `event_{EventID}_display` — `X-Pta-Display-Token` (vagy DJ/szervező JWT) hitelesítéssel. Megkapja az `Ap.State`, `Ap.Setlist` (`NowPlaying`, `NextUp`, `Setlist`, `RecentlyPlayed`), `Ap.Wish` és `Ap.Reaction` eseményeket; `LocalFilePath` minden nem-`_gamemaster` csoportban (`_participant`, `_display`) `null`.

**Események:**

| Event | Célcsoportok | Mikor megy ki | Kliens frissítési szabály |
|---|---|---|---|
| `Ap.State` | `_gamemaster`, `_participant`, `_display` | `Ap.EnsureSession`, `Ap.UpdateSettings`, `Ap.SetStatus` | `Session` objektum cseréje + `StateVersion` frissítése. |
| `Ap.Setlist` | `_gamemaster`, `_participant`, `_display` | `Ap.AddTrackToSetlist`, `Ap.AddPoolToSetlist`, `Ap.AddCatalogToSetlist`, `Ap.ReorderSetlist`, `Ap.SetPlaying`, `Ap.MarkPlayed`, `Ap.Skip`, `Ap.SetHoldLock`, `Ap.DeleteSetlistItem`, `Ap.ClearSetlist`, `Ap.AcceptWish`, `Ap.SetStatus(Ended)` | `NowPlaying`, `NextUp`, `Setlist[]`, `RecentlyPlayed[]` cseréje; a kliens a helyi `MyReaction` / `MyWishVote` térképét megőrzi `SetlistItem.Id` alapján! `LocalFilePath` kizárólag `_gamemaster`-ben van kitöltve (`_participant` és `_display` esetén `null`). |
| `Ap.Wish` | `_gamemaster`, `_participant`, `_display` | `Ap.SubmitWish`, `Ap.SetWishVote`, `Ap.ToggleWishVote`, `Ap.AcceptWish`, `Ap.RejectWish` | `Wish` sor upsert/eltávolítása `Id` alapján (`ChangeType`: `"Created"` \| `"Voted"` \| `"Accepted"` \| `"Rejected"`), majd újrarendezés `Score DESC, CreatedAt ASC, Id ASC` szerint. A kliens a saját `MyVote` (`"Like"` \| `"Dislike"` \| `null`) értékét megőrzi (és saját `Ap.SetWishVote`/`Ap.ToggleWishVote` HTTP válaszából frissíti). |
| `Ap.Reaction` | `_gamemaster`, `_participant`, `_display` | `Ap.SetReaction` | Az érintett `SetlistItemId` (`NowPlaying` / `NextUp` / `Setlist[]` / `RecentlyPlayed[]`) `LikeCount` és `DislikeCount` mezőjének helyben frissítése. |

**SignalR payload példák:**

1) `Ap.State`:

```json
{
  "Action": "Ap.SetStatus",
  "EventID": 40,
  "SessionId": 1,
  "StateVersion": 15,
  "Session": {
    "Id": 1,
    "EventId": 40,
    "Status": "Active",
    "AllowReactions": true,
    "AllowWishes": true,
    "AllowWishVotes": true,
    "MaxWishesPerUser": 3,
    "CrossfadeSeconds": 6,
    "StateVersion": 15,
    "CreatedAt": "2026-12-11T20:00:00+00:00",
    "StartedAt": "2026-12-11T20:05:00+00:00",
    "EndedAt": null,
    "UpdatedAt": "2026-12-11T20:05:00+00:00"
  }
}
```

2) `Ap.Setlist`:

```json
{
  "Action": "Ap.SetPlaying",
  "EventID": 40,
  "SessionId": 1,
  "StateVersion": 16,
  "ChangedSetlistItemId": 10,
  "NowPlaying": {
    "Id": 10,
    "SessionId": 1,
    "TrackId": 5,
    "SortOrder": 1,
    "Status": "Playing",
    "LikeCount": 14,
    "DislikeCount": 1,
    "Locked": false,
    "AcceptedFromWishId": null,
    "StartedAt": "2026-12-11T20:58:00+00:00",
    "PlayedAt": null,
    "CreatedAt": "2026-12-11T20:01:00+00:00",
    "Title": "Levels",
    "Artist": "Avicii",
    "Bpm": 126,
    "Genre": "House",
    "Era": "2010s",
    "EnergyScore": 90,
    "SourceType": "Local",
    "LocalFilePath": null,
    "SpotifyTrackId": null,
    "YouTubeVideoId": null,
    "AudioSearchQuery": null,
    "DurationSeconds": 199,
    "WishLikeCount": null,
    "WishDislikeCount": null,
    "WishScore": null,
    "WishVoteCount": null
  },
  "NextUp": {
    "Id": 11,
    "SessionId": 1,
    "TrackId": 8,
    "SortOrder": 2,
    "Status": "Queued",
    "LikeCount": 3,
    "DislikeCount": 0,
    "Locked": false,
    "AcceptedFromWishId": 41,
    "Title": "One More Time",
    "Artist": "Daft Punk",
    "SourceType": "Spotify",
    "LocalFilePath": null,
    "AudioSearchQuery": null,
    "WishLikeCount": 7,
    "WishDislikeCount": 1,
    "WishScore": 6,
    "WishVoteCount": 6
  },
  "Setlist": [ ... ],
  "RecentlyPlayed": [ ... ]
}
```

3) `Ap.Wish`:

```json
{
  "Action": "Ap.SetWishVote",
  "EventID": 40,
  "SessionId": 1,
  "StateVersion": 17,
  "ChangeType": "Voted",
  "Wish": {
    "Id": 43,
    "SessionId": 1,
    "TrackId": null,
    "CatalogTrackId": null,
    "RawQuery": "Avicii - Levels",
    "SourceType": "Deezer",
    "ExternalId": "deezer:14879161",
    "SpotifyTrackId": null,
    "YouTubeVideoId": null,
    "RequestedByUserId": 9,
    "RequestedByName": "Anna",
    "Status": "Pending",
    "LikeCount": 8,
    "DislikeCount": 1,
    "Score": 7,
    "VoteCount": 7,
    "ResolvedSetlistItemId": null,
    "ResolvedSetlistStatus": null,
    "CreatedAt": "2026-12-11T21:05:00+00:00",
    "TrackTitle": null,
    "TrackArtist": null,
    "TrackBpm": null,
    "TrackGenre": null,
    "TrackEra": null,
    "TrackEnergyScore": null,
    "CanVote": true
  }
}
```

4) `Ap.Reaction`:

```json
{
  "Action": "Ap.SetReaction",
  "EventID": 40,
  "SessionId": 1,
  "StateVersion": 18,
  "SetlistItemId": 10,
  "LikeCount": 15,
  "DislikeCount": 1
}
```

**Phase A — Event track pool frissítési szabály (SignalR):**

- Phase A-ban **nincs külön `Ap.Pool` SignalR esemény**. A DJ kliens a pool mutációk (`Ap.AddCatalogToPool`, `Ap.RemoveFromPool`, `Ap.ReorderPool`) sikeres válasza után közvetlenül `GET /api/ap/event/{eventId}/pool` hívással frissíti a listát (DJ GET-only refresh).
- A poolból vagy közvetlenül a katalógusból setlistbe felvett tételek (`Ap.AddPoolToSetlist`, `Ap.AddCatalogToSetlist`) a fenti `Ap.Setlist` eseményt publikálják (`Action: "Ap.AddPoolToSetlist"` vagy `"Ap.AddCatalogToSetlist"`; `MediaBlobUrl` esetén `"SourceType": "Local"`, `_gamemaster` csoportban `"LocalFilePath": "https://<account>.blob.core.windows.net/ap-media/catalog/<id>.mp3"`, `_participant`/`_display` csoportban `"LocalFilePath": null`; különben YouTube fallback vagy `"SourceType": "Text"`).

5) `Ap.Setlist` (`Ap.AddPoolToSetlist` / `Ap.AddCatalogToSetlist` kiváltásakor, `_gamemaster` nézet elsődleges `Local` MP3 katalógus blobbal):

```json
{
  "Action": "Ap.AddPoolToSetlist",
  "EventID": 40,
  "SessionId": 1,
  "StateVersion": 19,
  "ChangedSetlistItemId": 15,
  "NowPlaying": null,
  "Setlist": [
    {
      "Id": 15,
      "SessionId": 1,
      "TrackId": 22,
      "SortOrder": 3,
      "Status": "Queued",
      "LikeCount": 0,
      "DislikeCount": 0,
      "Locked": false,
      "AcceptedFromWishId": null,
      "StartedAt": null,
      "PlayedAt": null,
      "CreatedAt": "2026-12-11T21:10:00+00:00",
      "Title": "Santa Maria",
      "Artist": "Neoton Família",
      "Bpm": null,
      "Genre": "Pop",
      "Era": "80-as évek",
      "EnergyScore": null,
      "SourceType": "Local",
      "LocalFilePath": "https://eventjoyappteststorage.blob.core.windows.net/ap-media/catalog/1.mp3",
      "SpotifyTrackId": null,
      "YouTubeVideoId": null,
      "AudioSearchQuery": null,
      "DurationSeconds": null,
      "WishVoteCount": null
    }
  ],
  "RecentlyPlayed": []
}
```

6) `Ap.Setlist` (`Ap.ClearSetlist` kiváltásakor — üres setlist, explicit `null` kulcsokkal minden célcsoportban):

```json
{
  "Action": "Ap.ClearSetlist",
  "EventID": 40,
  "SessionId": 1,
  "StateVersion": 21,
  "ChangedSetlistItemId": null,
  "NowPlaying": null,
  "NextUp": null,
  "Setlist": [],
  "RecentlyPlayed": []
}
```
