/**
 * City → Ludus: your crew of 2–10 (any gyms). Create or join one; then the crew, its wars and
 * its fortress. The leader declares wars and can remove members.
 */
import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import { DressedGladiator } from '@/components/art/Art';
import { Avatar } from '@/components/Avatar';
import { FillButton, IconButton, TextButton } from '@/components/Buttons';
import { FormField, FormGroup } from '@/components/Form';
import { Glass, GlassCard } from '@/components/Glass';
import {
  Crown,
  Hammer,
  LogIn,
  Plus,
  QrCode as QrIcon,
  Share as ShareIcon,
  Swords,
  X,
} from '@/components/icons';
import { EmptyState, ListGroup, ListRow, SectionHeader } from '@/components/List';
import { QrCode } from '@/components/QrCode';
import { SearchField } from '@/components/SearchField';
import { Segmented } from '@/components/Segmented';
import { Sheet } from '@/components/Sheet';
import { errorText } from '@/lib/errors';
import { LAURELS, LUDUS, WAR } from '@/lib/game/config';
import { GEAR_SLOTS, worn } from '@/lib/game/gear';
import { rootPicture } from '@/lib/game/grounds';
import { formatMinutes } from '@/lib/game/hours';
import { currentLevel, fortressLevel, fortressStage, timeLeftText } from '@/lib/game/fortress';
import { formatKg } from '@/lib/formulas';
import { useData } from '@/stores/data';
import { confirm, toast } from '@/stores/ui';
import { accentA, colors, tabular, type } from '@/theme/tokens';
import {
  useCreateLudus,
  useDeclareWar,
  useJoinLudus,
  useLeaveLudus,
  useLudusDirectory,
  useLudusRanking,
  useLudusRecords,
  useMyLudus,
  useRemoveMember,
  useWars,
  type Ludus,
  type LudusListing,
  type War,
} from './api';
import { CITY_PIECES } from './city/pieces';
import { display, ink, line, paper } from './city/paintedTheme';
import { useGladiator } from './cityApi';
import { FortressView } from './FortressView';
import { GloriaRules, GloriaStats, LudusBadges, LudusRanking, WarHistory } from './GloriaViews';

export function ludusLink(code: string): string {
  return Linking.createURL(`/ludus/${code}`);
}

export function LudusView() {
  const ludus = useMyLudus();
  if (ludus.isLoading) return <Text style={type.caption}>Loading…</Text>;
  // What was loaded before stays when it cannot be refreshed.
  if (ludus.data === undefined) return <EmptyState title="Could not load" text="Are you online?" />;
  return ludus.data ? <MyLudus ludus={ludus.data} /> : <NoLudus />;
}

function NoLudus() {
  const [sheet, setSheet] = useState<'create' | 'join' | null>(null);
  return (
    <View style={{ gap: 16 }}>
      <GlassCard radius={24} style={styles.hero}>
        <View style={styles.heroStage}>
          <Image
            source={CITY_PIECES['ludus-3'].image}
            style={styles.heroPicture}
            contentFit="contain"
            accessible={false}
          />
        </View>
        <View style={styles.heroBody}>
          <Text style={styles.heroName}>Your own ludus</Text>
          {[
            `Gather ${LUDUS.minMembers}–${LUDUS.maxMembers} friends, from any gym`,
            'Your hours at the gym build the fortress together',
            'Fight other ludi: the crew that trains more wins',
          ].map((t, i) => (
            <View key={t} style={styles.step}>
              <View style={styles.stepNo}>
                <Text style={styles.stepText}>{i + 1}</Text>
              </View>
              <Text style={[type.body, { flex: 1 }]}>{t}</Text>
            </View>
          ))}
        </View>
      </GlassCard>
      <FillButton label="Create a ludus" icon={Plus} onPress={() => setSheet('create')} />
      <FillButton label="Join with a code" icon={LogIn} onPress={() => setSheet('join')} />
      <LudusRanking mine={null} />
      {sheet === 'create' ? <CreateSheet onClose={() => setSheet(null)} /> : null}
      {sheet === 'join' ? <JoinSheet onClose={() => setSheet(null)} /> : null}
    </View>
  );
}

