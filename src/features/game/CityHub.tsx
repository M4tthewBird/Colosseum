/**
 * The City tab: the way into every part of the game. The gladiator in his gear on top, and under
 * him a big painted card for each place, named and explained, so nothing hides behind an icon.
 * The city you build yourself is one of the cards (city/PaintedCity).
 */
import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { CAN_DRESS, DressedGladiator, GearArt, GladiatorArt } from '@/components/art/Art';
import { PAINTED_MAPS } from '@/components/art/painted';
import { FillButton, Tap } from '@/components/Buttons';
import { GlassCard } from '@/components/Glass';
import { ChevronRight, Hammer, Shield, Swords } from '@/components/icons';
import { Header, Screen } from '@/components/Screen';
import { TourTarget } from '@/features/onboarding/TourTarget';
import { fortressLevel, fortressStage } from '@/lib/game/fortress';
import { GEAR_SLOTS, worn, type GearSlot } from '@/lib/game/gear';
import { rootPicture } from '@/lib/game/grounds';
import { styleDef } from '@/lib/game/styles';
import { useData } from '@/stores/data';
import { colors, tabular, type } from '@/theme/tokens';
import { useFortress, useHouse, useMyLudus, useWars } from './api';
import { useGladiator } from './cityApi';
import { DenariiPill } from './CityViews';
import { display, ink, inkMuted, line, paper, paperDeep } from './city/paintedTheme';
import { CITY_PIECES } from './city/pieces';
import { useStatuses } from './city/PaintedCity';
import { chooseGame, useGameOn } from './gameMode';
import { XpBar } from './GameViews';
import { useMyGame } from './hooks';
import { housePicture } from './HouseView';
import { useBetterGear } from './QuestsCard';

export function CityHub() {
  const gameOn = useGameOn();
  return (
    <Screen glow="center" gap={14}>
      <Header title="City" right={<DenariiPill />} />
      {gameOn ? (
        <>
          <Hero />
          <Places />
        </>
      ) : (
        <GlassCard radius={22} style={{ gap: 12, padding: 16 }}>
          <Text style={type.bodyStrong}>The game is off</Text>
          <Text style={type.caption}>Your workouts still count in the background.</Text>
          <FillButton label="Turn it on" icon={Swords} onPress={() => chooseGame('on')} />
        </GlassCard>
      )}
    </Screen>
  );
}

// ───────────── The gladiator ─────────────

const LEFT: GearSlot[] = ['helmet', 'armour', 'guard'];
const RIGHT: GearSlot[] = ['weapon', 'shield'];

function Hero() {
  const game = useMyGame();
  const glad = useGladiator().data;
  const better = useBetterGear();
  const loadout = glad?.loadout ?? {};
  const slot = (id: GearSlot) => {
    const g = worn(loadout, id);
    const name = GEAR_SLOTS.find((s) => s.id === id)!.name;
    const up = better[id];
    return (
      <Tap
        key={id}
        accessibilityRole="button"
        accessibilityLabel={`${name}: ${g.name}${up ? `, stronger: ${up.name}` : ''}`}
        onPress={() => router.push({ pathname: '/forge', params: { slot: id } })}
        style={styles.slot}
      >
        <GearArt id={g.id} size={46} />
        <Text style={styles.slotName} numberOfLines={1}>
          {name}
        </Text>
        {up ? (
          <View style={styles.up}>
            <Text style={styles.upText}>+{up.power - g.power}</Text>
          </View>
        ) : null}
      </Tap>
    );
  };
  return (
    <GlassCard radius={24} style={styles.hero}>
      <TourTarget id="city-gladiator" style={styles.stage}>
        <View style={styles.slots}>{LEFT.map(slot)}</View>
        <Tap
          accessibilityRole="button"
          accessibilityLabel={`Your gladiator, ${game.rank.name}, level ${game.level}`}
          onPress={() =>
            router.navigate({ pathname: '/profile', params: { section: 'gladiator' } })
          }
          style={styles.figure}
        >
          {CAN_DRESS ? (
            <DressedGladiator
              outfit={Object.fromEntries(GEAR_SLOTS.map((s) => [s.id, worn(loadout, s.id).id]))}
              width={164}
            />
          ) : (
            <GladiatorArt rank={game.rank.id} width={164} />
          )}
        </Tap>
        <View style={styles.slots}>
          {RIGHT.map(slot)}
          <View style={styles.power} accessibilityLabel={`Gear power ${glad?.power ?? 0}`}>
            <Text style={[styles.powerValue, tabular]}>{glad?.power ?? '—'}</Text>
            <Text style={styles.slotName}>Power</Text>
          </View>
        </View>
      </TourTarget>
      <View style={styles.heroBody}>
        <View style={styles.rankRow}>
          <Text style={[type.rpg, styles.rank]} numberOfLines={1}>
            {game.rank.name}
          </Text>
          <Text style={[type.bodyStrong, tabular]}>Level {game.level}</Text>
        </View>
        <XpBar progress={game.progress} />
        <FillButton
          label="Fight a friend"
          icon={Swords}
          onPress={() => router.push('/fight')}
          style={{ marginTop: 2 }}
        />
        <View style={styles.actions}>
          <FillButton
            size="sm"
            label="Forge"
            icon={Hammer}
            onPress={() => router.push('/forge')}
            style={styles.action}
          />
          <FillButton
            size="sm"
            label={glad?.style ? styleDef(glad.style).name : 'Pick a style'}
            icon={Shield}
            accessibilityLabel="Fighting style"
            onPress={() => router.push('/style')}
            style={styles.action}
          />
        </View>
      </View>
    </GlassCard>
  );
}

