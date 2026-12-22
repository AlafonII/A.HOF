/* Puts the chosen posters in src/chosen.js as text: node scripts/chosen.mjs */
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
const out = new URL('../src/chosen.js', import.meta.url), all = JSON.parse(readFileSync(new URL('posters.json', import.meta.url)));
if (!existsSync(out)) writeFileSync(out, 'export const READY = {}, READY_SIZED = [];\n');
const { ORDER, PICKED, lot } = await import('../src/poster.js'), { encode } = await import('../src/doc.js');
const sized = PICKED.map((L, k) => L.map((n) => encode(lot(k, n))));
const text = `/* made by scripts/chosen.mjs from scripts/posters.json */\nexport const READY = {\n${[...ORDER].sort((a, b) => a - b).map((n) => `  ${n}: '${all[n]}',`).join('\n')}\n};\nexport const READY_SIZED = [\n${sized.map((L) => '  [' + L.map((c) => `'${c}'`).join(', ') + '],').join('\n')}\n];\n`;
writeFileSync(out, text); console.log(ORDER.length + ' posters, ' + text.length + ' characters');