function CreateSheet({ onClose }: { onClose: () => void }) {
  const create = useCreateLudus();
  const [name, setName] = useState('');
  const [motto, setMotto] = useState('');
  const ok = name.trim().length >= 3 && name.trim().length <= LUDUS.nameMax;
  return (
    <Sheet
      visible
      onClose={onClose}
      title="New ludus"
      doneLabel="Create"
      doneDisabled={!ok || create.isPending}
      onDone={() =>
        create.mutate(
          { name, motto },
          {
            onSuccess: () => (toast('Your ludus is ready. Invite your crew!', true), onClose()),
            onError: (e) => toast(errorText(e)),
          },
        )
      }
    >
      <FormGroup>
        <FormField
          label="Name"
          value={name}
          onChangeText={setName}
          maxLength={LUDUS.nameMax}
          placeholder="Ferrum Vincit"
          autoFocus
        />
        <FormField
          label="Motto"
          value={motto}
          onChangeText={setMotto}
          maxLength={LUDUS.mottoMax}
          placeholder="Optional"
        />
      </FormGroup>
      <Text style={type.small}>You lead it: you declare wars and can remove members.</Text>
    </Sheet>
  );
}

function JoinSheet({ onClose, initial = '' }: { onClose: () => void; initial?: string }) {
  const join = useJoinLudus();
  const [code, setCode] = useState(initial);
  const clean = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return (
    <Sheet
      visible
      onClose={onClose}
      title="Join a ludus"
      doneLabel="Join"
      doneDisabled={clean.length !== 6 || join.isPending}
      onDone={() =>
        join.mutate(clean, {
          onSuccess: () => (toast('Welcome to the ludus!', true), onClose()),
          onError: (e) => toast(errorText(e)),
        })
      }
    >
      <FormGroup>
        <FormField
          label="Code"
          value={code}
          onChangeText={setCode}
          autoCapitalize="characters"
          maxLength={8}
          placeholder="6 characters"
          autoFocus
        />
      </FormGroup>
      <Text style={type.small}>
        Ask the crew for their code, or scan their invite QR with the phone camera.
      </Text>
    </Sheet>
  );
}

type Section = 'crew' | 'fortress' | 'fame';
const SECTIONS: { value: Section; label: string }[] = [
  { value: 'crew', label: 'Crew & war' },
  { value: 'fortress', label: 'Fortress' },
  { value: 'fame', label: 'Fame' },
];

/** A member as their gladiator, in the gear they wear. The list below opens their profile. */
function MemberFigure({ id, name }: { id: string; name: string }) {
  const glad = useGladiator(id).data;
  return (
    <View style={styles.member}>
      <DressedGladiator
        outfit={Object.fromEntries(
          GEAR_SLOTS.map((s) => [s.id, worn(glad?.loadout ?? {}, s.id).id]),
        )}
        width={78}
      />
      <Text style={styles.memberName} numberOfLines={1}>
        {name}
      </Text>
      <Text style={[type.small, tabular]}>Power {glad?.power ?? '—'}</Text>
    </View>
  );
}

