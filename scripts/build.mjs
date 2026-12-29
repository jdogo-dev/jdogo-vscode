// Bundles the extension (and, with --tests, the tests) with esbuild. vscode stays external.
import { build, context } from 'esbuild';
import { readdirSync } from 'node:fs';

const watch = process.argv.includes('--watch');
const tests = process.argv.includes('--tests');
const common = { bundle: true, platform: 'node', target: 'node20', format: 'cjs', sourcemap: true, external: ['vscode'], logLevel: 'warning', mainFields: ['module', 'main'] };
const builds = tests
  ? [
      ...readdirSync('test/unit').filter((f) => f.endsWith('.test.ts')).map((f) => ({ ...common, entryPoints: [`test/unit/${f}`], outfile: `out/test/unit/${f.replace(/\.ts$/, '.js')}` })),
      { ...common, entryPoints: ['test/run-vscode.ts'], outfile: 'out/test/run-vscode.js', external: ['vscode', '@vscode/test-electron'] },
      { ...common, entryPoints: ['test/suite/index.ts'], outfile: 'out/test/suite/index.js' },
    ]
  : [{ ...common, entryPoints: ['src/extension.ts'], outfile: 'dist/extension.js', minify: !watch }];
if (watch) for (const b of builds) await (await context(b)).watch();
else await Promise.all(builds.map((b) => build(b)));
