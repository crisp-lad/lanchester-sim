import { reserveOf, type Army, type BattleParams, type Outcome, type Trajectory } from './lanchester';
import { createRng, type Rng } from './rng';

/** Whether the next soldier hit is a second-type one. */
function hitsSecond(shooter: Army, target: Army, n1: number, n2: number, rng: Rng): boolean {
  if (n2 === 0) return false;
  if (n1 === 0) return true;
  if (!target.hidden && shooter.target !== 'any') return shooter.target === 'second';
  return rng() * (n1 + n2) >= n1;
}

/**
 * Fight one random battle. Each casualty is a separate random event whose rate is
 * the matching Lanchester term (Gillespie's algorithm), so whole soldiers fall one
 * at a time and the average of large battles follows the equations.
 *
 * With `record` false only the start and end are kept, for fast batches.
 */
export function fight(p: BattleParams, seed: number, record = true): Trajectory {
  const rng = createRng(seed);
  const { a: A, b: B } = p;
  let [r1, r2] = reserveOf(p);
  let a1 = A.soldiers, a2 = A.soldiers2, b1 = B.soldiers - r1, b2 = B.soldiers2 - r2;
  // Everyone committed so far, which is what "lost 30%" is measured against.
  let allA = a1 + a2, allB = B.soldiers + B.soldiers2;
  let hitsA = A.hits, hitsB = B.hits;
  let reliefA = A.reliefSize > 0 ? A.reliefTime : Infinity, reliefB = B.reliefSize > 0 ? B.reliefTime : Infinity;
  let t = 0;
  const out: Trajectory = { t: [], a: [], b: [], a2: [], b2: [], events: [], outcome: 'draw', duration: 0, finalA: 0, finalB: 0 };
  const push = () => { out.t.push(t); out.a.push(a1 + a2); out.b.push(b1 + b2 + r1 + r2); out.a2.push(a2); out.b2.push(b2 + r2); };
  push();
  let outcome: Outcome;

  for (;;) {
    const a = a1 + a2;
    // The tiny allowance stops rounding from delaying an exact percentage by one soldier.
    const aOut = a <= (1 - A.quitAt) * allA + 1e-9;
    const bOut = b1 + b2 + r1 + r2 <= (1 - B.quitAt) * allB + 1e-9;
    if (aOut || bOut) {
      outcome = aOut && bOut ? 'draw' : aOut ? 'B' : 'A';
      break;
    }
    if (b1 + b2 === 0) {
      b1 = r1; b2 = r2;
      r1 = r2 = 0;
      out.events.push({ t, side: 'b', kind: 'wave' });
    }
    const b = b1 + b2;
    const loseA = hitsB > 0 ? (b1 * B.effectiveness + b2 * B.effectiveness2) * (A.hidden ? a : 1) : 0;
    const loseB = hitsA > 0 ? (a1 * A.effectiveness + a2 * A.effectiveness2) * (B.hidden ? b : 1) : 0;
    const total = loseA + loseB + A.reinforcements + B.reinforcements;
    const next = total > 0 ? t - Math.log(1 - rng()) / total : Infinity;
    const stop = Math.min(p.timeLimit, reliefA, reliefB);
    if (next >= stop) {
      t = stop;
      if (stop === p.timeLimit) {
        outcome = 'undecided';
        break;
      }
      // Waiting times have no memory, so the next one can simply be redrawn from here.
      if (stop === reliefA) { a1 += A.reliefSize; allA += A.reliefSize; reliefA = Infinity; out.events.push({ t, side: 'a', kind: 'relief' }); }
      if (stop === reliefB) { b1 += B.reliefSize; allB += B.reliefSize; reliefB = Infinity; out.events.push({ t, side: 'b', kind: 'relief' }); }
      if (record) push();
      continue;
    }
    t = next;
    let pick = rng() * total;
    if ((pick -= loseA) < 0) {
      if (hitsSecond(B, A, a1, a2, rng)) a2--; else a1--;
      if (--hitsB <= 0) out.events.push({ t, side: 'b', kind: 'ammo' });
    } else if ((pick -= loseB) < 0) {
      if (hitsSecond(A, B, b1, b2, rng)) b2--; else b1--;
      if (--hitsA <= 0) out.events.push({ t, side: 'a', kind: 'ammo' });
    } else if ((pick -= A.reinforcements) < 0) { a1++; allA++; }
    else if (B.reinforcements > 0) { b1++; allB++; }
    if (record) push();
  }

  if (!record || outcome === 'undecided') push();
  return { ...out, outcome, duration: t, finalA: a1 + a2, finalB: b1 + b2 + r1 + r2 };
}
