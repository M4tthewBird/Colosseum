/**
 * A grid you build on (Matyáš, 2026-11-27): the training ground of your ludus or your tribe, or
 * your own house (lib/game/grounds.ts). The heart stands in the middle. Build → pick something →
 * it appears on a free spot next to what is built; move it with a tap on the map or the arrows in
 * the panel (so a keyboard, a screen reader or one thumb can do it), then "Build here", which says
 * what it costs, who pays and what is left. The ludus and the tribe pay from their hours and
 * nothing moves; your house pays from your own hours and you may move its pieces.
 */
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { G, Path, Polygon } from 'react-native-svg';

import { useBarsTop } from '@/components/bars';
import { FillButton, IconButton } from '@/components/Buttons';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Hammer,
  Hourglass,
  Lock,
  Maximize2,
  Minus,
  Move,
  Plus,
  X,
} from '@/components/icons';
import { HoursSheet } from '../HoursSheet';
import { errorText } from '@/lib/errors';
import { drawOrder, edgeOfCity, parseTile, STREET, tilesOf } from '@/lib/game/cityGrid';
import {
  buildingDef,
  buildingsFor,
  currentLevel,
  fortressLevel,
  fortressStage,
  levelMinutes,
  repairMinutes,
  timeLeftText,
  underConstruction,
  type Building,
  type BuildingId,
} from '@/lib/game/fortress';
import {
  buildingPicture,
  buyBlock,
  groundFits,
  groundLayout,
  groundMinutes,
  groundSize,
  groundSpots,
  GROUND_ITEM,
  GROUND_ITEMS,
  isBuilding,
  ROOT,
  rootPicture,
  type GroundGroup,
  type GroundKind,
  type GroundPiece,
} from '@/lib/game/grounds';
import { formatMinutes, houseName, houseUpgradeBlock, houseUpgradeMinutes } from '@/lib/game/hours';
import type { MapView } from '@/lib/game/mapView';
import { useGym } from '@/features/social/api';
import { toast } from '@/stores/ui';
import { space } from '@/theme/tokens';
import { useReducedMotion } from '@/theme/motion';
import {
  useBuildOnGround,
  useBuyGroundPiece,
  useFortress,
  useGround,
  useHouse,
  useMoveHomePiece,
  useMyLudus,
  usePlaceOwned,
  useRepairBuilding,
  useStartBuilding,
  useUpgradeHouse,
} from '../api';
import { confirmSpend } from '../spend';
import { createMapControl, Drop, useMapMouse, WEB_LAYER, WEB_MAP } from './PaintedCity';
import {
  card,
  diamond,
  display,
  earthLeftColor,
  earthRightColor,
  fitsGreen,
  fitsInk,
  gridPoint,
  groundBox,
  groundPaths,
  ink,
  inkMuted,
  K,
  line,
  paper,
  paperDeep,
  red,
  TH,
  THICK,
  TW,
} from './paintedTheme';
import { CITY_PIECES } from './pieces';

const TABS: Record<GroundKind, { id: GroundGroup; label: string }[]> = {
  ludus: [
    { id: 'buildings', label: 'Buildings' },
    { id: 'drill', label: 'Drill' },
    { id: 'walls', label: 'Walls' },
    { id: 'decor', label: 'Decor' },
  ],
  gym: [
    { id: 'buildings', label: 'Buildings' },
    { id: 'drill', label: 'Drill' },
    { id: 'walls', label: 'Walls' },
    { id: 'decor', label: 'Decor' },
  ],
  home: [
    { id: 'house', label: 'By the house' },
    { id: 'drill', label: 'Drill' },
    { id: 'decor', label: 'Decor' },
  ],
};

/** Something in the Build palette. */
interface Offer {
  id: string;
  name: string;
  picture: string;
  /** Minutes it costs (0: bought before, put down for free). */
  minutes: number;
  /** Why not now. */
  block: string | null;
  how: 'buy' | 'build' | 'place';
}

