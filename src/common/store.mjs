import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
import { chmodSync, existsSync, lstatSync, openSync, closeSync, statSync, realpathSync } from 'node:fs';
import { assert, hash, now, privateDir } from './safety.mjs';

// One identity per directory. A random binding detects an accidentally
// replaced workspace; it is neither a password nor an access control token.
export function openStore(
  directory = process.env.SPRINTFLARE_HOME || resolve('.sprintflare'),
  { readOnly = false, expectedWorkspace, releaseWhenIdle = false, waitForStorage = false } = {}
) {
  assert(!releaseWhenIdle || expectedWorkspace !== undefined, 'Only a bound host can reconnect.');
  if (waitForStorage) {
    assert(releaseWhenIdle && /^[a-f0-9]{32}$/.test(expectedWorkspace), 'Waiting requires a pinned workspace.');
    if (!existsSync(join(directory, 'campaign.sqlite'))) {
      // Only connection metadata exists until the first successful access.
      // Never create a file or adopt a different binding on a cold start.
      const path = resolve(directory);
      let store, closed = false;
      const pending = {
        readOnly, workspaceId: expectedWorkspace, waiting: true,
        close() { closed = true; store?.close(); },
      };
      return new Proxy(pending, {
        get(target, key) {
          if (Object.hasOwn(target, key)) return target[key];
          assert(!closed, 'Connection is closed.');
          store ??= openStore(path, { readOnly, expectedWorkspace, releaseWhenIdle });
          return store[key];
        },
      });
    }
  }
  const open = (pinned, verify) => openConnection(directory, readOnly, expectedWorkspace, pinned, verify);
  const initial = open(null, releaseWhenIdle);
  if (!releaseWhenIdle) return initial.store;
  let pin = initial.pin;
  return idleStore(initial.store, (verify) => {
    const reopened = open(pin, verify);
    pin = reopened.pin;
    return reopened.store;
  });
}

// Do not keep a removable volume open between tool calls or while waiting
// for a person. All store methods and transactions are synchronous. Share a
// connection for a synchronous burst, never replay a failed operation.
function idleStore(first, reopen) {
  let active = first, closed = false, check = false;
  function retire() {
    const old = active;
    active = null;
    if (old) {
      try { old.close(); } catch { check = true; }
    }
  }
  queueMicrotask(retire);
  const wrapped = {};
  for (const [name, value] of Object.entries(first)) {
    if (typeof value !== 'function') wrapped[name] = value;
    else if (name === 'close') wrapped.close = () => { closed = true; retire(); };
    else wrapped[name] = (...args) => {
      assert(!closed, 'Connection is closed.');
      try {
        if (!active) {
          active = reopen(check);
          check = false;
          queueMicrotask(retire);
        }
        return active[name](...args);
      } catch (err) {
        // Check the original file on the next request, never repair a
        // replacement or silently retry a write with an uncertain outcome.
        if (!active || err.code === 'ERR_SQLITE_ERROR' || /storage is offline/.test(err.message)) check = true;
        throw err;
      }
    };
  }
  return wrapped;
}

function openConnection(directory, readOnly, expectedWorkspace, pinned, verify) {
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
  // A volume can be assigned a new device number when reattached. Require
  // the same canonical directory, private files, inode and creation times
  // as well as the original workspace binding. Never open a different copy.
  const [device, folderId, created, fileDevice, fileId, born] = initial.split(':');
  const pin = { home, device, ids: [folderId, created, fileId, born].join(':') };
  if (pinned) {
    assert(device === fileDevice && pin.home === pinned.home && pin.ids === pinned.ids,
      'Workspace storage is offline, changed or no longer private.');
    verify ||= pinned.device !== device;
  }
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
    if (verify) {
      assert(db.prepare('PRAGMA quick_check(1)').get()?.quick_check === 'ok',
        'Database integrity check failed. Leave the original storage untouched.');
    }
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
  return { store: connection(db, home, readOnly, workspaceId, checkStorage), pin };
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
