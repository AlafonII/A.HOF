/* npm run build: bundles src/ into two plain scripts, so index.html still opens
   by double click with no server. stage3d.js is only loaded when it is needed. */
import { build } from 'esbuild';
const o = { bundle: true, minify: true, format: 'iife', target: 'es2020', legalComments: 'none' };
await build({ ...o, entryPoints: ['src/main.js'], outfile: 'app.js' });
await build({ ...o, entryPoints: ['src/stage3d.js'], outfile: 'stage3d.js' });
