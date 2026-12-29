import { binMargins, signedSurvivors, type BatchResult } from './sim/batch';
import type { BatchMessage, BatchRequest } from './sim/batch.worker';
import { sampleAt, solve, type Army, type BattleEvent, type BattleParams, type Outcome, type Trajectory } from './sim/lanchester';
import { fight } from './sim/stochastic';
import { availableAxes, axisLabel, type AxisId } from './ui/axes';
import { Battlefield } from './ui/battlefield';
import { BattleChart } from './ui/chart';
import { $, count, fillTable, time } from './ui/dom';
import { Histogram } from './ui/histogram';
import { WinMap } from './ui/map';
import { PRESETS, toParams, type Setup } from './ui/presets';

const RUNS = 500;
/** Seconds any battle takes to play at 1x, however long it lasts in time units. */
const PLAY_SECONDS = 12;

const field = new Battlefield($<HTMLCanvasElement>('field'));
const chart = new BattleChart($<HTMLCanvasElement>('chart'), $('chart-tip'), $('chart-table'));
const hist = new Histogram($<HTMLCanvasElement>('hist'), $('hist-tip'), $('hist-table'));
const form = $<HTMLFormElement>('controls');
const NUMBERS = ['soldiers', 'effectiveness', 'reinforcements', 'quitAt', 'reliefSize', 'reliefTime', 'hits', 'soldiers2', 'effectiveness2'] as const;
const SIDES = ['a', 'b'] as const;
const input = (id: string) => $<HTMLInputElement>(id);
const select = (id: string) => $<HTMLSelectElement>(id);

const map = new WinMap($<HTMLCanvasElement>('map'), $('map-tip'), $('map-table'), showPicked);

let current: Setup;
let params: BattleParams;
let seed = 1;
let predicted: Trajectory;
let actual: Trajectory;
let clock = 0;
let playing = false;
let lastFrame = 0;
let worker: Worker | null = null;

const OUTCOME: Record<Outcome, string> = { A: 'Army A', B: 'Army B', draw: 'Draw', undecided: 'Undecided' };

function writeForm(s: Setup) {
  for (const side of SIDES) {
    const army = s[side];
    for (const k of NUMBERS) {
      const v = k === 'quitAt' ? army[k] * 100 : army[k];
      input(`${side}-${k}`).value = v === Infinity ? '' : String(v);
    }
    select(`${side}-position`).value = army.hidden ? 'hidden' : 'open';
    select(`${side}-target`).value = army.target;
  }
  select('bWaves').value = String(s.bWaves);
  input('timeLimit').value = String(s.timeLimit);
  $<HTMLDetailsElement>('more').open = SIDES.some((x) => s[x].quitAt < 1 || s[x].reliefSize > 0 || s[x].hits < Infinity || s[x].soldiers2 > 0);
}

function readArmy(side: 'a' | 'b'): Army {
  const n = Object.fromEntries(NUMBERS.map((k) => [k, input(`${side}-${k}`).valueAsNumber])) as Record<(typeof NUMBERS)[number], number>;
  return {
    ...n,
    quitAt: n.quitAt / 100,
    hits: Number.isNaN(n.hits) ? Infinity : n.hits,
    hidden: select(`${side}-position`).value === 'hidden',
    target: select(`${side}-target`).value as Army['target'],
  };
}

/** Read the form, or explain what is wrong and return null. */
function readForm(): Setup | null {
  const bad = [...form.querySelectorAll('input')].find((el) => !el.validity.valid);
  $('form-error').textContent = bad
    ? `${bad.getAttribute('aria-label') ?? bad.closest('label')?.textContent?.trim()}: enter ${bad.step === '1' ? 'a whole number' : 'a number'} from ${bad.min} to ${Number(bad.max).toLocaleString('en-US')}.`
    : '';
  if (bad) {
    const section = bad.closest('details');
    if (section) section.open = true;
    return null;
  }
  seed = input('seed').valueAsNumber;
  return {
    a: readArmy('a'), b: readArmy('b'),
    bWaves: select('bWaves').value === '2' ? 2 : 1,
    timeLimit: input('timeLimit').valueAsNumber,
  };
}

function lawNote(): string {
  const [a, b] = SIDES.map((x) => select(`${x}-position`).value === 'hidden');
  const law = a && b ? "Both hidden: Lanchester's linear law." : a || b ? 'One side hidden: a mix of both laws.' : "Both in the open: Lanchester's square law.";
  const unit = 'Effectiveness is enemies removed per soldier per time unit';
  return `${law} ${unit}${a || b ? '; against a hidden army, per 1,000 enemies present' : ''}.`;
}

function setBroken(broken: boolean) {
  for (const id of ['play', 'reset', 'reseed', 'batch', 'map-run']) $<HTMLButtonElement>(id).disabled = broken;
}

/** `keepMap` leaves the map up when the change came from choosing one of its squares. */
function setup(keepMap = false) {
  playing = false;
  clearBatch();
  if (!keepMap) clearMap();
  const next = readForm();
  setBroken(false);
  $('effect-note').textContent = lawNote();
  if (!next) { render(); setBroken(true); return; }
  current = next;
  params = toParams(next);
  if (!keepMap) fillAxes();
  predicted = solve(params);
  newBattle();
}

