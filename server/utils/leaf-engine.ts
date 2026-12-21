/**
 * The `interleaf` package, loaded once per process. It is Interleaf's own parser, formatter and
 * canon compiled to WASM, and everything that touches `.leaf` syntax goes through it.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadInterleaf, type InterleafEngine } from 'interleaf';

/**
 * Where the binary lives: beside `api.cjs` in the Fly image (`build:fly` copies it, the Dockerfile
 * ships it), or in node_modules in dev. The package finds its own copy through `import.meta.url`,
 * which esbuild leaves empty in a CommonJS bundle.
 */
const WASM_PATHS = ['interleaf_wasm.wasm', 'node_modules/interleaf/interleaf_wasm.wasm'];

let engine: Promise<InterleafEngine> | null = null;

export function getLeafEngine(): Promise<InterleafEngine> {
  engine ??= (async () => {
    const path = WASM_PATHS.map((candidate) => resolve(process.cwd(), candidate)).find(existsSync);
    if (!path) throw new Error('interleaf_wasm.wasm is missing from this build');
    return loadInterleaf(await readFile(path));
  })().catch((error) => {
    // Let the next request try again rather than caching the failure for the life of the process.
    engine = null;
    throw error;
  });
  return engine;
}
