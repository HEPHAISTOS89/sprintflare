import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
import { chmodSync, existsSync, lstatSync, openSync, closeSync, statSync, realpathSync } from 'node:fs';
import { assert, hash, now, privateDir } from './safety.mjs';

// One identity per directory. A random binding detects an accidentally
// replaced workspace; it is neither a password nor an access control token.
export function openStore(
  directory = process.env.SPRINTFLARE_HOME || resolve('.sprintflare'),
  { readOnly = false, expectedWorkspace } = {}
) {
  const path = resolve(directory),
    existing = readOnly || expectedWorkspace !== undefined;
  if (existing)
    assert(existsSync(path) && lstatSync(path).isDirectory(), 'Select an existing private workspace.');
  const home = existing ? realpathSync(path) : privateDir(path);
  assert(
    process.platform === 'win32' || (statSync(home).mode & 0o077) === 0,
    'Choose a private workspace (directory mode 0700).'
  );
  const file = join(home, 'campaign.sqlite');
  if (!existsSync(file)) {
    assert(!existing, 'Select an existing private workspace.');
    try {
      closeSync(openSync(file, 'wx', 0o600));
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
  const info = lstatSync(file);
  assert(info.isFile() && !info.isSymbolicLink() && info.nlink === 1, 'Unsafe database path.');
  if (process.platform !== 'win32') {
    if (existing) assert((info.mode & 0o077) === 0, 'Choose a private database (file mode 0600).');
    else if ((info.mode & 0o777) !== 0o600) chmodSync(file, 0o600);
  }
  const identity = () => {
    const folder = lstatSync(home, { bigint: true }),
      entry = lstatSync(file, { bigint: true });
    return folder.isDirectory() &&
      entry.isFile() &&
      entry.nlink === 1n &&
      (process.platform === 'win32' || ((folder.mode | entry.mode) & 0o077n) === 0n)
      ? [folder.dev, folder.ino, folder.birthtimeNs, entry.dev, entry.ino, entry.birthtimeNs].join(':')
      : null;
  };
  const initial = identity();
  assert(initial, 'Check the original private storage.');
  // Long-lived clients can survive a removable volume disappearing. Never
  // adopt a replacement or initialize a new DB on a stale handle.
  let invalid = false;
  function checkStorage() {
    if (!invalid) {
      try {
        invalid = identity() !== initial;
      } catch {
        invalid = true;
      }
    }
    assert(
      !invalid,
      'Workspace storage is offline, changed or no longer private. Check the original volume and restart the connection.'
    );
  }
  const db = new DatabaseSync(file, {
    allowExtension: false,
    enableDoubleQuotedStringLiterals: false,
    timeout: 5000,
    readOnly,
  });
  let workspaceId;
  try {
    checkStorage();
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA temp_store=MEMORY;');
    if (readOnly) db.exec('PRAGMA query_only=ON;');
    else db.exec('PRAGMA secure_delete=ON; PRAGMA synchronous=FULL;');
    const v = db.prepare('PRAGMA user_version').get().user_version;
    assert(v <= 1, 'This workspace was created by a newer version.');
    if (!v) {
      assert(!existing, 'Initialize a workspace before binding a host.');
      db.exec(
        'BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS records(collection TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(collection,key));' +
          'CREATE TABLE IF NOT EXISTS journal(sequence INTEGER PRIMARY KEY, at TEXT NOT NULL, action TEXT NOT NULL, count INTEGER NOT NULL, previous TEXT NOT NULL, digest TEXT NOT NULL); PRAGMA user_version=1;COMMIT;'
      );
    }
    const binding = db.prepare("SELECT value FROM records WHERE collection='binding' AND key='main'");
    if (!existing && !binding.get())
      db.prepare("INSERT OR IGNORE INTO records(collection,key,value) VALUES('binding','main',?)").run(
        JSON.stringify(randomBytes(16).toString('hex'))
      );
    const raw = binding.get();
    assert(raw, 'Open this legacy workspace once with the local CLI before binding a host.');
    workspaceId = JSON.parse(raw.value);
    assert(
      typeof workspaceId === 'string' && /^[a-f0-9]{32}$/.test(workspaceId),
      'Invalid workspace binding.'
    );
    assert(
      expectedWorkspace === undefined || workspaceId === expectedWorkspace,
      'Workspace binding mismatch. Check the selected private directory.'
    );
  } catch (e) {
    db.close();
    throw e;
  }
  return connection(db, home, readOnly, workspaceId, checkStorage);
}

function connection(db, home, readOnly, workspaceId, checkStorage) {
  const query = db.prepare('SELECT value FROM records WHERE collection=? AND key=?');
  const all = db.prepare('SELECT key,value FROM records WHERE collection=? ORDER BY rowid');
  const mostRecent = db.prepare('SELECT value FROM records WHERE collection=? ORDER BY rowid DESC LIMIT ?');
  const put = db.prepare(
    'INSERT INTO records(collection,key,value) VALUES (?,?,?) ON CONFLICT(collection,key) DO UPDATE SET value=excluded.value WHERE records.value != excluded.value'
  );
  const del = db.prepare('DELETE FROM records WHERE collection=? AND key=?');
  const flush = db.prepare('DELETE FROM records WHERE collection=?');
  const head = db.prepare('SELECT sequence,digest FROM journal ORDER BY sequence DESC LIMIT 1');
  // A different packet or a worker heartbeat cannot invalidate a render.
  // New kinds of edits are inputs unless explicitly proven to be output-only.
  const inputs = db.prepare(
    "SELECT sequence FROM journal WHERE action NOT IN ('draft.claim','draft.stop','draft.retry','packet.prepare','chrome.queue','chrome.route','chrome.cancel','chrome.claim','chrome.finish','proposal.receive','proposal.reject') ORDER BY sequence DESC LIMIT 1"
  );
  const append = db.prepare('INSERT INTO journal(at,action,count,previous,digest) VALUES (?,?,?,?,?)');
  let writing = false,
    changed = 0;
  let reading = false;
  const ready = () => {
    if (!writing && !reading) checkStorage();
  };
  function entries(bucket) {
    ready();
    return all.all(bucket).map((r) => [r.key, JSON.parse(r.value)]);
  }
  function record(stmt, ...params) {
    assert(writing, 'Write requires a transaction.');
    changed += Number(stmt.run(...params).changes);
  }
  return {
    home,
    readOnly,
    workspaceId,
    inputRevision() {
      ready();
      return inputs.get()?.sequence || 0;
    },
    get: (collection, key = 'main') => {
      ready();
      const item = query.get(collection, key);
      return item ? JSON.parse(item.value) : undefined;
    },
    values: (bucket) => entries(bucket).map(([, v]) => v),
    recent(bucket, limit) {
      ready();
      assert(Number.isSafeInteger(limit) && limit >= 1 && limit <= 20, 'Choose 1 to 20 recent entries.');
      return mostRecent.all(bucket, limit).map((row) => JSON.parse(row.value));
    },
    map: (bucket) => Object.fromEntries(entries(bucket)),
    set: (collection, key, value) => record(put, collection, key, JSON.stringify(value)),
    remove: (collection, key) => record(del, collection, key),
    clear: (collection) => record(flush, collection),
    revision() {
      ready();
      return head.get()?.sequence || 0;
    },
    read(fn) {
      if (writing || reading) return fn();
      checkStorage();
      db.exec('BEGIN');
      reading = true;
      try {
        const result = fn();
        assert(!result?.then, 'Only synchronous transactions are supported.');
        checkStorage();
        db.exec('COMMIT');
        return result;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      } finally {
        reading = false;
      }
    },
    write(action, fn, revision = null) {
      assert(!readOnly, 'Workspace opened read-only.');
      checkStorage();
      assert(!reading && !writing && /^[a-z][a-z.-]{0,60}$/.test(action), 'Invalid workspace operation.');
      db.exec('BEGIN IMMEDIATE');
      writing = true;
      changed = 0;
      try {
        const prior = head.get();
        assert(
          revision === null || revision === (prior?.sequence || 0),
          'Workspace changed; refresh before applying this edit.'
        );
        const result = fn();
        assert(!result?.then, 'Only synchronous transactions are supported.');
        if (changed) {
          const at = now(),
            previous = prior?.digest || 'root',
            digest = hash([at, action, changed, previous]);
          append.run(at, action, changed, previous, digest);
        }
        checkStorage();
        db.exec('COMMIT');
        return result;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      } finally {
        writing = false;
      }
    },
    journal() {
      ready();
      const events = db.prepare('SELECT * FROM journal ORDER BY sequence').all();
      let previous = 'root';
      for (const e of events) {
        assert(
          e.previous === previous && e.digest === hash([e.at, e.action, e.count, e.previous]),
          'Broken local event chain.'
        );
        previous = e.digest;
      }
      return {
        events: events.map(({ sequence, at, action, count }) => ({ sequence, at, action, count })),
        verified: true,
      };
    },
    close() {
      db.close();
    },
  };
}
