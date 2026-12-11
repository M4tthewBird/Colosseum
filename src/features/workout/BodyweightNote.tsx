/** Above the sets of a pull-up or a dip: 0 kg is your bodyweight, type only what you add. */
import { StyleSheet, Text } from 'react-native';

import { formatKg } from '@/lib/formulas';
import { colors } from '@/theme/tokens';

export function BodyweightNote({ kg }: { kg: number | null }) {
  return (
    <Text style={styles.note}>
      {kg
        ? `0 kg = your bodyweight (${formatKg(kg)} kg). Type only the extra weight from a belt or a vest: your records count ${formatKg(kg)} kg + extra. Only you see your bodyweight.`
        : 'Type only the extra weight from a belt or a vest (0 = none). Log your bodyweight in Profile → Body and your records will count it too.'}
    </Text>
  );
}

const styles = StyleSheet.create({
  note: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.text2,
    paddingHorizontal: 4,
    paddingBottom: 6,
  },
});
