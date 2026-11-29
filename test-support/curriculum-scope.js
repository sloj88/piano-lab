import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveLesson } from './curriculum-fixture.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });

export async function readCatalogBaseline(ref) {
  const sha = git('rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`).trim();
  const changedFiles = [...new Set([
    ...git('diff', '--name-only', '-z', sha, '--').split('\0'),
    ...git('ls-files', '--others', '--exclude-standard', '-z').split('\0')
  ].filter(Boolean))];
  const directory = await mkdtemp(join(tmpdir(), 'piano-catalog-baseline-'));
  try {
    const paths = git('ls-tree', '-r', '--name-only', '-z', sha, 'js', 'package.json').split('\0').filter(Boolean);
    for (const path of paths) {
      const target = join(directory, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, git('show', `${sha}:${path}`));
    }
    const { sessionCatalog: catalog } = await import(pathToFileURL(join(directory, 'js/session-catalog.js')).href);
    return { sha, catalog, changedFiles };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export function assertStableCatalog(current, baseline) {
  baseline.forEach((published, index) => {
    assert.equal(current[index]?.id, published.id, `Published session ${published.id} moved or disappeared`);
    const oldSteps = published.steps.map(({ id }) => id);
    assert.deepEqual(current[index].steps.slice(0, oldSteps.length).map(({ id }) => id), oldSteps,
      `Published step IDs or order changed in Session ${published.id}`);
  });
}

export function selectLessons(catalog, { chapter, session, step, changed } = {}, baseline) {
  const prior = new Map((baseline?.catalog ?? []).map((item) => [item.id, item]));
  const sharedChanges = changed && baseline.changedFiles.some((file) =>
    /^(?:index\.html$|css\/|assets\/|js\/)/.test(file) &&
    !/^js\/(?:session-catalog|chapter-\d+-sessions)\.js$/.test(file));
  const changedLesson = (item) => sharedChanges || JSON.stringify(item) !== JSON.stringify(prior.get(item.id));
  if (session !== undefined) {
    const target = resolveLesson(catalog, session, step);
    return [{ session: target.session, indexes: step === undefined ? target.session.steps.map((_, index) => index) : [target.index] }];
  }
  const matches = catalog.filter((item) => (chapter === undefined || String(item.chapter).padStart(2, '0') === chapter) &&
    (!changed || changedLesson(item)));
  if (chapter !== undefined && !matches.length) throw new Error(`Unknown published chapter ${chapter}`);
  return matches.map((item) => ({ session: item, indexes: item.steps.map((_, index) => index) }));
}
