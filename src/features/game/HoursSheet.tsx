/**
 * How hours are earned (impeccable critique 2026-11-27: hours bought everything but were never
 * explained where they are spent). Opened from every "N h to build with".
 */
import { router } from 'expo-router';
import { StyleSheet, Text } from 'react-native';

import { FillButton } from '@/components/Buttons';
import { MapPinCheck } from '@/components/icons';
import { Sheet } from '@/components/Sheet';
import { colors } from '@/theme/tokens';

export function HoursSheet({
  visible,
  onClose,
  whose,
}: {
  visible: boolean;
  onClose: () => void;
  /** Whose hours these are: "your own", or the ludus's or tribe's name and who shares them. */
  whose: string;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Hours" doneLabel="Got it" onDone={onClose}>
      <Text style={styles.text}>
        Hours are time at the gym. Every verified visit (scan the gym’s QR code when you arrive and
        when you leave, 20 minutes to 4 hours) adds its minutes to your house, your ludus and your
        tribe at once.
      </Text>
      <Text style={styles.text}>{whose}</Text>
      <FillButton
        label="Check in on Today"
        icon={MapPinCheck}
        onPress={() => {
          onClose();
          router.navigate('/');
        }}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  text: { fontSize: 15, lineHeight: 21, color: colors.text },
});
