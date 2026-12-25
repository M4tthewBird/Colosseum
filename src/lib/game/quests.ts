/**
 * Today's quests: what to do next and what the game already gives for it (docs/GAME.md §1–4).
 * They only point at existing rewards and never add any. Pure — see quests.test.ts.
 */
import { LAURELS, STYLE, WAR, XP } from './config';
import {
  gearInSlot,
  owns,
  worn,
  type GearItem,
  type GearProgress,
  type GearSlot,
  type Loadout,
} from './gear';

export type QuestId = 'train' | 'checkin' | 'war' | 'ludus' | 'style' | 'gear' | 'pr' | 'week';

export interface Quest {
  id: QuestId;
  title: string;
  note: string;
  reward: string;
  done: boolean;
}

export interface QuestInput {
  trainedToday: boolean;
  prsToday: number;
  /** Null without a home gym: there is no poster to scan. */
  gymName: string | null;
  visitedToday: boolean;
  week: { workouts: number; target: number };
  hasStyle: boolean;
  hasLudus: boolean;
  /** The ludus's running war, and whether I scored in it today. */
  war: { enemy: string; scoredToday: boolean } | null;
  /** A stronger piece to put on: owned already, or covered by the wallet. */
  gear: { item: GearItem; owned: boolean } | null;
}

/** Four at most: train, check in, the one most useful next step in the game, and the week. */
export function todaysQuests(q: QuestInput): Quest[] {
  const list: Quest[] = [
    {
      id: 'train',
      title: 'Train today',
      note: 'At least 3 working sets, or a run, ride or swim',
      reward: `+${XP.workout} XP`,
      done: q.trainedToday,
    },
  ];
  if (q.gymName)
    list.push({
      id: 'checkin',
      title: `Check in at ${q.gymName}`,
      note: 'Scan the poster when you arrive and when you leave',
      reward: `+${XP.verified} XP`,
      done: q.visitedToday,
    });
  list.push(nextStep(q));
  const left = q.week.target - q.week.workouts;
  list.push({
    id: 'week',
    title: 'Reach your weekly goal',
    note:
      left > 0
        ? `${left} more workout${left === 1 ? '' : 's'} this week`
        : `${q.week.workouts} of ${q.week.target} workouts`,
    reward: `+${LAURELS.weeklyTarget} laurels`,
    done: left <= 0,
  });
  return list;
}

function nextStep(q: QuestInput): Quest {
  if (q.war && !q.war.scoredToday)
    return {
      id: 'war',
      title: `Score against ${q.war.enemy}`,
      note: 'Your ludus is at war: a verified workout or a run counts',
      reward: `+${WAR.perWorkout} points`,
      done: false,
    };
  if (!q.hasStyle)
    return {
      id: 'style',
      title: 'Choose your fighting style',
      note: 'Train its way and every such workout earns more',
      reward: `+${STYLE.xp} XP each`,
      done: false,
    };
  if (!q.hasLudus)
    return {
      id: 'ludus',
      title: 'Join a ludus',
      note: 'A crew of friends that builds and fights together',
      reward: 'Wars open',
      done: false,
    };
  if (q.gear)
    return {
      id: 'gear',
      title: `${q.gear.owned ? 'Put on' : 'Buy'} the ${q.gear.item.name}`,
      note: q.gear.owned
        ? 'You own stronger gear than you wear'
        : 'You have enough denarii for stronger gear',
      reward: `Power ${q.gear.item.power}`,
      done: false,
    };
  return {
    id: 'pr',
    title: 'Set a new PR',
    note: 'Beat your best on any exercise',
    reward: `+${XP.pr} XP`,
    done: q.prsToday > 0,
  };
}

/** The strongest piece in a slot that beats what is worn and is owned or covered by the wallet. */
export function betterGear(
  slot: GearSlot,
  loadout: Loadout,
  progress: GearProgress,
  wallet: number,
): GearItem | null {
  const now = worn(loadout, slot).power;
  return (
    gearInSlot(slot)
      .filter(
        (g) =>
          g.power > now &&
          (owns(g, progress) || (g.unlock.kind === 'denarii' && g.unlock.price <= wallet)),
      )
      .sort((a, b) => b.power - a.power)[0] ?? null
  );
}