function MyLudus({ ludus }: { ludus: Ludus }) {
  const myId = useData((s) => s.userId);
  const leader = ludus.myRole === 'leader';
  const [invite, setInvite] = useState(false);
  const [fight, setFight] = useState(false);
  const leave = useLeaveLudus();
  const remove = useRemoveMember();
  const wars = useWars(ludus.id);
  const place = useLudusRanking(ludus.id).data?.find((r) => r.id === ludus.id)?.place ?? null;
  const temple = currentLevel(ludus.buildings.find((b) => b.building === 'temple'));
  const active = (wars.data ?? []).find((w) => !w.settled_at);
  const past = (wars.data ?? []).filter((w) => w.settled_at);
  const full = ludus.members.length >= ludus.limit;
  const stage = fortressStage(fortressLevel(ludus.buildings));
  const [section, setSection] = useState<Section>('crew');

  return (
    <View style={{ gap: 16 }}>
      <GlassCard radius={24} style={styles.hero}>
        <View style={styles.heroStage}>
          <Image
            source={CITY_PIECES[rootPicture('ludus', stage, 1)].image}
            style={styles.heroPicture}
            contentFit="contain"
            accessible={false}
          />
        </View>
        <View style={styles.heroBody}>
          <Text style={styles.heroName} numberOfLines={1} accessibilityRole="header">
            {ludus.name}
          </Text>
          {ludus.motto ? (
            <Text style={[type.caption, { fontStyle: 'italic' }]} numberOfLines={2}>
              “{ludus.motto}”
            </Text>
          ) : null}
          <GloriaStats record={ludus.record} place={place} />
          <FillButton
            size="sm"
            label={full ? 'Invite code' : 'Invite friends'}
            icon={QrIcon}
            onPress={() => setInvite(true)}
          />
        </View>
      </GlassCard>

      <Segmented
        options={SECTIONS}
        value={section}
        onChange={setSection}
        accessibilityLabel="Ludus sections"
      />

      {section === 'crew' ? (
        <>
          <SectionHeader
            title="War"
            right={
              leader && !active ? (
                <TextButton label="Declare war" accent onPress={() => setFight(true)} />
              ) : undefined
            }
          />
          {active ? (
            <WarCard war={active} mine={ludus.id} />
          ) : (
            <EmptyState
              title="At peace"
              text={
                ludus.members.length < LUDUS.minMembers
                  ? `A ludus needs ${LUDUS.minMembers} members to fight. Invite your crew.`
                  : leader
                    ? `Declare war on another ludus. For ${WAR.days} days, verified workouts at the gym score points; the crew with more per member wins.`
                    : 'Your leader declares wars. When one starts, every verified workout counts.'
              }
            />
          )}
          <SectionHeader
            title="Members"
            right={
              full ? (
                <Text style={type.small}>Full</Text>
              ) : (
                <TextButton label="Invite" accent onPress={() => setInvite(true)} />
              )
            }
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.rail}>
            <View style={styles.railRow}>
              {ludus.members.map((m) => (
                <MemberFigure key={m.id} id={m.id} name={m.id === myId ? 'You' : m.display_name} />
              ))}
            </View>
          </ScrollView>
          <ListGroup>
            {ludus.members.map((m) => (
              <ListRow
                key={m.id}
                height={58}
                chevron={m.id !== myId}
                onPress={
                  m.id === myId
                    ? undefined
                    : () => router.push({ pathname: '/user/[id]', params: { id: m.id } })
                }
                left={<Avatar name={m.display_name} url={m.avatar_url} size={36} />}
                title={
                  <Text style={type.bodyStrong} numberOfLines={1}>
                    {m.id === myId ? 'You' : m.display_name}{' '}
                    {m.role === 'leader' ? (
                      <Crown size={13} color={colors.accent} strokeWidth={2.4} />
                    ) : null}
                  </Text>
                }
                subtitle={m.role === 'leader' ? 'Leader' : `@${m.username}`}
                rightInteractive={leader && m.id !== myId}
                right={
                  leader && m.id !== myId ? (
                    <IconButton
                      icon={X}
                      size={32}
                      iconSize={15}
                      accessibilityLabel={`Remove ${m.display_name}`}
                      onPress={async () => {
                        if (
                          await confirm({
                            title: `Remove ${m.display_name}?`,
                            message: 'They can join again with the code.',
                            confirmLabel: 'Remove',
                            destructive: true,
                          })
                        )
                          remove.mutate(m.id, { onError: (e) => toast(errorText(e)) });
                      }}
                    />
                  ) : undefined
                }
              />
            ))}
          </ListGroup>

          <TextButton
            label="Leave the ludus"
            style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center' }}
            onPress={async () => {
              const last = ludus.members.length === 1;
              if (
                await confirm({
                  title: `Leave ${ludus.name}?`,
                  message: last
                    ? 'You are the last member: the ludus, its treasury and fortress close for good.'
                    : leader
                      ? 'The longest member becomes the leader. The hours you brought stay with the ludus.'
                      : 'The hours you brought stay with the ludus.',
                  confirmLabel: 'Leave',
                  destructive: true,
                })
              )
                leave.mutate(undefined, { onError: (e) => toast(errorText(e)) });
            }}
          />
        </>
      ) : section === 'fortress' ? (
        <>
          <FillButton
            label="Build on the training ground"
            icon={Hammer}
            onPress={() =>
              router.push({ pathname: '/city/ground', params: { kind: 'ludus', id: ludus.id } })
            }
          />

          <FortressView
            kind="ludus"
            id={ludus.id}
            title={ludus.name}
            entry={false}
            extra={temple ? <HallOfRecords ludusId={ludus.id} /> : undefined}
          />
        </>
      ) : (
        <>
          <WarHistory wars={past} mine={ludus.id} />
          <SectionHeader title="Badges" />
          <LudusBadges record={ludus.record} />
          <LudusRanking mine={ludus.id} />
          <GloriaRules />
        </>
      )}
      {invite ? <InviteSheet ludus={ludus} onClose={() => setInvite(false)} /> : null}
      {fight ? <WarSheet ludus={ludus} onClose={() => setFight(false)} /> : null}
    </View>
  );
}

