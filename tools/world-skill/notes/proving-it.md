# Proving it

A world like this is built by an agent that cannot see. Everything it knows about the
picture comes through a harness: a way to put the world in an exact state, draw it, and
get back numbers and frames. Fernweh's first commit already had the harness. This note is
how it works and how to use it, and it applies to any renderer.

Code marked **Verbatim** is copied unchanged from Fernweh at commit `8cf5ad2`. Code marked
**Sketch** was written for this note and has not been compiled.

## Contents

1. A loop that can be stepped
2. A handle on the page
3. A real GPU without a window
4. Fixed shots
5. Claims with controls
6. Targets before results
7. Judging pictures
8. Where the time goes
9. Traps

## 1. A loop that can be stepped

Simulation runs in fixed steps; drawing interpolates. `step(n)` pauses the clock, runs
exactly `n` ticks and draws once. With one seeded random source and no reads of the wall
clock in the simulation, the same seed and the same inputs give the same world.

**Verbatim.** The whole loop.

```js
@@ src/core/loop.js 1-46
```

## 2. A handle on the page

One global object lets a script drive the page: report state, step, draw, capture, set
the hour, move the camera, hold an input. Tests and capture tools use nothing else.

**Verbatim.** Part of it. `update` and `draw` are the game's own tick and frame.

```js
@@ src/main.js 1322-1341
```

- `capture(settle)` draws the same instant several times before reading the canvas.
  That is what lets the temporal filter, the cloud history and the planting catch up, so
  a capture shows what a player would see after standing still for a moment.
- Anything that streams in over frames (terrain levels, planting, shadow bakes) needs an
  **immediate** mode that finishes the work in one call. Captures and tests use it; live
  play does not. Without it, a capture taken straight after a teleport shows a world
  half arrived.
- A teleport or a change of hour must reset the temporal history, or the next frames
  blend the old view into the new one.
- `info()` returns plain numbers: position, hour, patches drawn, trees and grass drawn,
  resolution scale. Print it beside every capture. A picture with no numbers cannot be
  reproduced.

## 3. A real GPU without a window

The tools start a headless browser, speak the DevTools protocol to it over a socket and
evaluate expressions against the handle. No test framework is involved. The whole driver
is under a hundred lines and needs only Node's built-in `fetch` and `WebSocket`.

**Verbatim.** Finding a browser build made for automation. It imports `spawn` from
`node:child_process`, file helpers from `node:fs`, `tmpdir` and `homedir` from `node:os`
and `join` from `node:path`; `sleep` is a promise around `setTimeout`.

```js
@@ tools/browser.mjs 7-19
```

**Verbatim.** Launching it with the real GPU, finding its debugging port from the file it
writes into its profile directory, opening the page's socket, and handing the caller
`send`, `evaluate` and `waitFor`. A software rasteriser would also run the shaders, but
slowly and with different precision, so the flags insist on the GPU.

```js
@@ tools/browser.mjs 24-97
```

Every tool is then a call to `withPage` that navigates to the page with `?paused=1`,
waits for the handle to report ready, and evaluates expressions against it.

Give each run its own profile directory and shut the browser down when the run ends,
even on failure. A headless browser left running holds the GPU and skews every later
timing.

## 4. Fixed shots

**Verbatim.** The capture tool's interface and its loop over shots.

```js
@@ tools/capture.mjs 1-3
```

```js
@@ tools/capture.mjs 26-36
```

A shot is a name, an hour, a camera pose and optionally some ticks of held input. Keep a
list of around a dozen that between them cover the world's hard cases, commit it beside
the tool, and never change it while judging a change:

- sea level looking along the shore; high altitude looking at the horizon;
- inside the forest; the forest edge from 100 m up; the far canopy;
- under cloud, inside cloud, above cloud;
- toward the sun and away from it;
- each at noon, at a low sun, and at night.

Most lighting bugs show at only one hour. Most level-of-detail bugs show at only one
height.

## 5. Claims with controls

