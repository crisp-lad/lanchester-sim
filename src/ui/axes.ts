import type { Army } from '../sim/lanchester';
import { changed, type Setup } from './presets';

type ArmyKey = 'soldiers' | 'effectiveness' | 'reinforcements' | 'quitAt' | 'reliefSize' | 'reliefTime' | 'hits' | 'soldiers2' | 'effectiveness2';
export type AxisId = `${'a' | 'b'}-${ArmyKey}` | 'timeLimit';

/** The same limits as the form. `needs` says when changing the setting would do something. */
const SETTINGS: Record<ArmyKey, { label: string; max: number; whole?: boolean; needs?: (a: Army) => boolean }> = {
  soldiers: { label: 'soldiers', max: 20000, whole: true },
  effectiveness: { label: 'effectiveness', max: 1 },
  reinforcements: { label: 'reinforcements per time unit', max: 100 },
  quitAt: { label: 'quits after losing', max: 1, needs: (a) => a.quitAt < 1 },
  reliefSize: { label: 'relief force', max: 20000, whole: true },
  reliefTime: { label: 'relief arrives at time', max: 1000, needs: (a) => a.reliefSize > 0 },
  hits: { label: 'ammunition (hits)', max: 1e6, whole: true },
  soldiers2: { label: 'second type soldiers', max: 20000, whole: true },
  effectiveness2: { label: 'second type effectiveness', max: 1, needs: (a) => a.soldiers2 > 0 },
};
const KEYS = Object.keys(SETTINGS) as ArmyKey[];
const parse = (id: AxisId) => id.split('-') as ['a' | 'b', ArmyKey];

export function axisLabel(id: AxisId): string {
  if (id === 'timeLimit') return 'Time limit';
  const [side, key] = parse(id);
  return `Army ${side.toUpperCase()}: ${SETTINGS[key].label}`;
}

export function axisFormat(id: AxisId, v: number): string {
  if (id.endsWith('quitAt')) return `${Math.round(v * 100)}%`;
  return v.toLocaleString('en-US', { maximumSignificantDigits: v < 10 ? 2 : 5 });
}

export function axisValue(s: Setup, id: AxisId): number {
  if (id === 'timeLimit') return s.timeLimit;
  const [side, key] = parse(id);
  return s[side][key];
}

/** Settings in use, so that varying them by a percentage means something. */
export function availableAxes(s: Setup): AxisId[] {
  const usable = (side: 'a' | 'b') => KEYS
    .filter((k) => s[side][k] > 0 && s[side][k] < Infinity && (SETTINGS[k].needs?.(s[side]) ?? true))
    .map((k): AxisId => `${side}-${k}`);
  return [...usable('a'), ...usable('b'), 'timeLimit'];
}

/** 30% to 170% of the current value, without repeats or values the form would refuse. */
export function axisValues(s: Setup, id: AxisId): number[] {
  const now = axisValue(s, id);
  const { max, whole } = id === 'timeLimit' ? { max: 1000, whole: false } : SETTINGS[parse(id)[1]];
  const out: number[] = [];
  for (let k = 3; k <= 17; k++) {
    const raw = k === 10 ? now : (now * k) / 10;
    const v = whole ? Math.max(1, Math.round(raw)) : Number(raw.toPrecision(6));
    if (v <= max && !out.includes(v)) out.push(v);
  }
  return out;
}

export function withAxis(s: Setup, id: AxisId, v: number): Setup {
  if (id === 'timeLimit') return { ...s, timeLimit: v };
  const [side, key] = parse(id);
  return changed(s, { [side]: { [key]: v } });
}
