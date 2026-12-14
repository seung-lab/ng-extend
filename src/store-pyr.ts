import { Ref, ref, reactive, watch } from "vue";
import { defineStore, storeToRefs } from "pinia";
import { useLoginStore, useProofreadingBackendStore } from 'src/store';
import { supabase } from 'src/supabase';
import { Config } from './config';

declare const CONFIG: Config | undefined;

export interface LeaderboardEntry {
  name: string;
  score: number;
}

export enum LeaderboardTimespan {
  Daily = 0,
  Weekly = 6,
}

export interface UserInfo {
  editsToday: number;
  editsThisWeek: number;
  editsAllTime: number;
  mergesToday: number;
  mergesThisWeek: number;
  mergesAllTime: number;
  splitsToday: number;
  splitsThisWeek: number;
  splitsAllTime: number;
}

export const useStatsStore = defineStore("stats", () => {
  let leaderboardLoaded: Ref<boolean> = ref(false);
  let leaderboardEntries: LeaderboardEntry[] = reactive([]);
  let leaderboardTimespan: LeaderboardTimespan = LeaderboardTimespan.Weekly;
  let userInfo: UserInfo = reactive({
    editsToday: 0,
    editsThisWeek: 0,
    editsAllTime: 0,
    mergesToday: 0,
    mergesThisWeek: 0,
    mergesAllTime: 0,
    splitsToday: 0,
    splitsThisWeek: 0,
    splitsAllTime: 0,
  });
  let cellsSubmitted: Ref<number> = ref(0);

  function setLeaderboardTimespan(ts: LeaderboardTimespan) {
    leaderboardTimespan = ts;
  }

  async function loopUpdateLeaderboard() {
    await updateLeaderboard();
    await updateUserInfo();
    await new Promise(() => setTimeout(loopUpdateLeaderboard, 20000));
  }

  const { update } = useLoginStore();
  const { sessions } = storeToRefs(useLoginStore());

  watch(sessions, async () => {
    await updateUserInfo();
  });
  update();

  async function updateLeaderboard() {
    if (!CONFIG) return;
    const goalTimespan = leaderboardTimespan;
    const url = CONFIG.leaderboard_url;
    const queryUrl = url + "?days=" + leaderboardTimespan;
    fetch(queryUrl)
      .then((result) => result.json())
      .then(async (json) => {
        if (leaderboardTimespan != goalTimespan) return;
        const newEntries = json.entries;
        leaderboardEntries.splice(0, leaderboardEntries.length);
        for (const entry of newEntries) {
          leaderboardEntries.push(entry);
        }
        leaderboardLoaded.value = true;
      });
  }

  async function resetLeaderboard() {
    leaderboardLoaded.value = false;
    leaderboardEntries.splice(0, leaderboardEntries.length);
    return updateLeaderboard();
  }

  async function updateUserInfo() {
    if (!CONFIG) return;
    const loggedInUser = sessions.value[0];
    if (!loggedInUser) return;
    // const userID = loggedInUser.id;
    const url = `${CONFIG.leaderboard_url}/userInfo?userID=${loggedInUser.id}`;
    fetch(url)
      .then((result) => result.json())
      .then(async (json) => {
        userInfo.editsAllTime = json.editsAllTime;
        userInfo.editsThisWeek = json.editsThisWeek;
        userInfo.editsToday = json.editsToday;
        userInfo.mergesAllTime = json.mergesAllTime;
        userInfo.mergesThisWeek = json.mergesThisWeek;
        userInfo.mergesToday = json.mergesToday;
        userInfo.splitsAllTime = json.splitsAllTime;
        userInfo.splitsThisWeek = json.splitsThisWeek;
        userInfo.splitsToday = json.splitsToday;
      });
    //const statsURL = CONFIG.user_stats_url + '&user_id=' + userID;
    //fetch(statsURL).then(result => result.json()).then(async(json) => { cellsSubmitted = json["cells_submitted_all_time"]; });
  }

  return {
    leaderboardLoaded,
    leaderboardEntries,
    userInfo,
    cellsSubmitted,
    setLeaderboardTimespan,
    resetLeaderboard,
    loopUpdateLeaderboard,
  };
});

interface NextToElementPostition {
  element: string;
  side: "top" | "left" | "bottom" | "right";
  offset?: { x: number; y: number };
}

export function isNextToElementPostition(
  position: NextToElementPostition | InsideElementPostition
): position is NextToElementPostition {
  return (position as NextToElementPostition).side !== undefined;
}

