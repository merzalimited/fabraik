// companion.mjs — the Queue companion's pairing store and its desk commands. Node built-ins only: the file is copied to the
// Herdr home, outside any repository. Linux only, because the private folder relies on Linux file modes.
//
//   node companion.mjs pair <name> [--home <dir>]      print a new pairing code, which replaces any earlier one; refused inside
//                                                      a job and where the output is not a terminal
//   node companion.mjs devices [--home <dir>]          print each paired device on one line, oldest first: id, name, channel,
//                                                      time paired and time last used, with a tab between fields
//   node companion.mjs revoke <id|all> [--home <dir>]  end one device's session, or every device's
//
// Without `--home`, the Herdr home is `HERDR_APP_HOME` or `~/.config/herdr-app`. Exit 0: done. 1: refused, with the cause. 2: any
// other argument shape, refused before any read or write.
//
// Everything it writes is in `<home>/fabraik-companion/`, outside the `fabraik-queue/` folder the panel watches. `companion.db`
// there holds only SHA-256 hashes of the pairing code and the session tokens, so a copy of it opens nothing.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, closeSync, constants, fchmodSync, lstatSync, mkdirSync, openSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';

const USAGE = 'usage: companion.mjs <pair <name> | devices | revoke <id|all>> [--home <dir>]\n'
  + '<name> is 1 to 40 letters, digits, spaces, dots, underscores or hyphens.';

// Every cause the companion gives is one of these. The text of an error from SQLite, the file system or a parser is never
// copied into one, because it can hold private records or a credential.
const CAUSES = {
  notLinux: 'The Queue companion runs on Linux only.',
  inJob: 'This cannot run inside a job or a Herdr terminal. Use a terminal outside Herdr.',
  notTerminal: 'The pairing code is shown only in a terminal, so that it cannot land in a log. Run this in one.',
  noHome: 'The Herdr home folder was not found. Check --home or HERDR_APP_HOME.',
  linked: 'The fabraik-companion folder or its companion.db is a link. Put the real one in its place.',
  wrongKind: 'The fabraik-companion folder is not a folder, or its companion.db is not a regular file.',
  notOwn: 'The fabraik-companion folder or its companion.db belongs to another account.',
  notPrivate: 'The fabraik-companion folder must have mode 0700 and its companion.db mode 0600.',
  damaged: 'The pairing store companion.db is damaged.',
  busy: 'The pairing store is busy. Try again.',
  failed: 'The pairing store could not be opened or changed.',
  noDevice: 'No paired device has that id.',
};

// Its message is always one of CAUSES.
class Refusal extends Error {}

const [SECOND, MINUTE, DAY] = [1000, 60_000, 86_400_000];
const CODE_MS = 5 * MINUTE;
const SESSION_MS = 30 * DAY;
const WRONG_TRIES = 5;
const TRIES_A_MINUTE = 10;
// 32 characters, so a random byte picks each equally often. I, O, 0 and 1 are left out because they are easily misread.
const CODE_CHARACTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 12;

// `code` holds at most one row. AUTOINCREMENT never reuses an id, so a revoked device's id cannot come to name another.
const SCHEMA = `
  CREATE TABLE code (hash BLOB NOT NULL CHECK (length(hash) = 32), name TEXT NOT NULL, made INTEGER NOT NULL, wrong INTEGER NOT NULL) STRICT;
  CREATE TABLE try (made INTEGER NOT NULL) STRICT;
  CREATE TABLE device (id INTEGER PRIMARY KEY AUTOINCREMENT, hash BLOB NOT NULL CHECK (length(hash) = 32), name TEXT NOT NULL,
    channel TEXT NOT NULL, paired INTEGER NOT NULL, used INTEGER NOT NULL) STRICT;
`;

const SQLITE_BUSY = 5;
// SQLITE_ERROR, which here means a table or column is missing, SQLITE_CORRUPT and SQLITE_NOTADB.
const SQLITE_DAMAGE = [1, 11, 26];

const hashOf = (text) => createHash('sha256').update(text).digest();

// Runs work on the store's files, giving any error but a refusal as its fixed cause.
function refusing(work) {
  try {
    return work();
  } catch (error) {
    if (error instanceof Refusal) throw error;
    const { errcode = 0 } = /** @type {{ errcode?: number }} */ (error);
    // The low byte is the primary code of an extended one.
    const code = errcode & 0xff;
    throw new Refusal(code === SQLITE_BUSY ? CAUSES.busy : SQLITE_DAMAGE.includes(code) ? CAUSES.damaged : CAUSES.failed);
  }
}

