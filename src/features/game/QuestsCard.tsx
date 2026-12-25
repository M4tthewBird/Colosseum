/** Today: up to four quests, each with what it earns and one tap to where it is done. */
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { GearArt } from '@/components/art/Art';
import { Tap } from '@/components/Buttons';
import { GlassCard } from '@/components/Glass';
import {
  Check,
  ChevronRight,
  Dumbbell,
  Flag,
  Hammer,
  MapPinCheck,
  Shield,
  Swords,
  TrendingUp,
  Users,
  type LucideIcon,
} from '@/components/icons';
import { SectionHeader } from '@/components/List';
import { useGym } from '@/features/social/api';
import { useActiveProgram, useFinishedSessions } from '@/features/training/hooks';
import { toLocalDate } from '@/lib/dates';
import { GEAR_SLOTS, owns, type GearItem } from '@/lib/game/gear';
import { betterGear, todaysQuests, type Quest, type QuestId } from '@/lib/game/quests';
import { visitStatus } from '@/lib/game/visits';
import { weeklyTarget } from '@/lib/programs';
import { weekStats } from '@/lib/stats';
import { useNow } from '@/lib/useNow';
import { useData } from '@/stores/data';
import { accentA, colors, tabular, type } from '@/theme/tokens';
import { useMyLudus, useWallet, useWars } from './api';
import { useGladiator } from './cityApi';
import { useGearProgress, useMyGame, useVisits } from './hooks';
import { ScanSheet } from './VisitViews';

const ICONS: Record<QuestId, LucideIcon> = {
  train: Dumbbell,
  checkin: MapPinCheck,
  war: Swords,
  ludus: Users,
  style: Shield,
  gear: Hammer,
  pr: TrendingUp,
  week: Flag,
};

/** The better piece of gear per slot I could wear now (owned, or covered by my denarii). */
export function useBetterGear(): Partial<Record<string, GearItem>> {
  const game = useMyGame();
  const wallet = useWallet(game.denariiEarned).data ?? 0;
  const progress = useGearProgress();
  const loadout = useGladiator().data?.loadout;
  return useMemo(() => {
    const out: Partial<Record<string, GearItem>> = {};
    if (!loadout) return out;
    for (const s of GEAR_SLOTS) {
      const g = betterGear(s.id, loadout, progress, wallet);
      if (g) out[s.id] = g;
    }
    return out;
  }, [loadout, progress, wallet]);
}

export function QuestsCard() {
  const game = useMyGame();
  const gymId = useData((s) => s.profile?.home_gym_id ?? null);
  const gym = useGym(gymId).data?.gym;
  const visits = useVisits();
  const sessions = useFinishedSessions();
  const target = weeklyTarget(useActiveProgram());
  const glad = useGladiator().data;
  const ludus = useMyLudus();
  const wars = useWars(ludus.data?.id).data;
  const better = useBetterGear();
  const progress = useGearProgress();
  const [scan, setScan] = useState(false);
  const now = new Date(useNow(true, 60000));
  const today = toLocalDate(now);
  const day = game.days[today];
  const war = wars?.find((w) => !w.settled_at);
  // The biggest jump in power first.
  const gear = Object.values(better).sort((a, b) => (b?.power ?? 0) - (a?.power ?? 0))[0];

  // Until the server answers, nobody is told to join a ludus or choose a style they have.
  if (!glad || ludus.isLoading) return null;

  const quests = todaysQuests({
    trainedToday: (day?.workouts ?? 0) > 0,
    prsToday: day?.prs ?? 0,
    gymName: gymId ? (gym?.name ?? 'your gym') : null,
    visitedToday: visits.some(
      (v) => toLocalDate(new Date(v.in_at)) === today && visitStatus(v, now) !== 'rejected',
    ),
    week: { workouts: weekStats(sessions, now).workouts, target },
    hasStyle: !!glad.style,
    hasLudus: !!ludus.data,
    war: war
      ? {
          enemy: war.attacker.id === ludus.data?.id ? war.defender.name : war.attacker.name,
          scoredToday: Object.values(game.sessions).some(
            (s) => s.day === today && s.qualifies && (s.verification === 'verified' || s.run),
          ),
        }
      : null,
    gear: gear ? { item: gear, owned: owns(gear, progress) } : null,
  });

  const open = (id: QuestId) => {
    if (id === 'checkin') setScan(true);
    else if (id === 'war' || id === 'ludus') router.navigate('/city/ludus', { withAnchor: true });
    else if (id === 'style') router.push('/style');
    else if (id === 'gear')
      router.push({ pathname: '/forge', params: gear ? { slot: gear.slot } : {} });
    else router.navigate('/workouts');
  };
  const done = quests.filter((q) => q.done).length;

  return (
    <View style={{ gap: 8 }}>
      <SectionHeader
        title="Today’s quests"
        right={
          <Text style={[type.captionStrong, tabular]}>
            {done} of {quests.length} done
          </Text>
        }
      />
      <GlassCard radius={22} style={styles.card}>
        {quests.map((q) => (
          <QuestRow
            key={q.id}
            quest={q}
            gear={q.id === 'gear' ? gear : undefined}
            onPress={() => open(q.id)}
          />
        ))}
      </GlassCard>
      <ScanSheet visible={scan} onClose={() => setScan(false)} title="Check in" />
    </View>
  );
}

function QuestRow({
  quest,
  gear,
  onPress,
}: {
  quest: Quest;
  gear?: GearItem;
  onPress: () => void;
}) {
  const Icon = ICONS[quest.id];
  const body = (
    <>
      <View style={[styles.icon, quest.done && styles.iconDone]}>
        {quest.done ? (
          <Check size={18} color={colors.white} strokeWidth={3} />
        ) : gear ? (
          <GearArt id={gear.id} size={36} />
        ) : (
          <Icon size={18} color={colors.accent} strokeWidth={2.2} />
        )}
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[type.bodyStrong, quest.done && styles.titleDone]} numberOfLines={2}>
          {quest.title}
        </Text>
        <Text style={type.small} numberOfLines={2}>
          {quest.note}
        </Text>
      </View>
      <Text style={[type.captionStrong, tabular, !quest.done && { color: colors.accent }]}>
        {quest.done ? 'Done' : quest.reward}
      </Text>
      {quest.done ? null : <ChevronRight size={14} color={colors.text3} strokeWidth={2.8} />}
    </>
  );
  if (quest.done)
    return (
      <View style={styles.row} accessible accessibilityLabel={`${quest.title}, done`}>
        {body}
      </View>
    );
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`${quest.title}, ${quest.reward}`}
      onPress={onPress}
      style={styles.row}
    >
      {body}
    </Tap>
  );
}

const styles = StyleSheet.create({
  card: { paddingVertical: 6, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingVertical: 6 },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: accentA(0.08),
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconDone: { backgroundColor: colors.accent },
  titleDone: { color: colors.text2, textDecorationLine: 'line-through' },
});
