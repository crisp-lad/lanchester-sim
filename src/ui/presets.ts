import type { Army, BattleParams } from '../sim/lanchester';

/** Setup as typed in the form. Effectiveness against a hidden army is per 1,000 enemies present. */
export type Setup = BattleParams;
type Change = { a?: Partial<Army>; b?: Partial<Army>; bWaves?: 1 | 2; timeLimit?: number };

const army: Army = {
  soldiers: 1000, effectiveness: 0.05, soldiers2: 0, effectiveness2: 0.05, target: 'any',
  hidden: false, reinforcements: 0, quitAt: 1, reliefSize: 0, reliefTime: 10, hits: Infinity,
};
const base: Setup = { a: army, b: { ...army, soldiers: 800 }, bWaves: 1, timeLimit: 1000 };

export const changed = (s: Setup, c: Change): Setup => ({ ...s, ...c, a: { ...s.a, ...c.a }, b: { ...s.b, ...c.b } });

export interface Preset { group: string; name: string; note: string; setup: Setup }

const preset = (group: string, name: string, note: string, change: Change = {}): Preset =>
  ({ group, name, note, setup: changed(base, change) });

/** Each preset shows something no other does; tests/presets.test.ts checks what the notes claim. */
export const PRESETS: Preset[] = [
  preset('Numbers and quality', 'Larger army',
    'Equal quality, 1,000 against 800. The square law predicts 600 survivors, not 200.'),
  preset('Numbers and quality', 'Quality against quantity',
    'Army A has half the soldiers, so under the square law it needs four times the effectiveness to break even.',
    { a: { soldiers: 500, effectiveness: 0.2 }, b: { soldiers: 1000 } }),
  preset('Numbers and quality', 'Out of range',
    'Army B cannot hit back, so its ten-to-one numbers count for nothing. It falls at a steady rate and Army A loses nobody.',
    { a: { soldiers: 100 }, b: { soldiers: 1000, effectiveness: 0 } }),
  preset('Tactics', 'Divide and conquer',
    'Army B is larger but attacks in two halves, so Army A beats each in turn. Set it to attack all together and B wins. Nelson split a larger fleet, 33 ships to his 27, at Trafalgar.',
    { b: { soldiers: 1200 }, bWaves: 2 }),
  preset('Tactics', 'One wave too many',
    'Splitting the enemy has a limit. Army A beats the first half but is too worn down for the second. The tipping point is about 1,414 enemies.',
    { b: { soldiers: 1500 }, bWaves: 2 }),
  preset('Tactics', 'Relief force',
    'Without help Army B is sure to lose. A steady 20 soldiers per time unit makes it close to a coin flip.',
    { b: { soldiers: 600, reinforcements: 20 } }),
  preset('Tactics', 'Pick your targets',
    "Army B has 700 shield-bearers and 300 gunners who hit six times as hard. Army A wins by shooting the gunners (squares) first; if it shoots at anyone, it loses.",
    { a: { soldiers: 800, target: 'second' }, b: { soldiers: 700, effectiveness: 0.02, soldiers2: 300, effectiveness2: 0.12 } }),
  preset('Chance', 'Even fight',
    'Identical armies. The law predicts mutual destruction; chance picks the winner.', { b: { soldiers: 1000 } }),
  preset('Chance', 'Slim edge',
    'Army A is 2% larger. The law says it wins, but about one battle in five goes the other way.', { b: { soldiers: 980 } }),
  preset('Chance', 'Small skirmish',
    'The same five-to-four odds as Larger army, with 10 against 8. In small fights luck matters more: B wins about one in five.',
    { a: { soldiers: 10 }, b: { soldiers: 8 } }),
  preset('Chance', 'Hold until nightfall',
    'Army B is losing, but the battle stops at time 22. It lasts that long about half the time.', { timeLimit: 22 }),
  preset('Area fire', 'Numbers count for less',
    'Half the soldiers, three times the effectiveness. With both armies hidden Army A wins; put both in the open and it loses.',
    { a: { soldiers: 500, effectiveness: 0.15, hidden: true }, b: { soldiers: 1000, hidden: true } }),
  preset('Area fire', 'Dividing fails',
    'The armies from Divide and conquer, but both hidden. Splitting Army B no longer helps, and B wins.',
    { a: { effectiveness: 0.1, hidden: true }, b: { soldiers: 1200, effectiveness: 0.1, hidden: true }, bWaves: 2 }),
  preset('Area fire', 'Endless war',
    'Both sides get 20 soldiers per time unit. A smaller army is harder to hit, so B holds out against twice its number and nobody wins. In the open, A wins quickly.',
    {
      a: { effectiveness: 0.1, hidden: true, reinforcements: 20 },
      b: { soldiers: 500, effectiveness: 0.1, hidden: true, reinforcements: 20 },
      timeLimit: 200,
    }),
  preset('Area fire', 'Ambush',
    'Only Army A is hidden. Its 600 pick off 1,000 in the open, and as they thin out they get harder to hit. In the open they would lose.',
    { a: { soldiers: 600, hidden: true }, b: { soldiers: 1000 } }),
  preset('Morale and supply', 'Losing nerve',
    'Army A is larger but quits after losing 20%; Army B fights on until it has lost half. A walks away beaten with 800 soldiers left.',
    { a: { quitAt: 0.2 }, b: { quitAt: 0.5 } }),
  preset('Morale and supply', 'Too late',
    'Another 400 soldiers join Army B at time 15, usually too late to save it. If they come at time 10, B usually wins.',
    { b: { reliefSize: 400, reliefTime: 15 } }),
  preset('Morale and supply', 'Running dry',
    'Army A is twice as effective but has ammunition for only 800 hits. The last 200 enemies win.',
    { a: { effectiveness: 0.1, hits: 800 }, b: { soldiers: 1000 } }),
  preset('Combinations', 'Hold until relief',
    "Hidden, 500 defenders last until 700 more arrive at time 12, and Army B wins. In the open they are gone just before help comes.",
    { b: { soldiers: 500, hidden: true, reliefSize: 700, reliefTime: 12 } }),
  preset('Combinations', 'Retreat before relief',
    'Army B quits after losing half, moments before 400 more soldiers would arrive. If it never retreated it would usually win.',
    { b: { quitAt: 0.5, reliefSize: 400, reliefTime: 12 } }),
  preset('Combinations', 'Guerrilla raid',
    'Army A has 600 hidden soldiers and 700 hits: not enough to destroy 1,000, but enough to make them quit at 50% losses.',
    { a: { soldiers: 600, hidden: true, hits: 700 }, b: { soldiers: 1000, quitAt: 0.5 } }),
];

export function toParams(s: Setup): BattleParams {
  const scale = (me: Army, enemy: Army): Army => enemy.hidden
    ? { ...me, effectiveness: me.effectiveness / 1000, effectiveness2: me.effectiveness2 / 1000 } : me;
  return { ...s, a: scale(s.a, s.b), b: scale(s.b, s.a) };
}
