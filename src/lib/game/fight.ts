/**
 * An arena fight: two gladiators trade blows until one falls. For glory only, it earns nothing.
 * The same two gladiators get the same result all day, whoever looks, so tapping again never
 * helps; training does. Only what friends can see decides it: training days, level and gear, never bodyweight.
 * Pure — see fight.test.ts.
 */
import { addDays, startOfDay, toLocalDate } from '../dates';
import type { Session } from '../types';
import { FIGHT } from './config';
import { qualifies } from './engine';
import { worn, type Loadout } from './gear';

export interface Fighter {
  id: string;
  name: string;
  level: number;
  loadout: Loadout;
  /** Days trained in the last FIGHT.formDays days. */
  form: number;
}

export type BlowKind = 'hit' | 'crit' | 'block' | 'dodge';

export interface Blow {
  /** Who strikes: 0 = the first fighter given, 1 = the second. */
  by: 0 | 1;
  kind: BlowKind;
  damage: number;
  /** Health left after the blow, 0–1, of both fighters. */
  health: [number, number];
}

export interface Fight {
  blows: Blow[];
  winner: 0 | 1;
}

/** Days with a workout that counts in the last FIGHT.formDays days, today included. */
export function trainingForm(sessions: Session[], now: Date = new Date()): number {
  const since = addDays(startOfDay(now), 1 - FIGHT.formDays).getTime();
  const days = new Set<string>();
  for (const s of sessions) {
    const at = new Date(s.started_at);
    if (qualifies(s) && at.getTime() >= since && at <= now) days.add(toLocalDate(at));
  }
  return days.size;
}

export interface FightStats {
  health: number;
  attack: number;
  /** Chances, 0–1. */
  block: number;
  dodge: number;
  crit: number;
}

export function fightStats(f: Fighter): FightStats {
  const power = (slot: Parameters<typeof worn>[1]) => worn(f.loadout, slot).power;
  const form = Math.min(f.form, FIGHT.maxForm);
  const level = Math.min(f.level, FIGHT.maxLevel);
  // Form weighs the most on purpose: who trains now beats who only has a strong past.
  return {
    health: 200 + 1.2 * level + (power('armour') + power('helmet')) / 8 + 12 * form,
    attack: 20 + level / 10 + power('weapon') / 40 + 1.3 * form,
    block: 0.05 + power('shield') / 1600,
    dodge: 0.05 + power('guard') / 2000,
    crit: 0.05 + 0.015 * form,
  };
}

/** Numbers 0–1 that are the same for the same text (FNV-1a into mulberry32). */
function dice(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0;
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The fight of these two on this day ("2026-12-25"). */
export function arenaFight(a: Fighter, b: Fighter, day: string): Fight {
  // Always fought in the same order, so both players see the same fight.
  if (a.id > b.id) {
    const f = arenaFight(b, a, day);
    const swap = (n: 0 | 1): 0 | 1 => (n ? 0 : 1);
    return {
      winner: swap(f.winner),
      blows: f.blows.map((x) => ({
        ...x,
        by: swap(x.by),
        health: [x.health[1], x.health[0]],
      })),
    };
  }
  const roll = dice(`${a.id}|${b.id}|${day}`);
  const stats = [fightStats(a), fightStats(b)] as const;
  const hp = [stats[0].health, stats[1].health];
  const blows: Blow[] = [];
  let by: 0 | 1 = roll() < 0.5 ? 0 : 1;
  while (hp[0] > 0 && hp[1] > 0) {
    const to: 0 | 1 = by ? 0 : 1;
    const luck = roll();
    const crit = roll() < stats[by].crit;
    const swing = stats[by].attack * (0.75 + 0.5 * roll());
    const { dodge, block } = stats[to];
    const kind: BlowKind =
      luck < dodge ? 'dodge' : luck < dodge + block ? 'block' : crit ? 'crit' : 'hit';
    const share = { dodge: 0, block: 0.3, hit: 1, crit: 1.8 }[kind];
    const damage = Math.round(swing * share);
    hp[to] = Math.max(0, hp[to] - damage);
    blows.push({
      by,
      kind,
      damage,
      health: [hp[0] / stats[0].health, hp[1] / stats[1].health],
    });
    by = to;
  }
  return { blows, winner: hp[0] > 0 ? 0 : 1 };
}
