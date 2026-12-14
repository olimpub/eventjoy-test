/**
 * Ideiglenes feature flag: a DJ pulton (ApMixerConsole) ne látszódjon YouTube előnézet / YT UI.
 * Az apDeck YouTube útvonalai megmaradnak, a YT tételek a háttérben továbbra is kezelhetők;
 * a kívánságoknál a „YouTube keresés” csak beszerzési útvonal (import → Local blob).
 */
export const AP_HIDE_YT_UI = true;

/**
 * Ideiglenes: Spotify Connect panel / forrás rejtése a DJ UI-n (deck logika megmarad).
 */
export const AP_HIDE_SPOTIFY_UI = true;

/**
 * YouTube keresés -> setlist: a szerver (Azure IP) a YouTube bot-védelme miatt nem tud MP3-at letölteni.
 * false: a találat YouTube ID-vel mentődik (AP.Tracks) és a setlistre kerül; a hangot a lokális
 * `scripts/fetch-ap-event-audio.ps1` tölti le és tölti fel utólag (SourceType -> Local).
 * true: régi viselkedés (szerveroldali yt-dlp import).
 */
export const AP_YT_IMPORT_VIA_SERVER = false;
