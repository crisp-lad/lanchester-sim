import type { BattleParams, Outcome, Trajectory } from './lanchester';
import { deriveSeed } from './rng';
import { fight } from './stochastic';

export interface BatchResult {
  runs: number;
  counts: Record<Outcome, number>;
  /** Per decided battle: the winner's survivors, negative when B wins. */
  margins: number[];
  meanDuration: number;
}

/** The winner's survivors, negative when B wins. The loser may have survivors too, if it quit. */
export function signedSurvivors(r: Pick<Trajectory, 'outcome' | 'finalA' | 'finalB'>): number {
  return r.outcome === 'A' ? r.finalA : r.outcome === 'B' ? -r.finalB : 0;
}

export function runBatch(
  p: BattleParams, seed: number, runs: number, onProgress?: (done: number) => void,
): BatchResult {
  const counts: Record<Outcome, number> = { A: 0, B: 0, draw: 0, undecided: 0 };
  const margins: number[] = [];
  let time = 0;
  for (let i = 0; i < runs; i++) {
    const r = fight(p, deriveSeed(seed, i), false);
    counts[r.outcome]++;
    if (r.outcome !== 'undecided') margins.push(signedSurvivors(r));
    time += r.duration;
    if (onProgress && (i + 1) % 10 === 0) onProgress(i + 1);
  }
  return { runs, counts, margins, meanDuration: time / runs };
}

export interface Bin { from: number; to: number; count: number }

/** Bins of a round, whole-number width, with an edge at 0 so no bar mixes winners. */
export function binMargins(margins: number[], target = 24): Bin[] {
  if (margins.length === 0) return [];
  let min = Infinity, max = -Infinity;
  for (const m of margins) { if (m < min) min = m; if (m > max) max = m; }
  const raw = Math.max(1, (max - min + 1) / target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const width = Math.max(1, Math.round([1, 2, 5, 10].map((s) => s * mag).find((s) => s >= raw)!));
  const first = Math.floor(min / width);
  const bins: Bin[] = [];
  for (let k = first; k * width <= max; k++) bins.push({ from: k * width, to: (k + 1) * width, count: 0 });
  for (const m of margins) bins[Math.floor(m / width) - first].count++;
  return bins;
}
