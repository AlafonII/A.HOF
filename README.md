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
- **Wrap‑aware drawing** — Every shape is an elastic band around the pegs. If a loop you
  draw doesn't wrap **at least one peg**, it's discarded instead of collapsing into a
  meaningless wiggle.
- **Grow a shape onto new pegs** — Grab the **edge** of a shape and drag it across another
  peg; the band drapes over and wraps the new peg.
- **Easy negatives** — Turn on **draw negative (cut‑out)** and simply draw the region you
  want to subtract — it's created as a hole straight away. (You can still toggle any
  existing shape with **negative (n)**.)
- **Per‑shape colour** — Give every shape its own colour; it's blended through the morph.
- **Boost / push out** — Wrapped a peg the wrong way? Select the shape and *boost* it.
- **Shift** — Nudge a selected shape around with the arrow keys.
- **Export the animation** — Save the loop as a **video** (`.webm`) or an animated **GIF**.
- **Resizable grid, undo / redo, SVG export, wireframe/fill rendering.**

---

## Quick start

1. Open `index.html` in a browser. No build step or server required.
2. **Draw** a shape: in *drawing mode*, click‑drag a loop of rope around some pegs.
3. **Colour / edit it**: click the shape to select it, then pick a colour, hit
   **negative (n)** to subtract it, or **boost (b)** to push it off a peg.
4. **Add a board**: click **+ board**, then draw the next shape.
5. **Animate**: press **▶ play** (or the **spacebar**) to morph through every board.
6. **Export**: click **export video** or **export gif** to save the loop.

---

## Controls

### Sidebar

| Section       | What it does                                                          |
| ------------- | -------------------------------------------------------------------- |
| **Boards**    | Add, duplicate or remove boards; click a number to jump to a board.  |
| **Animation** | Play/stop, set morph time, toggle looping, export video/gif.         |
| **Shape**     | Set colour, draw negatives, make a shape negative, or boost it.      |
| **Grid & Style** | Tension, rows, columns and line width.                            |
| **Actions**   | Undo, redo, download SVG, clear shapes, reset grid.                  |

### Keyboard

| Key            | Action                                          |
| -------------- | ----------------------------------------------- |
| `space`        | Play / stop the animation                       |
| `e`            | Switch between **draw** and **pole‑adjust** mode |
| `n`            | Toggle the selected shape as a **negative**     |
| `b`            | **Boost** the selected shape outward            |
| arrow keys     | **Shift** the selected shape                    |
| `[` / `]`      | Previous / next board                           |
| `w`            | Toggle wireframe / fill rendering               |
| `o`            | Export the current board as SVG                 |
| `z` / `y`      | Undo / redo                                     |

#### Pole‑adjust mode (press `e`)

| Action               | How                                  |
| -------------------- | ------------------------------------ |
| Select pole          | Click (Shift‑click for multiple)     |
| Move poles           | Drag selected poles                  |
| Resize poles         | Scroll wheel over a selection        |
| Create pole          | Ctrl‑click                           |
| Toggle pole on/off   | `d`                                  |
| Delete poles         | `Delete` / `Backspace`               |
| Snap to grid         | `s`                                  |
| Select all           | `a`                                  |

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
- `utility.js` — math, geometry, colour and morph helpers
- `classes.js` — `SpringJoint`, `Rope` (shapes) and `Pole` (pegs)
- `main.js` — frames, animation engine, export, interaction and state

Just open `index.html` to run it.
