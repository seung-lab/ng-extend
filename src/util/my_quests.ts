/**
 * The signed in player's Quest count, for the Quest Achievements (Ames
 * 2026-12-05). The same number the profile and the Quests leaderboard show:
 * public.ew_player_quests adds up ew_quest_board's rows under the player's
 * display name or username (supabase-quest-achievements.sql), and the server
 * reads the same function before it announces one in chat.
 *
 * A Cilia Quest reaches the count when the server next copies the lab's sheet,
 * so after a Quest the count is read again a little later, twice.
 */
import { ref } from 'vue';

/** null until read; a failed read leaves the last good value. */
export const myQuests = ref<number | null>(null);

let reading: Promise<void> | null = null;
export function refreshMyQuests(userId: string | null | undefined): Promise<void> {
  if (!userId) return Promise.resolve();
  if (reading) return reading;
  reading = (async () => {
    try {
      const { supabase } = await import('../supabase');
      const { data, error } = await supabase.rpc('ew_player_quests', { p_user: userId });
      if (!error && typeof data === 'number' && Number.isFinite(data)) myQuests.value = data;
    } catch { /* keep the last good value */ } finally { reading = null; }
  })();
  return reading;
}
