export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const count = (n: number) => Math.round(n).toLocaleString('en-US');
export const time = (t: number) => t.toLocaleString('en-US', { maximumFractionDigits: t < 100 ? 1 : 0 });

/** Size a canvas for the display's pixel density and return a cleared context in CSS pixels. */
export function prepare(canvas: HTMLCanvasElement) {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.font = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
  return { ctx, w, h };
}

export function theme() {
  const s = getComputedStyle(document.documentElement);
  const v = (n: string) => s.getPropertyValue(n).trim();
  return { a: v('--a'), b: v('--b'), ink: v('--ink'), ink2: v('--ink-2'), grid: v('--grid'), axis: v('--axis'), surface: v('--surface'), fallen: v('--fallen'), mid: v('--mid') };
}

/** Round tick values covering [min, max] at a 1/2/5 step; `whole` forbids fractions. */
export function ticks(min: number, max: number, target: number, whole = true): number[] {
  const raw = (max - min) / target || 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  let step = [1, 2, 5, 10].map((s) => s * mag).find((s) => s >= raw)!;
  if (whole) step = Math.max(1, step);
  const out: number[] = [];
  for (let k = Math.ceil(min / step - 1e-9); k * step <= max + step * 1e-9; k++) out.push(k * step + 0); // + 0 turns -0 into 0
  return out;
}

export function fillTable(table: HTMLElement, head: string[], rows: string[][]) {
  const row = (cells: string[], header: boolean) => {
    const tr = document.createElement('tr');
    cells.forEach((c, i) => {
      const el = document.createElement(header || i === 0 ? 'th' : 'td');
      if (header || i === 0) el.setAttribute('scope', header ? 'col' : 'row');
      el.textContent = c;
      tr.append(el);
    });
    return tr;
  };
  const thead = document.createElement('thead'), tbody = document.createElement('tbody');
  thead.append(row(head, true));
  tbody.append(...rows.map((r) => row(r, false)));
  table.replaceChildren(thead, tbody);
}

/** Show a tooltip of [value, label] lines beside x, kept inside its container. */
export function showTip(tip: HTMLElement, x: number, lines: [string, string][]) {
  tip.replaceChildren(...lines.map(([value, label]) => {
    const d = document.createElement('div'), b = document.createElement('b');
    b.textContent = value;
    d.append(b, ` ${label}`);
    return d;
  }));
  tip.hidden = false;
  const max = tip.parentElement!.clientWidth - tip.offsetWidth;
  const left = x + 12 > max ? x - 12 - tip.offsetWidth : x + 12;
  tip.style.left = `${Math.max(0, Math.min(max, left))}px`;
}
