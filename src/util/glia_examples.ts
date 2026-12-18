/**
 * A glia, and glia fused together, opened in a new tab (Ames 2026-11-21: "add a
 * link that shows a glia"). Used by the Lost Fragments glia box, Glia Quest
 * and the Play menu's how to.
 */
/** Nseraf's Müller glia tutorial (src/tutorial-muller-glia.ts). */
export function startGliaTutorial() { document.dispatchEvent(new CustomEvent('nge:tutorial-start', { detail: { id: 16 } })); }
/** Examples, opened in a new tab so this fragment and its work stay put. */
const GLIA_EXAMPLES = {
  one: { id: '720575940558455015', at: [39416, 56319, 1150] },      // a Muller glia proofread by Nseraf
  fused: { id: '720575940552463731', at: [46842, 31747, 2008] },    // the Glia Split Training's fused pair
};
/** Ames's view of glia fused together (2026-11-21), on the game's own host. */
const GLIA_FUSED_VIEW = '#!middleauth+https://global.brain-wire-test.org/nglstate/api/v1/5538289184407552';
export function showGliaExample(which: 'one' | 'fused') {
  if (which === 'fused') { window.open(location.origin + location.pathname + GLIA_FUSED_VIEW, '_blank', 'noopener'); return; }
  try {
    const ex = GLIA_EXAMPLES[which];
    const st: any = JSON.parse(JSON.stringify((window as any).viewer.state.toJSON()));
    st.position = ex.at;
    st.layout = '3d';
    st.layers = (st.layers || []).filter((l: any) => l.type !== 'annotation').map((l: any) => l.type === 'segmentation' ? { ...l, segments: [ex.id] } : l);
    window.open(location.origin + location.pathname + '#!' + encodeURIComponent(JSON.stringify(st)), '_blank', 'noopener');
  } catch (e) { console.warn('[fragments] could not open the glia example:', e); }
}
