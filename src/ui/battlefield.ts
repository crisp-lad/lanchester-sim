import { reserveOf, type BattleEvent, type BattleParams, type Trajectory } from '../sim/lanchester';
import { createRng } from '../sim/rng';
import { prepare, theme } from './dom';

const MAX_DOTS = 400;
type Counts = { a: number; b: number; a2: number; b2: number };

/** A block of dots of one unit type. Dots fall in a fixed random order, highest rank first. */
interface Pool {
  second: boolean;
  /** Stands apart at the back: an uncommitted half or a relief force. */
  apart: boolean;
  size: number;
  /** Slot of each rank, front to back. */
  slots: number[];
  peak: number;
}
/** Front to back: main troops, second type, uncommitted half (both types), relief. */
interface Side { pools: Pool[]; reserve: [number, number]; relief: number; reliefAt: number; dryAt: number; hidden: boolean; at: (pool: number, slot: number) => [number, number] }

export class Battlefield {
  perDot = 1;
  private a!: Side;
  private b!: Side;
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(private canvas: HTMLCanvasElement) {}

  /**
   * Soldiers in each pool. The simulation tracks only totals per type, so the picture assumes the
   * troops already fighting fall before the reserve and the relief do.
   */
  private split(s: Side, total: number, second: number, clock: number): number[] {
    const first = total - second;
    const r1 = Math.min(first, s.reserve[0]), r2 = Math.min(second, s.reserve[1]);
    const relief = clock >= s.reliefAt ? Math.min(first - r1, s.relief) : 0;
    return [first - r1 - relief, second - r2, r1, r2, relief];
  }

  load(p: BattleParams, tr: Trajectory) {
    const when = (side: 'a' | 'b', kind: BattleEvent['kind']) =>
      tr.events.find((e) => e.side === side && e.kind === kind)?.t ?? Infinity;
    const make = (key: 'a' | 'b'): Side => ({
      pools: [], reserve: key === 'b' ? reserveOf(p) : [0, 0], relief: p[key].reliefSize,
      reliefAt: when(key, 'relief'), dryAt: when(key, 'ammo'),
      hidden: p[key].hidden, at: () => [0, 0],
    });
    this.a = make('a');
    this.b = make('b');
    const peaks = ([[this.a, tr.a, tr.a2], [this.b, tr.b, tr.b2]] as const).map(([s, all, second]) => {
      const peak = [0, 0, 0, 0, 0];
      for (let i = 0; i < tr.t.length; i++) this.split(s, all[i], second[i], tr.t[i]).forEach((n, k) => { if (n > peak[k]) peak[k] = n; });
      return peak;
    });
    const most = Math.max(...peaks.map((pk) => pk.reduce((x, y) => x + y, 0)));
    const raw = most / MAX_DOTS;
    const mag = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
    this.perDot = raw <= 1 ? 1 : [1, 2, 5, 10].map((s) => s * mag).find((s) => s >= raw)!;

    const rng = createRng(1);
    [this.a, this.b].forEach((side, i) => {
      side.pools = peaks[i].map((peak, k) => {
        const size = Math.ceil(peak / this.perDot);
        const slots = Array.from({ length: size }, (_, n) => n);
        for (let n = size - 1; n > 0; n--) {
          const j = Math.floor(rng() * (n + 1));
          [slots[n], slots[j]] = [slots[j], slots[n]];
        }
        return { second: k === 1 || k === 3, apart: k >= 2, size, slots, peak: 0 };
      });
    });
  }

  /** Columns from the front line to each pool, and the depth of the whole formation. */
  private columns(side: Side, rows: number) {
    let depth = 0, apart = false;
    const starts = side.pools.map((pool) => {
      if (pool.size && pool.apart && !apart) { depth += 1.2; apart = true; }
      const start = depth;
      depth += Math.ceil(pool.size / rows);
      return start;
    });
    return { starts, depth };
  }

  draw(now: Counts, clock: number, fighting: boolean) {
    const { ctx, w, h } = prepare(this.canvas);
    const c = theme();
    const gap = Math.max(36, w * 0.09), margin = 12;
    const halfW = (w - gap) / 2 - margin, fieldH = h - margin * 2;
    // Largest spacing at which both formations fit.
    let pitch = 22, rows = 1;
    for (;; pitch -= 0.25) {
      rows = Math.max(1, Math.floor(fieldH / pitch));
      if (pitch <= 2 || [this.a, this.b].every((s) => this.columns(s, rows).depth * pitch <= halfW)) break;
    }
    const r = pitch * 0.34;

    const army = (side: Side, total: number, second: number, dir: 1 | -1, color: string) => {
      const { starts } = this.columns(side, rows);
      side.at = (k, slot) => {
        // Centre a pool that does not fill its first column.
        const used = Math.min(rows, side.pools[k].size);
        return [
          w / 2 + dir * (gap / 2 + pitch * (starts[k] + Math.floor(slot / rows) + 0.5)),
          h / 2 + ((slot % rows) - (used - 1) / 2) * pitch,
        ];
      };
      const standing: [number, number][] = [];
      this.split(side, total, second, clock).forEach((n, k) => {
        const pool = side.pools[k];
        const alive = Math.min(pool.size, Math.ceil(n / this.perDot));
        pool.peak = Math.max(pool.peak, alive);
        const dots = (from: number, to: number, radius: number) => {
          ctx.beginPath();
          for (let rank = from; rank < to; rank++) {
            const [x, y] = side.at(k, pool.slots[rank]);
            if (pool.second) ctx.rect(x - radius, y - radius, radius * 2, radius * 2);
            else { ctx.moveTo(x + radius, y); ctx.arc(x, y, radius, 0, Math.PI * 2); }
          }
        };
        ctx.fillStyle = c.fallen;
        dots(alive, pool.peak, r * 0.6);
        ctx.fill();
        if (side.hidden) {
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(1, r * 0.4);
          dots(0, alive, r * 0.8);
          ctx.stroke();
        } else {
          ctx.fillStyle = color;
          dots(0, alive, r);
          ctx.fill();
        }
        // The uncommitted half neither fires nor gets hit while others still fight.
        const waiting = (k === 2 || k === 3) && standing.length > 0;
        if (!waiting) for (let rank = 0; rank < alive; rank++) standing.push(side.at(k, pool.slots[rank]));
      });
      return standing;
    };
    const inA = army(this.a, now.a, now.a2, -1, c.a);
    const inB = army(this.b, now.b, now.b2, 1, c.b);

    if (!fighting || this.calm.matches || !inA.length || !inB.length) return;
    // Decorative shots.
    const any = (dots: [number, number][]) => dots[Math.floor(Math.random() * dots.length)];
    const shots = (from: [number, number][], to: [number, number][], color: string) => {
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < Math.min(8, Math.ceil(from.length / 15)); i++) {
        const [x0, y0] = any(from), [x1, y1] = any(to), f = Math.random() * 0.75;
        ctx.moveTo(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
        ctx.lineTo(x0 + (x1 - x0) * (f + 0.2), y0 + (y1 - y0) * (f + 0.2));
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    };
    if (clock < this.a.dryAt) shots(inA, inB, c.a);
    if (clock < this.b.dryAt) shots(inB, inA, c.b);
  }
}