function newBattle() {
  actual = fight(params, seed);
  chart.load(actual, predicted);
  restart();
}

function restart() {
  playing = false;
  clock = 0;
  field.load(params, actual);
  $('field-key').textContent = [
    field.perDot === 1 ? 'Each dot is one soldier.' : `Each dot is ${count(field.perDot)} soldiers.`,
    'Small grey dots have fallen.',
    params.a.hidden || params.b.hidden ? 'Rings are hidden soldiers.' : '',
    params.a.soldiers2 || params.b.soldiers2 ? 'Squares are the second unit type.' : '',
    params.bWaves === 2 ? "Army B's second half waits at the back." : '',
  ].filter(Boolean).join(' ');
  render();
}

const over = () => clock >= actual.duration;

function describeEvent(e: BattleEvent): string {
  const army = e.side === 'a' ? 'Army A' : 'Army B';
  const what = { relief: `relief reaches ${army}`, ammo: `${army} runs out of ammunition`, wave: `${army}'s second half attacks` }[e.kind];
  return `Time ${time(e.t)}: ${what}.`;
}

function describeEnd(t: Trajectory): string {
  if (t.outcome === 'undecided') return 'Undecided at the time limit';
  if (t.outcome === 'draw') return t.finalA + t.finalB > 0 ? 'Both armies quit' : 'No soldiers on either side';
  const [won, lost] = t.outcome === 'A' ? [t.finalA, t.finalB] : [t.finalB, t.finalA];
  const loser = t.outcome === 'A' ? 'Army B' : 'Army A';
  return `${OUTCOME[t.outcome]} wins with ${count(won)} left${lost > 0 ? `; ${loser} quits with ${count(lost)}` : ''}`;
}

function render() {
  const now = sampleAt(actual, clock, false), done = over();
  $('count-a').textContent = count(now.a);
  $('count-b').textContent = count(now.b);
  const status = done ? describeEnd(actual) : clock === 0 ? 'Ready' : playing ? 'Fighting' : 'Paused';
  const event = actual.events.filter((e) => e.t <= clock).at(-1);
  const news = event ? describeEvent(event) : '';
  if ($('event').textContent !== news) $('event').textContent = news;
  // Only on change, so screen readers are not flooded.
  if ($('status').textContent !== status) $('status').textContent = status;
  $('play').textContent = done && clock > 0 ? 'Replay' : playing ? 'Pause' : clock > 0 ? 'Resume' : 'Start';
  $<HTMLButtonElement>('play').disabled = actual.duration === 0;
  field.draw(now, clock, playing);
  chart.draw(clock);
  if (!playing) { chart.fillTable(); renderResult(); }
}

function renderResult() {
  const done = over();
  const row = (label: string, f: (t: Trajectory) => string) => [label, f(predicted), done ? f(actual) : '–'];
  fillTable($('result-table'), ['', 'Predicted', 'This battle'], [
    row('Winner', (t) => OUTCOME[t.outcome]),
    row('Army A survivors', (t) => count(t.finalA)),
    row('Army B survivors', (t) => count(t.finalB)),
    row('Duration', (t) => time(t.duration)),
  ]);
}

function frame(at: number) {
  if (!playing) return;
  // Cap the step so a backgrounded tab does not skip the battle.
  const dt = Math.min(0.1, (at - lastFrame) / 1000);
  lastFrame = at;
  const speed = Number($<HTMLSelectElement>('speed').value);
  clock = Math.min(actual.duration, clock + (dt * speed * actual.duration) / PLAY_SECONDS);
  if (over()) playing = false;
  render();
  if (playing) requestAnimationFrame(frame);
}

function clearBatch() {
  worker?.terminate();
  worker = null;
  $('batch-out').hidden = true;
  $('batch-status').textContent = '';
  $<HTMLButtonElement>('batch').disabled = false;
}

