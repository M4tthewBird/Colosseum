import { Stack } from 'expo-router';

import { colors } from '@/theme/tokens';

/**
 * The hub is always under a place opened from another tab (with `withAnchor`), so Back and the
 * City tab lead to it.
 */
export const unstable_settings = { anchor: 'index' };

export default function Layout() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />
  );
}