A check that cannot fail proves nothing, and a check written by the same agent that
wrote the code is often one that cannot fail. So every claim is paired with a **control**:
the same measurement taken where the claim must be false. The claim holds only if the
measurement passes and the control does not.

**Verbatim.**

```js
@@ tools/check.mjs 11-15
```

**Verbatim.** Determinism. Two sessions with one seed must match in state and in the hash
of the frame; a third session with another seed is the control and must differ.

```js
@@ tools/check.mjs 30-38
```

Other pairs from the same file and its neighbours:

| Claim | Control |
|---|---|
| terrain streamed in while moving equals terrain baked in one go, texel for texel | the area compared must not be uniform, since flat ground would match trivially |
| rough flying under random inputs never goes below the ground or the sea | a bird placed 40 m underground must be caught by the same measure |
| the gust in script equals the gust in the shader | a clock shifted by 0.8 s must disagree |

When a control passes, the check is broken. Fix the check before believing anything else
it says.

## 6. Targets before results

Before starting a piece of work, write down what will count as success, who or what will
judge it, and the control. Do not change the table afterwards. If the work shows a bar
was wrong, add a row and say why; leave the old one.

**Verbatim.** The first rows of one such table from Fernweh's notes.

```text
@@ docs/overhaul.md 10-16
```

The same file later records, against each row, what was measured and whether its control
failed as it should. Two of its rows were added after a control showed the original bar
could not fail.

## 7. Judging pictures

"Looks better" is a claim like any other and gets the same treatment.

1. Capture the fixed shots before and after, at the same seed, hour and pose.
2. Strip the labels and shuffle the order within each pair.
3. Slip in two or more pairs where both pictures are **the same build**.
4. Give the pairs to a judge that has seen none of the work: a fresh model context or a
   person. Ask which it prefers and why, or whether they are the same.
5. Throw the session away if the judge prefers one side of an identical pair. It is
   guessing or flattering.

For motion, do the same with short matched clips and ask a question about wanting, such
as "which makes you want to keep going?"

The judge must not be the context that did the work, and must not be told which is new.
A judge from another model family is stronger than one from the same family; say which
it was when reporting.

Some questions no script or model answers: whether the place makes a person want to
explore it. Fernweh keeps a written protocol for sitting someone down with it and noting
where they turn, where they stop, and what they remember. Keep such a question open in
the notes until people have answered it.

## 8. Where the time goes

- **Name every pass.** The renderer calls a probe at the start of each pass. Awake, the
  probe wraps the pass in a GPU timer query where the browser offers one, times the
  script that submits it, and counts draw calls and triangles. Asleep, it costs one test
  per pass.
- **Leave things out.** A table of skip flags lets a run omit one pass or one kind of
  solid. Frame time with it, minus frame time without, is its cost in context. This
  works where timer queries do not, and it includes knock-on costs the query misses.
- **Wait for the GPU.** Drawing calls return before the work is done. A timing loop has
  to force completion each frame (Fernweh reads one pixel back) or it measures only
  submission. Discard the first frames, then report the median and the 95th percentile.
- **Time in fixed scenes**, the heavy ones: low over grass, forest from above, inside
  cloud, high above everything.
- **On a machine that is doing other work**, absolute times are worthless. Alternate the
  two builds or settings in one page, several rounds, and report the difference as a
  share. Check first whether other headless browsers are running.

## 9. Traps

- **A capture that is all black** usually means the page was never drawn after pausing,
  or the canvas was read after the browser cleared it. Draw, then read, in the same task.
- **Hashes of frames differ between runs with one seed.** Something reads the wall clock,
  uses the unseeded random source, or depends on how many frames streaming took. Use the
  immediate mode and find the clock.
- **A check that waits on real time** (sleeping until something loads) is flaky on a busy
  machine. Wait on a condition of the handle.
- **Judging from one shot.** A change that fixes noon and breaks dusk looks like progress.
- **Reporting a pass.** Say what was run, on which seed, and what was not run. A reader
  cannot tell an unrun check from a passing one unless told.