function startBatch() {
  clearBatch();
  $<HTMLButtonElement>('batch').disabled = true;
  $('batch-status').textContent = 'Running…';
  worker = new Worker(new URL('./sim/batch.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<BatchMessage>) => {
    if (e.data.type === 'progress') $('batch-status').textContent = `${e.data.done} of ${RUNS} battles`;
    else { clearBatch(); showBatch(e.data.result); }
  };
  worker.onerror = () => { clearBatch(); $('batch-status').textContent = 'The battles could not be run. Try again.'; };
  worker.postMessage({ params, seed, runs: RUNS } satisfies BatchRequest);
}

function showBatch(r: BatchResult) {
  const tiles: [string, string][] = [
    ['Army A wins', `${((100 * r.counts.A) / r.runs).toFixed(1)}%`],
    ['Army B wins', `${((100 * r.counts.B) / r.runs).toFixed(1)}%`],
    ['Average duration', time(r.meanDuration)],
  ];
  if (r.counts.undecided) tiles.splice(2, 0, ['Undecided', `${((100 * r.counts.undecided) / r.runs).toFixed(1)}%`]);
  if (r.counts.draw) tiles.splice(2, 0, ['Draws', `${((100 * r.counts.draw) / r.runs).toFixed(1)}%`]);
  $('batch-tiles').replaceChildren(...tiles.map(([label, value]) => {
    const d = document.createElement('div'), s = document.createElement('span'), b = document.createElement('strong');
    s.textContent = label;
    b.textContent = value;
    d.append(s, b);
    return d;
  }));
  $('batch-out').hidden = false;
  const decided = r.counts.A + r.counts.B > 0;
  $('hist-block').hidden = !decided;
  if (decided) hist.load(binMargins(r.margins), predicted.outcome === 'undecided' ? null : signedSurvivors(predicted));
}

function clearMap() {
  map.clear();
  $('map-out').hidden = true;
  $('map-status').textContent = '';
  $('map-run').textContent = 'Draw map';
}

/** Offer the settings in use, keeping the current choice where it still applies. */
function fillAxes() {
  const axes = availableAxes(current);
  for (const [id, fallback] of [['map-x', 'a-soldiers'], ['map-y', 'b-soldiers']]) {
    const box = select(id), was = box.value;
    box.replaceChildren(...axes.map((a) => new Option(axisLabel(a), a)));
    box.value = axes.includes(was as AxisId) ? was : axes.includes(fallback as AxisId) ? fallback : axes[0];
  }
  keepAxesApart('map-x');
}

/** The same setting on both axes would be meaningless, so the other one moves aside. */
function keepAxesApart(changedId: string) {
  const mine = select(changedId), other = select(changedId === 'map-x' ? 'map-y' : 'map-x');
  if (mine.value !== other.value) return;
  other.value = [...other.options].map((o) => o.value).find((v) => v !== mine.value) ?? other.value;
}

function runMap() {
  if (map.running) {
    map.stop();
    $('map-run').textContent = 'Draw map';
    $('map-status').textContent = 'Stopped. Empty squares were not fought.';
    return;
  }
  const x = select('map-x').value as AxisId, y = select('map-y').value as AxisId;
  if (x === y) { $('map-status').textContent = 'Add soldiers to an army first: there is only one setting to vary.'; return; }
  $('map-out').hidden = false;
  $('map-run').textContent = 'Stop';
  $('map-status').textContent = 'Fighting…';
  map.start(current, x, y, seed, (done, total) => {
    if (done === total) { $('map-run').textContent = 'Draw map'; $('map-status').textContent = `${count(total * 100)} battles fought.`; }
    else if (done % 15 === 0) $('map-status').textContent = `${done} of ${total} squares`;
  }, () => { clearMap(); $('map-status').textContent = 'The map could not be drawn. Try again.'; });
  showPicked();
}

function showPicked() {
  const picked = map.describe();
  $('map-picked').textContent = picked?.text ?? 'Choose a square to see its result.';
  $<HTMLButtonElement>('map-load').disabled = !picked;
}

function loadPicked() {
  const picked = map.describe();
  if (!picked) return;
  writeForm(picked.setup);
  preset.value = 'custom';
  $('preset-note').textContent = '';
  setup(true);
  map.loaded(picked.setup);
  document.querySelector('.stage')!.scrollIntoView({ block: 'start' });
}

const preset = $<HTMLSelectElement>('preset');
for (const name of new Set(PRESETS.map((p) => p.group))) {
  const group = document.createElement('optgroup');
  group.label = name;
  PRESETS.forEach((p, i) => { if (p.group === name) group.append(new Option(p.name, String(i))); });
  preset.append(group);
}
const custom = new Option('Custom', 'custom');
custom.hidden = true;
preset.add(custom);

function applyPreset() {
  const p = PRESETS[Number(preset.value)];
  $('preset-note').textContent = p.note;
  writeForm(p.setup);
  setup();
}

form.addEventListener('submit', (e) => e.preventDefault());
form.addEventListener('input', (e) => {
  const id = (e.target as HTMLElement).id;
  if (id === 'preset') { applyPreset(); return; }
  if (id !== 'seed') { preset.value = 'custom'; $('preset-note').textContent = ''; }
  setup();
});
$('play').addEventListener('click', () => {
  if (playing) { playing = false; render(); return; }
  if (over()) restart();
  playing = actual.duration > 0;
  lastFrame = performance.now();
  render();
  requestAnimationFrame(frame);
});
$('reset').addEventListener('click', restart);
$('reseed').addEventListener('click', () => {
  seed = Math.floor(Math.random() * 1_000_000);
  input('seed').value = String(seed);
  clearBatch();
  newBattle();
});
$('batch').addEventListener('click', startBatch);
$('map-run').addEventListener('click', runMap);
$('map-load').addEventListener('click', loadPicked);
for (const id of ['map-x', 'map-y']) select(id).addEventListener('change', () => { clearMap(); keepAxesApart(id); });

const redraw = () => { render(); hist.draw(); map.draw(); };
new ResizeObserver(redraw).observe($('field'));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);
new MutationObserver(redraw).observe(document.documentElement, { attributeFilter: ['data-theme'] });

input('seed').value = String(seed);
applyPreset();
