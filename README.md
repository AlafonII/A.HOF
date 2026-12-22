# a.hof

Pull a cord round some pegs. See it as a print, as real cord on wooden pegs, or as light.

![a.hof](changes/a.hof.webp)

Designed by **AXLN**. Open `index.html`: no server, no install.

- **draw** a cord round the pegs. It pulls tight on exactly the pegs you went round.
- **move** a cord onto another peg, push a peg, or double click to add or remove one.
- **pluck** the cords. Every one is a string, and its length is its note.
- **print, cord, light**: one drawing, three materials.
- **+ board** makes a copy. Change it, press play, and one becomes the other.
- **save** a picture, a vector, a gif, a video, a link, or a file to edit later.

Press `?` for the keys. Everything can also be drawn with the keyboard: arrows walk the pegs, enter picks one up.

## How it is made

| file | what it does |
|---|---|
| `src/band.js` | the taut band: which pegs, which side, how far round |
| `src/compose.js` | papers, inks, the weave, the drawings to start with |
| `src/print.js` | flat ink on canvas, with exact arcs |
| `src/stage3d.js` | the same bands as cord and as neon (three.js, loaded only when asked for) |
| `src/doc.js` | saving, links, SVG, morphs, files from the old version |
| `src/sound.js`, `src/export.js`, `src/main.js` | the strings, the saving, the interface |

```
npm install
npm run build   # writes app.js and stage3d.js
npm test        # 4,600 checks on the wrapping
npm run ship -- ../PORTFOLIO_ASCII/public/ahof   # puts it on the site
```

Add `?embed` to show only the drawing inside another page, `?plate=red` to open a given one, `?mat=light` to open in a given material.

The first version is kept in `classic/`. Files saved there open here.
