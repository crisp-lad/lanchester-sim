import { describe, expect, it } from 'vitest';
import { availableAxes, axisValue, axisValues, withAxis } from '../src/ui/axes';
import { changed, PRESETS } from '../src/ui/presets';

const get = (name: string) => PRESETS.find((p) => p.name === name)!.setup;

describe('win-chance map axes', () => {
  it('spans 30% to 170% and contains the current value', () => {
    const v = axisValues(get('Larger army'), 'a-soldiers');
    expect([v.length, v[0], v[7], v[14]]).toEqual([15, 300, 1000, 1700]);
  });

  it('offers only settings that are in use', () => {
    expect(availableAxes(get('Larger army'))).toEqual(['a-soldiers', 'a-effectiveness', 'b-soldiers', 'b-effectiveness', 'timeLimit']);
    expect(availableAxes(get('Out of range'))).not.toContain('b-effectiveness');
    expect(availableAxes(get('Too late'))).toEqual(expect.arrayContaining(['b-reliefSize', 'b-reliefTime']));
  });

  it.each(PRESETS.map((p) => [p.name, p.setup] as const))('%s: values are in order, unique, allowed and include the current one', (_n, s) => {
    for (const id of availableAxes(s)) {
      const v = axisValues(s, id);
      expect(v).toContain(axisValue(s, id));
      expect(v).toEqual([...new Set(v)].sort((x, y) => x - y));
      if (id.endsWith('quitAt') || id.includes('effectiveness')) expect(Math.max(...v)).toBeLessThanOrEqual(1);
      if (id === 'timeLimit') expect(Math.max(...v)).toBeLessThanOrEqual(1000);
    }
  });

  it('drops repeats for tiny armies and keeps at least one soldier', () => {
    expect(axisValues(changed(get('Larger army'), { a: { soldiers: 2 } }), 'a-soldiers')).toEqual([1, 2, 3]);
  });

  it('changes only the chosen setting', () => {
    const s = get('Too late'), next = withAxis(s, 'b-reliefTime', 7);
    expect(next).toEqual(changed(s, { b: { reliefTime: 7 } }));
    expect(s.b.reliefTime).toBe(15);
  });
});