interface InsideElementPostition {
  element: string;
  x: number;
  y: number;
}

export interface Step {
  title?: string;
  /** Inline SVG/HTML rendered before the title (used by the Site Tour to
   *  show the same icon that lives in the top toolbar so "Find Path" in
   *  the popup matches "Find Path" in the toolbar). */
  titleIcon?: string;
  text?: string;
  html?: string;
  position: NextToElementPostition | InsideElementPostition;
  modal?: boolean;
  noborder?: boolean;
  /** A state-server link, or a state object loaded as is. */
  state?: string | Record<string, any>;
  video?: string;
  image?: string;
  /** A small page shown in place of the picture, in a frame (the mini volume
   *  on Get Started page 2: a block of EM, its slices, then the neuron). */
  embed?: string;
  preloading?: boolean;
  videoCache?: HTMLVideoElement;
  width?: string;
  nextLabel?: string;
  spaceAdvances?: boolean;
  clickAfterState?: string;
  floatingImage?: string;
  onEnter?: () => void | Promise<void>;
  /** A tutorial in parts (Ames 2026-10-18: 33 dashes looked intimidating): the
   *  steps that share a part name count and draw their progress on their own,
   *  under that name. */
  part?: string;
  /** Shown only while this holds; skipped otherwise (the Site Tour's streak
   *  step needs the streak chip, which only a player with a streak has). */
  onlyIf?: () => boolean;
  /** Top bar icons this step brings in for a new player (util/toolbar_staging.ts),
   *  besides the one its box points at. */
  reveals?: string[];
  /** Glow-ring around the targeted element + hide the chip arrow.
   *  Used by the Site Tour (Tutorial 4); existing tutorials keep arrows. */
  highlight?: boolean;
  /** No confetti on the last box's button (a failed test is not a party). */
  noConfetti?: boolean;
  /** Last box only: a quiet second button that closes the tutorial without
   *  starting the next one (Get Started's "Not now", toknow #442). */
  notNowLabel?: string;
}