// Makes a folder or file through `make`, unless something already has its name.
function makeIfAbsent(make) {
  try {
    make();
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error;
  }
}

function checkPrivate(path, isKind, mode) {
  const facts = lstatSync(path);
  if (facts.isSymbolicLink()) throw new Refusal(CAUSES.linked);
  if (!isKind(facts)) throw new Refusal(CAUSES.wrongKind);
  if (facts.uid !== /** @type {() => number} */ (process.getuid)()) throw new Refusal(CAUSES.notOwn);
  if ((facts.mode & 0o7777) !== mode) throw new Refusal(CAUSES.notPrivate);
}

// The path of the store's file, made where absent and checked before SQLite, which follows a link and applies the umask, opens it.
function privateFile(home) {
  const folder = join(home, 'fabraik-companion');
  makeIfAbsent(() => {
    mkdirSync(folder);
    chmodSync(folder, 0o700);
  });
  checkPrivate(folder, (facts) => facts.isDirectory(), 0o700);
  const file = join(folder, 'companion.db');
  makeIfAbsent(() => {
    const handle = openSync(file, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
    try {
      fchmodSync(handle, 0o600);
    } finally {
      closeSync(handle);
    }
  });
  checkPrivate(file, (facts) => facts.isFile(), 0o600);
  return file;
}

// Runs work in one transaction that holds the store's only write from its start, so two connections never decide on the same rows.
function transact(database, work) {
  return refusing(() => {
    database.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      database.exec('COMMIT');
      return result;
    } catch (error) {
      if (database.isTransaction) database.exec('ROLLBACK');
      throw error;
    }
  });
}

