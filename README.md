# Lanchester battle simulator

A web app that fights two armies under Lanchester's laws. Each casualty is random, and the
curve the law predicts is drawn alongside.

**Try it: https://crisp-lad.github.io/lanchester-sim/**

## Run it

```sh
npm install
npm run dev      # development server
npm test         # simulation tests
npm run build    # static site in dist/
npm run preview  # serve the build locally
```

`dist/` has to be served by a web server; opening `index.html` straight from disk won't work.

## The model

A and B are army sizes; α and β are the effectiveness of each A and B soldier.

| Position | Losses of an army facing N enemies | Law |
|---|---|---|
| Both in the open | effectiveness × N | Square: αA² − βB² stays constant |
| Both hidden | effectiveness × N × own size | Linear: αA − βB stays constant |
| One hidden | each army by its own row above | Mixed |

- **Prediction:** the equations, integrated with RK4.
- **Battle:** each casualty is a random event at the rate the equation gives (Gillespie's algorithm).
  The same seed and setup always give the same battle.
- **Effectiveness against a hidden army** is entered per 1,000 enemies present, so numbers stay similar.
- **Reinforcements** arrive at a steady rate while the battle lasts.
- **Two halves:** army B's second half joins only once the first is destroyed.
- **Retreat:** an army quits after losing the chosen share of everyone it has committed so far,
  including reinforcements and relief that have arrived.
- **Relief** joins at its set time, unless the battle is already over.
- **Ammunition** is the number of enemies an army can remove in total.
- **Second unit type:** has its own effectiveness. The enemy can shoot one type first, unless the army
  is hidden. Reinforcements and relief join the main troops.
- **Half a soldier:** a hidden army's predicted size only approaches zero, so below 0.5 it counts as gone.
- **Time limit:** a battle still going at the limit is undecided.

The battlefield is a picture of the numbers: dot positions and shots do not affect the result.

## Presets

Each preset must show something no other one does. Before adding one, change its ingredients one at a
time: if the result makes the same point as an existing preset, it is a duplicate.
`tests/presets.test.ts` checks the claims in the notes.

## Code

- `src/sim/`: the model, with no interface code. `lanchester.ts` (equations), `stochastic.ts`
  (random battles), `batch.ts` (many battles), `rng.ts`, and two background workers.
- `src/ui/`: battlefield, charts, win-chance map and its axes, presets. `src/main.ts` connects them.
- `tests/`: exact solutions, averages against the curve, every preset's claims, and the map's axes.
  `original-presets.json` holds results recorded before the extra rules, so they can't change unnoticed.
