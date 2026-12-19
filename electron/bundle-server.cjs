const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist-server');
const outFile = path.join(outDir, 'index.cjs');
const entryFile = path.join(rootDir, 'server.ts');

async function run() {
  let esbuild;
  try {
    esbuild = require(path.join(rootDir, 'node_modules', 'esbuild'));
  } catch {
    console.error('[ERROR] esbuild was not found in node_modules. Run npm install first.');
    process.exit(1);
  }

  fs.mkdirSync(outDir, { recursive: true });

  await esbuild.build({
    entryPoints: [entryFile],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: outFile,
    target: 'node20',
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
    external: ['vite'],
    logLevel: 'info',
  });

  if (!fs.existsSync(outFile)) {
    console.error('[ERROR] Bundled server file was not created:', outFile);
    process.exit(1);
  }

  console.log('[OK] Server bundle ready:', outFile);
}

run().catch((err) => {
  console.error('[ERROR] Server bundling failed:', err && err.message ? err.message : err);
  process.exit(1);
});
