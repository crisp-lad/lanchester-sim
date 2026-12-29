import { indexAt, sampleAt, type Trajectory } from '../sim/lanchester';
import { count, fillTable, prepare, showTip, theme, ticks, time } from './dom';

const M = { top: 10, right: 12, bottom: 38, left: 52 };

export class BattleChart {
  private actual!: Trajectory;
  private predicted!: Trajectory;
  private now = 0;
  private hover: number | null = null;

  constructor(private canvas: HTMLCanvasElement, private tip: HTMLElement, private table: HTMLElement) {
    canvas.addEventListener('pointermove', (e) => this.point((e.offsetX - M.left) / this.plotW));
    canvas.addEventListener('pointerdown', (e) => this.point((e.offsetX - M.left) / this.plotW));
    canvas.addEventListener('pointerleave', () => this.clear());
    canvas.addEventListener('blur', () => this.clear());
    canvas.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: -0.02, ArrowRight: 0.02 }[e.key];
      if (!step) return;
      e.preventDefault();
      this.point((this.hover ?? 0) + step);
    });
  }

  private get plotW() { return Math.max(1, this.canvas.clientWidth - M.left - M.right); }
  get end() { return Math.max(this.actual.duration, this.predicted.duration) || 1; }

  load(actual: Trajectory, predicted: Trajectory) {
    this.actual = actual;
    this.predicted = predicted;
    this.clear();
  }

  private point(f: number) { this.hover = Math.max(0, Math.min(1, f)); this.draw(this.now); }
  private clear() { this.hover = null; this.tip.hidden = true; if (this.actual) this.draw(this.now); }

  draw(now: number) {
    this.now = now;
    const { ctx, w, h } = prepare(this.canvas);
    const c = theme(), end = this.end;
    let top = 1;
    for (const tr of [this.actual, this.predicted]) for (const s of [tr.a, tr.b]) for (const v of s) if (v > top) top = v;
    const pw = this.plotW, ph = h - M.top - M.bottom, bottom = M.top + ph;
    const x = (t: number) => M.left + (t / end) * pw;
    const y = (n: number) => bottom - (n / top) * ph;

    ctx.lineWidth = 1;
    ctx.fillStyle = c.ink2;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    for (const v of ticks(0, top, 4)) {
      ctx.strokeStyle = v === 0 ? c.axis : c.grid;
      ctx.beginPath(); ctx.moveTo(M.left, y(v)); ctx.lineTo(w - M.right, y(v)); ctx.stroke();
      ctx.fillText(count(v), M.left - 8, y(v));
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (const v of ticks(0, end, pw / 90, false)) ctx.fillText(time(v), x(v), bottom + 16);
    ctx.fillText('Time', M.left + pw / 2, bottom + 33);

    const line = (tr: Trajectory, s: number[], color: string, until: number, smooth: boolean) => {
      ctx.strokeStyle = color;
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x(0), y(s[0]));
      const last = indexAt(tr.t, until);
      // At most about two points per pixel, but always the latest one and any jump.
      let px = -1, drawn = s[0];
      for (let i = 1; i <= last; i++) {
        const xi = x(tr.t[i]);
        if (xi - px < 0.5 && i !== last && Math.abs(s[i] - drawn) < top / 50) continue;
        px = xi;
        drawn = s[i];
        ctx.lineTo(xi, y(s[i]));
      }
      if (!smooth) ctx.lineTo(x(Math.min(until, tr.duration)), y(s[last]));
      ctx.stroke();
    };
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 5]);
    line(this.predicted, this.predicted.a, c.a, Infinity, true);
    line(this.predicted, this.predicted.b, c.b, Infinity, true);
    ctx.setLineDash([]);
    ctx.lineWidth = 2;
    line(this.actual, this.actual.a, c.a, now, false);
    line(this.actual, this.actual.b, c.b, now, false);

    const dot = (px: number, py: number, color: string) => {
      ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.fillStyle = c.surface; ctx.fill();
      ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
    };
    const cur = sampleAt(this.actual, now, false), nowX = x(Math.min(now, this.actual.duration));
    dot(nowX, y(cur.a), c.a);
    dot(nowX, y(cur.b), c.b);

    if (this.hover === null) return;
    const t = this.hover * end;
    ctx.strokeStyle = c.axis;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x(t), M.top); ctx.lineTo(x(t), bottom); ctx.stroke();
    const pred = sampleAt(this.predicted, t, true);
    const lines: [string, string][] = [[time(t), 'time']];
    if (t <= now) {
      const act = sampleAt(this.actual, t, false);
      lines.push([count(act.a), 'Army A'], [count(act.b), 'Army B']);
    }
    lines.push([count(pred.a), 'Army A predicted'], [count(pred.b), 'Army B predicted']);
    showTip(this.tip, x(t), lines);
  }

  /** The table shows only what has been fought so far, like the lines. */
  fillTable() {
    const rows: string[][] = [];
    for (let i = 0; i <= 10; i++) {
      const t = (this.end * i) / 10;
      const act = sampleAt(this.actual, t, false), pred = sampleAt(this.predicted, t, true);
      const seen = t <= this.now;
      rows.push([time(t), seen ? count(act.a) : '–', count(pred.a), seen ? count(act.b) : '–', count(pred.b)]);
    }
    fillTable(this.table, ['Time', 'A', 'A predicted', 'B', 'B predicted'], rows);
  }
}
