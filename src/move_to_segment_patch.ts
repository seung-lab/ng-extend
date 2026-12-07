// Patch SegmentationUserLayer.moveToSegment to also work for MeshLayer-based
// segmentations (graphene). Upstream only walks MultiscaleMeshLayer, so right-click
// "jump to segment" silently fails on every graphene dataset (EyeWire II, MICrONS).
//
// We add getObjectPosition to MeshLayer (computes a centroid from any loaded
// fragment's vertex positions) and replace moveToSegment to accept both layer
// types. The patch is also called by our custom jump-to-segment button, so this
// single fix repairs both code paths.

import {MeshLayer, MultiscaleMeshLayer} from 'neuroglancer/mesh/frontend';
import {SegmentationUserLayer} from 'neuroglancer/segmentation_user_layer';
import {getObjectKey} from 'neuroglancer/segmentation_display_state/base';
import {RenderLayerTransform} from 'neuroglancer/render_coordinate_transform';
import {Uint64} from 'neuroglancer/util/uint64';
import * as matrix from 'neuroglancer/util/matrix';
import {VirtualList} from 'neuroglancer/widget/virtual_list';

// Expose the VirtualList instance on its DOM element so external code (our
// alt+click jump-to-list handler) can call scrollItemIntoView. NG's virtual
// list uses an anchor-index scheme, not pixel offsets, so setting scrollTop
// from outside doesn't reliably scroll to a target item — only the instance's
// own API does. We tag on first updateView() call (called every paint cycle).
{
  const proto = VirtualList.prototype as any;
  const origUpdateView = proto.updateView;
  if (typeof origUpdateView === 'function') {
    proto.updateView = function(this: any) {
      if (this.element && !this.element.__nge_virtualList) {
        this.element.__nge_virtualList = this;
        console.log('[nge-patch] tagged VirtualList element', this.element?.className);
      }
      return origUpdateView.call(this);
    };
    console.log('[nge-patch] VirtualList.updateView installed');
    // updateView measures each row right after rendering it, before our
    // MutationObserver (main.ts) adds the lightbulb, jump button and badge.
    // The row then grows, the list undercounts its height and the last rows
    // can't be scrolled to. main.ts calls this once a row's injection is done
    // to record the row's real height and rerun the layout.
    proto.remeasureItem = function(this: any, element: HTMLElement) {
      if (!element.isConnected || this.isHidden?.()) return;
      const index = this.renderedItems.indexOf(element);
      if (index < 0) return;
      const {sizes} = this;
      const newSize = element.getBoundingClientRect().height;
      const existingSize = sizes.itemSize[index];
      if (existingSize === newSize) return;
      if (existingSize !== undefined) {
        sizes.totalKnownSize -= existingSize;
        --sizes.numItemsInTotalKnownSize;
      }
      sizes.itemSize[index] = newSize;
      sizes.totalKnownSize += newSize;
      ++sizes.numItemsInTotalKnownSize;
      this.debouncedUpdateView();
    };
  } else {
    console.warn('[nge-patch] VirtualList.prototype.updateView not found — is the import path right?');
  }
}

