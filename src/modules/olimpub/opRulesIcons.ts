/**
 * OlimPub kivetítő „Játékszabály” plakát — Material Symbols helyett inline SVG (MDI path).
 * A payload továbbra is `sym_r_*` neveket hordozhat; a megjelenítő itt képezi SVG-re.
 */
import {
  mdiAccountGroup,
  mdiArrowRight,
  mdiBookOpen,
  mdiCancel,
  mdiCellphone,
  mdiCheckCircle,
  mdiCircleMedium,
  mdiClipboardText,
  mdiDice5,
  mdiDramaMasks,
  mdiEqual,
  mdiEye,
  mdiFencing,
  mdiGavel,
  mdiGamepadVariant,
  mdiHeadQuestion,
  mdiHelpCircle,
  mdiLightningBolt,
  mdiMicrophone,
  mdiNoteEdit,
  mdiPodium,
  mdiScoreboard,
  mdiStar,
  mdiTimer,
  mdiTrendingDown,
  mdiTrophy,
  mdiViewGrid,
} from '@quasar/extras/mdi-v7';

/** sym_r_* → @quasar/extras/mdi-v7 SVG path (Quasar QIcon `name`). */
const SYM_TO_MDI: Record<string, string> = {
  sym_r_groups: mdiAccountGroup,
  sym_r_smartphone: mdiCellphone,
  sym_r_timer: mdiTimer,
  sym_r_grid_view: mdiViewGrid,
  sym_r_gavel: mdiGavel,
  sym_r_mic: mdiMicrophone,
  sym_r_theater_comedy: mdiDramaMasks,
  sym_r_sports_esports: mdiGamepadVariant,
  sym_r_bolt: mdiLightningBolt,
  sym_r_check_circle: mdiCheckCircle,
  sym_r_trending_down: mdiTrendingDown,
  sym_r_cancel: mdiCancel,
  sym_r_star: mdiStar,
  sym_r_scoreboard: mdiScoreboard,
  sym_r_casino: mdiDice5,
  sym_r_help: mdiHelpCircle,
  sym_r_emoji_events: mdiTrophy,
  sym_r_assignment: mdiClipboardText,
  sym_r_equal: mdiEqual,
  sym_r_arrow_forward: mdiArrowRight,
  sym_r_quiz: mdiHeadQuestion,
  sym_r_swords: mdiFencing,
  sym_r_edit_note: mdiNoteEdit,
  sym_r_menu_book: mdiBookOpen,
  sym_r_visibility: mdiEye,
  sym_r_leaderboard: mdiPodium,
};

export function resolveOpRulesIcon(name: string): string {
  const key = name == null ? '' : String(name).trim();
  if (!key) return key;
  const mapped = SYM_TO_MDI[key];
  if (mapped) return mapped;
  /* Ismeretlen `sym_r_*` név: semleges SVG pont, ne a ligatúra-szöveg (font nélkül nyers név látszana). */
  if (key.startsWith('sym_r_') || key.startsWith('sym_')) return mdiCircleMedium;
  return key;
}