function InviteSheet({ ludus, onClose }: { ludus: Ludus; onClose: () => void }) {
  const link = ludusLink(ludus.code);
  return (
    <Sheet visible onClose={onClose} title="Invite">
      <View style={styles.qr}>
        <QrCode value={link} size={200} />
      </View>
      <Text
        style={[styles.code, tabular]}
        accessibilityLabel={`Code ${ludus.code.split('').join(' ')}`}
      >
        {ludus.code}
      </Text>
      <Text style={[type.caption, { textAlign: 'center' }]}>
        Friends scan this with the phone camera, or type the code in City → Ludus → Join.
      </Text>
      <FillButton
        label="Share link"
        icon={ShareIcon}
        onPress={() =>
          void Share.share({ message: `Join my ludus ${ludus.name} on Colosseum: ${link}` }).catch(
            () => {},
          )
        }
        style={{ marginBottom: 8 }}
      />
    </Sheet>
  );
}

/** The leader picks a ludus to attack. */
function WarSheet({ ludus, onClose }: { ludus: Ludus; onClose: () => void }) {
  const [q, setQ] = useState('');
  const list = useLudusDirectory(q);
  const declare = useDeclareWar();
  const pick = async (target: LudusListing) => {
    if (
      await confirm({
        title: `Declare war on ${target.name}?`,
        message: `For ${WAR.days} days, verified workouts at the gym score points (${WAR.perWorkout} each, +${WAR.pr} per PR, +${WAR.perDay} per day). Points are divided by active members, so size does not decide. The winner takes up to ${formatMinutes(WAR.maxSpoils)} of their hours, ${LAURELS.warWin} laurels each and gloria; one of the loser's buildings gets damaged.`,
        confirmLabel: 'Declare war',
      })
    )
      declare.mutate(target, {
        onSuccess: () => (toast(`War on ${target.name}! Train at the gym.`, true), onClose()),
        onError: (e) => toast(errorText(e)),
      });
  };
  const rows = (list.data ?? []).filter((l) => l.id !== ludus.id);
  return (
    <Sheet visible onClose={onClose} title="Declare war">
      <SearchField value={q} onChangeText={setQ} placeholder="Search ludi" />
      {rows.length ? (
        <ListGroup>
          {rows.map((l) => (
            <ListRow
              key={l.id}
              height={56}
              onPress={() => void pick(l)}
              left={
                <View style={styles.smallCrest}>
                  <Swords size={16} color={colors.text} strokeWidth={2} />
                </View>
              }
              title={l.name}
              subtitle={`${l.members} member${l.members === 1 ? '' : 's'}${l.motto ? ` · ${l.motto}` : ''}`}
            />
          ))}
        </ListGroup>
      ) : (
        <Text style={[type.caption, { textAlign: 'center', padding: 16 }]}>
          {list.isLoading
            ? 'Loading…'
            : list.isError
              ? 'Could not load. Are you online?'
              : 'No ludus found'}
        </Text>
      )}
    </Sheet>
  );
}

