/**
 * City → Your domus: your own house (docs/GAME.md §5a), the one home you have in the painted
 * world. It stands on paper like every painted place; building around it happens on its grid, and
 * the next level fills up with your own hours (time at the gym from verified visits).
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { ProgressBar } from '@/components/Charts';
import { FillButton } from '@/components/Buttons';
import { GlassCard } from '@/components/Glass';
import { Check, Hammer, Hourglass, Lock } from '@/components/icons';
import { SectionHeader } from '@/components/List';
import { errorText } from '@/lib/errors';
import {
  formatMinutes,
  HOUSE,
  HOUSE_ITEMS,
  houseName,
  houseUpgradeBlock,
  houseUpgradeMinutes,
} from '@/lib/game/hours';
import { toast } from '@/stores/ui';
import { colors, tabular, type } from '@/theme/tokens';
import { useHouse, useUpgradeHouse } from './api';
import { CITY_PIECES } from './city/pieces';
import { display, ink, inkMuted, line, paper, red } from './city/paintedTheme';
import { HoursSheet } from './HoursSheet';
import { confirmSpend } from './spend';

/** The painted house of a level, or the nearest lower one already painted. */
export function housePicture(level: number): string | null {
  for (let n = level; n >= 1; n--) if (CITY_PIECES[`home-${n}`]) return `home-${n}`;
  return null;
}

const toGrid = (place?: string) =>
  router.push({
    pathname: '/city/ground',
    params: place ? { kind: 'home', place } : { kind: 'home' },
  });

