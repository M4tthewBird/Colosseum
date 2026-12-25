/**
 * Fight a friend: pick one, watch your gladiators trade blows, see what decided it. For glory
 * only: a fight earns nothing and is not stored, lib/game/fight.ts works it out from what
 * friends can already see of each other.
 */
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Avatar } from '@/components/Avatar';
import { DressedGladiator } from '@/components/art/Art';
import { FillButton } from '@/components/Buttons';
import { GlassCard } from '@/components/Glass';
import { Dumbbell, RotateCcw, Swords, UserPlus } from '@/components/icons';
import { EmptyState, ListGroup, ListRow } from '@/components/List';
import { Screen } from '@/components/Screen';
import { useFriends } from '@/features/social/api';
import { useFinishedSessions } from '@/features/training/hooks';
import { toLocalDate } from '@/lib/dates';
import { FIGHT } from '@/lib/game/config';
import { arenaFight, trainingForm, type Blow, type Fighter } from '@/lib/game/fight';
import { GEAR_SLOTS, gearPower, worn, type Loadout } from '@/lib/game/gear';
import { levelFromXp } from '@/lib/game/levels';
import type { PublicUser } from '@/lib/types';
import { useData } from '@/stores/data';
import { dur, ease, easeIn, useReducedMotion } from '@/theme/motion';
import { colors, tabular, type } from '@/theme/tokens';
import { useGameProfile } from './api';
import { useFriendForm, useGladiator } from './cityApi';
import { CityTopBar } from './CityViews';
import { display, ink, inkMuted, paper } from './city/paintedTheme';
import { CITY_PIECES } from './city/pieces';
import { useMyGame } from './hooks';

const firstName = (name: string) => name.trim().split(/\s+/)[0];

const outfitOf = (loadout: Loadout) =>
  Object.fromEntries(GEAR_SLOTS.map((s) => [s.id, worn(loadout, s.id).id]));

// ───────────── Picking an opponent ─────────────

export function FightListScreen() {
  const friends = useFriends();
  const list = friends.data?.friends ?? [];
  return (
    <Screen glow="center" tabs={false} gap={14}>
      <CityTopBar title="Fight a friend" pill={false} />
      <Text style={type.caption}>
        Your gladiator against theirs. The days you both trained in the last two weeks count the
        most, then level and gear.
      </Text>
      {list.length ? (
        <ListGroup>
          {list.map((u) => (
            <ListRow
              key={u.id}
              left={<Avatar name={u.display_name} url={u.avatar_url} size={36} />}
              title={u.display_name}
              subtitle={`@${u.username}`}
              accessibilityLabel={`Fight ${u.display_name}`}
              onPress={() => router.push({ pathname: '/fight/[id]', params: { id: u.id } })}
            />
          ))}
        </ListGroup>
      ) : friends.isLoading ? (
        <EmptyState title="Loading…" />
      ) : friends.isError ? (
        <EmptyState title="Could not load your friends" text="Are you online?" />
      ) : (
        <EmptyState
          title="No friends yet"
          text="Add a training partner and your gladiators can fight."
          action={
            <FillButton
              label="Add a friend"
              icon={UserPlus}
              onPress={() => router.navigate('/arena/friends', { withAnchor: true })}
            />
          }
        />
      )}
    </Screen>
  );
}

// ───────────── The fight ─────────────

export function FightScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const friends = useFriends();
  const friend = friends.data?.friends.find((u) => u.id === id);
  const pair = useFighters(friend);
  const failed = friends.isError || pair.isError;
  return (
    <Screen glow="center" tabs={false} gap={14}>
      <CityTopBar title="Fight" fallback="/fight" pill={false} />
      {pair.fighters ? (
        // Once started it runs to its end: a refresh of the data must not change it midway.
        <FightView key={id} me={pair.fighters[0]} foe={pair.fighters[1]} />
      ) : failed ? (
        <EmptyState title="Could not load the fight" text="Are you online?" />
      ) : friends.data && !friend ? (
        <EmptyState title="Not your friend yet" text="You can fight friends only." />
      ) : (
        <EmptyState title="Entering the arena…" />
      )}
    </Screen>
  );
}

