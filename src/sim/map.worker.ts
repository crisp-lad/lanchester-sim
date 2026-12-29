import { runBatch, type BatchResult } from './batch';
import type { BattleParams } from './lanchester';
import { deriveSeed } from './rng';

export interface MapRequest { cells: { index: number; params: BattleParams }[]; seed: number; runs: number }
export interface MapMessage { index: number; counts: BatchResult['counts'] }

onmessage = (e: MessageEvent<MapRequest>) => {
  const { cells, seed, runs } = e.data;
  for (const { index, params } of cells) {
    postMessage({ index, counts: runBatch(params, deriveSeed(seed, index), runs).counts } satisfies MapMessage);
  }
};
