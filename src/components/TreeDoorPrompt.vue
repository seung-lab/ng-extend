<script setup lang="ts">
/**
 * The tree's share link: what the Dataset button opens there (Ames 2026-12-04:
 * "clicking data: fly holiday tree should bring up a pop-up that says jump to
 * the mouse tree, and then ... request early access to citizen science project
 * Pyr, where players have mapped cells like these"). The datasets themselves
 * need a sign in, so this is the way on from the tree: to the other tree, or
 * to the sign up on connectome.quest.
 *
 * It wears the holiday lights card's look (HolidayLightsPrompt.vue's styles).
 * Opened by a click, so it takes no turn in the popup queue. Escape or a click
 * outside closes it.
 */
import { onMounted, onBeforeUnmount } from 'vue';
import { MENORAH_VIEW } from '../util/neuron_lights';
import { FOREST_VIEW } from '../util/forest';
const props = defineProps<{ fly: boolean }>();
const emit = defineEmits({ close: null });
const BULBS = ['#ff4d6d', '#ffbe3d', '#3df28c', '#4d9eff', '#ff7f2e', '#bd73ff', '#ff4d6d', '#ffbe3d', '#3df28c'];
const at = (n: number) => (n + 0.5) / BULBS.length;
/** The wire's dip under each bulb: two swags (as the lights card). */
const dip = (t: number) => { const u = (t * 2) % 1; return 4 + 14 * 4 * u * (1 - u) * 0.5; };
const other = () => { location.href = props.fly || MENORAH_VIEW ? '/?tree' : '/?tree=fly'; };
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); emit('close'); } };
onMounted(() => window.addEventListener('keydown', onKey, true));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true));
</script>

<template>
  <teleport to="body">
    <div class="nge-glow-backdrop" @pointerdown.self="emit('close')">
      <div class="nge-glow nge-tree-door" role="dialog" aria-label="Holiday trees">
        <div class="nge-glow-string" aria-hidden="true">
          <svg class="nge-glow-wire" viewBox="0 0 100 24" preserveAspectRatio="none">
            <path d="M0 4 Q25 32 50 4 Q75 32 100 4" />
          </svg>
          <i v-for="(c, n) in BULBS" :key="n" class="nge-glow-pip"
             :style="{ '--n': n, '--c': c, left: `${at(n) * 100}%`, top: `${dip(at(n))}px`, '--tilt': `${(at(n) * 2 % 1 - 0.5) * -40}deg` }"></i>
        </div>

        <div class="nge-glow-row nge-glow-tag" style="--i: 0">Holiday trees</div>
        <div class="nge-glow-row nge-glow-title" style="--i: 1">{{ FOREST_VIEW ? 'A forest of neurons' : MENORAH_VIEW ? "These are a fly's neurons" : props.fly ? "This is a fly's neuron" : "This is a mouse's neuron" }}</div>
        <p class="nge-glow-row nge-glow-text" style="--i: 2">
          <template v-if="FOREST_VIEW">Cells from a <b>mouse</b> and a <b>fruit fly</b>, each at its true size and dressed for the holidays. A new one arrives every day in December.</template>
          <template v-else-if="MENORAH_VIEW">Nine <b>Mi1 cells</b> from a fruit fly's visual system, mapped in FlyWire and stood as the candles of a menorah. There is a mouse tree too.</template>
          <template v-else-if="props.fly">A <b>CT1 cell</b> from a fruit fly's visual system, mapped in FlyWire and dressed as a tree. There is a mouse tree too.</template>
          <template v-else>A <b>pyramidal cell</b> from a mouse's brain, mapped by Pyr players and dressed as a tree. There is a fly tree too.</template>
        </p>
        <div class="nge-glow-row nge-glow-btns" style="--i: 3">
          <button class="nge-glow-go" @click="other">
            <span class="nge-glow-go-label">{{ props.fly || MENORAH_VIEW ? 'Jump to the mouse tree' : 'Jump to the fly tree' }}</span>
          </button>
        </div>
        <p class="nge-glow-row nge-glow-text nge-tree-door-pyr" style="--i: 4">
          <b>Pyr</b> is a citizen science project where players map cells like these.
        </p>
        <div class="nge-glow-row nge-glow-opts" style="--i: 5">
          <a class="nge-glow-out nge-tree-door-link" target="_blank" rel="noopener" href="https://connectome.quest/access.html#request" @click="emit('close')">Request early access to Pyr ↗</a>
        </div>
      </div>
    </div>
  </teleport>
</template>

<style>
/* Fits any screen: no taller than the window, scrolls if it must. */
.nge-tree-door { max-height: calc(100vh - 32px); overflow-y: auto; }
.nge-tree-door .nge-tree-door-pyr { margin: 20px 0 0; }
.nge-tree-door .nge-tree-door-link { flex: 1 1 100%; justify-content: center; text-decoration: none; color: #ffe6b3; border-color: rgba(255, 210, 130, 0.4); }
.nge-tree-door .nge-tree-door-link:hover { color: #fff8e8; }
</style>
