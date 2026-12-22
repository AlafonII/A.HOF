/* Works out the chosen posters once and keeps them as text: node scripts/chosen.mjs */
import { writeFileSync, existsSync } from 'node:fs';
const out = new URL('../src/chosen.js', import.meta.url);
if (!existsSync(out)) writeFileSync(out, 'export const READY = [], READY_SIZED = [];\n');
const { CHOSEN, PICKED, poster, lot } = await import('../src/poster.js'), { encode } = await import('../src/doc.js');
const codes = CHOSEN.map(([layout, seed, sheet, size]) => encode(poster({ layout, seed, sheet, size })));
const sized = PICKED.map((L, k) => L.map((n) => encode(lot(k, n))));
writeFileSync(out, `/* made by scripts/chosen.mjs from CHOSEN in poster.js */\nexport const READY = [\n${codes.map((c) => `  '${c}',`).join('\n')}\n];\nexport const READY_SIZED = [\n${sized.map((L) => '  [' + L.map((c) => `'${c}'`).join(', ') + '],').join('\n')}\n];\n`);
console.log(codes.length + ' posters, ' + codes.join('').length + ' characters');
