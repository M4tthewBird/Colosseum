/** Room for what floats at the bottom of the tabs: the tab bar, and the Resume bar in a workout. */
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useData } from '@/stores/data';
import { useWorkout } from '@/stores/workout';
import { space } from '@/theme/tokens';

/** A workout is in progress, so the Resume bar shows above the tab bar. */
export function useWorkoutRunning(): boolean {
  const id = useWorkout((s) => s.sessionId);
  return useData((s) => !!id && !!s.sessions[id] && !s.sessions[id].finished_at);
}

/** From the bottom of the screen to the top of the floating bars. */
export function useBarsTop(): number {
  const insets = useSafeAreaInsets();
  const resume = useWorkoutRunning() ? space.resumeBarHeight + space.resumeBarGap : 0;
  return insets.bottom + space.tabBarBottom + space.tabBarHeight + resume;
}
