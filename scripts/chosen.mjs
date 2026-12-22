/* Works out the chosen posters once and keeps them as text: node scripts/chosen.mjs */
import { writeFileSync, existsSync } from 'node:fs';
const out = new URL('../src/chosen.js', import.meta.url);
if (!existsSync(out)) writeFileSync(out, 'export const READY = [];\n');
const { CHOSEN, poster } = await import('../src/poster.js'), { encode } = await import('../src/doc.js');
const codes = CHOSEN.map(([layout, seed, sheet]) => encode(poster({ layout, seed, sheet })));
writeFileSync(out, `/* made by scripts/chosen.mjs from CHOSEN in poster.js */\nexport const READY = [\n${codes.map((c) => `  '${c}',`).join('\n')}\n];\n`);
console.log(codes.length + ' posters, ' + codes.join('').length + ' characters');
