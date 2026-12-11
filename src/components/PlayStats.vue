<script setup lang="ts">
/**
 * PlayStats.vue: the numbers on a Play menu tile (Ames 2026-12-10): a bar of
 * done out of total, the player's own line with Resume when they have one in
 * hand, and the "How it works" link that opens the tile's words. Styles are
 * in PlayButton.vue with the card's own. See util/play_stats.ts.
 */
import { computed } from 'vue';
import type { ModeStats } from '../util/play_stats';

const props = defineProps<{ s?: ModeStats; howOpen?: boolean; canPlay?: boolean; hasHow?: boolean }>();
defineEmits<{ (e: 'resume'): void; (e: 'how'): void }>();

const n = (v: number | null | undefined) => (v ?? 0).toLocaleString('en-US');
const pct = computed(() => props.s?.total ? Math.min(100, Math.round(((props.s.done || 0) / props.s.total) * 100)) : 0);
const hasBar = computed(() => !!props.s && !!props.s.total && props.s.done != null);
const you = computed(() => {
  const s = props.s;
  if (s?.mineLine) return s.mineLine;
  if (!s || (s.mineDone == null && s.mineNow == null)) return '';
  const parts: string[] = [];
  if (s.mineDone) parts.push(`${n(s.mineDone)} done`);
  if (s.mineNow) parts.push(`${n(s.mineNow)} in progress` + (s.mineStep ? ` (${s.mineStep})` : ''));
  if (parts.length) return 'You: ' + parts.join(', ');
  return s.mineDone === 0 ? "You haven't tried this yet" : '';
});
</script>

<template>
  <span class="nge-play-stats">
    <template v-if="hasBar">
      <span class="nge-play-bar" role="img" :aria-label="pct + ' percent done'"><i :style="{ width: pct + '%' }"></i></span>
      <span class="nge-play-barlab"><span><b>{{ n(s?.done) }}</b> done</span><span>{{ pct }}%</span><span><b>{{ n(s?.total) }}</b> total</span></span>
    </template>
    <span v-if="you || hasHow" class="nge-play-you">
      <span>{{ you }}</span>
      <button v-if="hasHow" type="button" class="nge-play-how" :aria-expanded="howOpen ? 'true' : 'false'" @click.stop="$emit('how')">{{ howOpen ? 'Hide how it works' : 'How it works' }}</button>
      <button v-if="s?.mineNow && canPlay" type="button" class="nge-play-resume" title="Back to the one you have in hand" @click.stop="$emit('resume')">Resume</button>
    </span>
    <span v-if="s?.open === 0" class="nge-play-opt-note">All done for now. More cells soon.</span>
  </span>
</template>
