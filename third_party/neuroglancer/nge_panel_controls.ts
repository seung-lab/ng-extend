/**
 * nge: Pyr's own buttons in the 3D view's top right corner, beside the
 * layout buttons (the spin button, src/util/view_spin.ts). The 3D view is
 * rebuilt whenever the layout changes, so each new corner is handed to the
 * app as it is made, and corners made before the app asked are handed over
 * when it does.
 */
type Decorator = (controls: HTMLElement) => void;

const corners = new Set<HTMLElement>();
/** Every part of the app that adds a button (the spin, the Retina layers). */
const decorators: Decorator[] = [];

/** Called by the layout for each 3D view's corner. Returns the forget call. */
export function ngeAdd3dControls(controls: HTMLElement): () => void {
  corners.add(controls);
  for (const d of decorators) { try { d(controls); } catch (e) { console.warn('[nge] 3D corner button:', e); } }
  return () => { corners.delete(controls); };
}

/** The app's buttons, added to every 3D corner now and later. */
export function setNge3dControlsDecorator(d: Decorator) {
  decorators.push(d);
  corners.forEach(c => {
    try { d(c); } catch (e) { console.warn('[nge] 3D corner button:', e); }
  });
}
