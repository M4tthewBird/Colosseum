/** After the last week of the active program: start it again from week 1. */
import { StyleSheet, Text, View } from 'react-native';

import { FillButton } from '@/components/Buttons';
import { Repeat } from '@/components/icons';
import type { Program } from '@/lib/types';
import { useData } from '@/stores/data';
import { toast } from '@/stores/ui';
import { type } from '@/theme/tokens';

export function ProgramDone({ program }: { program: Program }) {
  const restart = useData((s) => s.setActiveProgram);
  return (
    <View style={styles.done}>
      <Text style={type.caption}>
        You finished {program.weeks === 1 ? 'its week' : `all ${program.weeks} weeks`}. Start again
        from week 1, or pick another program. Until then your workouts keep the full number of sets.
      </Text>
      <FillButton
        label="Start again from week 1"
        icon={Repeat}
        size="sm"
        style={styles.button}
        onPress={() => {
          restart(program.id);
          toast(`${program.name} starts again from week 1`);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  done: { gap: 10 },
  button: { height: 44 },
});