/** Me and the friend, once everything about both is loaded. */
function useFighters(friend: PublicUser | undefined): {
  fighters: [Fighter, Fighter] | null;
  isError: boolean;
} {
  const myId = useData((s) => s.userId);
  const game = useMyGame();
  const sessions = useFinishedSessions();
  const mine = useGladiator();
  const theirs = useGladiator(friend?.id);
  const profile = useGameProfile(friend?.id ?? '');
  const form = useFriendForm(friend?.id);
  const isError = mine.isError || theirs.isError || profile.isError || form.isError;
  if (!friend || !mine.data || !theirs.data || !profile.data || form.data == null)
    return { fighters: null, isError };
  return {
    isError,
    fighters: [
      {
        id: myId,
        name: 'You',
        level: game.level,
        loadout: mine.data.loadout,
        form: trainingForm(sessions),
      },
      {
        id: friend.id,
        name: firstName(friend.display_name),
        level: levelFromXp(profile.data.xp),
        loadout: theirs.data.loadout,
        form: form.data,
      },
    ],
  };
}

/** The first blow waits for the pictures and for the names to be read. */
const START_MS = 1100;

function FightView(props: { me: Fighter; foe: Fighter }) {
  const [{ me, foe, fight }] = useState(() => ({
    ...props,
    fight: arenaFight(props.me, props.foe, toLocalDate(new Date())),
  }));
  const reduced = useReducedMotion();
  const { blows, winner } = fight;
  // How many blows have landed. With Reduce Motion the result shows at once.
  const [step, setStep] = useState(reduced ? blows.length : 0);
  const over = step >= blows.length;
  const pace = Math.max(320, Math.min(620, 11000 / blows.length));

  useEffect(() => {
    if (over) return;
    const t = setTimeout(() => setStep(step + 1), step === 0 ? START_MS : pace);
    return () => clearTimeout(t);
  }, [step, over, pace]);

  const blow = step > 0 ? blows[step - 1] : null;
  const health = blow?.health ?? [1, 1];
  const won = winner === 0;

  return (
    <>
      <GlassCard radius={24} style={styles.card}>
        <View style={styles.bars}>
          <Health fighter={me} value={health[0]} />
          <Text style={[type.rpg, styles.vs]}>vs</Text>
          <Health fighter={foe} value={health[1]} right />
        </View>
        <View style={styles.stage} accessible={false}>
          <Image
            source={CITY_PIECES['arena-4'].image as number}
            style={styles.backdrop}
            contentFit="contain"
            accessible={false}
          />
          <View style={styles.sand}>
            <Image source={SAND} style={StyleSheet.absoluteFill} contentFit="cover" />
          </View>
          <Body side={0} fighter={me} blow={blow} step={step} fallen={over && !won} />
          <Body side={1} fighter={foe} blow={blow} step={step} fallen={over && won} />
        </View>
        <View style={styles.foot} accessibilityLiveRegion="polite">
          {over ? (
            <Animated.View entering={reduced ? undefined : FadeIn.duration(dur.layout)}>
              <Text style={[styles.result, won && { color: colors.accent }]}>
                {won ? 'You win' : `${foe.name} wins`}
              </Text>
            </Animated.View>
          ) : (
            <FillButton size="sm" label="Skip" onPress={() => setStep(blows.length)} />
          )}
        </View>
      </GlassCard>
      {over ? (
        <>
          <Why me={me} foe={foe} won={won} />
          <View style={styles.actions}>
            {reduced ? null : (
              <FillButton
                label="Watch again"
                icon={RotateCcw}
                size="sm"
                style={styles.action}
                onPress={() => setStep(0)}
              />
            )}
            <FillButton
              label="Fight another"
              icon={Swords}
              size="sm"
              style={styles.action}
              onPress={() => router.dismissTo('/fight')}
            />
          </View>
        </>
      ) : null}
    </>
  );
}