export const useTutorialStore = defineStore("tutorial", () => {
  // localStorage acts as a pre-login fast-path so the tutorial works for
  // first-time guests. Once a user logs in we hydrate from Supabase
  // (`users.tutorial_*`) and sync writes back, so progress follows the
  // account across browsers / incognito / devices.
  const activeTutorial: Ref<number> = ref(
    parseInt(localStorage.getItem(`nge-active-tutorial`) ?? "1")
  );

  const tutorialStep1: Ref<number> = ref(
    parseInt(localStorage.getItem(`nge-tutorial-step`) ?? "0")
  );
  const tutorialStep2: Ref<number> = ref(
    parseInt(localStorage.getItem(`nge-tutorial-2-step`) ?? "-1")
  );
  const tutorialStep3: Ref<number> = ref(
    parseInt(localStorage.getItem(`nge-tutorial-3-step`) ?? "-1")
  );
  const tutorialStep4: Ref<number> = ref(
    parseInt(localStorage.getItem(`nge-tutorial-4-step`) ?? "-1")
  );
  // Tutorial 5, Cut (split off the Cut & Merge tutorial 2026-09-27). Local
  // only for now, like the site tour; users.tutorial_5_step would need a
  // migration to follow the account.
  const tutorialStep5: Ref<number> = ref(
    parseInt(localStorage.getItem(`nge-tutorial-5-step`) ?? "-1")
  );

  // Tutorial 6, the MEC dataset tour (src/tutorial-mec-tour.ts). Local only.
  const tutorialStep6: Ref<number> = ref(
    parseInt(localStorage.getItem(`nge-tutorial-6-step`) ?? "-1")
  );

  // Tutorial 7, the Retina dataset tour (src/tutorial-retina-tour.ts). Local only.
  const tutorialStep7: Ref<number> = ref(
    parseInt(localStorage.getItem(`nge-tutorial-7-step`) ?? "-1")
  );

  // Tutorial 8, the FlyWire dataset tour (src/tutorial-flywire-tour.ts). Local only.
  const tutorialStep8: Ref<number> = ref(
    parseInt(localStorage.getItem(`nge-tutorial-8-step`) ?? "-1")
  );

  // Tutorial 9, the Merger Sandbox (src/merger-sandbox.ts): one short
  // exercise at a time, never resumed, so it is not stored.
  const tutorialStep9: Ref<number> = ref(-1);
  const tutorialStep13: Ref<number> = ref(-1);
  // Tutorial 15, Annotations (src/tutorial-annotations.ts): short, so a
  // reload starts it again from the menu.
  const tutorialStep15: Ref<number> = ref(-1);

  // Tutorial 10, the CA3 dataset tour (src/tutorial-ca3-tour.ts). Local only.
  const tutorialStep10: Ref<number> = ref(
    parseInt(localStorage.getItem(`nge-tutorial-10-step`) ?? "-1")
  );

  // Tutorial 11, the Proofreading Test (src/proofreading-test.ts): the hold
  // lives on the server, so a reload starts from the menu and resumes there.
  const tutorialStep11: Ref<number> = ref(-1);

  // Tutorial 14, the Cilia Quest tutorial (src/tutorial-cilia.ts): its
  // practice marks live only in the view, so a reload starts it afresh.
  const tutorialStep14: Ref<number> = ref(-1);

  // Tutorial 16, Müller Glia Proofreading (src/tutorial-muller-glia.ts), a
  // tour of Nseraf's guide. Local only, like the dataset tours.
  const tutorialStep16: Ref<number> = ref(
    parseInt(localStorage.getItem(`nge-tutorial-16-step`) ?? "-1")
  );

  // Track whether we've already hydrated for the current user so we don't
  // clobber locally-advanced progress on every re-render.
  const hydratedForUserId: Ref<string | null> = ref(null);
  const hydrating: Ref<boolean> = ref(false);
  // Whose saved progress was asked for and answered, loaded or failed.
  const hydrateSettledFor: Ref<string | null> = ref(null);

  function getTutorialStep() {
    if (activeTutorial.value === 1) return tutorialStep1.value;
    if (activeTutorial.value === 2) return tutorialStep2.value;
    if (activeTutorial.value === 3) return tutorialStep3.value;
    if (activeTutorial.value === 5) return tutorialStep5.value;
    if (activeTutorial.value === 6) return tutorialStep6.value;
    if (activeTutorial.value === 7) return tutorialStep7.value;
    if (activeTutorial.value === 8) return tutorialStep8.value;
    if (activeTutorial.value === 9) return tutorialStep9.value;
    if (activeTutorial.value === 13) return tutorialStep13.value;
    if (activeTutorial.value === 15) return tutorialStep15.value;
    if (activeTutorial.value === 10) return tutorialStep10.value;
    if (activeTutorial.value === 11) return tutorialStep11.value;
    if (activeTutorial.value === 14) return tutorialStep14.value;
    if (activeTutorial.value === 16) return tutorialStep16.value;
    return tutorialStep4.value;
  }

  function setTutorialStep(val: number) {
    if (activeTutorial.value === 1) tutorialStep1.value = val;
    else if (activeTutorial.value === 2) tutorialStep2.value = val;
    else if (activeTutorial.value === 3) tutorialStep3.value = val;
    else if (activeTutorial.value === 5) tutorialStep5.value = val;
    else if (activeTutorial.value === 6) tutorialStep6.value = val;
    else if (activeTutorial.value === 7) tutorialStep7.value = val;
    else if (activeTutorial.value === 8) tutorialStep8.value = val;
    else if (activeTutorial.value === 9) tutorialStep9.value = val;
    else if (activeTutorial.value === 13) tutorialStep13.value = val;
    else if (activeTutorial.value === 15) tutorialStep15.value = val;
    else if (activeTutorial.value === 10) tutorialStep10.value = val;
    else if (activeTutorial.value === 11) tutorialStep11.value = val;
    else if (activeTutorial.value === 14) tutorialStep14.value = val;
    else if (activeTutorial.value === 16) tutorialStep16.value = val;
    else tutorialStep4.value = val;
  }

  /** Pull tutorial state from Supabase for the logged-in user. We take the
   *  MAX of local vs. remote step counters so progress made on either side
   *  is preserved. */
  async function hydrateFromSupabase(userId: string) {
    if (hydratedForUserId.value === userId) return;
    hydrating.value = true;
    try {
      const { data, error } = await supabase
        .from('users')
        .select('tutorial_active, tutorial_1_step, tutorial_2_step, tutorial_3_step')
        .eq('id', userId)
        .single();
      if (error) {
        console.warn('[tutorial] hydrate error:', error.message);
        return;
      }
      if (data) {
        // active: prefer remote if set; otherwise keep local
        if (typeof data.tutorial_active === 'number') {
          activeTutorial.value = data.tutorial_active;
        }
        // steps: take whichever is further along to avoid losing progress
        if (typeof data.tutorial_1_step === 'number') {
          tutorialStep1.value = Math.max(tutorialStep1.value, data.tutorial_1_step);
        }
        if (typeof data.tutorial_2_step === 'number') {
          tutorialStep2.value = Math.max(tutorialStep2.value, data.tutorial_2_step);
        }
        if (typeof data.tutorial_3_step === 'number') {
          tutorialStep3.value = Math.max(tutorialStep3.value, data.tutorial_3_step);
        }
      }
      hydratedForUserId.value = userId;
    } catch (e) {
      console.warn('[tutorial] hydrate failed:', e);
    } finally {
      hydrating.value = false;
      hydrateSettledFor.value = userId;
    }
  }

  /** Push current tutorial state up to Supabase for the logged-in user. */
  let syncTimer: ReturnType<typeof setTimeout> | null = null;
  function scheduleSync() {
    if (hydrating.value) return; // don't echo our own hydration writes back
    const backend = useProofreadingBackendStore();
    if (!backend.userId) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(async () => {
      try {
        const { error } = await supabase
          .from('users')
          .update({
            tutorial_active: activeTutorial.value,
            tutorial_1_step: tutorialStep1.value,
            tutorial_2_step: tutorialStep2.value,
            tutorial_3_step: tutorialStep3.value,
          })
          .eq('id', backend.userId);
        if (error) console.warn('[tutorial] sync error:', error.message);
      } catch (e) {
        console.warn('[tutorial] sync failed:', e);
      }
    }, 400);
  }

  // ── Local persistence (pre-login + offline fallback) ────────────
  watch(tutorialStep1, () => {
    localStorage.setItem(`nge-tutorial-step`, `${tutorialStep1.value}`);
    scheduleSync();
  });
  watch(tutorialStep2, () => {
    localStorage.setItem(`nge-tutorial-2-step`, `${tutorialStep2.value}`);
    scheduleSync();
  });
  watch(tutorialStep3, () => {
    localStorage.setItem(`nge-tutorial-3-step`, `${tutorialStep3.value}`);
    scheduleSync();
  });
  watch(tutorialStep4, () => {
    localStorage.setItem(`nge-tutorial-4-step`, `${tutorialStep4.value}`);
    // Tutorial 4 (site tour) is local-only — not persisted to Supabase
  });
  watch(tutorialStep5, () => {
    localStorage.setItem(`nge-tutorial-5-step`, `${tutorialStep5.value}`);
  });
  watch(tutorialStep6, () => {
    localStorage.setItem(`nge-tutorial-6-step`, `${tutorialStep6.value}`);
  });
  watch(tutorialStep16, () => {
    localStorage.setItem(`nge-tutorial-16-step`, `${tutorialStep16.value}`);
  });
  watch(tutorialStep7, () => {
    localStorage.setItem(`nge-tutorial-7-step`, `${tutorialStep7.value}`);
  });
  watch(tutorialStep8, () => {
    localStorage.setItem(`nge-tutorial-8-step`, `${tutorialStep8.value}`);
  });
  watch(tutorialStep10, () => {
    localStorage.setItem(`nge-tutorial-10-step`, `${tutorialStep10.value}`);
  });
  watch(activeTutorial, () => {
    localStorage.setItem(`nge-active-tutorial`, `${activeTutorial.value}`);
    scheduleSync();
  });

  // ── Hydrate on login ─────────────────────────────────────────────
  // Watch the backend store's userId; when it resolves, pull from Supabase.
  // We avoid eagerly resolving the backend store at module load time to
  // keep the import graph clean.
  setTimeout(() => {
    try {
      const backend = useProofreadingBackendStore();
      watch(
        () => backend.userId,
        (id) => { if (id) hydrateFromSupabase(id); },
        { immediate: true },
      );
    } catch (e) {
      console.warn('[tutorial] could not attach userId watcher:', e);
    }
  }, 0);

  return {
    activeTutorial,
    getTutorialStep,
    setTutorialStep,
    tutorialStep1,
    tutorialStep2,
    tutorialStep3,
    tutorialStep4,
    tutorialStep5,
    tutorialStep6,
    tutorialStep7,
    tutorialStep8,
    tutorialStep9,
    tutorialStep13,
    tutorialStep15,
    tutorialStep10,
    tutorialStep11,
    tutorialStep14,
    tutorialStep16,
    hydrateFromSupabase,
    // Whose saved progress has loaded or failed to (tutorial_box_jump.ts waits for it).
    hydrateSettledFor,
  };
});