export function PaintedGround({
  kind,
  id,
  initialPlace,
}: {
  kind: GroundKind;
  id?: string | null;
  /** Start placing this piece (a Build button elsewhere sent the player here). */
  initialPlace?: string | null;
}) {
  const insets = useSafeAreaInsets();
  const barsTop = useBarsTop();
  const reduced = useReducedMotion();
  const ground = useGround(kind, id);
  const fortress = useFortress(kind === 'home' ? 'ludus' : kind, kind === 'home' ? null : id);
  const house = useHouse();
  const ludus = useMyLudus().data;
  const gym = useGym(kind === 'gym' ? id : null).data?.gym;
  const buy = useBuyGroundPiece();
  const buildOn = useBuildOnGround();
  const placeOwned = usePlaceOwned();
  const moveHome = useMoveHomePiece();
  const startBuilding = useStartBuilding();
  const repair = useRepairBuilding();
  const upgradeHouse = useUpgradeHouse();

  const now = new Date();
  const pieces: GroundPiece[] = useMemo(() => ground.data ?? [], [ground.data]);
  const buildings: Building[] = kind === 'home' ? [] : (fortress.data?.buildings ?? []);
  const minutes = kind === 'home' ? (house.data?.minutes ?? 0) : (fortress.data?.treasury ?? 0);
  const houseLevel = house.data?.level ?? 1;
  const stage = fortressStage(fortressLevel(buildings, now));
  const busy = buildings.find((b) => underConstruction(b, now));
  const owner =
    kind === 'home'
      ? 'your own hours'
      : `${(kind === 'gym' ? gym?.name : ludus?.name) ?? 'the'}’s hours`;

  const [mode, setMode] = useState<'view' | 'build'>(initialPlace ? 'build' : 'view');
  const [tab, setTab] = useState<GroundGroup>(kind === 'home' ? 'house' : 'buildings');
  const [selected, setSelected] = useState<number | null>(null);
  const [placing, setPlacing] = useState<{ offer: Offer; moving?: string } | null>(null);
  const [ghost, setGhost] = useState<{ i: number; j: number; ok: boolean } | null>(null);
  const [dropped, setDropped] = useState<string | null>(null);
  const [explain, setExplain] = useState(false);
  /** The bottom panel's height: the zoom buttons sit above it, whatever it shows. */
  const [panelH, setPanelH] = useState(150);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [fitted, setFitted] = useState(false);
  const [view, setView] = useState<MapView>({ z: 1, x: 0, y: 0 });
  const [map] = useState(() => createMapControl(setView));
  useLayoutEffect(() => map.drawn(view), [map, view]);
  const z = view.z;
  const rootRef = useRef<View>(null);

  const sizeOf = (x: string) => groundSize(kind, x);
  const pictureOf = (piece: string) => {
    const pic =
      piece === ROOT
        ? rootPicture(kind, stage, houseLevel)
        : isBuilding(piece)
          ? buildingPicture(
              buildings.find((b) => b.building === piece),
              now,
            )
          : piece;
    return CITY_PIECES[pic] ? pic : `plot-${sizeOf(piece)}`;
  };
  const nameOf = (piece: string) =>
    piece === ROOT
      ? kind === 'home'
        ? houseName(houseLevel)
        : kind === 'gym'
          ? 'The arena'
          : 'The school'
      : isBuilding(piece)
        ? buildingDef(piece).name
        : (GROUND_ITEM[piece]?.name ?? piece);

  /** Where a piece's picture goes: a little in from its plot. */
  const spriteBox = (p: { i: number; j: number; id: string }, picture: string, zoom: number) => {
    const s = sizeOf(p.id);
    const pic = CITY_PIECES[picture];
    const scale = ((s - 2 * STREET) / s) * K * zoom;
    const [bx, by] = gridPoint(p.i + s - STREET, p.j + s - STREET, zoom);
    return {
      left: bx - pic.anchor[0] * scale,
      top: by - pic.anchor[1] * scale,
      width: pic.width * scale,
      height: pic.height * scale,
    };
  };

  const layout = useMemo(() => groundLayout(pieces), [pieces]);
  const uuidOf = (key: number) => (key > 0 ? pieces[key - 1]?.id : undefined);

  // ── fitting it into the screen ──
  const topSpace = insets.top + 100;
  const sheetSpace = barsTop + 190;
  const fit = (w = box.w, h = box.h, list = layout) => {
    if (!w || !h) return;
    const boxes = list.map((p) => spriteBox(p, pictureOf(p.id), 1));
    const x0 = Math.min(...boxes.map((b) => b.left)) - 30;
    const x1 = Math.max(...boxes.map((b) => b.left + b.width)) + 30;
    const y0 = Math.min(...boxes.map((b) => b.top)) - 20;
    const y1 = Math.max(...boxes.map((b) => b.top + b.height)) + THICK + 30;
    const availH = Math.max(160, h - topSpace - sheetSpace);
    const zoom = Math.min(1.5, Math.max(0.3, Math.min(w / (x1 - x0), availH / (y1 - y0))));
    map.show({
      z: zoom,
      x: w / 2 - ((x0 + x1) / 2) * zoom,
      y: topSpace + availH / 2 - ((y0 + y1) / 2) * zoom,
    });
  };
  // the map is drawn once its data is in, so its first layout can fit it; a resize fits again
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    const changed = Math.abs(width - box.w) > 40 || Math.abs(height - box.h) > 40;
    setBox({ w: width, h: height });
    rootRef.current?.measureInWindow((x, y) => map.setOrigin(x, y));
    if ((!fitted || changed) && width && height) {
      setFitted(true);
      fit(width, height);
    }
  };
  const ready = !!ground.data && (kind === 'home' ? !!house.data : !!fortress.data);
  // what the screen waits for, and what to ask for again when it did not come
  const waiting = [ground, kind === 'home' ? house : fortress].filter((q) => !q.data);
  const zoomBy = (f: number) => map.zoom(f, box.w / 2, box.h / 2);

  // ── a point on the screen to a tile ──
  const tileAt = (sx: number, sy: number): [number, number] => {
    const v = map.view();
    const x = (sx - v.x) / v.z;
    const y = (sy - v.y) / v.z;
    const a = x / (TW / 2);
    const b = y / (TH / 2);
    return [Math.floor((a + b) / 2), Math.floor((b - a) / 2)];
  };

  // ── the spots a piece can go, to step through with the panel's arrows ──
  const spots = useMemo(
    () => (placing ? groundSpots(kind, pieces, placing.offer.id, placing.moving) : []),
    [kind, pieces, placing],
  );
  const spotIndex = ghost ? spots.findIndex((s) => s.i === ghost.i && s.j === ghost.j) : -1;
  const startPlacing = (offer: Offer, moving?: string) => {
    setSelected(null);
    setPlacing({ offer, moving });
    const first = groundSpots(kind, pieces, offer.id, moving)[0];
    setGhost(first ? { ...first, ok: true } : null);
  };
  const step = (d: number) => {
    if (!spots.length) return;
    const next = spots[(spotIndex + d + spots.length) % spots.length];
    setGhost({ ...next, ok: true });
  };

  // a piece sent here by a Build button elsewhere starts placing once the data is in
  const [sent, setSent] = useState(false);

  // ── buying, building, placing, moving ──
  const put = () => {
    if (!placing || !ghost?.ok) return;
    const { offer, moving } = placing;
    const { i, j } = ghost;
    const spot = { kind, id, i, j };
    const where =
      kind === 'home'
        ? 'by your house'
        : `for ${(kind === 'gym' ? gym?.name : ludus?.name) ?? 'the ground'}`;
    const after = {
      onSuccess: () => {
        setDropped(`${offer.id}:${i}:${j}`);
        toast(moving ? `${offer.name} moved` : `${offer.name} built ${where}`, true);
        setPlacing(null);
        setGhost(null);
        // the whole ground on the screen, the new piece too (it may not be in the data yet)
        fit(box.w, box.h, [
          ...layout.filter((p) => !moving || uuidOf(p.key) !== moving),
          { key: -1, id: offer.id, i, j },
        ]);
      },
      onError: (e: Error) => toast(errorText(e)),
    };
    if (moving) moveHome.mutate({ pieceId: moving, i, j }, after);
    else if (offer.how === 'buy') buy.mutate({ ...spot, piece: offer.id }, after);
    else if (offer.how === 'place') placeOwned.mutate({ ...spot, piece: offer.id }, after);
    else buildOn.mutate({ ...spot, building: offer.id as BuildingId }, after);
  };
  const tap = (sx: number, sy: number) => {
    if (placing) {
      // a tap only moves the preview; "Build here" in the panel builds
      const [ti, tj] = tileAt(sx, sy);
      const n = sizeOf(placing.offer.id);
      const i = ti - Math.floor((n - 1) / 2);
      const j = tj - Math.floor((n - 1) / 2);
      setGhost({ i, j, ok: groundFits(kind, pieces, placing.offer.id, i, j, placing.moving) });
      return;
    }
    const [ti, tj] = tileAt(sx, sy);
    setSelected(tilesOf(layout, sizeOf).get(`${ti},${tj}`) ?? null);
  };
  const hover = () => {};
  useEffect(() => {
    map.use({ tap, hover });
  });
  useMapMouse(rootRef, map, ready);

  // ── what can be built ──
  const offers: Offer[] =
    tab === 'buildings' && kind !== 'home'
      ? buildingsFor(kind).flatMap((def): Offer[] => {
          if (pieces.some((p) => p.piece === def.id)) return [];
          const b = buildings.find((x) => x.building === def.id);
          const owned = !!b && (b.level > 0 || !!b.target_level);
          const cost = levelMinutes(def.id, 1, kind);
          return [
            {
              id: def.id,
              name: def.name,
              picture: `${def.id === 'palisade' ? 'gate' : def.id}-1`,
              minutes: owned ? 0 : cost,
              block: owned
                ? null
                : busy
                  ? `${buildingDef(busy.building).name} is being built`
                  : minutes < cost
                    ? `Needs ${formatMinutes(cost - minutes)} more`
                    : null,
              how: owned ? 'place' : 'build',
            },
          ];
        })
      : GROUND_ITEMS.filter((x) => x.group === tab && x.kinds.includes(kind) && CITY_PIECES[x.id])
          .filter((x) => !(x.once && pieces.some((p) => p.piece === x.id)))
          .map((x): Offer => {
            const owned =
              kind === 'home' && !!x.once && (house.data?.items ?? []).includes(x.id as never);
            const cost = groundMinutes(kind, x.id) ?? 0;
            const block = owned ? null : buyBlock(kind, pieces, x.id, minutes);
            return {
              id: x.id,
              name: x.name,
              picture: x.id,
              minutes: owned ? 0 : cost,
              block: block?.startsWith('Needs')
                ? `Needs ${formatMinutes(cost - minutes)} more`
                : block,
              how: owned ? 'place' : 'buy',
            };
          });

  // a Build button elsewhere (fortress, house) named a piece: place it straight away
  if (initialPlace && !sent && ready) {
    setSent(true);
    const all = [
      ...buildingsFor(kind === 'home' ? 'ludus' : kind).map((d) => d.id as string),
      ...GROUND_ITEMS.map((x) => x.id),
    ];
    if (all.includes(initialPlace)) {
      const item = GROUND_ITEM[initialPlace];
      if (item) setTab(item.group);
      const owned =
        (kind === 'home' && (house.data?.items ?? []).includes(initialPlace as never)) ||
        (isBuilding(initialPlace) &&
          buildings.some((b) => b.building === initialPlace && (b.level > 0 || !!b.target_level)));
      const cost = isBuilding(initialPlace)
        ? levelMinutes(initialPlace, 1, kind === 'home' ? 'ludus' : kind)
        : (groundMinutes(kind, initialPlace) ?? 0);
      const offer: Offer = {
        id: initialPlace,
        name: nameOf(initialPlace),
        picture: isBuilding(initialPlace)
          ? `${initialPlace === 'palisade' ? 'gate' : initialPlace}-1`
          : initialPlace,
        minutes: owned ? 0 : cost,
        block: null,
        how: owned ? 'place' : isBuilding(initialPlace) ? 'build' : 'buy',
      };
      if (!pieces.some((p) => p.piece === initialPlace)) startPlacing(offer);
    }
  }

  // ── what is drawn ──
  const moving = placing?.moving;
  const shown = useMemo(
    () => layout.filter((p) => p.key === 0 || pieces[p.key - 1]?.id !== moving),
    [layout, pieces, moving],
  );
  const tiles = useMemo(() => tilesOf(shown, (x) => groundSize(kind, x)), [shown, kind]);
  const edge = placing ? edgeOfCity(shown, sizeOf) : new Set<string>();
  const paths = useMemo(() => groundPaths(tiles, z), [tiles, z]);
  const sprites = [
    ...shown,
    ...(placing && ghost ? [{ key: -1, id: placing.offer.id, i: ghost.i, j: ghost.j }] : []),
  ];
  const ordered = drawOrder(sprites, sizeOf);
  const gbox = groundBox([...tiles.keys(), ...edge], z);
  const groundColor = kind === 'home' ? '#A8A56E' : '#D6C291';
  const sel = layout.find((p) => p.key === selected) ?? null;
  const panelBottom = barsTop + 12;
  const ghostCenter =
    placing && ghost
      ? gridPoint(ghost.i + sizeOf(placing.offer.id) / 2, ghost.j + sizeOf(placing.offer.id) / 2, z)
      : null;

  const title =
    kind === 'home'
      ? { eyebrow: 'YOUR DOMUS', name: house.data ? houseName(houseLevel) : 'Your house' }
      : kind === 'gym'
        ? { eyebrow: 'TRIBE · TRAINING GROUND', name: gym?.name ?? 'Your tribe' }
        : { eyebrow: 'LUDUS · TRAINING GROUND', name: ludus?.name ?? 'Your ludus' };

  const after = placing ? minutes - placing.offer.minutes : minutes;

  return (
    <View style={styles.root}>
      {!ready ? (
        <View style={styles.loading}>
          <Text style={styles.text}>
            {waiting.some((q) => q.isError) ? 'Could not load. Are you online?' : 'Loading…'}
          </Text>
          {waiting.some((q) => q.isError) ? (
            <FillButton
              label="Try again"
              size="sm"
              onPress={() => waiting.forEach((q) => void q.refetch())}
            />
          ) : null}
        </View>
      ) : null}
      {ready ? (
        <View
          ref={rootRef}
          style={[StyleSheet.absoluteFill, WEB_MAP]}
          onLayout={onLayout}
          {...map.panHandlers}
        >
          <Animated.View
            style={[
              styles.layer,
              WEB_LAYER,
              { transform: [{ translateX: map.pan.x }, { translateY: map.pan.y }] },
            ]}
          >
            <Svg
              width={gbox.w}
              height={gbox.h}
              style={{ position: 'absolute', left: gbox.x, top: gbox.y }}
            >
              <G transform={`translate(${-gbox.x} ${-gbox.y})`}>
                <Path d={paths.earthLeft} fill={earthLeftColor} />
                <Path d={paths.earthRight} fill={earthRightColor} />
                <Path d={paths.ground} fill={groundColor} stroke={groundColor} strokeWidth={0.8} />
                {[...edge].map((k) => {
                  const [i, j] = parseTile(k);
                  return (
                    <Polygon
                      key={k}
                      points={diamond(i, j, 1, z)}
                      fill="#FFFFFF"
                      fillOpacity={0.45}
                      stroke={inkMuted}
                      strokeOpacity={0.6}
                      strokeDasharray="5 4"
                    />
                  );
                })}
                {sel && !placing ? (
                  <Polygon
                    points={diamond(sel.i, sel.j, sizeOf(sel.id), z)}
                    fill="none"
                    stroke={red}
                    strokeWidth={2.5}
                  />
                ) : null}
                {placing && ghost ? (
                  <Polygon
                    points={diamond(ghost.i, ghost.j, sizeOf(placing.offer.id), z)}
                    fill={ghost.ok ? fitsGreen : red}
                    fillOpacity={0.3}
                    stroke={ghost.ok ? fitsInk : red}
                    strokeWidth={3}
                    strokeDasharray={ghost.ok ? undefined : '6 4'}
                  />
                ) : null}
              </G>
            </Svg>
            {ordered.map((p) => {
              const picture = p.key === -1 ? placing!.offer.picture : pictureOf(p.id);
              if (!CITY_PIECES[picture]) return null;
              const b = spriteBox(p, picture, z);
              const tag = `${p.id}:${p.i}:${p.j}`;
              return (
                <View
                  key={p.key === -1 ? 'ghost' : `${p.key}:${p.id}`}
                  style={{
                    position: 'absolute',
                    left: b.left,
                    top: b.top,
                    width: b.width,
                    height: b.height,
                  }}
                  pointerEvents="none"
                >
                  <Drop on={dropped === tag && !reduced}>
                    <Image
                      source={CITY_PIECES[picture].image}
                      style={{
                        width: b.width,
                        height: b.height,
                        opacity: p.key === -1 ? 0.72 : 1,
                      }}
                      contentFit="fill"
                      accessible={false}
                    />
                  </Drop>
                </View>
              );
            })}
            {/* the preview says fits or not with a mark too, not only with its colour */}
            {ghostCenter && ghost ? (
              <View
                pointerEvents="none"
                style={[
                  styles.mark,
                  {
                    left: ghostCenter[0] - 13,
                    top: ghostCenter[1] - 13,
                    backgroundColor: ghost.ok ? fitsInk : red,
                  },
                ]}
              >
                {ghost.ok ? (
                  <Check size={16} color="#FFFFFF" strokeWidth={3} />
                ) : (
                  <X size={16} color="#FFFFFF" strokeWidth={3} />
                )}
              </View>
            ) : null}
            {/* every piece is a button too: for a keyboard, a screen reader and a big thumb */}
            {!placing
              ? layout.map((p) => {
                  const [cx, cy] = gridPoint(p.i + sizeOf(p.id) / 2, p.j + sizeOf(p.id) / 2, z);
                  const b = isBuilding(p.id) ? buildings.find((x) => x.building === p.id) : null;
                  return (
                    <Pressable
                      key={`hit${p.key}`}
                      onPress={() => setSelected(p.key)}
                      accessibilityRole="button"
                      accessibilityLabel={`${nameOf(p.id)}${b ? `, level ${currentLevel(b, now)}` : ''}`}
                      style={[styles.hit, { left: cx - 22, top: cy - 22 }]}
                    />
                  );
                })
              : null}
          </Animated.View>
        </View>
      ) : null}

      <View style={[styles.top, { top: insets.top + 10 }]}>
        <IconButton
          icon={ChevronLeft}
          size={44}
          accessibilityLabel="Back"
          onPress={() => (router.canGoBack() ? router.back() : router.navigate('/city'))}
        />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.eyebrow}>{title.eyebrow}</Text>
          <Text style={styles.name} numberOfLines={1}>
            {title.name}
          </Text>
          {ready ? (
            <Pressable
              onPress={() => setExplain(true)}
              accessibilityRole="button"
              accessibilityLabel={`${formatMinutes(minutes)} ${kind === 'home' ? 'of your own hours' : 'to build with'}. How hours are earned`}
              style={styles.hours}
            >
              <Hourglass size={14} color={red} strokeWidth={2.2} />
              <Text style={styles.sub} numberOfLines={1}>
                {formatMinutes(minutes)} {kind === 'home' ? 'of your own hours' : 'to build with'}
              </Text>
              <Text style={styles.how}>How?</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      {ready ? (
        <>
          <View
            style={[
              styles.zoom,
              { bottom: Math.min(panelBottom + panelH + 12, Math.max(panelBottom, box.h - 170)) },
            ]}
          >
            <IconButton
              icon={Plus}
              size={44}
              accessibilityLabel="Zoom in"
              onPress={() => zoomBy(1.25)}
            />
            <IconButton
              icon={Minus}
              size={44}
              accessibilityLabel="Zoom out"
              onPress={() => zoomBy(0.8)}
            />
            <IconButton
              icon={Maximize2}
              size={44}
              accessibilityLabel="Whole ground"
              onPress={() => fit()}
            />
          </View>

          <View
            style={[styles.panel, { bottom: panelBottom }]}
            onLayout={(e) => setPanelH(e.nativeEvent.layout.height)}
          >
            {placing ? (
              <View style={{ gap: 10 }}>
                <View style={styles.row}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.panelTitle} numberOfLines={1}>
                      {placing.moving ? `Move ${placing.offer.name}` : placing.offer.name}
                    </Text>
                    {/* cost and payer, then the balance on its own line: it never breaks mid-amount */}
                    <Text
                      style={styles.text}
                      accessibilityLiveRegion="polite"
                      accessibilityLabel={
                        !placing.moving && placing.offer.minutes
                          ? `${formatMinutes(placing.offer.minutes)} from ${owner}. ${formatMinutes(after)} left after.`
                          : undefined
                      }
                    >
                      {placing.moving
                        ? 'Tap the map or step through the free spots.'
                        : placing.offer.minutes
                          ? `${formatMinutes(placing.offer.minutes)} from ${owner}\n${formatMinutes(minutes)} → ${formatMinutes(after)}`
                          : 'Free: it is yours already.'}
                    </Text>
                    <Text style={styles.small}>
                      {ghost && !ghost.ok
                        ? 'Not here: it has to touch what is built, on free tiles.'
                        : spots.length
                          ? `Spot ${Math.max(1, spotIndex + 1)} of ${spots.length}${kind === 'home' || placing.moving ? '' : ' · it stays where you build it'}`
                          : 'No free spot next to what is built.'}
                    </Text>
                  </View>
                  <IconButton
                    icon={X}
                    size={44}
                    accessibilityLabel="Cancel"
                    onPress={() => {
                      setPlacing(null);
                      setGhost(null);
                    }}
                  />
                </View>
                <View style={styles.row}>
                  <IconButton
                    icon={ChevronLeft}
                    size={44}
                    accessibilityLabel="Previous free spot"
                    disabled={!spots.length}
                    onPress={() => step(-1)}
                  />
                  <IconButton
                    icon={ChevronRight}
                    size={44}
                    accessibilityLabel="Next free spot"
                    disabled={!spots.length}
                    onPress={() => step(1)}
                  />
                  <FillButton
                    label={
                      placing.moving
                        ? 'Move here'
                        : placing.offer.how === 'place'
                          ? 'Put it here'
                          : `Build here · ${formatMinutes(placing.offer.minutes)}`
                    }
                    icon={placing.moving ? Move : Hammer}
                    ready={!!ghost?.ok}
                    disabled={
                      !ghost?.ok ||
                      buy.isPending ||
                      buildOn.isPending ||
                      placeOwned.isPending ||
                      moveHome.isPending
                    }
                    style={{ flex: 1 }}
                    onPress={put}
                  />
                </View>
              </View>
            ) : mode === 'build' ? (
              <View style={{ gap: 10 }}>
                <View style={styles.row}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={{ flex: 1 }}
                    contentContainerStyle={{ gap: 2 }}
                  >
                    {TABS[kind].map((t) => (
                      <Pressable
                        key={t.id}
                        onPress={() => setTab(t.id)}
                        style={[styles.tab, tab === t.id && styles.tabOn]}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: tab === t.id }}
                      >
                        <Text style={styles.tabText}>{t.label}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                  <FillButton label="Done" size="sm" onPress={() => setMode('view')} />
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {offers.length ? (
                    offers.map((o) => (
                      <Pressable
                        key={o.id}
                        onPress={() => (o.block ? toast(o.block) : startPlacing(o))}
                        style={styles.card}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: !!o.block }}
                        accessibilityLabel={`${o.name}, ${o.minutes ? formatMinutes(o.minutes) : 'built, place it for free'}${o.block ? `, ${o.block}` : ''}`}
                      >
                        <View style={[styles.cardImg, o.block && { opacity: 0.4 }]}>
                          {CITY_PIECES[o.picture] ? (
                            <Image
                              source={CITY_PIECES[o.picture].image}
                              style={StyleSheet.absoluteFill}
                              contentFit="contain"
                              accessible={false}
                            />
                          ) : null}
                          {o.block ? (
                            <View style={styles.lock}>
                              <Lock size={12} color={inkMuted} strokeWidth={2.4} />
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.cardName} numberOfLines={2}>
                          {o.name}
                        </Text>
                        <Text
                          style={[styles.cardPrice, !o.block && !o.minutes && { color: red }]}
                          numberOfLines={2}
                        >
                          {o.block ?? (o.minutes ? formatMinutes(o.minutes) : 'Built · place it')}
                        </Text>
                      </Pressable>
                    ))
                  ) : (
                    <Text style={styles.text}>Everything here stands already.</Text>
                  )}
                </ScrollView>
              </View>
            ) : sel ? (
              <Selected
                kind={kind}
                piece={sel.id}
                name={nameOf(sel.id)}
                picture={pictureOf(sel.id)}
                building={
                  isBuilding(sel.id) ? buildings.find((b) => b.building === sel.id) : undefined
                }
                busy={busy}
                minutes={minutes}
                owner={owner}
                houseLevel={houseLevel}
                onUpgrade={async (building) => {
                  const level =
                    currentLevel(
                      buildings.find((b) => b.building === building),
                      now,
                    ) + 1;
                  const cost = levelMinutes(building, level, kind as 'ludus' | 'gym');
                  const ok = await confirmSpend({
                    title: `${buildingDef(building).name} to level ${level}?`,
                    what: `${buildingDef(building).effect(level, kind as 'ludus' | 'gym')}. Ready in ${level} day${level === 1 ? '' : 's'}.`,
                    cost: formatMinutes(cost),
                    payer: owner,
                    before: formatMinutes(minutes),
                    after: formatMinutes(minutes - cost),
                    confirmLabel: 'Upgrade',
                  });
                  if (ok)
                    startBuilding.mutate(
                      { kind: kind as 'ludus' | 'gym', id: id!, building },
                      {
                        onSuccess: () => toast('Building started', true),
                        onError: (e) => toast(errorText(e)),
                      },
                    );
                }}
                onRepair={async (building) => {
                  const b = buildings.find((x) => x.building === building);
                  const cost = repairMinutes(
                    building,
                    Math.max(1, currentLevel(b, now)),
                    kind as 'ludus' | 'gym',
                  );
                  const ok = await confirmSpend({
                    title: `Repair ${buildingDef(building).name}?`,
                    what: 'It was damaged in a war and gives nothing until it is repaired.',
                    cost: formatMinutes(cost),
                    payer: owner,
                    before: formatMinutes(minutes),
                    after: formatMinutes(minutes - cost),
                    confirmLabel: 'Repair',
                  });
                  if (ok)
                    repair.mutate(
                      { kind: kind as 'ludus' | 'gym', id: id!, building },
                      {
                        onSuccess: () => toast('Repaired', true),
                        onError: (e) => toast(errorText(e)),
                      },
                    );
                }}
                onUpgradeHouse={async () => {
                  const h = house.data;
                  const cost = h ? houseUpgradeMinutes(h.level) : null;
                  if (!h || cost == null) return;
                  const ok = await confirmSpend({
                    title: `Upgrade to ${houseName(h.level + 1).toLowerCase()}?`,
                    cost: formatMinutes(cost),
                    payer: 'your own hours',
                    before: formatMinutes(h.minutes),
                    after: formatMinutes(h.minutes - cost),
                    confirmLabel: 'Upgrade',
                  });
                  if (ok)
                    upgradeHouse.mutate(h, {
                      onSuccess: () =>
                        toast(`Your house is a ${houseName(h.level + 1).toLowerCase()} now`, true),
                      onError: (e) => toast(errorText(e)),
                    });
                }}
                upgradeBlock={house.data ? houseUpgradeBlock(house.data) : null}
                onMove={
                  kind === 'home' && sel.key > 0
                    ? () =>
                        startPlacing(
                          {
                            id: sel.id,
                            name: nameOf(sel.id),
                            picture: pictureOf(sel.id),
                            minutes: 0,
                            block: null,
                            how: 'buy',
                          },
                          uuidOf(sel.key),
                        )
                    : undefined
                }
                onClose={() => setSelected(null)}
              />
            ) : (
              <View style={styles.row}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.panelTitle}>
                    {kind === 'home' ? 'Around your house' : 'Your training ground'}
                  </Text>
                  <Text style={styles.text}>
                    {pieces.length} built · tap one to see it, or build something new
                  </Text>
                </View>
                <FillButton
                  label="Build"
                  icon={Hammer}
                  size="sm"
                  onPress={() => setMode('build')}
                />
              </View>
            )}
          </View>
        </>
      ) : null}

      <HoursSheet
        visible={explain}
        onClose={() => setExplain(false)}
        whose={
          kind === 'home'
            ? 'Your house is built with your own hours, and only you spend them.'
            : kind === 'gym'
              ? `This ground is built with the hours of everyone whose home gym is ${gym?.name ?? 'this gym'}. Anyone in the tribe can spend them.`
              : `This ground is built with the hours of everyone in ${ludus?.name ?? 'your ludus'}. Anyone in the ludus can spend them.`
        }
      />
    </View>
  );
}

