export type Side = 'a' | 'b';
export type Outcome = 'A' | 'B' | 'draw' | 'undecided';
export type Target = 'any' | 'first' | 'second';

export interface Army {
  /** Main troops, and enemies each removes per unit time (per enemy present if the enemy is hidden). */
  soldiers: number;
  effectiveness: number;
  /** Second unit type. Reinforcements and relief join the main troops. */
  soldiers2: number;
  effectiveness2: number;
  /** Which enemy unit type to shoot first. Fire at a hidden enemy cannot be aimed, so it ignores this. */
  target: Target;
  /** Hidden armies take area fire: the fewer are left, the fewer are hit. */
  hidden: boolean;
  /** Soldiers arriving per unit time while the battle lasts. */
  reinforcements: number;
  /** Share of all soldiers committed so far whose loss makes the army quit; 1 = never. */
  quitAt: number;
  /** One fresh force, joining at a set time if the battle is still on. */
  reliefSize: number;
  reliefTime: number;
  /** Enemies the army can remove before its ammunition is gone. */
  hits: number;
}

export interface BattleParams {
  a: Army;
  b: Army;
  /** 2 = army B commits its second half only once the first half is destroyed. */
  bWaves: 1 | 2;
  /** The battle is called off, undecided, at this time. */
  timeLimit: number;
}

export interface BattleEvent { t: number; side: Side; kind: 'relief' | 'ammo' | 'wave' }

/** A battle over time. Totals include the second unit type and, for B, any uncommitted half. */
export interface Trajectory {
  t: number[];
  a: number[];
  b: number[];
  /** How many of each total are second-type troops. */
  a2: number[];
  b2: number[];
  events: BattleEvent[];
  outcome: Outcome;
  duration: number;
  finalA: number;
  finalB: number;
}

/** Army B's uncommitted half, by unit type. */
export function reserveOf(p: BattleParams): [number, number] {
  return p.bWaves === 2 ? [Math.floor(p.b.soldiers / 2), Math.floor(p.b.soldiers2 / 2)] : [0, 0];
}

/** Below half a soldier a hidden army counts as gone: its curve only approaches zero. */
const HALF = 0.5;

/** [a1, a2, b1, b2, total A losses, total B losses] */
type State = [number, number, number, number, number, number];

/** How losses `f` fall on an army's two unit types. `n1`, `n2` say which types are present. */
function spread(shooter: Army, target: Army, f: number, x1: number, x2: number, n1: boolean, n2: boolean): [number, number] {
  if (!n2) return [f, 0];
  if (target.hidden || shooter.target === 'any') {
    const share = x1 + x2 > 0 ? x1 / (x1 + x2) : 0;
    return [f * share, f * (1 - share)];
  }
  if (shooter.target === 'second') return [0, f];
  if (n1) return [f, 0];
  // First type is gone: its arrivals are shot as they come, the rest falls on the second type.
  const arrivals = Math.min(target.reinforcements, f);
  return [arrivals, f - arrivals];
}