const SAND = require('../../../assets/game/painted/ground/ground-sand.webp') as number;

function Health({ fighter, value, right }: { fighter: Fighter; value: number; right?: boolean }) {
  const width = useSharedValue(value);
  useEffect(() => {
    width.value = withTiming(value, { duration: dur.state, easing: ease });
  }, [value, width]);
  const fill = useAnimatedStyle(() => ({ width: `${width.value * 100}%` }));
  return (
    <View
      style={[styles.health, right && { alignItems: 'flex-end' }]}
      accessibilityLabel={`${fighter.name}, level ${fighter.level}, ${Math.round(value * 100)}% health`}
    >
      <Text style={styles.name} numberOfLines={1}>
        {fighter.name}
      </Text>
      <Text style={[styles.level, tabular]}>Level {fighter.level}</Text>
      <View style={[styles.track, right && { alignItems: 'flex-end' }]}>
        <Animated.View style={[styles.fill, fill]} />
      </View>
    </View>
  );
}

const WORDS = { block: 'Block', dodge: 'Dodge' } as const;

/** One gladiator: lunges when he strikes, recoils when hit, falls when it is over. */
function Body({
  side,
  fighter,
  blow,
  step,
  fallen,
}: {
  side: 0 | 1;
  fighter: Fighter;
  blow: Blow | null;
  step: number;
  fallen: boolean;
}) {
  const reduced = useReducedMotion();
  const x = useSharedValue(0);
  const fall = useSharedValue(0);
  const rise = useSharedValue(1);
  // Towards the opponent: right for the left fighter, left for the right one.
  const toward = side === 0 ? 1 : -1;
  const struck = !!blow && blow.by !== side;

  useEffect(() => {
    if (!blow || reduced) return;
    if (blow.by === side) {
      x.value = withSequence(
        withTiming(34 * toward, { duration: dur.tap, easing: easeIn }),
        withTiming(0, { duration: dur.state, easing: ease }),
      );
      return;
    }
    // The answer comes when the lunge arrives; a dodge steps further back than a hit pushes.
    const back = { hit: 9, crit: 18, block: 4, dodge: 26 }[blow.kind];
    x.value = withDelay(
      dur.tap,
      withSequence(
        withTiming(-back * toward, { duration: 70, easing: easeIn }),
        withTiming(0, { duration: dur.state, easing: ease }),
      ),
    );
    rise.value = 0;
    rise.value = withDelay(dur.tap, withTiming(1, { duration: 460, easing: ease }));
  }, [blow, step, side, toward, reduced, x, rise]);

  useEffect(() => {
    fall.value = reduced
      ? fallen
        ? 1
        : 0
      : withTiming(fallen ? 1 : 0, { duration: dur.layout, easing: easeIn });
  }, [fallen, reduced, fall]);

  const body = useAnimatedStyle(() => ({
    opacity: 1 - fall.value * 0.35,
    transform: [
      { translateX: x.value + fall.value * 30 * toward },
      { translateY: fall.value * 62 },
      { rotate: `${-fall.value * 82 * toward}deg` },
    ],
  }));
  const word = useAnimatedStyle(() => ({
    opacity: rise.value === 0 ? 0 : 1,
    transform: [{ translateY: (1 - rise.value) * 18 }],
  }));

  return (
    <View style={[styles.fighter, side === 0 ? { left: '3%' } : { right: '3%' }]}>
      <Animated.View style={body}>
        {/* Painted with the sword on the left: turned round, the left fighter faces right. */}
        <View style={side === 0 ? { transform: [{ scaleX: -1 }] } : null}>
          <DressedGladiator outfit={outfitOf(fighter.loadout)} width={FIGURE} />
        </View>
      </Animated.View>
      {struck && !fallen ? (
        <Animated.View style={[styles.word, word]}>
          <Text
            style={[
              styles.damage,
              tabular,
              blow.kind === 'crit' && styles.crit,
              (blow.kind === 'block' || blow.kind === 'dodge') && styles.saved,
            ]}
          >
            {blow.kind === 'block' || blow.kind === 'dodge'
              ? WORDS[blow.kind]
              : `−${blow.damage}${blow.kind === 'crit' ? '!' : ''}`}
          </Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

// ───────────── What decided it ─────────────

function Why({ me, foe, won }: { me: Fighter; foe: Fighter; won: boolean }) {
  const rows = [
    { label: `Days trained of ${FIGHT.formDays}`, mine: me.form, theirs: foe.form },
    { label: 'Level', mine: me.level, theirs: foe.level },
    { label: 'Gear power', mine: gearPower(me.loadout), theirs: gearPower(foe.loadout) },
  ];
  const ahead = rows.filter((r) => r.mine > r.theirs).length;
  const behind = rows.filter((r) => r.mine < r.theirs).length;
  const tip =
    me.form < foe.form
      ? `${foe.name} trained more. Training days count the most, so your next workout is your best weapon.`
      : won
        ? behind > ahead
          ? 'Against the odds. Luck was on your side.'
          : 'Your training paid off. Keep it up.'
        : behind > 0
          ? `Your training kept you in it, but ${foe.name} is stronger. Level up or visit the forge.`
          : 'Bad luck today. You are at least as strong, so try again tomorrow.';
  return (
    <GlassCard radius={22} style={{ gap: 12, padding: 16 }}>
      {rows.map((r) => (
        <View
          key={r.label}
          style={styles.row}
          accessible
          accessibilityLabel={`${r.label}: you ${r.mine}, ${foe.name} ${r.theirs}`}
        >
          <Text style={[styles.value, tabular, r.mine > r.theirs && { color: colors.accent }]}>
            {r.mine}
          </Text>
          <Text style={[type.caption, { flex: 1, textAlign: 'center' }]}>{r.label}</Text>
          <Text style={[styles.value, tabular, { textAlign: 'right' }]}>{r.theirs}</Text>
        </View>
      ))}
      <Text style={type.body}>{tip}</Text>
      {me.form < FIGHT.maxForm ? (
        <FillButton label="Go train" icon={Dumbbell} onPress={() => router.navigate('/workouts')} />
      ) : null}
      <Text style={type.small}>
        For glory only: fights earn no laurels or denarii. The result stays until tomorrow, unless
        one of you gets stronger.
      </Text>
    </GlassCard>
  );
}

const FIGURE = 150;

const styles = StyleSheet.create({
  card: { padding: 0, overflow: 'hidden', backgroundColor: paper },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, paddingBottom: 8 },
  vs: { fontSize: 16, color: inkMuted },
  health: { flex: 1, gap: 2 },
  name: { fontFamily: display, fontSize: 16, color: ink },
  level: { fontSize: 12, fontWeight: '600', color: inkMuted },
  track: {
    width: '100%',
    height: 10,
    marginTop: 4,
    borderRadius: 5,
    overflow: 'hidden',
    backgroundColor: 'rgba(59,47,34,0.14)',
  },
  fill: { height: '100%', borderRadius: 5, backgroundColor: colors.accent },
  stage: { height: 290, overflow: 'hidden' },
  backdrop: { position: 'absolute', top: 0, left: '10%', right: '10%', height: 190, opacity: 0.4 },
  sand: {
    position: 'absolute',
    left: '-10%',
    right: '-10%',
    bottom: -70,
    height: 190,
    borderRadius: 400,
    overflow: 'hidden',
  },
  fighter: { position: 'absolute', bottom: 34, width: FIGURE },
  word: { position: 'absolute', top: -26, left: 0, right: 0, alignItems: 'center' },
  damage: { fontSize: 22, fontWeight: '800', color: colors.accent },
  crit: { fontSize: 32 },
  saved: { fontSize: 18, color: inkMuted },
  foot: { height: 64, alignItems: 'center', justifyContent: 'center' },
  result: { fontFamily: display, fontSize: 26, color: ink },
  row: { flexDirection: 'row', alignItems: 'center' },
  value: { width: 56, fontSize: 18, fontWeight: '700', color: colors.text },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1, minHeight: 44 },
});
