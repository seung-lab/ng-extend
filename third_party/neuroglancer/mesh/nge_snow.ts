/**
 * EyeWire II holidays: snow lying on a cell (Ames 2026-12-01: "yes let's have
 * snow settle on things"). Where the surface of the chosen cell faces up (the
 * data's -y), it turns white, patch by patch as `amount` goes from 0 to 1.
 *
 * Done in the mesh vertex shader (mesh/frontend.ts), like the edge and the
 * lantern. Color passes only, so picking is untouched. The app owns when it
 * lies and how deep (src/util/snow.ts); this file is only what the renderer
 * reads.
 */
export interface NgeMeshSnow {
  /** The one object it lies on (getObjectKey: `low,high`); '*' is every object. */
  only: string;
  /** 0 bare, 1 fully settled. It settles from the top down. */
  amount: number;
  /** The cell's top and bottom (y), nm. */
  top: number;
  bottom: number;
}

let current: NgeMeshSnow|null = null;
export function setNgeMeshSnow(snow: NgeMeshSnow|null) {
  current = snow;
}
export function getNgeMeshSnow() {
  return current;
}