/** Integrate Lanchester's equations with RK4 until one side is destroyed or quits. */
export function solve(p: BattleParams): Trajectory {
  const { a: A, b: B } = p;
  let reserve = reserveOf(p);
  let y: State = [A.soldiers, A.soldiers2, B.soldiers - reserve[0], B.soldiers2 - reserve[1], 0, 0];
  let t = 0;
  let extraA = 0, extraB = 0;
  let aWaiting = A.reliefSize > 0, bWaiting = B.reliefSize > 0;
  let aArmed = A.hits > 0, bArmed = B.hits > 0;

  const levelA = A.hidden ? HALF : 0, levelB = B.hidden ? HALF : 0;
  const held = () => reserve[0] + reserve[1];
  /** Army size at which each side quits, given everyone committed by `time`. */
  const quitA = (time: number) => (1 - A.quitAt) * (A.soldiers + A.soldiers2 + extraA + A.reinforcements * time);
  const quitB = (time: number) => (1 - B.quitAt) * (B.soldiers + B.soldiers2 + extraB + B.reinforcements * time);

  const out: Trajectory = { t: [], a: [], b: [], a2: [], b2: [], events: [], outcome: 'draw', duration: 0, finalA: 0, finalB: 0 };
  const record = () => {
    out.t.push(t);
    out.a.push(y[0] + y[1]);
    out.b.push(y[2] + y[3] + held());
    out.a2.push(y[1]);
    out.b2.push(y[3] + reserve[1]);
  };
  record();
  const recordStep = Math.max(out.a[0], out.b[0], 1) / 1000;
  const finish = (outcome: Outcome) => {
    record();
    const last = out.t.length - 1;
    return { ...out, outcome, duration: t, finalA: out.a[last], finalB: out.b[last] };
  };

  /**
   * The last fraction of a hidden army still takes its share with it, so the winner
   * ends on the value its curve is approaching.
   */
  const settle = (winner: number, w: Army, loser: number, l: Army, level: number, armed: boolean) => {
    if (!l.hidden || loser > level || !armed || w.effectiveness <= 0 || w.soldiers2 || l.soldiers2) return winner;
    const k = (l.effectiveness / w.effectiveness) * loser;
    return w.hidden ? Math.max(0, winner - k) : Math.sqrt(Math.max(0, winner * winner - 2 * k));
  };

  for (;;) {
    let a = y[0] + y[1], b = y[2] + y[3];
    const qa = quitA(t), qb = quitB(t);
    // Two armies vanishing together are a draw, even if one is a whisker ahead.
    const near = (margin: number, army: Army) => margin < (army.quitAt < 1 ? 1e-6 : HALF);
    const together = near(a - qa, A) && near(b + held() - qb, B);
    const aOut = together || a <= Math.max(levelA, qa);
    const bOut = together || b + held() <= qb || (b <= levelB && held() === 0);
    if (aOut || bOut) {
      if (bOut && !aOut) y[0] = settle(a, A, b, B, levelB, bArmed);
      if (aOut && !bOut) y[2] = settle(b, B, a, A, levelA, aArmed);
      if (aOut && (a <= levelA || (together && A.quitAt === 1))) y[0] = y[1] = 0;
      if (bOut && (b <= levelB || (together && B.quitAt === 1))) y[2] = y[3] = 0;
      return finish(aOut && bOut ? 'draw' : aOut ? 'B' : 'A');
    }
    if (b <= levelB) {
      y[0] = settle(a, A, b, B, levelB, bArmed);
      y[2] = y[3] = 0;
      record();
      [y[2], y[3]] = reserve;
      reserve = [0, 0];
      out.events.push({ t, side: 'b', kind: 'wave' });
      continue;
    }
    if (t >= p.timeLimit) return finish('undecided');

    // Reached only while the battle is on, so relief never saves an army already beaten.
    if (aWaiting && t >= A.reliefTime) {
      record(); aWaiting = false; extraA = A.reliefSize; y[0] += extraA; record();
      out.events.push({ t, side: 'a', kind: 'relief' });
    }
    if (bWaiting && t >= B.reliefTime) {
      record(); bWaiting = false; extraB = B.reliefSize; y[2] += extraB; record();
      out.events.push({ t, side: 'b', kind: 'relief' });
    }
    a = y[0] + y[1];
    b = y[2] + y[3];

    // Which unit types are present is fixed for the step, so each step is smooth.
    const [a1, a2, b1, b2] = y.map((v) => v > 0);
    const slope = (s: State): State => {
      const na = s[0] + s[1], nb = s[2] + s[3];
      const onB = aArmed ? (s[0] * A.effectiveness + s[1] * A.effectiveness2) * (B.hidden ? nb : 1) : 0;
      const onA = bArmed ? (s[2] * B.effectiveness + s[3] * B.effectiveness2) * (A.hidden ? na : 1) : 0;
      const la = spread(B, A, onA, s[0], s[1], a1, a2), lb = spread(A, B, onB, s[2], s[3], b1, b2);
      return [A.reinforcements - la[0], -la[1], B.reinforcements - lb[0], -lb[1], onA, onB];
    };
    const move = (s: State, k: State, h: number) => s.map((v, i) => v + h * k[i]) as State;
    const step = (h: number): State => {
      const k1 = slope(y), k2 = slope(move(y, k1, h / 2)), k3 = slope(move(y, k2, h / 2)), k4 = slope(move(y, k3, h));
      return y.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])) as State;
    };
    /** Something that changes the rules happens at or before state `s`. */
    const crossed = (s: State, time: number) =>
      s[0] + s[1] <= Math.max(levelA, quitA(time)) || s[2] + s[3] <= levelB || s[2] + s[3] + held() <= quitB(time) ||
      (a1 && a2 && (s[0] <= 0 || s[1] <= 0)) || (b1 && b2 && (s[2] <= 0 || s[3] <= 0)) ||
      (aArmed && s[5] >= A.hits) || (bArmed && s[4] >= B.hits);

    const qA = Math.max(A.effectiveness, A.soldiers2 ? A.effectiveness2 : 0);
    const qB = Math.max(B.effectiveness, B.soldiers2 ? B.effectiveness2 : 0);
    const rate = Math.max(qA * (B.hidden ? Math.max(a, b) : 1), qB * (A.hidden ? Math.max(a, b) : 1));
    let stop = p.timeLimit;
    if (aWaiting && A.reliefTime > t) stop = Math.min(stop, A.reliefTime);
    if (bWaiting && B.reliefTime > t) stop = Math.min(stop, B.reliefTime);
    let h = Math.min(rate > 0 ? 0.05 / rate : Infinity, p.timeLimit / 500, stop - t);
    let next = step(h);
    if (crossed(next, t + h)) {
      let lo = 0, hi = h;
      for (let i = 0; i < 50; i++) {
        const mid = (lo + hi) / 2;
        if (crossed(step(mid), t + mid)) hi = mid; else lo = mid;
      }
      h = hi;
      next = step(h);
    }
    // Adding a tiny remainder can leave t just short of the stop; snap to it.
    t = stop - (t + h) < 1e-9 * p.timeLimit ? stop : t + h;
    y = next;
    for (let i = 0; i < 4; i++) if (y[i] < 1e-9) y[i] = 0;

    if (aArmed && y[5] >= A.hits) { aArmed = false; record(); out.events.push({ t, side: 'a', kind: 'ammo' }); }
    if (bArmed && y[4] >= B.hits) { bArmed = false; record(); out.events.push({ t, side: 'b', kind: 'ammo' }); }
    const last = out.t.length - 1;
    if (
      Math.abs(y[0] + y[1] - out.a[last]) >= recordStep ||
      Math.abs(y[2] + y[3] + held() - out.b[last]) >= recordStep ||
      t - out.t[last] >= p.timeLimit / 1000
    ) record();
  }
}

/** Index of the last sample at or before `time`. */
export function indexAt(t: number[], time: number): number {
  let lo = 0, hi = t.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (t[mid] <= time) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/** Army sizes at `time`; `smooth` interpolates, otherwise values hold between events. */
export function sampleAt(tr: Trajectory, time: number, smooth: boolean) {
  const i = indexAt(tr.t, time);
  const span = i < tr.t.length - 1 ? tr.t[i + 1] - tr.t[i] : 0;
  const f = smooth && span > 0 ? (time - tr.t[i]) / span : 0;
  const at = (s: number[]) => (f > 0 ? s[i] + f * (s[i + 1] - s[i]) : s[i]);
  return { a: at(tr.a), b: at(tr.b), a2: at(tr.a2), b2: at(tr.b2) };
}
