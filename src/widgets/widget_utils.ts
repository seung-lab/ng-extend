import {formatScaleWithUnit} from "neuroglancer/util/si_units";
import {Uint64} from "neuroglancer/util/uint64";
import {getDatasetCaveConfig} from "../config";

export const getLayerScales = (coordinateSpace: any) => {
    let scales = new Float32Array(coordinateSpace.value?.scales.length);

    for (let i=0; i < coordinateSpace.value?.scales.length; i++) {
        const {scale} = formatScaleWithUnit(coordinateSpace.value?.scales[i], coordinateSpace.value?.units[i])
        scales[i] = parseFloat(scale);
    }
    return scales
}

/**
 * Set a segment's stated color (packed 0xBBGGRR), replacing any color it
 * already has. neuroglancer's Uint64Map.set is add-only: when the key is
 * already present it returns without writing or dispatching, so a plain set
 * only ever works the FIRST time a segment is recolored. Delete first.
 */
export function setStatedColor(segmentStatedColors: any, segId: Uint64, packed: number): void {
  segmentStatedColors.delete(segId);
  segmentStatedColors.set(segId, new Uint64(packed, 0));
}

/**
 * Select the segmentation layer, open the side panel, and switch to the
 * Seg. tab. Used both after login (initial landing view) and after a
 * dataset switch (so the user always sees the segment list immediately).
 *
 * Idempotent — safe to call repeatedly. Retries up to ~6 seconds in case
 * the layer hasn't finished initializing yet.
 */
/**
 * Make the active dataset's default segments visible (config.ts
 * defaultSegments — e.g. the showcase pinky cell) with their configured
 * colors. Used after login on phones: the forced-3D view is empty until a
 * segment is visible, so without this a fresh login lands on a black
 * screen (Amy 2026-08-24). Idempotent; retries while layers initialize.
 */
const isSegLayer = (l: any) => !l?.archived && String(l?.layer?.constructor?.type || '').startsWith('segmentation');

/**
 * Phones show the 3D view only, and 3D draws nothing until a cell is
 * selected. So whenever a dataset arrives on a phone with no cell selected
 * (the Sandbox does, and so does any switch "without starter cells"), its
 * starter cell is shown, once for that arrival. A player who then clears
 * the view on purpose is left alone. Desktop is untouched: it has the 2D
 * image to click on.
 */
export function watchPhoneEmptyView(isPhone: () => boolean): void {
  let seenLayer = '';
  setInterval(() => {
    if (!isPhone()) return;
    const viewer: any = (window as any)['viewer'];
    const seg = viewer?.layerManager?.managedLayers?.find(isSegLayer);
    const visible = seg?.layer?.displayState?.segmentationGroupState?.value?.visibleSegments;
    if (!seg || !visible) return;                       // still loading
    if (seg.name === seenLayer) return;                 // already handled this arrival
    seenLayer = seg.name;
    // Give a saved or shared view a moment to put its own cells in first.
    setTimeout(() => { if (isPhone() && visible.size === 0) showDefaultCell(2); }, 2500);
  }, 1500);
}

export function showDefaultCell(retryAttempts = 5): void {
  try {
    // A holiday link (?tree) shows its own cells: on a phone the starter cell joined the day's cell and stood in
    // front of it (Ames 2026-12-08: "When I opened it on my phone, I didn't see a cell").
    if (new URLSearchParams(window.location.search).has('tree')) return;
    const viewer: any = (window as any)['viewer'];
    // By the layer's own `type`, never its class name: the production build
    // renames classes, so the old name test never matched there and phones
    // were left on a black screen (Ames 2026-10-07).
    const segLayer = viewer?.layerManager?.managedLayers?.find(isSegLayer);
    if (!viewer || !segLayer?.layer) {
      if (retryAttempts > 0) setTimeout(() => showDefaultCell(retryAttempts - 1), 1500);
      return;
    }
    const dsCfg = getDatasetCaveConfig(segLayer.name);
    if (!dsCfg?.defaultSegments?.length) return;
    const groupState = segLayer.layer.displayState.segmentationGroupState.value;
    const colorGroupState = segLayer.layer.displayState.segmentationColorGroupState.value;
    for (const idStr of dsCfg.defaultSegments) {
      const segId = Uint64.parseString(idStr);
      if (!groupState.visibleSegments.has(segId)) {
        groupState.visibleSegments.add(segId);
      }
      const colorHex = (dsCfg.segmentColors as Record<string, string> | undefined)?.[idStr];
      if (colorHex) {
        const m = /^#?([0-9a-f]{6})$/i.exec(colorHex);
        if (m) {
          const v = parseInt(m[1], 16);
          // neuroglancer packs as 0xBBGGRR.
          const packed = ((v >> 16) & 0xff) | (v & 0xff00) | ((v & 0xff) << 16);
          setStatedColor(colorGroupState.segmentStatedColors, segId, packed);
        }
      }
    }
    console.info(`[showDefaultCell] ${dsCfg.defaultSegments.length} default segment(s) visible on ${segLayer.name}`);
  } catch (e) {
    console.warn('[showDefaultCell] failed:', e);
  }
}

export function openSegPanel(retryAttempts = 3): void {
  try {
    // Mobile keeps the seg side panel closed (Amy 2026-08-18): it would
    // cover most of a phone screen. The Layers toolbar action still opens
    // it deliberately; this only skips the automatic opens (post login,
    // dataset switch).
    if (document.body.classList.contains('nge-mobile')) return;
    // The big tree's share link shows the tree alone (util/neuron_lights.ts).
    if (document.body.classList.contains('nge-tree-view')) return;
    const viewer: any = (window as any)['viewer'];
    if (!viewer) return;
    const segLayer = viewer.layerManager.managedLayers.find(
      isSegLayer,   // by the layer's own type: class names are renamed in the production build
    );
    if (!segLayer) {
      if (retryAttempts > 0) {
        setTimeout(() => openSegPanel(retryAttempts - 1), 2000);
      } else {
        console.log('[openSegPanel] No segmentation layer found after retries');
      }
      return;
    }
    viewer.selectedLayer.layer = segLayer;
    viewer.selectedLayer.visible = true;
    setTimeout(() => {
      const tabLabels = document.querySelectorAll(
        '.neuroglancer-layer-side-panel-tab, ' +
        '.neuroglancer-tab-label, ' +
        '[data-tab], ' +
        '.neuroglancer-layer-group-viewer-tab'
      );
      for (const tab of tabLabels) {
        const text = tab.textContent?.trim();
        if (text === 'Segments' || text === 'Seg.' || text === 'Seg') {
          (tab as HTMLElement).click();
          return;
        }
      }
      // Fallback: any leaf element with the tab's name
      const allEls = document.querySelectorAll('.neuroglancer-layer-side-panel *');
      for (const el of allEls) {
        if (el.children.length === 0 && (el.textContent?.trim() === 'Segments' || el.textContent?.trim() === 'Seg.')) {
          (el as HTMLElement).click();
          return;
        }
      }
    }, 800);
  } catch (e) {
    console.warn('[openSegPanel] error:', e);
  }
}