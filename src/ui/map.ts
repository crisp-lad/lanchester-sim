import type { BatchResult } from '../sim/batch';
import type { MapMessage, MapRequest } from '../sim/map.worker';
import { axisFormat, axisLabel, axisValue, axisValues, withAxis, type AxisId } from './axes';
import { fillTable, prepare, showTip, theme } from './dom';
import { toParams, type Setup } from './presets';

const RUNS = 100;
const M = { top: 26, right: 12, bottom: 40, left: 58 };
type Counts = BatchResult['counts'];

/** Blend two #rrggbb colours. */
function mix(from: string, to: string, f: number): string {
  const part = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `rgb(${[0, 1, 2].map((i) => Math.round(part(from, i) + (part(to, i) - part(from, i)) * f)).join(' ')})`;
}

export class WinMap {
  private xs: number[] = [];
  private ys: number[] = [];
  private x: AxisId = 'a-soldiers';
  private y: AxisId = 'b-soldiers';
  private base!: Setup;
  private current!: Setup;
  private cells: (Counts | undefined)[] = [];
  private workers: Worker[] = [];
  private hover: number | null = null;
  selected: number | null = null;

  constructor(
    private canvas: HTMLCanvasElement, private tip: HTMLElement, private table: HTMLElement,
    private onSelect: () => void,
  ) {
    canvas.addEventListener('pointermove', (e) => { this.hover = this.hit(e); this.draw(); });
    canvas.addEventListener('pointerleave', () => { this.hover = null; this.draw(); });
    canvas.addEventListener('click', (e) => { const i = this.hit(e); if (i !== null) this.select(i); });
    canvas.addEventListener('keydown', (e) => {
      const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (!move || !this.cells.length) return;
      e.preventDefault();
      const w = this.xs.length, i = this.selected ?? this.indexOf(this.current) ?? 0;
      const cx = Math.max(0, Math.min(w - 1, (i % w) + move[0]));
      const cy = Math.max(0, Math.min(this.ys.length - 1, Math.floor(i / w) + move[1]));
      this.select(cy * w + cx);
    });
  }

  get running() { return this.workers.length > 0; }

  private select(i: number) { this.selected = i; this.draw(); this.onSelect(); }

  private box() {
    const w = this.canvas.clientWidth - M.left - M.right, h = this.canvas.clientHeight - M.top - M.bottom;
    return { cw: w / this.xs.length, ch: h / this.ys.length, bottom: M.top + h, w };
  }

  private hit(e: MouseEvent): number | null {
    if (!this.cells.length) return null;
    const { cw, ch, bottom } = this.box();
    const cx = Math.floor((e.offsetX - M.left) / cw), cy = Math.floor((bottom - e.offsetY) / ch);
    return cx >= 0 && cy >= 0 && cx < this.xs.length && cy < this.ys.length ? cy * this.xs.length + cx : null;
  }

  private setupAt(i: number): Setup {
    const w = this.xs.length;
    return withAxis(withAxis(this.base, this.x, this.xs[i % w]), this.y, this.ys[Math.floor(i / w)]);
  }

  private indexOf(s: Setup): number | null {
    const cx = this.xs.indexOf(axisValue(s, this.x)), cy = this.ys.indexOf(axisValue(s, this.y));
    return cx < 0 || cy < 0 ? null : cy * this.xs.length + cx;
  }

  stop() {
    this.workers.forEach((w) => w.terminate());
    this.workers = [];
  }

  clear() {
    this.stop();
    this.cells = [];
    this.selected = this.hover = null;
    this.tip.hidden = true;
  }

