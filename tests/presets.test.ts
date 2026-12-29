import { describe, expect, it } from 'vitest';
import { runBatch } from '../src/sim/batch';
import { solve, type Outcome } from '../src/sim/lanchester';
import { fight } from '../src/sim/stochastic';
import original from './original-presets.json';
import { changed, PRESETS, toParams } from '../src/ui/presets';

type Change = Parameters<typeof changed>[1];
const get = (name: string, change: Change = {}) => toParams(changed(PRESETS.find((p) => p.name === name)!.setup, change));
const OPEN: Change = { a: { hidden: false }, b: { hidden: false } };
/** Percent of 1,000 battles with this outcome. */
const pct = (name: string, outcome: Outcome, change?: Change) =>
  runBatch(get(name, change), 1, 1000).counts[outcome] / 10;

/** Predicted winner and survivors on both sides, then the range A's win rate must fall in. */
const EXPECTED: Record<string, [Outcome, number | null, number, number]> = {
  'Larger army': ['A', 600, 99, 100],
  'Quality against quantity': ['draw', 0, 45, 55],
  'Out of range': ['A', 100, 100, 100],
  'Divide and conquer': ['A', 529, 99, 100],
  'One wave too many': ['B', 354, 0, 3],
  'Relief force': ['A', null, 40, 60],
  'Pick your targets': ['A', 245, 90, 99],
  'Even fight': ['draw', 0, 45, 55],
  'Slim edge': ['A', 199, 72, 84],
  'Small skirmish': ['A', 6, 72, 84],
  'Hold until nightfall': ['A', 600, 42, 58],
  'Numbers count for less': ['A', 167, 99, 100],
  'Dividing fails': ['B', 200, 0, 1],
  'Endless war': ['undecided', null, 0, 0],
  'Ambush': ['A', 100, 99, 100],
  'Losing nerve': ['B', 1329, 0, 1],
  'Too late': ['A', 171, 62, 78],
  'Running dry': ['B', 200, 0, 0],
  'Hold until relief': ['B', 700, 0, 0],
  'Retreat before relief': ['A', 1121, 99, 100],
  'Guerrilla raid': ['A', 725, 99, 100],
};

it('covers every preset, with unique names', () => {
  expect(PRESETS.map((p) => p.name).sort()).toEqual(Object.keys(EXPECTED).sort());
});

it.each(Object.entries(EXPECTED))('%s behaves as expected', (name, [outcome, left, min, max]) => {
  const r = solve(get(name));
  expect(r.outcome).toBe(outcome);
  if (left !== null) expect(Math.round(r.finalA + r.finalB)).toBe(left);
  const wins = pct(name, 'A');
  expect(wins).toBeGreaterThanOrEqual(min);
  expect(wins).toBeLessThanOrEqual(max);
});

describe('what the notes say happens when you change one thing', () => {
  it('Divide and conquer: all together, B wins', () => {
    expect(solve(get('Divide and conquer', { bWaves: 1 })).outcome).toBe('B');
  });
  it('One wave too many: tips at about 1,414', () => {
    expect(solve(get('One wave too many', { b: { soldiers: 1414 } })).outcome).toBe('A');
    expect(solve(get('One wave too many', { b: { soldiers: 1416 } })).outcome).toBe('B');
  });
  it('Relief force: without help B always loses', () => {
    expect(pct('Relief force', 'A', { b: { reinforcements: 0 } })).toBe(100);
  });
  it('Out of range: A never loses anyone', () => {
    expect(runBatch(get('Out of range'), 1, 100).margins.every((m) => m === 100)).toBe(true);
  });
  it('Hold until nightfall: without the limit A always wins', () => {
    expect(pct('Hold until nightfall', 'undecided')).toBeGreaterThan(40);
    expect(pct('Hold until nightfall', 'A', { timeLimit: 1000 })).toBe(100);
  });
  it('Numbers count for less: fighting in the open reverses it', () => {
    expect(solve(get('Numbers count for less', OPEN)).outcome).toBe('B');
  });
  it('Dividing fails: the split leaves B with the same survivors', () => {
    expect(solve(get('Dividing fails', { bWaves: 1 })).finalB).toBeCloseTo(solve(get('Dividing fails')).finalB, 2);
  });
  it('Endless war: nobody wins, but in the open A soon does', () => {
    expect(pct('Endless war', 'undecided')).toBe(100);
    const square = solve(get('Endless war', OPEN));
    expect(square.outcome).toBe('A');
    expect(square.duration).toBeLessThan(10);
  });
  it('Pick your targets: any other choice loses', () => {
    for (const target of ['any', 'first'] as const) expect(pct('Pick your targets', 'A', { a: { target } })).toBeLessThan(1);
  });
  it('Ambush: in the open A never wins', () => {
    expect(pct('Ambush', 'A', OPEN)).toBe(0);
  });
  it('Losing nerve: A quits with 800, and would win if both fought to the end', () => {
    expect(solve(get('Losing nerve')).finalA).toBeCloseTo(800, 3);
    expect(pct('Losing nerve', 'A', { a: { quitAt: 1 }, b: { quitAt: 1 } })).toBe(100);
  });
  it('Too late: at time 10 the relief usually saves B', () => {
    expect(pct('Too late', 'B', { b: { reliefTime: 10 } })).toBeGreaterThan(85);
  });
  it('Running dry: with enough ammunition A always wins', () => {
    expect(pct('Running dry', 'A', { a: { hits: Infinity } })).toBe(100);
  });
  it('Hold until relief: hiding and relief are both needed', () => {
    expect(pct('Hold until relief', 'B', OPEN)).toBeLessThan(5);
    expect(pct('Hold until relief', 'B', { b: { reliefSize: 0 } })).toBeLessThan(60);
  });
  it('Retreat before relief: fighting on, B usually wins', () => {
    expect(pct('Retreat before relief', 'B', { b: { quitAt: 1 } })).toBeGreaterThan(65);
  });
  it('Guerrilla raid: fails if B fights to the end', () => {
    expect(pct('Guerrilla raid', 'A', { b: { quitAt: 1 } })).toBe(0);
  });
});

describe('the 13 original presets give the results they gave before the extra rules', () => {
  it.each(Object.entries(original))('%s', (name, was) => {
    const p = get(name);
    const law = solve(p), battle = fight(p, 1), { counts } = runBatch(p, 1, 200);
    expect(law.outcome).toBe(was.law[0]);
    [law.finalA, law.finalB, law.duration].forEach((v, i) => expect(v).toBeCloseTo(was.law[i + 1] as number, 4));
    expect([battle.outcome, battle.finalA, battle.finalB]).toEqual(was.battle.slice(0, 3));
    expect(battle.duration).toBeCloseTo(was.battle[3] as number, 6);
    expect([counts.A, counts.B, counts.undecided]).toEqual(was.wins);
  });
});
