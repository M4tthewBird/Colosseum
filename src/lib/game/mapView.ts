/**
 * Moving around a painted map (the city, a training ground): how far it is zoomed in and where its
 * corner lies on the screen. The screens draw it; the sums for the fingers and the wheel are here.
 * Pure — see mapView.test.ts.
 */

export interface MapView {
  z: number;
  /** Where the map's corner is on the screen. */
  x: number;
  y: number;
}

const MIN_ZOOM = 0.3;
const MAX_ZOOM = 2.5;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/** Two fingers on the map: the middle between them and how far apart they are. */
export interface Fingers {
  x: number;
  y: number;
  d: number;
}

/**
 * The map after two fingers went from one place to another: what was between them stays between
 * them, so they zoom and move it at once.
 */
export function pinchView(v: MapView, from: Fingers, to: Fingers): MapView {
  const z = clampZoom((v.z * to.d) / Math.max(1, from.d));
  return {
    z,
    x: to.x - ((from.x - v.x) / v.z) * z,
    y: to.y - ((from.y - v.y) / v.z) * z,
  };
}

/** The map zoomed by a factor, with this point of the screen staying where it is. */
export function zoomView(v: MapView, factor: number, x: number, y: number): MapView {
  return pinchView(v, { x, y, d: 1 }, { x, y, d: factor });
}

/**
 * One wheel event as a zoom factor. A mouse sends about 100 px a notch, a trackpad a stream of a
 * few px each, so the zoom follows the distance; moving sideways changes nothing. A trackpad's
 * pinch arrives as ctrl + wheel, with much smaller numbers.
 */
export function wheelZoom(e: { deltaY: number; deltaMode?: number; ctrlKey?: boolean }): number {
  const px = e.deltaY * (e.deltaMode ? 33 : 1);
  const factor = Math.exp(-px * (e.ctrlKey ? 0.01 : 0.00115));
  return Math.min(1.2, Math.max(1 / 1.2, factor));
}