export function WarCard({ war, mine }: { war: War; mine: string }) {
  const weAttack = war.attacker.id === mine;
  const us = weAttack ? war.attacker_score : war.defender_score;
  const them = weAttack ? war.defender_score : war.attacker_score;
  const enemy = weAttack ? war.defender : war.attacker;
  const total = us + them || 1;
  const leading = us > them || (us === them && !weAttack);
  return (
    <GlassCard
      radius={22}
      style={{ gap: 12, padding: 16 }}
      accessibilityLabel={`War against ${enemy.name}`}
    >
      <View style={styles.row}>
        <View style={[styles.smallCrest, { backgroundColor: accentA(0.1) }]}>
          <Swords size={16} color={colors.accent} strokeWidth={2.2} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={type.bodyStrong} numberOfLines={1}>
            {weAttack ? `You attack ${enemy.name}` : `${enemy.name} attacks you`}
          </Text>
          <Text style={[type.small, tabular]}>Ends in {timeLeftText(war.ends_at)}</Text>
        </View>
        <Text style={[styles.leading, leading && { color: colors.accent }]}>
          {leading ? 'Leading' : 'Behind'}
        </Text>
      </View>
      <View style={styles.versus}>
        <View style={{ flex: 1 }}>
          <Text style={type.small}>You</Text>
          <Text style={[styles.score, tabular]}>{us.toFixed(1)}</Text>
        </View>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <Text style={type.small} numberOfLines={1}>
            {enemy.name}
          </Text>
          <Text style={[styles.score, tabular, { color: colors.text2 }]}>{them.toFixed(1)}</Text>
        </View>
      </View>
      <View style={styles.tug}>
        <View style={[styles.tugUs, { flex: us / total || 0.0001 }]} />
        <View style={{ flex: them / total || 0.0001 }} />
      </View>
      <Text style={type.small}>
        Points per active member. Only workouts verified at the gym count.
        {!weAttack && war.defender_palisade
          ? ` Your palisade adds ${war.defender_palisade * 5} %.`
          : weAttack && war.defender_palisade
            ? ` Their palisade adds ${war.defender_palisade * 5} %.`
            : ''}
      </Text>
    </GlassCard>
  );
}

function HallOfRecords({ ludusId }: { ludusId: string }) {
  const records = useLudusRecords(ludusId, true);
  const list = records.data ?? [];
  if (!list.length) return null;
  return (
    <Glass radius={22} style={{ padding: 16, gap: 10 }}>
      <Text style={type.bodyStrong}>Hall of records</Text>
      {list.map((r) => (
        <View key={r.lift} style={styles.row}>
          <Text style={[type.body, { flex: 1 }]}>{r.lift}</Text>
          <Text style={type.caption} numberOfLines={1}>
            {r.display_name}
          </Text>
          <Text style={[type.bodyStrong, tabular]}>{formatKg(r.e1rm)} kg</Text>
        </View>
      ))}
      <Text style={type.small}>Estimated 1RM, built by your temple.</Text>
    </Glass>
  );
}

export { JoinSheet };

const styles = StyleSheet.create({
  hero: { padding: 0, overflow: 'hidden' },
  heroStage: { height: 210, padding: 14, backgroundColor: paper },
  heroPicture: { width: '100%', height: '100%' },
  heroBody: { gap: 12, padding: 16 },
  heroName: { fontFamily: display, fontSize: 24, color: ink },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepNo: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: accentA(0.08),
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { fontSize: 14, fontWeight: '700', color: colors.accent },
  rail: { marginHorizontal: -20 },
  railRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 20 },
  member: {
    width: 108,
    alignItems: 'center',
    gap: 2,
    padding: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: line,
    backgroundColor: paper,
  },
  memberName: { fontSize: 13, fontWeight: '600', color: ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  smallCrest: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qr: { alignSelf: 'center', padding: 14, backgroundColor: colors.white, borderRadius: 20 },
  code: {
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: 6,
    textAlign: 'center',
    color: colors.text,
  },
  leading: { fontSize: 12, fontWeight: '700', color: colors.text2 },
  versus: { flexDirection: 'row' },
  score: { fontSize: 28, fontWeight: '700', letterSpacing: -0.6, color: colors.text },
  tug: {
    flexDirection: 'row',
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: colors.fillStrong,
  },
  tugUs: { backgroundColor: colors.accent },
});
