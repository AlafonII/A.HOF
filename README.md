# a.hof

Pull a cord round some pegs and print it. Then see the same drawing as real cord on wooden pegs, or as light.

![a.hof](changes/a.hof.webp)

On a phone it opens **simple**: tap the dots and a logo grows, with size, colour, style, mirror, ideas and save under the thumb. *all tools* opens everything below. `?simple` opens it that way on a computer. The short film at the top is made by `scripts/film.cjs`.

Designed by **AXLN**. Open `index.html`: no server, no install.

- **shuffle** to the next poster. Every one is a few cords round a grid of pegs, and *how it's made* shows it being pulled and inked. `?p=79` is a link to one.
- **write** a name. It is woven letter by letter, and `?w=alex` is a link to it.
- **draw** a cord round the pegs: one line, three, five, filled in, cut out, or in rings. Change the size of the pegs and the whole poster changes. It pulls tight on exactly the pegs you went round. Or just tap pegs: the shape grows to each one, and a peg tapped again is let go.
- **move** a cord onto another peg, push a peg, or double click to add or remove one.
- **pluck** the cords. Every one is a string, and its length is its note. A finger on a phone gets a magnifier when the pegs are close.
- **print, cord, light**: one drawing, three materials. Two inks print over each other, except where they would turn to mud.
- **colour**: ten papers. Pick the ink that shows where one shape crosses another, and the ink an echo fades into.
- **board**: 3 by 3 pegs, 4 by 6, square, wide, tall, or 7 by 9. The paper follows.
- **print the pegs**: the construction stays in the print.
- **on a wall** (phones): the camera opens and the drawing hangs on the wall in front of you, as a poster, in cord or lit. Tap to place it, drag, pinch, twist, take the picture. Nothing leaves the phone.
- **+ copy** puts a second board beside it. Change it, press play, and one becomes the other.
- **save** a picture, a vector, a gif, a video, a link, or a file to edit later.

Press `?` for the keys. Everything can also be drawn with the keyboard: arrows walk the pegs, enter picks one up.

## How it is made

| file | what it does |
|---|---|
| `src/band.js` | the taut band: which pegs, which side, how far round |
| `src/compose.js` | papers, inks, the older drawings |
| `src/poster.js` | the posters: how a cord is chosen, and the ones picked by eye (`npm run chosen`) |
| `src/dots.js`, `src/easy.js` | the simple mode: a drawing kept as dots, and its fingers and buttons |
| `src/print.js` | flat ink on canvas, with exact arcs |
| `src/letters.js` | the alphabet: every letter is a set of pegs |
| `src/stage3d.js` | the same bands as cord and as neon (three.js, loaded only when asked for) |
| `src/glow.js` | what the tubes do to the board: coloured light, and the shadows of the pegs in it |
| `src/lens.js` | the camera: glow, film, and a picture that sharpens while nothing moves |
| `src/wall.js` | which way the phone looks, and where the drawing hangs |
| `src/doc.js` | saving, links, SVG, morphs, files from the old version |
| `src/sound.js`, `src/export.js`, `src/main.js` | the strings, the saving, the interface |

```
npm install
npm run build   # writes app.js and stage3d.js
npm test        # 10,000 checks on the wrapping and the dots
npm run ship -- ../PORTFOLIO_ASCII/public/ahof   # puts it on the site
```

Add `?embed` to show only the drawing inside another page, `?plate=red` to open a given one, `?mat=light` to open in a given material. The camera needs https, and a host that allows it (`Permissions-Policy: camera=(self)`).

The first version is kept in `classic/`. Files saved there open here.