  start(setup: Setup, x: AxisId, y: AxisId, seed: number, progress: (done: number, total: number) => void, failed: () => void) {
    this.clear();
    Object.assign(this, { base: setup, current: setup, x, y, xs: axisValues(setup, x), ys: axisValues(setup, y) });
    const total = this.xs.length * this.ys.length;
    this.cells = new Array(total).fill(undefined);
    const jobs = this.cells.map((_, index) => ({ index, params: toParams(this.setupAt(index)) }));
    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    let done = 0;
    for (let k = 0; k < n; k++) {
      const worker = new Worker(new URL('../sim/map.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<MapMessage>) => {
        this.cells[e.data.index] = e.data.counts;
        done++;
        if (done === total) { this.stop(); this.fillTable(); }
        this.draw();
        if (e.data.index === this.selected) this.onSelect();
        progress(done, total);
      };
      worker.onerror = () => { this.clear(); failed(); };
      // Every n-th square, so slow regions are shared out evenly.
      worker.postMessage({ cells: jobs.filter((_, i) => i % n === k), seed, runs: RUNS } satisfies MapRequest);
      this.workers.push(worker);
    }
    this.fillTable();
    this.draw();
  }

  /** The selected square in words, with the setup it stands for. */
  describe(): { text: string; setup: Setup } | null {
    if (this.selected === null) return null;
    const c = this.cells[this.selected], w = this.xs.length;
    const where = [
      `${axisLabel(this.x)} ${axisFormat(this.x, this.xs[this.selected % w])}`,
      `${axisLabel(this.y)} ${axisFormat(this.y, this.ys[Math.floor(this.selected / w)])}`,
    ].join('. ');
    return { text: `${where}. ${c ? this.lines(c).map(([v, l]) => `${l} ${v}`).join(', ') : 'Not fought yet'}.`, setup: this.setupAt(this.selected) };
  }

  /** Move the "current setup" dot after a square has been loaded. */
  loaded(s: Setup) { this.current = s; this.draw(); }

  private lines(c: Counts): [string, string][] {
    const pct = (n: number) => `${Math.round((100 * n) / RUNS)}%`;
    const out: [string, string][] = [[pct(c.A), 'Army A wins'], [pct(c.B), 'Army B wins']];
    if (c.undecided + c.draw) out.push([pct(c.undecided + c.draw), 'undecided']);
    return out;
  }

  private fillTable() {
    const w = this.xs.length;
    fillTable(this.table, [`${axisLabel(this.y)} ↓  ${axisLabel(this.x)} →`, ...this.xs.map((v) => axisFormat(this.x, v))],
      this.ys.map((v, r) => [axisFormat(this.y, v), ...this.xs.map((_, k) => { const c = this.cells[r * w + k]; return c ? this.lines(c)[0][0] : '–'; })]).reverse());
  }

  draw() {
    if (!this.cells.length || !this.canvas.clientWidth) return;
    const { ctx } = prepare(this.canvas);
    const c = theme(), { cw, ch, bottom, w } = this.box(), n = this.xs.length;
    const left = (i: number) => M.left + (i % n) * cw, top = (i: number) => bottom - (Math.floor(i / n) + 1) * ch;

    this.cells.forEach((cell, i) => {
      const lead = cell ? (cell.A - cell.B) / RUNS : 0;
      ctx.fillStyle = !cell ? c.surface : mix(c.mid, lead > 0 ? c.a : c.b, Math.abs(lead));
      ctx.fillRect(left(i) + 1, top(i) + 1, cw - 2, ch - 2);
      if (!cell) { ctx.strokeStyle = c.grid; ctx.lineWidth = 1; ctx.strokeRect(left(i) + 1.5, top(i) + 1.5, cw - 3, ch - 3); }
      if (cell && cell.undecided + cell.draw >= RUNS / 2) {
        ctx.strokeStyle = c.ink2;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(left(i) + 4, top(i) + ch - 4); ctx.lineTo(left(i) + cw - 4, top(i) + 4); ctx.stroke();
      }
    });

    const now = this.indexOf(this.current);
    if (now !== null) {
      const x = left(now) + cw / 2, y = top(now) + ch / 2;
      ctx.beginPath(); ctx.arc(x, y, 5.5, 0, Math.PI * 2); ctx.fillStyle = c.surface; ctx.fill();
      ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fillStyle = c.ink; ctx.fill();
    }
    for (const i of [this.hover, this.selected]) {
      if (i === null) continue;
      ctx.strokeStyle = c.ink;
      ctx.lineWidth = i === this.selected ? 2 : 1;
      ctx.strokeRect(left(i) + 1, top(i) + 1, cw - 2, ch - 2);
    }

    // Label every k-th column, so that labels never touch.
    ctx.fillStyle = c.ink2;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'center';
    const widest = Math.max(...this.xs.map((v) => ctx.measureText(axisFormat(this.x, v)).width)) + 12;
    const every = Math.ceil(widest / cw);
    this.xs.forEach((v, i) => { if (i % every === 0) ctx.fillText(axisFormat(this.x, v), left(i) + cw / 2, bottom + 16); });
    ctx.fillText(axisLabel(this.x), M.left + w / 2, bottom + 34);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const skip = Math.ceil(18 / ch);
    this.ys.forEach((v, i) => { if (i % skip === 0) ctx.fillText(axisFormat(this.y, v), M.left - 8, bottom - (i + 0.5) * ch); });
    ctx.textAlign = 'left';
    ctx.fillText(axisLabel(this.y), 0, 10);

    const cell = this.hover === null ? undefined : this.cells[this.hover];
    if (this.hover === null || !cell) { this.tip.hidden = true; return; }
    showTip(this.tip, left(this.hover) + cw, [
      [axisFormat(this.x, this.xs[this.hover % n]), axisLabel(this.x)],
      [axisFormat(this.y, this.ys[Math.floor(this.hover / n)]), axisLabel(this.y)],
      ...this.lines(cell),
    ]);
  }
}