export function HouseView() {
  const house = useHouse();
  const upgrade = useUpgradeHouse();
  const [explain, setExplain] = useState(false);
  const h = house.data;
  if (!h) {
    return (
      <View style={{ gap: 10, alignItems: 'flex-start' }}>
        <Text style={type.caption}>
          {house.isError ? 'Could not load your house. Are you online?' : 'Loading your house…'}
        </Text>
        {house.isError ? (
          <FillButton label="Try again" size="sm" onPress={() => void house.refetch()} />
        ) : null}
      </View>
    );
  }
  const cost = houseUpgradeMinutes(h.level);
  const block = houseUpgradeBlock(h);
  const art = CITY_PIECES[housePicture(h.level) ?? ''];
  const next = h.level < HOUSE.maxLevel ? houseName(h.level + 1).toLowerCase() : null;

  const onUpgrade = async () => {
    if (cost == null || !next) return;
    const ok = await confirmSpend({
      title: `Upgrade to ${next}?`,
      cost: formatMinutes(cost),
      payer: 'your own hours',
      before: formatMinutes(h.minutes),
      after: formatMinutes(h.minutes - cost),
      confirmLabel: 'Upgrade',
    });
    if (ok)
      upgrade.mutate(h, {
        onSuccess: () => toast(`Your house is a ${next} now`, true),
        onError: (e) => toast(errorText(e)),
      });
  };

  return (
    <View style={{ gap: 12 }}>
      <GlassCard radius={24} style={styles.card}>
        <Pressable
          onPress={() => toGrid()}
          accessibilityRole="button"
          accessibilityLabel={`${houseName(h.level)}, level ${h.level} of ${HOUSE.maxLevel}. Build around your house`}
          style={styles.stage}
        >
          {art ? (
            <Image
              source={art.image}
              style={{ width: 236, height: (236 * art.height) / art.width }}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
            />
          ) : null}
          <View style={styles.levelChip}>
            <Text style={[styles.levelText, tabular]}>
              Lv {h.level} of {HOUSE.maxLevel}
            </Text>
          </View>
        </Pressable>
        <View style={styles.body}>
          <Text style={styles.name}>{houseName(h.level)}</Text>
          <FillButton
            label="Build around your house"
            icon={Hammer}
            ready
            onPress={() => toGrid()}
          />
          {cost != null && next ? (
            <View style={{ gap: 8 }}>
              <View style={styles.progressHead}>
                <Text style={[type.bodyStrong, { flex: 1 }]} numberOfLines={1}>
                  Next: {next}
                </Text>
                <Text style={[type.caption, tabular]}>
                  {formatMinutes(Math.min(h.minutes, cost))} of {formatMinutes(cost)}
                </Text>
              </View>
              <ProgressBar value={Math.min(1, h.minutes / cost)} height={6} />
              {block ? (
                <Pressable
                  onPress={() => setExplain(true)}
                  accessibilityRole="button"
                  style={styles.hours}
                >
                  <Hourglass size={14} color={colors.accent} strokeWidth={2.2} />
                  <Text style={[type.small, { flex: 1 }]}>
                    {formatMinutes(cost - h.minutes)} more at the gym.{' '}
                    <Text style={styles.link}>How hours work</Text>
                  </Text>
                </Pressable>
              ) : (
                <FillButton
                  label={`Upgrade to ${next} · ${formatMinutes(cost)}`}
                  size="sm"
                  icon={Hammer}
                  loading={upgrade.isPending}
                  onPress={() => void onUpgrade()}
                />
              )}
            </View>
          ) : (
            <Text style={type.caption}>Your house is a palace. There is nothing grander.</Text>
          )}
        </View>
      </GlassCard>

      <SectionHeader title="By your house" />
      <View style={styles.grid}>
        {HOUSE_ITEMS.map((item) => {
          const built = h.items.includes(item.id);
          const locked = h.level < HOUSE.itemsFrom;
          const pic = CITY_PIECES[item.id];
          return (
            <Pressable
              key={item.id}
              disabled={built || locked}
              onPress={() => toGrid(item.id)}
              accessibilityRole="button"
              accessibilityState={{ disabled: built || locked }}
              accessibilityLabel={`${item.name}, ${built ? 'built' : locked ? `from level ${HOUSE.itemsFrom}` : `${HOUSE.itemHours} hours, build it on the grid`}`}
              style={({ pressed }) => [styles.tile, pressed && { opacity: 0.8 }]}
            >
              <View style={styles.itemArt}>
                {pic ? (
                  <Image
                    source={pic.image}
                    style={{
                      width: 76,
                      height: Math.min(64, (76 * pic.height) / pic.width),
                      opacity: built ? 1 : 0.45,
                    }}
                    resizeMode="contain"
                    accessibilityIgnoresInvertColors
                  />
                ) : null}
              </View>
              <Text style={styles.itemName} numberOfLines={1}>
                {item.name}
              </Text>
              <View style={styles.status}>
                {built ? (
                  <>
                    <Check size={14} color={red} strokeWidth={2.6} />
                    <Text style={[styles.statusText, { color: red }]}>Built</Text>
                  </>
                ) : locked ? (
                  <>
                    <Lock size={12} color={inkMuted} strokeWidth={2.2} />
                    <Text style={styles.statusText}>From level {HOUSE.itemsFrom}</Text>
                  </>
                ) : (
                  <Text style={styles.statusText}>
                    {HOUSE.itemHours} h · <Text style={styles.link}>Build</Text>
                  </Text>
                )}
              </View>
            </Pressable>
          );
        })}
      </View>
      <HoursSheet
        visible={explain}
        onClose={() => setExplain(false)}
        whose="Your house is built with your own hours, and only you spend them."
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 0, overflow: 'hidden' },
  stage: {
    height: 216,
    backgroundColor: paper,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 16,
  },
  levelChip: {
    position: 'absolute',
    top: 12,
    left: 12,
    backgroundColor: 'rgba(255,251,243,0.92)',
    borderWidth: 1,
    borderColor: line,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  levelText: { color: ink, fontSize: 13, fontWeight: '700' },
  body: { padding: 16, gap: 14 },
  name: { fontFamily: display, fontSize: 20, color: ink, letterSpacing: 0.4 },
  progressHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  hours: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 },
  link: { color: colors.accent, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: {
    width: '48.5%',
    flexGrow: 0,
    padding: 12,
    gap: 4,
    borderRadius: 20,
    backgroundColor: paper,
    borderWidth: 1,
    borderColor: line,
  },
  itemArt: { height: 64, justifyContent: 'center' },
  itemName: { fontSize: 15, fontWeight: '600', color: ink },
  status: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 22 },
  statusText: { fontSize: 13, color: inkMuted },
});