// ───────────── The places ─────────────

const CITY_PICTURE = require('../../../assets/game/painted/city-cut.webp') as number;

function Places() {
  const statuses = useStatuses();
  const gymId = useData((s) => s.profile?.home_gym_id ?? null);
  const ludus = useMyLudus().data;
  const war = !!useWars(ludus?.id).data?.some((w) => !w.settled_at);
  const tribe = useFortress('gym', gymId).data;
  const house = useHouse().data?.level ?? 1;
  const piece = (id: string | null) => CITY_PIECES[id ?? 'home-1'].image as number;
  const ludusPicture = rootPicture(
    'ludus',
    // without one yet, show what it can become
    ludus ? fortressStage(fortressLevel(ludus.buildings)) : 3,
    1,
  );
  const temple = tribe?.buildings.find((b) => b.building === 'temple')?.level ?? 0;
  return (
    <TourTarget id="city-places" style={{ gap: 12 }}>
      <PlaceCard
        wide
        to="/city/ludus"
        title="Ludus"
        text={
          ludus
            ? 'Your crew, its wars and its fortress'
            : 'Start a crew with friends, build a fortress and fight other crews'
        }
        status={
          ludus
            ? {
                text: `${ludus.name} · ${war ? 'at war' : `${ludus.members.length} gladiator${ludus.members.length === 1 ? '' : 's'}`}`,
                hot: war,
              }
            : { text: 'Create or join one', hot: true }
        }
        picture={piece(ludusPicture)}
      />
      <View style={styles.grid}>
        <PlaceCard
          to="/city/colosseum"
          title="Colosseum"
          text="League, duels and gym against gym"
          status={statuses.colosseum}
          picture={piece('arena-4')}
        />
        <PlaceCard
          to="/city/map"
          title="Map"
          text="Gyms around you, to scout and attack"
          picture={PAINTED_MAPS['map-cz'].image as number}
          cover
        />
        <PlaceCard
          to="/city/temple"
          title="Temple"
          text="Your gym’s tribe and its fortress"
          status={statuses.temple}
          picture={piece(`temple-${Math.min(3, Math.max(1, temple))}`)}
        />
        <PlaceCard
          to="/city/domus"
          title="Your domus"
          text="Your house, built with hours at the gym"
          status={statuses.home}
          picture={piece(housePicture(house))}
        />
      </View>
      <PlaceCard
        wide
        to="/city/town"
        title="Build your city"
        text="Place buildings, trees and statues the way you like"
        picture={CITY_PICTURE}
      />
    </TourTarget>
  );
}

function PlaceCard({
  to,
  title,
  text,
  status,
  picture,
  wide,
  cover,
}: {
  to: Href;
  title: string;
  text: string;
  status?: { text: string; hot?: boolean };
  picture: number;
  wide?: boolean;
  /** Fill the picture's box (a map) instead of standing in it (a building). */
  cover?: boolean;
}) {
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${text}${status ? `. ${status.text}` : ''}`}
      onPress={() => router.push(to)}
      style={[styles.place, wide ? styles.placeWide : styles.placeHalf]}
    >
      <View style={[styles.picture, wide && { height: 156 }, cover && { padding: 0 }]}>
        <Image
          source={picture}
          style={{ width: '100%', height: '100%' }}
          contentFit={cover ? 'cover' : 'contain'}
          accessible={false}
        />
      </View>
      <View style={styles.placeBody}>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={styles.placeTitle} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.placeText} numberOfLines={2}>
            {text}
          </Text>
          {status ? (
            <Text style={[styles.status, status.hot && { color: colors.accent }]} numberOfLines={1}>
              {status.text}
            </Text>
          ) : null}
        </View>
        {wide ? <ChevronRight size={18} color={inkMuted} strokeWidth={2.4} /> : null}
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  hero: { padding: 0, overflow: 'hidden' },
  stage: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: paper,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  slots: { gap: 8 },
  slot: {
    width: 72,
    height: 72,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: line,
    backgroundColor: 'rgba(255,251,243,0.94)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotName: { fontSize: 11, fontWeight: '600', color: inkMuted },
  up: {
    position: 'absolute',
    top: -6,
    right: -6,
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    backgroundColor: colors.accent,
  },
  upText: { fontSize: 11, fontWeight: '700', color: colors.white },
  power: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center' },
  powerValue: { fontSize: 24, fontWeight: '700', color: ink, letterSpacing: -0.5 },
  figure: { flex: 1, alignItems: 'center' },
  heroBody: { gap: 10, padding: 16 },
  rankRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  rank: { fontSize: 20, color: colors.accent, flexShrink: 1 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1, minHeight: 44 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  place: {
    backgroundColor: 'rgba(255,251,243,0.94)',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: line,
    overflow: 'hidden',
    boxShadow: '0 6px 24px rgba(59,47,34,0.10)',
  },
  placeWide: { width: '100%' },
  placeHalf: { flexGrow: 1, flexBasis: '45%' },
  picture: { height: 112, padding: 8, backgroundColor: paperDeep },
  placeBody: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  placeTitle: { fontFamily: display, fontSize: 16, color: ink },
  placeText: { fontSize: 13, lineHeight: 17, color: inkMuted },
  status: { fontSize: 12, fontWeight: '700', color: inkMuted },
});
