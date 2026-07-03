# A.HOF

**A.HOF** is a small browser tool for making **frame‑by‑frame shape animations** in the
spirit of Swiss graphic design. You draw shapes by wrapping "rope" around a grid of
pegs, lay out a sequence of boards, and A.HOF morphs one board into the next —
enlarging, shrinking and re‑wrapping each shape to fit the one that follows.

Designed by **AXLN**.

---

## What you can do

- **Frame‑by‑frame animation** — Create as many **boards** as you like. Draw one shape
  (or several) per board, then press play and A.HOF morphs board 1 → board 2 → board 3 …
  Shapes are matched to their true counterparts between boards (by position and kind), so
  a shape that doesn't change **stays perfectly still**, while shapes that move, grow or
  re‑wrap genuinely animate instead of fading a new circle in and out.
- **Wrap‑aware drawing** — Every shape is an elastic band around the pegs: it visibly
  tightens onto exactly the pegs you drew around — straight runs between pegs, smooth
  wraps on them — then settles perfectly still. If a loop you draw doesn't wrap
  **at least one peg**, it's discarded instead of collapsing into a meaningless wiggle.
- **Grow a shape onto new pegs** — Grab the **edge** of a shape and drag it across another
  peg; the band drapes over and wraps the new peg.
- **Easy negatives** — Turn on **draw negative (cut‑out)** and simply draw the region you
  want to subtract — it's created as a hole straight away. (You can still toggle any
  existing shape with **negative (n)**.)
- **Per‑shape colour** — Give every shape its own colour; it's blended through the morph.
- **Tightness** — Slide from a taut wrap hugging the pegs to a loose line floating off them.
- **Random generator** — Stack layers of dense, interwoven strands with one click.
- **Export the animation** — Save the loop as a **video** (`.webm`) or an animated **GIF**.
- **Resizable grid, undo / redo, SVG export, wireframe/fill rendering.**

---

## Quick start

1. Open `index.html` in a browser. No build step or server required.
2. **Draw** a shape: in *drawing mode*, click‑drag a loop of rope around some pegs.
3. **Colour / edit it**: click the shape to select it, then pick a colour or hit
   **negative (n)** to subtract it.
4. **Add a board**: click **+ board**, then draw the next shape.
5. **Animate**: press **▶ play** (or the **spacebar**) to morph through every board.
6. **Export**: click **export video** or **export gif** to save the loop.

---

## Controls

### Sidebar

| Section       | What it does                                                          |
| ------------- | -------------------------------------------------------------------- |
| **Ink**       | Colour / opacity for the selection (or for new lines), negatives.    |
| **String**    | Tightness (taut ↔ loose) and line width; striped-line option.        |
| **Pegboard**  | Rows, columns, spacing, circle size; fill or clear the peg grid.     |
| **Random**    | Density / interweave / complexity / coverage strand generator.       |
| **Layers**    | Reorder (drag), lock, hide, rename, recolour; per-layer blend mode.  |
| **More**      | Depth grid, reference image, animation boards, save/open project.    |

### Keyboard

| Key            | Action                                          |
| -------------- | ----------------------------------------------- |
| `space`        | Play / stop the animation                       |
| `v` / `c` / `p`| Select · Circle · Trace tools                   |
| `n`            | Toggle the selected shape as a **negative**     |
| `g`            | Toggle the snap grid                            |
| `[` / `]`      | Previous / next board                           |
| `w`            | Toggle wireframe / fill rendering               |
| `o`            | Export the current board as SVG                 |
| `z` / `y`      | Undo / redo                                     |

#### Select tool (press `v`)

| Action               | How                                              |
| -------------------- | ------------------------------------------------ |
| Select circle        | Click (Shift‑click for multiple, drag a marquee) |
| Move circles         | Drag — smart guides snap to other pegs, the page centre and edges (hold Ctrl to move freely) |
| Resize circles       | Scroll wheel over a selection                    |
| Duplicate circle     | Alt‑drag                                         |
| Toggle circle on/off | `d`                                              |
| Delete               | `Delete` / `Backspace`                           |
| Reshape a line       | Grab anywhere on it and pull — it stays taut around your cursor and catches on pegs you drape it over |

---

## How the wrapping works

Every line is a dense chain of points that behaves like an **elastic band**: each frame it
relaxes — segments contract under tension, free spans straighten toward the chord between
their peg contacts, and any point inside a peg is pushed back to its rim. The band visibly
tightens onto the pegs the drawn loop enclosed, dents and catches when a peg is pushed into
it, and releases when the peg leaves. The relaxation is purely positional (no velocities or
forces), so nothing can oscillate: once a band settles it is bit-for-bit still and skips all
further work until a peg, the tightness or a drag wakes it.

---

## How the morph works

Shapes are first **paired** between consecutive boards by centroid proximity and kind
(solid vs. negative), so each shape morphs into the right counterpart rather than whatever
shares its array index. Each pair's outline is resampled into evenly spaced points, wound
the same direction (so it can't turn inside‑out), and its start point is rotationally
aligned to keep matching features on the shortest path. Points are then eased from one
board to the next; a shape with no counterpart grows from / shrinks to its centroid.
Colours blend through the morph and negatives blend toward the background, so a shape can
dissolve into a hole.

---

## Development

Everything is vanilla HTML/CSS/JS plus [p5.js](https://p5js.org/):

- `index.html` — page layout and controls
- `styles.css` — interface styling
- `utility.js` — math, colour and morph helpers
- `classes.js` — `Rope` (the elastic wrap relaxation) and `Pole` (pegs)
- `main.js` — frames, animation engine, export, interaction and state
- `tests/wrap.test.js` — wrap behaviour unit tests (`node tests/wrap.test.js`)

Just open `index.html` to run it.