/** The chosen piece: what it is, its level and what the next one costs. */
function Selected({
  kind,
  piece,
  name,
  picture,
  building,
  busy,
  minutes,
  owner,
  houseLevel,
  onUpgrade,
  onRepair,
  onUpgradeHouse,
  upgradeBlock,
  onMove,
  onClose,
}: {
  kind: GroundKind;
  piece: string;
  name: string;
  picture: string;
  building?: Building;
  busy?: Building;
  minutes: number;
  owner: string;
  houseLevel: number;
  onUpgrade: (b: BuildingId) => void;
  onRepair: (b: BuildingId) => void;
  onUpgradeHouse: () => void;
  upgradeBlock: string | null;
  onMove?: () => void;
  onClose: () => void;
}) {
  const now = new Date();
  const def = isBuilding(piece) ? buildingDef(piece) : null;
  const level = building ? currentLevel(building, now) : 0;
  const top = def ? level >= def.maxLevel : true;
  const fortressKind = kind === 'home' ? 'ludus' : kind;
  const next = def ? levelMinutes(def.id, level + 1, fortressKind) : 0;
  const repairCost =
    def && building?.damaged ? repairMinutes(def.id, Math.max(1, level), fortressKind) : 0;
  const houseCost = houseUpgradeMinutes(houseLevel);
  const text = def
    ? building?.damaged
      ? 'Damaged in a war: no effect until repaired'
      : underConstruction(building, now) && building?.ready_at
        ? `Level ${building.target_level} in ${timeLeftText(building.ready_at, now)}`
        : def.effect(Math.max(1, level), fortressKind)
    : piece === ROOT
      ? kind === 'home'
        ? houseCost != null
          ? `Next: ${houseName(houseLevel + 1).toLowerCase()} for ${formatMinutes(houseCost)} of ${owner}`
          : 'Your house is a palace. There is nothing grander.'
        : 'It grows with the fortress: every building level counts'
      : kind === 'home'
        ? 'Yours. You can move it.'
        : 'It stands for good.';
  return (
    <View style={styles.sheet}>
      <View style={styles.thumb}>
        {CITY_PIECES[picture] ? (
          <Image
            source={CITY_PIECES[picture].image}
            style={styles.thumbImg}
            contentFit="contain"
            accessible={false}
          />
        ) : null}
      </View>
      <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
        <Text style={styles.sheetTitle} numberOfLines={1}>
          {name}
          {def ? <Text style={styles.sheetLevel}>{`  lv ${level}`}</Text> : null}
        </Text>
        <Text style={styles.text} numberOfLines={2}>
          {text}
        </Text>
        <View style={styles.row}>
          {def && building?.damaged ? (
            <FillButton
              label={`Repair · ${formatMinutes(repairCost)}`}
              size="sm"
              icon={Hammer}
              disabled={minutes < repairCost}
              onPress={() => onRepair(def.id)}
            />
          ) : def && !top && !underConstruction(building, now) ? (
            <FillButton
              label={`Lv ${level + 1} · ${formatMinutes(next)}`}
              size="sm"
              icon={Hammer}
              disabled={!!busy || minutes < next}
              onPress={() => onUpgrade(def.id)}
            />
          ) : null}
          {piece === ROOT && kind === 'home' && houseCost != null ? (
            <FillButton
              label={`Upgrade · ${formatMinutes(houseCost)}`}
              size="sm"
              icon={Hammer}
              disabled={!!upgradeBlock}
              onPress={onUpgradeHouse}
            />
          ) : null}
          {def && busy && !underConstruction(building, now) && !top ? (
            <Text style={styles.small}>{buildingDef(busy.building).name} is being built first</Text>
          ) : null}
          {onMove ? <FillButton label="Move" size="sm" icon={Move} onPress={onMove} /> : null}
        </View>
      </View>
      <IconButton icon={X} size={44} accessibilityLabel="Close" onPress={onClose} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: paper, overflow: 'hidden' },
  loading: { position: 'absolute', top: '42%', alignSelf: 'center', alignItems: 'center', gap: 12 },
  layer: { position: 'absolute', left: 0, top: 0, width: 0, height: 0, overflow: 'visible' },
  top: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  eyebrow: { fontFamily: display, fontSize: 12, letterSpacing: 2.2, color: red },
  name: { fontFamily: display, fontSize: 22, color: ink, letterSpacing: 0.4 },
  hours: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28 },
  sub: { fontSize: 13.5, color: inkMuted },
  how: { fontSize: 13, fontWeight: '600', color: red, textDecorationLine: 'underline' },
  zoom: { position: 'absolute', right: 16, gap: 8 },
  mark: {
    position: 'absolute',
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  hit: { position: 'absolute', width: 44, height: 44, borderRadius: 22 },
  panel: {
    position: 'absolute',
    left: space.tabBarSide - 8,
    right: space.tabBarSide - 8,
    maxWidth: 640,
    alignSelf: 'center',
    marginHorizontal: 'auto',
    backgroundColor: card,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: line,
    padding: 14,
    boxShadow: '0 6px 24px rgba(59,47,34,0.12)',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  panelTitle: { fontFamily: display, fontSize: 16, color: ink },
  text: { fontSize: 13.5, lineHeight: 19, color: inkMuted },
  small: { fontSize: 12.5, color: inkMuted },
  sheet: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumb: {
    width: 64,
    height: 64,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: paper,
    borderWidth: 1,
    borderColor: line,
  },
  thumbImg: { width: '100%', height: '100%', transform: [{ scale: 1.35 }] },
  sheetTitle: { fontFamily: display, fontSize: 17, color: ink },
  sheetLevel: { fontFamily: undefined, fontSize: 13, color: inkMuted },
  tab: { paddingHorizontal: 10, minHeight: 44, borderRadius: 22, justifyContent: 'center' },
  tabOn: { backgroundColor: paperDeep },
  tabText: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.3,
    color: inkMuted,
    textTransform: 'uppercase',
  },
  card: {
    width: 104,
    padding: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: line,
    backgroundColor: paper,
    gap: 2,
  },
  cardImg: { width: '100%', height: 58 },
  lock: {
    position: 'absolute',
    right: 2,
    top: 2,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardName: { fontSize: 12.5, fontWeight: '600', color: ink },
  cardPrice: { fontSize: 11.5, color: inkMuted },
});
