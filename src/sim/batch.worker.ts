import { runBatch, type BatchResult } from './batch';
import type { BattleParams } from './lanchester';

export interface BatchRequest { params: BattleParams; seed: number; runs: number }
export type BatchMessage = { type: 'progress'; done: number } | { type: 'done'; result: BatchResult };

const send = (m: BatchMessage) => postMessage(m);

onmessage = (e: MessageEvent<BatchRequest>) => {
  const { params, seed, runs } = e.data;
  const result = runBatch(params, seed, runs, (done) => send({ type: 'progress', done }));
  send({ type: 'done', result });
};
