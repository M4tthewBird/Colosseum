/**
 * Big features in What's new: a card with a live preview drawn from the real components, what the
 * feature does, where it lives, and "Show me", which opens that screen and lights up the spot.
 * Releases name these by FeatureId (src/data/changelog.ts).
 */
import { router, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { CityArt, DressedGladiator } from '@/components/art/Art';
import { FillButton } from '@/components/Buttons';
import { Glass } from '@/components/Glass';
import { ColosseumIcon } from '@/components/ColosseumIcon';
import {
  Bell,
  Check,
  ChevronRight,
  Dumbbell,
  Footprints,
  House,
  MapPin,
  Star,
  Trophy,
  User,
  Zap,
} from '@/components/icons';
import { LogoMark } from '@/components/Logo';
import { QrCode } from '@/components/QrCode';
import { Chip } from '@/components/Segmented';
import { Medallion } from '@/features/badges/Medallion';
import { GameModeAction } from '@/features/game/GameModeViews';
import { LeagueEmblem, LevelLine } from '@/features/game/GameViews';
import { LEAGUES } from '@/lib/game/levels';
import { ProgressBar } from '@/components/Charts';
import { NewTag } from '@/features/onboarding/NewTag';
import { enablePush, usePushState } from '@/features/push/push';
import { friendLink } from '@/features/social/FriendLink';
import type { FeatureId, Highlight } from '@/lib/changelog';
import { useData } from '@/stores/data';
import { usePrefs } from '@/stores/prefs';
import { toast } from '@/stores/ui';
import { colors, type } from '@/theme/tokens';
import { showGuide, showSpotlight } from './Spotlight';

/** The exercise the user logged most (sets), else Bench Press, else any. */
function favoriteDemoExercise(): string | null {
  const { sessions, exercises } = useData.getState();
  const count = new Map<string, number>();
  for (const s of Object.values(sessions))
    for (const x of s.sets) count.set(x.exercise_id, (count.get(x.exercise_id) ?? 0) + 1);
  const top = [...count.entries()].sort((a, b) => b[1] - a[1]).find(([id]) => exercises[id]);
  if (top) return top[0];
  const all = Object.values(exercises);
  return (all.find((e) => e.name === 'Bench Press') ?? all[0])?.id ?? null;
}

const SHOW: Record<FeatureId, () => void> = {
  badges: () =>
    showSpotlight(
      {
        target: 'profile-sections',
        radius: 9,
        title: 'Your badges',
        body: 'They live in Profile → Badges. Tap a badge to see every tier and when you got it.',
      },
      { pathname: '/profile', params: { section: 'badges' } },
    ),
  'friend-qr': () =>
    showSpotlight(
      {
        target: 'friends-qr',
        radius: 16,
        title: 'My QR',
        body: 'Tap My QR and let a friend scan it with the phone camera. They tap Add friend and you’re in each other’s Arena.',
      },
      '/arena/friends',
      '/arena',
    ),
  favorites: () => {
    const id = favoriteDemoExercise();
    const request = {
      target: 'exercise-favorite',
      radius: 15,
      title: 'Tap the star',
      body: 'The star sits on every exercise: here, on the exercise image in a workout and in the list when you add one.',
    };
    if (id)
      showSpotlight(
        request,
        { pathname: '/profile/exercise/[id]', params: { id } } as Href,
        '/profile',
      );
    else showSpotlight({ ...request, target: 'profile-sections' }, '/profile');
  },
  generate: () =>
    showGuide([
      {
        route: '/workouts/gym',
        target: 'workouts-generate',
        radius: 27,
        title: 'Generate a workout',
        body: 'It starts here, in Workouts → Gym. Let’s build one together.',
      },
      {
        route: { pathname: '/generate', params: { preset: 'full' } },
        target: 'gen-train',
        radius: 18,
        title: 'What to train',
        body: 'Pick Full body, Upper, Lower, Push or Pull. Prefer to choose? Tap single muscles below.',
      },
      {
        route: { pathname: '/generate', params: { preset: 'full' } },
        target: 'gen-equipment',
        radius: 18,
        title: 'What you have',
        body: 'A full gym, dumbbells, your bodyweight with a bar, or at home with nothing. Switch any time.',
      },
      {
        route: { pathname: '/generate', params: { preset: 'full' } },
        target: 'gen-time',
        radius: 18,
        title: 'How long you have',
        body: 'Colosseum tells you what fits, like 5 exercises with 2 sets each, and how hard to go. Prefer fewer exercises with more sets? One tap.',
      },
      {
        route: { pathname: '/generate', params: { preset: 'full' } },
        target: 'gen-plan',
        radius: 22,
        title: 'Your workout',
        body: 'Swap any exercise, shuffle them all, then start it or save it. New to the gym? A guide below explains how to do it.',
      },
    ]),
  'train-together': () => {
    usePrefs.getState().setArenaScope('friends');
    showGuide([
      {
        route: '/',
        target: 'today-plans',
        radius: 27,
        title: 'Say you are going',
        body: 'Tap Going to train, under the Forum, and pick a time. Friends and people from your gym see it and can say they are in.',
      },
      {
        route: '/arena/friends',
        via: '/arena',
        target: 'friends-plans',
        radius: 27,
        title: 'Or invite one friend',
        body: 'In Friends, tap Invite to train and choose who. They see the invite on Today and answer I’m in or Can’t.',
      },
      {
        route: '/arena',
        preview: <TogetherPreview />,
        title: 'After the workout',
        body: 'At the end of a workout, tap Confirm together. One of you shows this code, the other scans it and confirms. There you can also tap Share on the Forum.',
      },
      {
        route: '/arena',
        target: 'arena-together',
        radius: 22,
        title: 'It counts in the Arena',
        body: 'Workouts you confirm show up here, and on the Together board at the top of the Arena.',
      },
    ]);
  },
  // Turned on right on the card (NotificationsAction); Show me is the fallback.
  notifications: () => router.navigate('/profile/settings'),
  city: () => router.navigate('/city'),
  fight: () => router.push('/fight'),
  // Answered right on the card (GameModeAction); Show me is the fallback.
  'game-mode': () => router.navigate('/profile/settings'),
  running: () =>
    showSpotlight(
      {
        target: 'workouts-run',
        radius: 22,
        title: 'Log a run',
        body: 'Type the distance and time. A run from 3 km or 20 minutes earns what a workout earns and counts in wars.',
      },
      '/workouts',
    ),
  game: () => {
    usePrefs.getState().setColosseumMode('league');
    showGuide([
      {
        route: '/profile',
        target: 'profile-level',
        radius: 12,
        title: 'Your level',
        body: 'Every workout earns XP: more for PRs, your streak and training verified at the gym. Never for extra sets. Levels raise your rank from Tiro to Rudiarius.',
      },
      {
        route: '/',
        target: 'today-season',
        radius: 22,
        title: 'This season',
        body: 'Laurels put you in a league: Bronze, Silver, Gold, Imperator’s Arena. A new season starts every month.',
      },
      {
        route: '/',
        target: 'today-checkin',
        radius: 22,
        title: 'Check in at the gym',
        body: 'Scan your gym’s QR poster when you arrive and when you leave. Verified workouts earn more and count in wars.',
      },
      {
        route: '/city',
        target: 'city-places',
        radius: 22,
        title: 'The City',
        body: 'The Colosseum holds the league, duels with friends and Bellum, the monthly war of the gyms in your city. Your ludus, your gym’s temple, the forge and your domus are here too.',
      },
    ]);
  },
};

/** A code to show in the guide: only a picture, it leads nowhere. */
function TogetherPreview() {
  const username = useData((s) => s.profile?.username ?? 'you');
  return (
    <View style={styles.qr}>
      <QrCode value={friendLink(username)} size={96} />
    </View>
  );
}

const GUIDED: FeatureId[] = ['generate', 'train-together', 'game'];

function Preview({ feature }: { feature: FeatureId }) {
  const username = useData((s) => s.profile?.username ?? 'you');
  switch (feature) {
    case 'fight':
      return (
        <View style={styles.row}>
          <View style={{ transform: [{ scaleX: -1 }] }}>
            <DressedGladiator
              outfit={{
                armour: 'armour_tunic',
                helmet: 'helmet_murmillo',
                shield: 'shield_scutum',
              }}
              width={104}
            />
          </View>
          <DressedGladiator
            outfit={{ armour: 'armour_leopard', helmet: 'helmet_thraex', weapon: 'weapon_sica' }}
            width={104}
          />
        </View>
      );
    case 'badges':
      return (
        <View style={styles.row}>
          <Medallion icon="dumbbell" level={2} earned size={60} />
          <Medallion icon="bench" level={3} earned size={76} value={100} />
          <Medallion icon="flame" level={5} earned size={60} />
        </View>
      );
    case 'friend-qr':
      return (
        <View style={styles.qr}>
          <QrCode value={friendLink(username)} size={96} />
        </View>
      );
    case 'favorites':
      return <FavoritesPreview />;
    case 'generate':
      return (
        <View style={{ gap: 10, alignItems: 'center' }}>
          <View style={[styles.row, { gap: 6 }]}>
            <Chip label="Full body" selected />
            <Chip label="Upper" />
            <Chip label="Lower" />
          </View>
          <View style={styles.list}>
            <View style={styles.item}>
              <Zap size={16} color={colors.accent} strokeWidth={2.2} />
              <Text style={type.bodyStrong}>45 min: 5 exercises, 2 sets each</Text>
            </View>
          </View>
        </View>
      );
    case 'notifications':
      return <NotificationPreview />;
    case 'game':
      return (
        <View style={[styles.row, { gap: 14 }]}>
          <LeagueEmblem league={LEAGUES[2]} size={56} />
          <View style={{ gap: 6, width: 170 }}>
            <LevelLine level={11} />
            <ProgressBar value={0.7} height={5} />
            <Text style={type.small}>+140 XP · +25 laurels</Text>
          </View>
        </View>
      );
    case 'city':
      return <CityArt width={240} />;
    case 'game-mode':
      return <TabsPreview />;
    case 'running':
      return (
        <View style={[styles.row, { gap: 14 }]}>
          <Footprints size={40} color={colors.accent} strokeWidth={2} />
          <View style={{ gap: 4 }}>
            <Text style={[type.bodyStrong, { fontSize: 22 }]}>5:12 /km</Text>
            <Text style={type.small}>5 km · 26:00 · +100 XP</Text>
          </View>
        </View>
      );
    case 'train-together':
      return (
        <View style={[styles.row, { gap: 10 }]}>
          <Avatar name="Tomáš Král" size={44} />
          <View style={{ gap: 6 }}>
            <Text style={type.bodyStrong}>Today 17:30</Text>
            <Chip label="I'm in" selected />
          </View>
        </View>
      );
  }
}

/** The tab bar with the new City tab lit. */
function TabsPreview() {
  const tabs = [
    { label: 'Today', Icon: House },
    { label: 'Workouts', Icon: Dumbbell },
    { label: 'Arena', Icon: Trophy },
    { label: 'City', Icon: ColosseumIcon, on: true },
    { label: 'Profile', Icon: User },
  ];
  return (
    <View style={styles.tabs}>
      {tabs.map(({ label, Icon, on }) => (
        <View key={label} style={[styles.tab, on && { backgroundColor: colors.fill }]}>
          <Icon size={20} color={on ? colors.accent : colors.text2} strokeWidth={2} />
          <Text style={[type.tab, { color: on ? colors.accent : colors.text2 }]}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

/** A notification as it shows on the lock screen. */
function NotificationPreview() {
  return (
    <View style={styles.notice}>
      <View style={styles.noticeIcon}>
        <LogoMark size={22} color="#fff" />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <View style={styles.row}>
          <Text style={[type.captionStrong, { flex: 1, color: colors.text }]}>COLOSSEUM</Text>
          <Text style={type.small}>now</Text>
        </View>
        <Text style={type.bodyStrong} numberOfLines={1}>
          New in Colosseum
        </Text>
        <Text style={type.caption} numberOfLines={1}>
          News and updates land here
        </Text>
      </View>
    </View>
  );
}

/** On the notifications card: turns them on right here, or says why it cannot. */
function NotificationsAction() {
  const { state, setState } = usePushState();
  const [busy, setBusy] = useState(false);
  if (state == null) return null;
  if (state === 'on')
    return (
      <View style={styles.done}>
        <Check size={16} color={colors.accent} strokeWidth={2.6} />
        <Text style={type.bodyStrong}>Notifications are on for this device</Text>
      </View>
    );
  if (state !== 'off')
    return (
      <Text style={styles.body}>
        {state === 'needs-install'
          ? 'On iPhone they work in the app on your Home Screen: Share → Add to Home Screen, then open Colosseum from there and turn them on.'
          : state === 'blocked'
            ? 'Notifications are blocked for Colosseum. Allow them in your phone’s or browser’s settings.'
            : 'This browser cannot show notifications. Open Colosseum on your phone.'}
      </Text>
    );
  return (
    <FillButton
      label="Turn on notifications"
      icon={Bell}
      size="sm"
      loading={busy}
      disabled={busy}
      style={{ alignSelf: 'flex-start', height: 44, paddingRight: 18 }}
      onPress={async () => {
        setBusy(true);
        try {
          const next = await enablePush();
          setState(next);
          if (next === 'on') toast('Notifications on');
        } catch (e) {
          toast(e instanceof Error ? e.message : 'Could not turn notifications on');
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}

function FavoritesPreview() {
  const names = useData((s) => {
    const fav = Object.entries(s.exercisePrefs)
      .filter(([, p]) => p.favorite)
      .map(([id]) => s.exercises[id]?.name)
      .filter(Boolean) as string[];
    return fav.slice(0, 2).join('|');
  });
  const list = names ? names.split('|') : ['Bench Press', 'Pull-up'];
  return (
    <View style={{ gap: 8, width: '100%', maxWidth: 260 }}>
      <View style={[styles.row, { gap: 6 }]}>
        <Chip label="★ Favorites" selected />
        <Chip label="Chest" />
      </View>
      <View style={styles.list}>
        {list.map((n, i) => (
          <View key={n} style={[styles.item, i > 0 && styles.itemLine]}>
            <Text style={[type.body, { flex: 1 }]} numberOfLines={1}>
              {n}
            </Text>
            <Star size={18} color={colors.accent} fill={colors.accent} strokeWidth={2.2} />
          </View>
        ))}
      </View>
    </View>
  );
}

export function HighlightCard({
  highlight: h,
  fresh,
}: {
  highlight: Highlight;
  /** Just arrived: says so on the card. */
  fresh?: boolean;
}) {
  return (
    <Glass radius={22} style={styles.card} accessibilityLabel={`New: ${h.title}`}>
      <PreviewFrame>
        <Preview feature={h.feature} />
      </PreviewFrame>
      <View style={{ gap: 4, paddingHorizontal: 2 }}>
        {fresh ? <NewTag /> : null}
        <Text style={type.title}>{h.title}</Text>
        <Text style={styles.body}>{h.body}</Text>
        <View style={styles.where}>
          <MapPin size={13} color={colors.accent} strokeWidth={2.2} />
          <Text style={type.captionStrong}>{h.where}</Text>
        </View>
      </View>
      {h.feature === 'notifications' ? (
        <NotificationsAction />
      ) : h.feature === 'game-mode' ? (
        <GameModeAction />
      ) : (
        <FillButton
          label={GUIDED.includes(h.feature) ? 'Show me how it works' : 'Show me'}
          icon={ChevronRight}
          size="sm"
          style={{ alignSelf: 'flex-start', height: 44, paddingRight: 18 }}
          onPress={() => SHOW[h.feature]()}
        />
      )}
    </Glass>
  );
}

function PreviewFrame({ children }: { children: ReactNode }) {
  return (
    <View style={styles.preview} aria-hidden>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, gap: 12 },
  preview: {
    minHeight: 132,
    borderRadius: 16,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  qr: { backgroundColor: colors.white, borderRadius: 12, padding: 8 },
  list: { backgroundColor: colors.white, borderRadius: 12, paddingHorizontal: 12 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 },
  itemLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  body: { fontSize: 15, lineHeight: 21, color: colors.text2 },
  where: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%',
    maxWidth: 300,
    padding: 12,
    borderRadius: 18,
    backgroundColor: colors.white,
    boxShadow: '0 2px 10px rgba(0,0,0,0.08)',
  },
  noticeIcon: {
    width: 38,
    height: 38,
    borderRadius: 9,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  done: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  tabs: {
    flexDirection: 'row',
    gap: 2,
    padding: 4,
    borderRadius: 26,
    backgroundColor: colors.white,
    boxShadow: '0 2px 10px rgba(0,0,0,0.08)',
  },
  tab: {
    width: 56,
    height: 46,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
});
