/**
 * The painted world's palette and isometric geometry, shared by the City and the grids (the
 * training grounds and the house), so they cannot drift apart. docs/PAINTED-UI.md §4.
 */
import { parseTile } from '@/lib/game/cityGrid';
import { CITY_RATIO, CITY_TILE } from './pieces';

export const paper = '#F2EBDB';
export const paperDeep = '#E8DEC8';
export const ink = '#2B2118';
export const inkMuted = '#6B5C48';
export const card = 'rgba(255,251,243,0.94)';
export const line = 'rgba(59,47,34,0.14)';
export const red = '#B91C1C';
/** A spot a piece fits: a painted green, with its darker ink for the outline. */
export const fitsGreen = '#5E8A3C';
export const fitsInk = '#2F5A1F';
export const display = 'Cinzel_700Bold';
export const earthLeftColor = '#7A5A3A';
export const earthRightColor = '#5E4329';

/** Screen px per picture px at zoom 1: a tile is 128 px wide. */
export const K = 0.4;
export const TW = CITY_TILE * K;
export const TH = TW / CITY_RATIO;
/** The earth sides under the ground's outer front edges. */
export const THICK = 12;

/** A tile corner on screen: i runs to the lower right, j to the lower left. */
export const gridPoint = (i: number, j: number, z: number): [number, number] => [
  (((i - j) * TW) / 2) * z,
  (((i + j) * TH) / 2) * z,
];

/** An n×n plot's diamond as SVG points. */
export const diamond = (i: number, j: number, n: number, z: number) =>
  [gridPoint(i, j, z), gridPoint(i + n, j, z), gridPoint(i + n, j + n, z), gridPoint(i, j + n, z)]
    .map((p) => p.join(','))
    .join(' ');

/** The ground as single paths: every tile's diamond and the earth under the outer front edges. */
export function groundPaths(tiles: Map<string, unknown>, z: number) {
  const pt = (p: [number, number]) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
  let ground = '';
  let earthLeft = '';
  let earthRight = '';
  for (const k of tiles.keys()) {
    const [i, j] = parseTile(k);
    const T = gridPoint(i, j, z);
    const L = gridPoint(i, j + 1, z);
    const B = gridPoint(i + 1, j + 1, z);
    const R = gridPoint(i + 1, j, z);
    ground += `M${pt(T)}L${pt(R)}L${pt(B)}L${pt(L)}Z`;
    if (!tiles.has(`${i},${j + 1}`))
      earthLeft += `M${pt(L)}L${pt(B)}L${pt([B[0], B[1] + THICK])}L${pt([L[0], L[1] + THICK])}Z`;
    if (!tiles.has(`${i + 1},${j}`))
      earthRight += `M${pt(B)}L${pt(R)}L${pt([R[0], R[1] + THICK])}L${pt([B[0], B[1] + THICK])}Z`;
  }
  return { ground, earthLeft, earthRight };
}

/** The box the ground's Svg needs (it cannot draw at negative coordinates). */
export function groundBox(keys: string[], z: number) {
  const corners = keys.flatMap((k) => {
    const [i, j] = parseTile(k);
    return [
      gridPoint(i, j, z),
      gridPoint(i + 1, j, z),
      gridPoint(i + 1, j + 1, z),
      gridPoint(i, j + 1, z),
    ];
  });
  const x = Math.min(0, ...corners.map((c) => c[0])) - 4;
  const y = Math.min(0, ...corners.map((c) => c[1])) - 4;
  return {
    x,
    y,
    w: Math.max(1, ...corners.map((c) => c[0])) - x + 4,
    h: Math.max(1, ...corners.map((c) => c[1])) - y + THICK + 4,
  };
}
