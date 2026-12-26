import { Cinzel_700Bold, useFonts } from '@expo-google-fonts/cinzel';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { CrashScreen } from '@/components/CrashScreen';
import { ConfirmHost, ToastHost } from '@/components/Overlays';
import { trackOpen } from '@/features/admin/events';
import { startAuth, useAuth } from '@/features/auth/auth';
import { SetOwnPassword } from '@/features/auth/SetOwnPassword';
import { setCurrentRoute, startErrorReports } from '@/features/feedback/report';
import { refreshPush } from '@/features/push/push';
import { GymConfirmHost } from '@/features/gyms/GymConfirm';
import { SpotlightHost } from '@/features/onboarding/Spotlight';
import { Tour } from '@/features/onboarding/Tour';
import { RestAlarm } from '@/features/workout/RestAlarm';
import { WorkoutGuard } from '@/features/workout/WorkoutGuard';
import { startSync } from '@/lib/sync';
import { useData } from '@/stores/data';
import { colors } from '@/theme/tokens';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: true,
      // Without a connection (a gym in a basement) a list asks anyway and says "Are you online?".
      // Left to wait in silence it looked like an empty one: no duels, no friends, no ludus.
      networkMode: 'always',
      refetchOnReconnect: true,
    },
    // A tap that needs the server says so at once instead of doing nothing until the signal is back.
    mutations: { networkMode: 'always' },
  },
});

export { CrashScreen as ErrorBoundary };

export default function RootLayout() {
  const [fontsLoaded] = useFonts({ Cinzel_700Bold });
  const hydrated = useData((s) => s.hydrated);
  const hasProfile = useData((s) => !!s.profile);
  const status = useAuth((s) => s.status);

  useEffect(() => {
    if (hydrated) startAuth();
  }, [hydrated]);
  useEffect(() => startSync(), []);
  useEffect(() => startErrorReports(), []);
  // Error reports say which screen it happened on.
  const pathname = usePathname();
  useEffect(() => setCurrentRoute(pathname), [pathname]);

  const ready = hydrated && status !== 'loading' && fontsLoaded;
  const signedIn = status === 'signedIn' && hasProfile;

  // Usage stats for the admin: opened today, and again when it comes back to the front.
  useEffect(() => {
    if (!signedIn) return;
    trackOpen();
    void refreshPush().catch(() => {});
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') trackOpen();
    });
    return () => sub.remove();
  }, [signedIn]);

  return (
    <QueryClientProvider client={queryClient}>
      <SafeAreaProvider>
        <StatusBar style="dark" />
        {ready ? (
          <Stack
            screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}
          >
            <Stack.Protected guard={signedIn}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen
                name="workout/[id]"
                options={{
                  presentation: 'fullScreenModal',
                  animation: 'slide_from_bottom',
                  gestureEnabled: false,
                }}
              />
              <Stack.Screen name="program/[id]" options={{ presentation: 'modal' }} />
              <Stack.Screen name="generate" options={{ presentation: 'modal' }} />
              <Stack.Screen name="session/[id]" />
              <Stack.Screen name="run/[id]" />
              <Stack.Screen name="user/[id]" />
              <Stack.Screen name="forum/index" />
              <Stack.Screen name="forum/[id]" />
              <Stack.Screen name="gym-poster" />
              <Stack.Screen name="forge" />
              <Stack.Screen name="style" />
              <Stack.Screen name="fight/index" />
              <Stack.Screen name="fight/[id]" />
              <Stack.Screen name="tribe/[id]" />
              <Stack.Screen name="tribe/compare" />
              <Stack.Screen name="tribe/war/[id]" />
            </Stack.Protected>
            <Stack.Protected guard={!signedIn}>
              <Stack.Screen name="(auth)" />
            </Stack.Protected>
            {/* Friend, workout, gym and ludus links (QR codes) open signed in or out. */}
            <Stack.Screen name="add/[username]" />
            <Stack.Screen name="together/[id]" />
            <Stack.Screen name="visit/[code]" />
            <Stack.Screen name="ludus/[code]" />
            <Stack.Screen name="privacy" />
            <Stack.Screen name="dev/components" />
          </Stack>
        ) : (
          // Wait for the stored session so deep links and reloads keep their route.
          <View style={{ flex: 1, backgroundColor: colors.bg }} />
        )}
        {ready && signedIn ? <Tour /> : null}
        {ready && signedIn ? <SpotlightHost /> : null}
        {ready && signedIn ? <GymConfirmHost /> : null}
        {ready && signedIn ? <WorkoutGuard /> : null}
        {ready && signedIn ? <RestAlarm /> : null}
        {ready && signedIn ? <SetOwnPassword /> : null}
        <ToastHost />
        <ConfirmHost />
      </SafeAreaProvider>
    </QueryClientProvider>
  );
}
