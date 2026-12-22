import { realpathSync, lstatSync } from 'node:fs';
import { join, basename } from 'node:path';
import { assert, guardText, hash, within } from '../common/safety.mjs';
import { identifier } from './schema.mjs';
import { discoverRoots, validateRoot } from './projects.mjs';

export function accessSettings(db) {
  const grants = db
    .values('grants')
    .map(({ id, excluded, denied }) => ({ id, exclusions: excluded.length, revoked: denied.length }));
  return {
    mode: db.get('access')?.mode || 'discovery',
    grants,
    registered: db.values('roots').length,
    automatic:
      'Continuous refresh runs on authorized local commands only. No watcher, background service or shell startup.',
  };
}
export function setAccess(db, mode) {
  assert(['strict', 'discovery', 'continuous'].includes(mode), 'Choose strict, discovery or continuous.');
  return db.write('access.configure', () => {
    db.set('access', 'main', { mode });
    // Do not keep silently using snapshots after the candidate narrows access.
    if (mode === 'strict') {
      for (const [id, project] of Object.entries(db.map('projects')))
        db.set('projects', id, { ...project, unavailable: true });
    }
    return accessSettings(db);
  });
}
export function grantFolder(db, id, path, excluded = []) {
  assert(identifier.safeParse(id).success, 'Choose a grant ID.');
  assert(accessSettings(db).mode !== 'strict', 'Strict mode accepts explicit documents only.');
  assert(!db.get('demo'), 'Use a separate private workspace for project grants.');
  assert(
    Array.isArray(excluded) &&
      excluded.length <= 500 &&
      excluded.every(
        (n) =>
          typeof n === 'string' &&
          n.length > 0 &&
          n.length <= 180 &&
          !/[\\/\u0000-\u001f]/.test(n) &&
          !guardText(n).length
      ),
    'Supply exact child names for exclusions.'
  );
  const root = validateRoot(path);
  assert(
    !within(root, db.home) && !within(db.home, root),
    'Keep the workspace and granted folder separate.'
  );
  assert(
    discoverRoots(root, { excluded }).length <= 25,
    'Use a smaller parent or exclude projects. A grant can cover at most 25 repositories.'
  );
  return db.write('access.grant', () => {
    const active = db.values('grants');
    assert(
      !db.get('grants', id) && active.length < 5,
      'Use a new grant ID; revoke an old grant before replacing it.'
    );
    assert(
      active.every((g) => !within(root, g.root) && !within(g.root, root)),
      'Granted folders must not overlap.'
    );
    const stat = lstatSync(root, { bigint: true });
    db.set('grants', id, { id, root, identity: stat.dev + ':' + stat.ino, excluded, denied: [] });
    return { id };
  });
}
export function revokeFolder(db, id) {
  return db.write('access.revoke', () => {
    assert(db.get('grants', id), 'Unknown folder grant.');
    const removed = [];
    for (const [pid, settings] of Object.entries(db.map('roots')))
      if (settings.grant === id) {
        db.remove('roots', pid);
        db.remove('projects', pid);
        removed.push(pid);
        for (const m of db.values('metrics')) if (m.project === pid) db.remove('metrics', m.id);
      }
    db.remove('grants', id);
    return { id, removed };
  });
}
export function forgetProject(db, id) {
  const settings = db.get('roots', id);
  for (const grant of db.values('grants')) {
    if (settings?.root && within(grant.root, settings.root)) {
      grant.denied.push(hash(basename(settings.root)));
      db.set('grants', grant.id, grant);
    }
  }
  db.remove('roots', id);
}
// Directory paths are never returned to the host. A removed folder, a changed
// volume or a symlink must not extend an earlier grant to an unrelated tree.
export function syncGrants(db) {
  const warnings = [];
  for (const grant of db.values('grants')) {
    const prior = db.map('roots');
    const names = [];
    let available = true;
    try {
      const stat = lstatSync(grant.root, { bigint: true });
      assert(
        stat.isDirectory() &&
          realpathSync(grant.root) === grant.root &&
          stat.dev + ':' + stat.ino === grant.identity,
        'Changed parent.'
      );
      names.push(
        ...discoverRoots(grant.root, { excluded: grant.excluded }).filter(
          (n) => !grant.denied.includes(hash(n))
        )
      );
      assert(names.length <= 25, 'Too many projects.');
    } catch {
      available = false;
      warnings.push({
        grant: grant.id,
        available: false,
        reason: 'Review the parent identity, permissions and 25-project limit.',
      });
    }
    db.write('access.discover', () => {
      if (!db.get('grants', grant.id) || accessSettings(db).mode === 'strict') return;
      for (const [id, v] of Object.entries(prior))
        if (v.grant === grant.id) {
          const paused = !available || !names.includes(basename(v.root));
          if (!!v.paused !== paused) db.set('roots', id, { ...v, paused });
        }
      if (!available) return;
      for (const child of names) {
        const root = join(grant.root, child);
        if (Object.values(prior).some((r) => r.root === root)) continue;
        const id = 'project-' + hash([grant.id, child]).slice(0, 16);
        if (db.get('roots', id) || db.get('projects', id)?.remote) continue;
        db.set('roots', id, { root, grant: grant.id });
      }
    });
  }
  return warnings;
}
