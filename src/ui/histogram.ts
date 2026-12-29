import type { Bin } from '../sim/batch';
import { count, fillTable, prepare, showTip, theme, ticks } from './dom';

const M = { top: 24, right: 12, bottom: 38, left: 44 };

/** Survivor counts in a bin: B's wins sit left of zero, A's right. */
function describe(b: Bin): { side: 'A' | 'B'; range: string } {
  const side = b.to <= 0 ? 'B' : 'A';
  const lo = side === 'B' ? -b.to + 1 : b.from, hi = side === 'B' ? -b.from : b.to - 1;
  return { side, range: lo === hi ? count(lo) : `${count(lo)}–${count(hi)}` };
}

export class Histogram {
  private bins: Bin[] = [];
  private predicted: number | null = null;
  private hover: number | null = null;

  constructor(private canvas: HTMLCanvasElement, private tip: HTMLElement, private table: HTMLElement) {
    const at = (e: PointerEvent) => this.point(Math.floor(((e.offsetX - M.left) / this.plotW) * this.bins.length));
    canvas.addEventListener('pointermove', at);
    canvas.addEventListener('pointerdown', at);
    canvas.addEventListener('pointerleave', () => this.clear());
    canvas.addEventListener('blur', () => this.clear());
    canvas.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!step) return;
      e.preventDefault();
      this.point(this.hover === null ? 0 : this.hover + step);
    });
  }

  private get plotW() { return Math.max(1, this.canvas.clientWidth - M.left - M.right); }
  private point(i: number) { this.hover = Math.max(0, Math.min(this.bins.length - 1, i)); this.draw(); }
  private clear() { this.hover = null; this.tip.hidden = true; this.draw(); }

  /** `predicted` is A's survivors minus B's, or null when the law reaches no decision. */
  load(bins: Bin[], predicted: number | null) {
    this.bins = bins;
    this.predicted = predicted;
    this.clear();
    fillTable(this.table, ['Winner', 'Survivors', 'Battles'],
      bins.filter((b) => b.count).map((b) => { const d = describe(b); return [`Army ${d.side}`, d.range, count(b.count)]; }));
  }

  draw() {
    if (!this.bins.length || !this.canvas.clientWidth) return;
    const { ctx, w, h } = prepare(this.canvas);
    const c = theme(), bins = this.bins;
    const min = bins[0].from, max = bins[bins.length - 1].to;
    const top = Math.max(...bins.map((b) => b.count));
    const pw = this.plotW, ph = h - M.top - M.bottom, bottom = M.top + ph;
    const x = (v: number) => M.left + ((v - min) / (max - min)) * pw;
    const y = (n: number) => bottom - (n / top) * ph;

    ctx.lineWidth = 1;
    ctx.fillStyle = c.ink2;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of ticks(0, top, 3)) {
      ctx.strokeStyle = v === 0 ? c.axis : c.grid;
      ctx.beginPath(); ctx.moveTo(M.left, y(v)); ctx.lineTo(w - M.right, y(v)); ctx.stroke();
      ctx.fillText(count(v), M.left - 8, y(v));
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (const v of ticks(min, max, pw / 50)) ctx.fillText(count(Math.abs(v)), x(v), bottom + 16);
    ctx.fillText('Survivors (bar height: number of battles)', M.left + pw / 2, bottom + 33);

    bins.forEach((b, i) => {
      if (!b.count) return;
      const slot = x(b.to) - x(b.from), bw = Math.max(1, Math.min(24, slot - 2));
      ctx.fillStyle = describe(b).side === 'A' ? c.a : c.b;
      ctx.globalAlpha = this.hover === null || this.hover === i ? 1 : 0.55;
      ctx.beginPath();
      const r = Math.min(4, bw / 2, bottom - y(b.count));
      ctx.roundRect(x(b.from) + (slot - bw) / 2, y(b.count), bw, bottom - y(b.count), [r, r, 0, 0]);
      ctx.fill();
      ctx.globalAlpha = 1;
    });

    if (this.predicted !== null && this.predicted >= min && this.predicted <= max) {
      const px = x(this.predicted);
      ctx.strokeStyle = c.ink2;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(px, M.top - 6); ctx.lineTo(px, bottom); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = c.ink2;
      const label = `Predicted: ${count(Math.abs(this.predicted))}`, half = ctx.measureText(label).width / 2;
      ctx.fillText(label, Math.max(half, Math.min(w - half, px)), 12);
    }

    if (this.hover !== null) {
      const b = bins[this.hover], d = describe(b);
      showTip(this.tip, x((b.from + b.to) / 2), [
        [count(b.count), b.count === 1 ? 'battle' : 'battles'], [d.range, `survivors in Army ${d.side}`],
      ]);
    }
  }
}
