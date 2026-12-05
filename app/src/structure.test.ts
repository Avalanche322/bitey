/**
 * Folder rules of the app (docs/architecture.md, «Структура застосунку»):
 * - src/app has routes only: each re-exports a screen from its feature (or is a layout).
 * - src/shared knows nothing of features or routes.
 * - A feature uses only shared/ and the features before it in FEATURES, so there are no cycles.
 */
import fs from 'fs';
import path from 'path';

const SRC = __dirname;
const FEATURES = ['auth', 'sync', 'catalog', 'foods', 'chat', 'log', 'settings', 'home'];
const IMPORT = /\b(?:from|import|require\(|jest\.mock\()\s*['"](@\/[^'"]+|\.{1,2}\/[^'"]+)['"]/g;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(e.name) ? [full] : [];
  });
}

/** Imports of a file as paths inside src ("features/chat/use-chat"); assets etc. are skipped. */
function importsOf(file: string): string[] {
  const text = fs.readFileSync(file, 'utf8');
  return [...text.matchAll(IMPORT)]
    .map(([, spec]) => (spec.startsWith('@/') ? spec.slice(2) : path.relative(SRC, path.resolve(path.dirname(file), spec))))
    .filter((p) => !p.startsWith('..') && !p.startsWith('assets/'))
    .map((p) => p.split(path.sep).join('/'));
}

const files = sourceFiles(SRC).map((f) => ({ file: path.relative(SRC, f).split(path.sep).join('/'), imports: importsOf(f) }));
const top = (p: string) => p.split('/')[0];
const featureOf = (p: string) => (p.startsWith('features/') ? p.split('/')[1] : null);

describe('app structure', () => {
  it('has only app, features and shared at the top of src', () => {
    const tops = new Set(files.map((f) => top(f.file)).filter((t) => !/\.tsx?$/.test(t)));
    expect([...tops].sort()).toEqual(['app', 'features', 'shared']);
  });

  it('keeps routes thin: a route re-exports a screen of a feature', () => {
    const routes = files.filter((f) => f.file.startsWith('app/') && !/\/_layout\.tsx$/.test(f.file));
    const fat = routes.filter((r) => !/^export \{ default \} from '@\/features\/[a-z-]+\/[a-z-]+';\n$/.test(fs.readFileSync(path.join(SRC, r.file), 'utf8')));
    expect(fat.map((r) => r.file)).toEqual([]);
  });

  it('keeps shared/ free of features and routes', () => {
    const bad = files
      .filter((f) => f.file.startsWith('shared/'))
      .flatMap((f) => f.imports.filter((i) => top(i) !== 'shared').map((i) => `${f.file} → ${i}`));
    expect(bad).toEqual([]);
  });

  it('lets a feature use only the features before it', () => {
    const known = files.map((f) => featureOf(f.file)).filter((f): f is string => !!f);
    expect([...new Set(known)].filter((f) => !FEATURES.includes(f))).toEqual([]);

    const bad = files.flatMap((f) => {
      const mine = featureOf(f.file);
      if (!mine) return [];
      return f.imports
        .filter((i) => {
          if (top(i) === 'app') return true;
          const other = featureOf(i);
          return !!other && other !== mine && FEATURES.indexOf(other) > FEATURES.indexOf(mine);
        })
        .map((i) => `${f.file} → ${i}`);
    });
    expect(bad).toEqual([]);
  });
});
