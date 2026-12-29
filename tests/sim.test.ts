import { describe, expect, it } from 'vitest';
import { binMargins, runBatch } from '../src/sim/batch';
import { sampleAt, solve, type Army, type BattleParams } from '../src/sim/lanchester';
import { deriveSeed } from '../src/sim/rng';
import { fight } from '../src/sim/stochastic';

interface Flat { a0: number; b0: number; alpha: number; beta: number; reinforceA: number; reinforceB: number; bWaves: 1 | 2; timeLimit: number; a: Partial<Army>; b: Partial<Army> }
const plain: Army = {
  soldiers: 0, effectiveness: 0, soldiers2: 0, effectiveness2: 0, target: 'any', hidden: false,
  reinforcements: 0, quitAt: 1, reliefSize: 0, reliefTime: 0, hits: Infinity,
};
const make = ({ a0 = 1000, b0 = 800, alpha = 0.05, beta = 0.05, reinforceA = 0, reinforceB = 0, bWaves = 1, timeLimit = 1000, a, b }: Partial<Flat> = {}): BattleParams => ({
  a: { ...plain, soldiers: a0, effectiveness: alpha, reinforcements: reinforceA, ...a },
  b: { ...plain, soldiers: b0, effectiveness: beta, reinforcements: reinforceB, ...b },
  bWaves, timeLimit,
});
/** Both armies hidden: Lanchester's linear law. */
const linear = ({ a, b, ...o }: Partial<Flat> = {}) =>
  make({ alpha: 5e-5, beta: 5e-5, ...o, a: { hidden: true, ...a }, b: { hidden: true, ...b } });

/** The quantity each law conserves without reinforcements. */
const invariant = ({ a: A, b: B }: BattleParams, a: number, b: number) =>
  A.hidden ? A.effectiveness * a - B.effectiveness * b : A.effectiveness * a * a - B.effectiveness * b * b;

describe('equations', () => {
  it('1000 v 800 leaves 600 survivors at the exact time', () => {
    const r = solve(make());
    expect(r.outcome).toBe('A');
    expect(r.finalA).toBeCloseTo(600, 3);
    expect(r.finalB).toBe(0);
    expect(r.duration).toBeCloseTo(Math.atanh(0.8) / 0.05, 4);
  });

  it('matches the exact square-law curve part way through', () => {
    const r = solve(make({ alpha: 0.03, beta: 0.07 }));
    const k = Math.sqrt(0.03 * 0.07);
    const i = Math.floor(r.t.length / 2), t = r.t[i];
    expect(r.a[i]).toBeCloseTo(1000 * Math.cosh(k * t) - 800 * Math.sqrt(0.07 / 0.03) * Math.sinh(k * t), 3);
    expect(r.b[i]).toBeCloseTo(800 * Math.cosh(k * t) - 1000 * Math.sqrt(0.03 / 0.07) * Math.sinh(k * t), 3);
  });

  it('linear law leaves the difference in numbers', () => {
    const r = solve(linear());
    expect(r.outcome).toBe('A');
    expect(r.finalA).toBeCloseTo(200, 3);
  });

  it.each([['square', make({ alpha: 0.03 })], ['linear', linear({ alpha: 3e-5 })]] as const)('conserves the %s-law constant', (_n, p) => {
    const r = solve(p);
    const start = invariant(p, 1000, 800);
    // Skip the last sample, where the remaining fraction of a soldier is zeroed.
    for (let i = 0; i < r.t.length - 1; i++) {
      expect(Math.abs(invariant(p, r.a[i], r.b[i]) - start)).toBeLessThan(1e-5 * p.a.effectiveness * 1000 ** (p.a.hidden ? 1 : 2));
    }
  });

  it('calls equal armies a draw', () => {
    expect(solve(make({ b0: 1000 })).outcome).toBe('draw');
    expect(solve(linear({ b0: 1000, timeLimit: 1e6 })).outcome).toBe('draw');
  });

  it('double numbers balance four-fold quality', () => {
    expect(solve(make({ a0: 500, b0: 1000, alpha: 0.2 })).outcome).toBe('draw');
  });

  it('dividing the enemy reverses the result', () => {
    const whole = solve(make({ b0: 1200 }));
    expect(whole.outcome).toBe('B');
    expect(whole.finalB).toBeCloseTo(Math.sqrt(1200 ** 2 - 1000 ** 2), 2);
    const split = solve(make({ b0: 1200, bWaves: 2 }));
    expect(split.outcome).toBe('A');
    expect(split.finalA).toBeCloseTo(Math.sqrt(1000 ** 2 - 2 * 600 ** 2), 2);
  });

  it('counts the uncommitted wave when B wins early', () => {
    const r = solve(make({ a0: 100, b0: 1000, bWaves: 2 }));
    expect(r.outcome).toBe('B');
    expect(r.finalB).toBeCloseTo(500 + Math.sqrt(500 ** 2 - 100 ** 2), 2);
  });

  it('reinforcements can reverse the result', () => {
    expect(solve(make({ reinforceB: 30 })).outcome).toBe('B');
  });

  it('stops undecided exactly at the time limit', () => {
    const r = solve(make({ alpha: 0, beta: 0, timeLimit: 33.3 }));
    expect(r).toMatchObject({ outcome: 'undecided', duration: 33.3, finalA: 1000, finalB: 800 });
  });
});

