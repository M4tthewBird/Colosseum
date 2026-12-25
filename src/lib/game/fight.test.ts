import type { Session } from '../types';
import { arenaFight, trainingForm, type Fighter } from './fight';

const me: Fighter = { id: 'a', name: 'Me', level: 10, loadout: {}, form: 5 };
const foe: Fighter = { ...me, id: 'b', name: 'Foe' };
const days = Array.from({ length: 1000 }, (_, i) => `day-${i}`);
const wins = (a: Partial<Fighter>, b: Partial<Fighter>) =>
  days.filter((d) => arenaFight({ ...me, ...a }, { ...foe, ...b }, d).winner === 0).length /
  days.length;
const best = {
  helmet: 'helmet_laurel',
  weapon: 'weapon_two_gladii',
  shield: 'shield_scutum',
  guard: 'guard_manica',
  armour: 'armour_lorica',
};

describe('arenaFight', () => {
  test('is the same all day and for both players', () => {
    for (const d of days.slice(0, 50)) {
      const mine = arenaFight(me, foe, d);
      const theirs = arenaFight(foe, me, d);
      expect(arenaFight(me, foe, d)).toEqual(mine);
      expect(theirs.winner).toBe(mine.winner ? 0 : 1);
      expect(theirs.blows.map((b) => b.damage)).toEqual(mine.blows.map((b) => b.damage));
    }
  });

  test('ends with the loser down and the winner standing, in a watchable time', () => {
    for (const d of days) {
      const { blows, winner } = arenaFight(me, foe, d);
      const last = blows[blows.length - 1];
      expect(last.health[winner]).toBeGreaterThan(0);
      expect(last.health[winner ? 0 : 1]).toBe(0);
      expect(blows.length).toBeLessThan(45);
      expect(blows.length).toBeGreaterThan(6);
    }
  });

  test('is even between equals', () => {
    expect(wins({}, {})).toBeGreaterThan(0.44);
    expect(wins({}, {})).toBeLessThan(0.56);
  });

  test('form, gear and level each help, and nobody is without a chance', () => {
    expect(wins({ form: 7 }, { form: 3 })).toBeGreaterThan(0.7);
    expect(wins({ loadout: best }, {})).toBeGreaterThan(0.6);
    expect(wins({ level: 30 }, {})).toBeGreaterThan(0.6);
    expect(wins({ level: 1, form: 3 }, { level: 15, form: 4 })).toBeGreaterThan(0.05);
  });

  test('a beginner who trains beats a strong gladiator who does not', () => {
    expect(wins({ level: 3, form: 6 }, { level: 25, form: 0, loadout: best })).toBeGreaterThan(0.5);
  });
});

describe('trainingForm', () => {
  const now = new Date(2026, 11, 25, 18);
  const at = (day: number, sets = 3): Session =>
    ({
      id: `${day}-${sets}`,
      started_at: new Date(2026, 11, day, 10).toISOString(),
      finished_at: new Date(2026, 11, day, 11).toISOString(),
      sets: Array.from({ length: sets }, () => ({ done: true, reps: 5, weight_kg: 50 })),
    }) as unknown as Session;

  test('counts days in the last two weeks, once each, with a workout that counts', () => {
    expect(trainingForm([at(25), at(24), { ...at(24), id: 'x' }, at(12)], now)).toBe(3);
    expect(trainingForm([at(11), at(20, 2)], now)).toBe(0);
  });
});