if (!(MeshLayer.prototype as any).getObjectPosition) {
  (MeshLayer.prototype as any).getObjectPosition = function(
      this: MeshLayer, id: Uint64): Float32Array | undefined {
    const transform = this.displayState.transform.value;
    if (transform.error !== undefined) return undefined;
    const objectKey = getObjectKey(id);
    const manifestChunk = this.source.chunks.get(objectKey);
    const fragmentIds = manifestChunk?.fragmentIds;
    if (!fragmentIds || fragmentIds.length === 0) return undefined;

    // Pass 1: bbox over loaded fragments. One fragment is usually enough to
    // land near the segment, but unioning gives a stabler centroid for
    // multi-fragment cells. Also remember every fragment's vertex array so
    // pass 2 can walk them.
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const vertArrays: Float32Array[] = [];

    const fragmentChunks = this.source.fragmentSource.chunks;
    for (const fragmentId of fragmentIds) {
      const {key} = this.source.getFragmentKey(objectKey, fragmentId);
      const fragment = fragmentChunks.get(key);
      const verts = fragment?.meshData?.vertexPositions;
      if (!(verts instanceof Float32Array) || verts.length < 3) continue;
      vertArrays.push(verts);

      for (let i = 0; i + 2 < verts.length; i += 3) {
        const x = verts[i], y = verts[i + 1], z = verts[i + 2];
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (z < minZ) minZ = z;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        if (z > maxZ) maxZ = z;
      }
    }
    // Report 649: with 3D View Only on, the parts of a cell out of view are
    // not fetched. If some pieces are missing, the boxes read from the
    // pieces' ids give the whole cell's extent; with nothing loaded at all,
    // go to the middle of the piece nearest the cell's middle.
    let boxSpot: number[] | undefined;
    if (vertArrays.length < fragmentIds.length) {
      const boxes = fragmentIds.map(f => this.source.getFragmentBounds(f));
      if (boxes.length && boxes.every(b => b !== undefined)) {
        let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (const b of boxes as Float32Array[]) {
          for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b[k]); hi[k] = Math.max(hi[k], b[k + 3]); }
        }
        const mid = [0, 1, 2].map(k => (lo[k] + hi[k]) * 0.5);
        minX = lo[0]; maxX = hi[0]; minY = lo[1]; maxY = hi[1]; minZ = lo[2]; maxZ = hi[2];
        let best = Infinity;
        for (const b of boxes as Float32Array[]) {
          const c = [0, 1, 2].map(k => (b[k] + b[k + 3]) * 0.5);
          const d = Math.hypot(c[0] - mid[0], c[1] - mid[1], c[2] - mid[2]);
          if (d < best) { best = d; boxSpot = c; }
        }
      }
    }
    if (vertArrays.length === 0 && boxSpot === undefined) return undefined;

    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;

    // Pass 2: snap to the vertex closest to the bbox centroid. Branching
    // neurons are highly non-convex — the raw bbox center often lands in
    // the void between dendrites. Returning the nearest mesh vertex
    // guarantees the camera lands on actual cell surface, which means the
    // 2D cross-section shows the cell instead of empty space and the user
    // can place their crosshair directly. Surface, not interior — but for
    // crosshair-placement workflows that's enough.
    let bestX = boxSpot?.[0] ?? cx, bestY = boxSpot?.[1] ?? cy, bestZ = boxSpot?.[2] ?? cz;
    let bestDistSq = Infinity;
    for (const verts of vertArrays) {
      for (let i = 0; i + 2 < verts.length; i += 3) {
        const dx = verts[i]     - cx;
        const dy = verts[i + 1] - cy;
        const dz = verts[i + 2] - cz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestX = verts[i];
          bestY = verts[i + 1];
          bestZ = verts[i + 2];
        }
      }
    }

    const rank = transform.rank;
    const modelCenter = new Float32Array(rank);
    modelCenter[0] = bestX;
    modelCenter[1] = bestY;
    modelCenter[2] = bestZ;

    const layerCenter = new Float32Array(rank);
    matrix.transformPoint(
        layerCenter, transform.modelToRenderLayerTransform, rank + 1, modelCenter, rank);
    return layerCenter;
  };
}

const _origMoveToSegment = SegmentationUserLayer.prototype.moveToSegment;
SegmentationUserLayer.prototype.moveToSegment = function(this: SegmentationUserLayer, id: Uint64) {
  for (const layer of this.renderLayers) {
    if (!(layer instanceof MultiscaleMeshLayer) && !(layer instanceof MeshLayer)) continue;
    const layerPosition = (layer as any).getObjectPosition?.(id);
    if (layerPosition === undefined) continue;
    this.setLayerPosition(
        layer.displayState.transform.value as RenderLayerTransform, layerPosition);
    return;
  }
  // Fall through to the original (which will show the same status message)
  // so we preserve any future upstream additions we don't know about.
  _origMoveToSegment.call(this, id);
};