describe.each([['solve', solve], ['fight', (p: BattleParams) => fight(p, 1)]] as const)('%s with empty armies', (_n, run) => {
  it.each([[0, 0, 'draw'], [10, 0, 'A'], [0, 10, 'B']] as const)('%i v %i -> %s', (a0, b0, outcome) => {
    expect(run(make({ a0, b0 }))).toMatchObject({ outcome, duration: 0, finalA: a0, finalB: b0 });
  });
});

describe('random battles', () => {
  it('is reproducible from its seed', () => {
    expect(fight(make(), 7)).toEqual(fight(make(), 7));
    expect(fight(make(), 7).t).not.toEqual(fight(make(), 8).t);
  });

  it('gives the same ending whether or not it records', () => {
    const { outcome, duration, finalA } = fight(make({ reinforceB: 3 }), 5);
    expect(fight(make({ reinforceB: 3 }), 5, false)).toMatchObject({ outcome, duration, finalA });
  });

  const big = { a0: 5000, b0: 4000 };
  it.each([
    ['square law', make(big), 0.5],
    ['reinforcements', make({ ...big, reinforceB: 40 }), 0.5],
    ['linear law', linear(big), 0.05],
    ['one side hidden', make({ a0: 3000, b0: 5000, beta: 1e-5, a: { hidden: true } }), 0.5],
    ['relief', make({ ...big, b: { reliefSize: 1500, reliefTime: 8 } }), 0.3],
    ['ammunition', make({ ...big, a: { hits: 1500 }, timeLimit: 40 }), 0.4],
    ['two types, any target', make({ ...big, b: { soldiers2: 1000, effectiveness2: 0.02 } }), 0.4],
    ['two types, first target', make({ ...big, a: { target: 'first' }, b: { soldiers: 1000, soldiers2: 3000, effectiveness2: 0.02 } }), 0.5],
    ['two types, second target', make({ ...big, a: { target: 'second' }, b: { soldiers: 3000, soldiers2: 1000, effectiveness2: 0.1 } }), 0.5],
  ] as const)('large battles average out to the curve: %s', (_name, p, fraction) => {
    const curve = solve(p);
    const time = curve.duration * fraction;
    const runs = 1000;
    let a = 0, b = 0;
    for (let i = 0; i < runs; i++) {
      const s = sampleAt(fight(p, deriveSeed(1, i)), time, false);
      a += s.a / runs;
      b += s.b / runs;
    }
    const want = sampleAt(curve, time, true);
    expect(Math.abs(a / want.a - 1)).toBeLessThan(0.01);
    expect(Math.abs(b / want.b - 1)).toBeLessThan(0.01);
  });

  it('equal armies win about half the time each', () => {
    const r = runBatch(make({ a0: 100, b0: 100 }), 3, 2000);
    expect(r.counts.A + r.counts.B).toBe(2000);
    expect(Math.abs(r.counts.A / 2000 - 0.5)).toBeLessThan(0.05);
  });

  it('bins never mix winners and lose nothing', () => {
    const margins = [-31, -1, 1, 5, 80];
    const bins = binMargins(margins);
    expect(bins.reduce((s, b) => s + b.count, 0)).toBe(5);
    expect(bins.every((b) => b.to <= 0 || b.from >= 0)).toBe(true);
  });
});

