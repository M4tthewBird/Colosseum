import { gearItem, START_LOADOUT, type GearProgress } from './gear';
import { betterGear, todaysQuests, type QuestInput } from './quests';

const base: QuestInput = {
  trainedToday: false,
  prsToday: 0,
  gymName: 'Iron Forum',
  visitedToday: false,
  week: { workouts: 2, target: 4 },
  hasStyle: true,
  hasLudus: true,
  war: null,
  gear: null,
};
const ids = (q: Partial<QuestInput>) => todaysQuests({ ...base, ...q }).map((x) => x.id);
const get = (q: Partial<QuestInput>, id: string) =>
  todaysQuests({ ...base, ...q }).find((x) => x.id === id)!;

describe('todaysQuests', () => {
  test('starts with training and ends with the week', () => {
    expect(ids({})).toEqual(['train', 'checkin', 'pr', 'week']);
  });

  test('no check-in without a home gym', () => {
    expect(ids({ gymName: null })).not.toContain('checkin');
  });

  test('one next step: a war first, then the style, a ludus, gear, a PR', () => {
    const war = { enemy: 'Lupi', scoredToday: false };
    const gear = { item: gearItem('weapon_gladius')!, owned: false };
    expect(ids({ war, hasStyle: false, hasLudus: false, gear })[2]).toBe('war');
    expect(ids({ hasStyle: false, hasLudus: false, gear })[2]).toBe('style');
    expect(ids({ hasLudus: false, gear })[2]).toBe('ludus');
    expect(ids({ gear })[2]).toBe('gear');
    expect(ids({ war: { ...war, scoredToday: true } })[2]).toBe('pr');
  });

  test('says buy or put on', () => {
    const item = gearItem('weapon_gladius')!;
    expect(get({ gear: { item, owned: false } }, 'gear').title).toBe('Buy the Gladius');
    expect(get({ gear: { item, owned: true } }, 'gear').title).toBe('Put on the Gladius');
  });

  test('ticks what is done', () => {
    expect(get({ trainedToday: true }, 'train').done).toBe(true);
    expect(get({ prsToday: 1 }, 'pr').done).toBe(true);
    expect(get({}, 'week')).toMatchObject({ done: false, note: '2 more workouts this week' });
    expect(get({ week: { workouts: 3, target: 4 } }, 'week').note).toBe('1 more workout this week');
    expect(get({ week: { workouts: 5, target: 4 } }, 'week').done).toBe(true);
  });
});

describe('betterGear', () => {
  const progress: GearProgress = { level: 1, verified: 0, league: 'bronze', bought: new Set() };

  test('the strongest piece the wallet covers', () => {
    expect(betterGear('weapon', START_LOADOUT, progress, 90)).toBeNull();
    expect(betterGear('weapon', START_LOADOUT, progress, 120)?.id).toBe('weapon_pugio');
    expect(betterGear('weapon', START_LOADOUT, progress, 1000)?.id).toBe('weapon_gladius');
  });

  test('a piece opened by training needs no denarii', () => {
    expect(betterGear('weapon', START_LOADOUT, { ...progress, level: 10 }, 0)?.id).toBe(
      'weapon_sica',
    );
  });

  test('nothing when the best is worn', () => {
    expect(
      betterGear('weapon', { ...START_LOADOUT, weapon: 'weapon_gladius' }, progress, 1000),
    ).toBeNull();
  });
});
