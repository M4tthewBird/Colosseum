import { router } from 'expo-router';
import { Play, Plus } from '@/components/icons';
import { StyleSheet, Text, View } from 'react-native';

import { FillButton, IconButton, TextButton } from '@/components/Buttons';
import { GlassCard } from '@/components/Glass';
import { askGym } from '@/features/gyms/GymConfirm';
import { TourTarget } from '@/features/onboarding/TourTarget';
import { ProgramDone } from '@/features/programs/ProgramDone';
import { openWorkout } from '@/features/workout/actions';
import { estimateMinutes } from '@/lib/formulas';
import { programOver } from '@/lib/programs';
import type { ProgramDay } from '@/lib/types';
import { useData } from '@/stores/data';
import { confirm } from '@/stores/ui';
import { type } from '@/theme/tokens';
import { useUpNext } from './hooks';

const askReplace = () =>
  confirm({
    title: 'Workout in progress',
    message: 'Finish or discard the current workout first?',
    confirmLabel: 'Discard and start new',
    cancelLabel: 'Resume current',
    destructive: true,
  });

export function startDay(day: ProgramDay | null, warmupFor: string[] = []) {
  void openWorkout(day, askReplace, askGym, warmupFor);
}

/** "Up next" card. Today shows count + duration; Workouts lists the exercises and a "+" button. */
export function UpNextCard({ variant }: { variant: 'today' | 'workouts' }) {
  const { program, day } = useUpNext();
  const exercises = useData((s) => s.exercises);

  if (!program || !day) {
    return (
      <GlassCard style={styles.card}>
        <View style={{ gap: 3 }}>
          <Text style={type.captionStrong}>Up next</Text>
          <Text style={type.title}>No program yet</Text>
          <Text style={type.caption}>Pick a ready-made program or just start lifting.</Text>
        </View>
        <TourTarget id={`upnext-start-${variant}`}>
          <FillButton
            label="Start empty workout"
            icon={Play}
            iconFill
            onPress={() => startDay(null)}
          />
        </TourTarget>
        <FillButton
          label="Choose a program"
          icon={Plus}
          onPress={() => router.push('/workouts/programs')}
        />
      </GlassCard>
    );
  }

  const names = day.exercises
    .slice()
    .sort((a, b) => a.position - b.position)
    // Names are Title Case ("Overhead Press", "EZ Bar Curl"), so they stay as they are.
    .map((e) => exercises[e.exercise_id]?.name ?? 'Exercise');
  const minutes = estimateMinutes(day.exercises);
  const count = day.exercises.length;

  const detail =
    variant === 'today'
      ? `${count} exercise${count === 1 ? '' : 's'} · about ${minutes} min`
      : names.length > 3
        ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
        : names.join(', ') || 'No exercises yet';

  return (
    <GlassCard style={styles.card}>
      <View style={styles.top}>
        <View style={{ gap: 3, flex: 1 }}>
          <Text style={type.captionStrong}>Up next</Text>
          <Text style={type.title} numberOfLines={1}>
            {day.name}
          </Text>
          <Text style={type.caption} numberOfLines={2}>
            {detail}
          </Text>
        </View>
        {variant === 'today' ? (
          <TextButton label="Change" onPress={() => router.push('/workouts/programs')} />
        ) : null}
      </View>
      <TourTarget id={`upnext-start-${variant}`} style={{ flexDirection: 'row', gap: 8 }}>
        <FillButton
          label="Start workout"
          icon={Play}
          iconFill
          onPress={() => startDay(day)}
          style={{ flex: 1 }}
        />
        {variant === 'workouts' ? (
          <IconButton
            icon={Plus}
            size={50}
            accessibilityLabel="Start an empty workout"
            onPress={() => startDay(null)}
          />
        ) : null}
      </TourTarget>
      {programOver(program) ? <ProgramDone program={program} /> : null}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: { gap: 14 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 },
});