describe('retreat, relief and ammunition', () => {
  it('quits at the exact share of losses', () => {
    const p = make({ a: { quitAt: 0.2 }, b: { quitAt: 0.5 } });
    const r = solve(p);
    expect(r.outcome).toBe('B');
    expect(r.finalA).toBeCloseTo(800, 6);
    expect(r.finalB).toBeCloseTo(Math.sqrt(800 ** 2 - (1000 ** 2 - 800 ** 2)), 3);
    expect(fight(p, 1)).toMatchObject({ outcome: 'B', finalA: 800 });
  });

  it('equal armies that quit at the same point draw', () => {
    expect(solve(make({ b0: 1000, a: { quitAt: 0.3 }, b: { quitAt: 0.3 } })).outcome).toBe('draw');
  });

  it.each([['solve', solve], ['fight', (p: BattleParams) => fight(p, 1)]] as const)('%s: relief joins on time, once', (_n, run) => {
    const r = run(make({ b: { reliefSize: 400, reliefTime: 10 } }));
    expect(r.events).toEqual([{ t: 10, side: 'b', kind: 'relief' }]);
    const i = r.t.lastIndexOf(10);
    expect(r.b[i] - r.b[r.t.findIndex((t) => t === 10) - (_n === 'fight' ? 1 : 0)]).toBeCloseTo(400, 6);
  });

  it.each([['solve', solve], ['fight', (p: BattleParams) => fight(p, 1)]] as const)('%s: relief after the end changes nothing', (_n, run) => {
    const late = run(make({ b: { reliefSize: 5000, reliefTime: 100 } })), none = run(make());
    expect([late.outcome, late.events.length]).toEqual(['A', 0]);
    expect(late.finalA).toBeCloseTo(none.finalA, 6);
  });

  it('relief at time 0 equals starting with more', () => {
    expect(solve(make({ b: { reliefSize: 100, reliefTime: 0 } })).finalA).toBeCloseTo(solve(make({ b0: 900 })).finalA, 3);
    expect(fight(make({ b: { reliefSize: 100, reliefTime: 0 } }), 1).b[1]).toBe(900);
  });

  it('never removes more than the ammunition allows', () => {
    const p = make({ b0: 1000, alpha: 0.1, a: { hits: 800 } });
    const r = solve(p);
    expect(r).toMatchObject({ outcome: 'B' });
    expect(r.finalB).toBeCloseTo(200, 3);
    expect(fight(p, 1)).toMatchObject({ outcome: 'B', finalB: 200 });
  });

  it('is undecided when neither side can shoot', () => {
    const p = make({ a: { hits: 0 }, b: { hits: 0 }, timeLimit: 50 });
    for (const r of [solve(p), fight(p, 1)]) expect(r).toMatchObject({ outcome: 'undecided', duration: 50, finalA: 1000, finalB: 800 });
  });

  it('one hidden side follows the exact mixed law', () => {
    const r = solve(make({ a0: 600, b0: 1000, beta: 5e-5, a: { hidden: true } }));
    expect(r.outcome).toBe('A');
    expect(r.finalA).toBeCloseTo(600 - (5e-5 / (2 * 0.05)) * 1000 ** 2, 2);
  });
});

describe('two unit types', () => {
  const mixed = (target: Army['target'], b: Partial<Army> = {}) =>
    make({ a0: 800, a: { target }, b: { soldiers: 700, effectiveness: 0.02, soldiers2: 300, effectiveness2: 0.12, ...b } });

  it('identical types fight like one army', () => {
    const r = solve(make({ b0: 500, b: { soldiers2: 300, effectiveness2: 0.05 } }));
    expect(r.finalA).toBeCloseTo(600, 3);
    expect(solve(make({ b0: 500, a: { target: 'second' }, b: { soldiers2: 300, effectiveness2: 0.05 } })).finalA).toBeCloseTo(600, 3);
  });

  it.each(['first', 'second'] as const)('spares the other type until the %s is gone', (target) => {
    for (const r of [solve(mixed(target)), fight(mixed(target), 1)]) {
      const wanted = r.b.map((b, i) => (target === 'second' ? r.b2[i] : b - r.b2[i]));
      const other = r.b.map((b, i) => b - wanted[i]);
      other.forEach((n, i) => { if (wanted[i] > 1e-6) expect(n).toBeCloseTo(other[0], 6); });
    }
  });

  it('cannot pick targets in a hidden army', () => {
    const run = (target: Army['target']) => solve(mixed(target, { hidden: true }));
    expect(run('second')).toEqual(run('any'));
  });

  it('second half brings half of each type', () => {
    const p = { ...mixed('any'), bWaves: 2 as const };
    const { events, t, b, b2 } = fight(p, 1);
    const i = t.lastIndexOf(events.find((e) => e.kind === 'wave')!.t);
    expect([b[i], b2[i]]).toEqual([500, 150]);
  });

  it('keeps shooting arrivals of the preferred type', () => {
    const p = mixed('first', { reinforcements: 5 });
    const curve = solve(p);
    const time = curve.duration * 0.8;
    let b = 0;
    for (let i = 0; i < 500; i++) b += sampleAt(fight(p, deriveSeed(2, i)), time, false).b / 500;
    expect(Math.abs(b / sampleAt(curve, time, true).b - 1)).toBeLessThan(0.02);
  });
});