// Opens the pairing store in `home`, making it where absent. `now()` gives milliseconds. This and every method throw an Error whose
// message is the fixed cause; a method that throws has changed nothing.
/** @param {string} home @param {() => number} now */
export function openStore(home, now) {
  const database = refusing(() => new DatabaseSync(privateFile(home), { timeout: SECOND }));
  try {
    transact(database, () => {
      if (database.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw new Refusal(CAUSES.damaged);
      if (database.prepare('SELECT count(*) AS count FROM sqlite_schema').get()?.count === 0) database.exec(SCHEMA);
    });
  } catch (error) {
    database.close();
    throw error;
  }
  // A device is live while its last accepted use is later than this.
  const liveSince = () => now() - SESSION_MS;

  return {
    // A new pairing code for a device called `name`, in place of any earlier code.
    pair(name) {
      const code = Array.from(randomBytes(CODE_LENGTH), (byte) => CODE_CHARACTERS[byte % CODE_CHARACTERS.length]).join('');
      transact(database, () => {
        database.exec('DELETE FROM code');
        database.prepare('INSERT INTO code (hash, name, made, wrong) VALUES (?, ?, ?, 0)').run(hashOf(code), name, now());
      });
      return code;
    },

    // The new session's token for the right code, or null for any refusal. A refusal returns rather than throws, so that its
    // counted try is committed. A try over the minute's limit is not compared, so it is not counted either.
    /** @param {string} code @param {'desk' | 'tailnet'} channel @returns {string | null} */
    exchange(code, channel) {
      return transact(database, () => {
        const time = now();
        database.prepare('DELETE FROM try WHERE made <= ?').run(time - MINUTE);
        if (Number(database.prepare('SELECT count(*) AS count FROM try').get()?.count) >= TRIES_A_MINUTE) return null;
        database.prepare('INSERT INTO try (made) VALUES (?)').run(time);
        const waiting = database.prepare('SELECT hash, name FROM code WHERE made > ? AND wrong < ?').get(time - CODE_MS, WRONG_TRIES);
        if (!waiting) return null;
        if (!timingSafeEqual(/** @type {Uint8Array} */ (waiting.hash), hashOf(code))) {
          database.exec('UPDATE code SET wrong = wrong + 1');
          return null;
        }
        database.exec('DELETE FROM code');
        const token = randomBytes(32).toString('hex');
        database.prepare('INSERT INTO device (hash, name, channel, paired, used) VALUES (?, ?, ?, ?, ?)')
          .run(hashOf(token), waiting.name, channel, time, time);
        return token;
      });
    },

    // Whether `token` is a live session of `channel`; an accepted use starts its 30 days again.
    /** @param {string} token @param {'desk' | 'tailnet'} channel */
    use(token, channel) {
      return transact(database, () => {
        const hash = hashOf(token);
        const device = database.prepare('SELECT id, hash FROM device WHERE channel = ? AND used > ?').all(channel, liveSince())
          .find((row) => timingSafeEqual(/** @type {Uint8Array} */ (row.hash), hash));
        if (!device) return false;
        database.prepare('UPDATE device SET used = ? WHERE id = ?').run(now(), device.id);
        return true;
      });
    },

    // The live devices, oldest first.
    devices() {
      return transact(database, () => database.prepare('SELECT id, name, channel, paired, used FROM device WHERE used > ? ORDER BY id')
        .all(liveSince()));
    },

    // Ends the session of the device `id`, or of every device for `all`.
    revoke(id) {
      transact(database, () => {
        if (id === 'all') database.exec('DELETE FROM device');
        else if (database.prepare('DELETE FROM device WHERE CAST(id AS TEXT) = ?').run(id).changes === 0) throw new Refusal(CAUSES.noDevice);
      });
    },

    close() {
      database.close();
    },
  };
}

// What a job's terminal sets, the owner's own Herdr terminals included. This catches an accident, not a program that clears its environment.
const JOB_VARIABLES = ['HC_SESSION', 'HC_TERMINAL_ID', 'HC_TERMINAL_SOCKET', 'HC_SCOPE', 'FABRAIK_COORDINATED_JOB',
  'FABRAIK_COORDINATED_COORDINATOR', 'FABRAIK_WORKFLOW_ROOT', 'CODEX_THREAD_ID'];
const isInJob = (env) => Object.keys(env).some((name) => JOB_VARIABLES.includes(name) || name.startsWith('PRE_APPROVED_RUN_'));

const DEVICE_NAME = /^[A-Za-z0-9 ._-]{1,40}$/;
const OPERANDS = {
  pair: ([name, ...extra]) => DEVICE_NAME.test(name ?? '') && extra.length === 0,
  devices: (operands) => operands.length === 0,
  revoke: ([id, ...extra]) => Boolean(id) && extra.length === 0,
};

// Each command's work on the open store, returning what it prints.
const COMMANDS = {
  pair: (store, name) => `Pairing code: ${store.pair(name)}\nIt works once, within 5 minutes.`,
  devices: (store) => store.devices().map(({ id, name, channel, paired, used }) =>
    [id, name, channel, new Date(paired).toISOString(), new Date(used).toISOString()].join('\t')).join('\n') || 'No device is paired.',
  revoke: (store, id) => {
    store.revoke(id);
    return id === 'all' ? 'No device is paired now.' : `Device ${id} is revoked.`;
  },
};

// The command, its operands and the home named in `args`, or undefined for wrong usage.
function readArguments(args, env) {
  let parsed;
  try {
    parsed = parseArgs({ args, allowPositionals: true, options: { home: { type: 'string' } } });
  } catch {
    return undefined;
  }
  const [command, ...operands] = parsed.positionals;
  const { home = env.HERDR_APP_HOME || join(homedir(), '.config', 'herdr-app') } = parsed.values;
  return Object.hasOwn(OPERANDS, command) && home !== '' && OPERANDS[command](operands) ? { command, operands, home } : undefined;
}

function realHome(home) {
  try {
    return realpathSync.native(home);
  } catch {
    throw new Refusal(CAUSES.noHome);
  }
}

// Resolves to the exit code. `output` takes all the command prints, causes included.
/** @param {string[]} [args] @param {{ env?: Record<string, string | undefined>, output?: (text: string) => void, isTerminal?: boolean, now?: () => number }} [seams] */
export async function main(args = process.argv.slice(2), seams = {}) {
  const { env = process.env, output = (text) => { process.stdout.write(text); }, isTerminal = process.stdout.isTTY === true, now = Date.now } = seams;
  const asked = readArguments(args, env);
  if (!asked) {
    output(`${USAGE}\n`);
    return 2;
  }
  const { command, operands: [operand], home } = asked;
  try {
    if (process.platform !== 'linux') throw new Refusal(CAUSES.notLinux);
    if (command === 'pair') {
      if (isInJob(env)) throw new Refusal(CAUSES.inJob);
      if (!isTerminal) throw new Refusal(CAUSES.notTerminal);
    }
    const store = openStore(realHome(home), now);
    try {
      output(`${COMMANDS[command](store, operand)}\n`);
    } finally {
      store.close();
    }
    return 0;
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    output(`companion: ${error.message}\n`);
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await main();
}
