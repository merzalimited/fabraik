// companion.mjs — the Queue companion: a read-only server of Herdr's Inbox to paired browsers, its pairing store, its desk
// commands and its checks of Tailscale. Node built-ins only: the file is copied to the Herdr home, outside any repository. Linux
// only, because the private folder relies on Linux file modes.
//
//   node companion.mjs serve [--home <dir>]            serve the waiting items and their screenshots on http://127.0.0.1:27641
//                                                      until SIGTERM or SIGINT, or until a check of Tailscale, made at the
//                                                      start and every 30 seconds, is unsafe; refused inside a job
//   node companion.mjs pair <name> [--home <dir>]      print a new pairing code, which replaces any earlier one; refused inside
//                                                      a job and where the output is not a terminal
//   node companion.mjs devices [--home <dir>]          print each paired device on one line, oldest first: id, name, channel,
//                                                      time paired and time last used, with a tab between fields
//   node companion.mjs revoke <id|all> [--home <dir>]  end one device's session, or every device's and any pairing code
//                                                      not used yet
//   node companion.mjs status [--home <dir>]           print what Tailscale exposes of this computer: `empty`, `the companion's
//                                                      mapping`, or `unsafe: <cause>` with exit 1; needs no running server
//
// Without `--home`, the Herdr home is `HERDR_APP_HOME` or `~/.config/herdr-app`. Exit 0: done. 1: refused, with the cause. 2: any
// other argument shape, refused before any read or write.
//
// Everything it writes is in `<home>/fabraik-companion/`, outside the `fabraik-queue/` folder the panel watches. `companion.db`
// there holds only SHA-256 hashes of the pairing code and the session tokens, so a copy of it opens nothing. For each web request
// the server asks the running panel through `request.json`, and the panel answers in `answer-<value>.json`,
// which for a long answer gives only the count of its pieces, `answer-<value>-<n>.json` from 1.

import { execFile } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, closeSync, constants, fchmodSync, lstatSync, mkdirSync, openSync, realpathSync } from 'node:fs';
import { open, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout } from 'node:timers/promises';
import { isDeepStrictEqual, parseArgs } from 'node:util';

const USAGE = 'usage: companion.mjs <serve | pair <name> | devices | revoke <id|all> | status> [--home <dir>]\n'
  + '<name> is 1 to 40 letters, digits, spaces, dots, underscores or hyphens.';

const PORT = 27641;

// Every cause the companion gives is one of these, and its name here is the reason code of a log line. The text of an error from
// SQLite, the file system, the panel, Tailscale or a parser is never copied into one, because it can hold private records or a
// credential.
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
  portUnavailable: `The companion could not listen on port ${PORT} of 127.0.0.1. Another program, or another companion, may hold it.`,
  forwarded: 'The companion answers a forwarded request only from its owner, over HTTPS through Tailscale Serve.',
  wrongHost: "This is not the companion's own address.",
  noRoute: 'The companion has no such page.',
  wrongMethod: 'The companion does not take that method here.',
  otherOrigin: "This request did not come from the companion's own page.",
  noSession: 'This browser is not paired, or its session has ended.',
  wrongCode: 'That pairing code was not accepted.',
  bodyTooLong: 'The pairing request is too long.',
  shotNotServed: 'No waiting question has that screenshot.',
  panelSilent: "Herdr's Inbox did not answer. Open Herdr and show the Inbox.",
  panelUnreadable: "Herdr's Inbox gave an answer that could not be read. Try again.",
  twoInboxes: 'Two Inboxes are open in Herdr. Close one.',
  exchangeFailed: "The files that carry the Inbox's answer could not be read or changed.",
  mayFunnel: 'Tailscale allows this computer to use Funnel. Remove the funnel permission for it in your Tailscale access rules, then start the companion again.',
  otherSetting: "Tailscale Serve or Funnel has a setting on this computer other than the companion's own. The companion cannot run beside it.",
  tailscaleSilent: 'Tailscale did not answer. Check that it is running on this computer.',
  tailscaleUnreadable: 'Tailscale gave an answer that could not be read.',
  noOwner: 'Tailscale gives no owner login or no name for this computer. A tagged computer cannot run the companion.',
  unexpected: 'The companion could not answer this request.',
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

    // Ends the session of the device `id`, or of every device for `all`, which also cancels a code not used yet.
    revoke(id) {
      transact(database, () => {
        if (id === 'all') database.exec('DELETE FROM device; DELETE FROM code');
        else if (database.prepare('DELETE FROM device WHERE CAST(id AS TEXT) = ?').run(id).changes === 0) throw new Refusal(CAUSES.noDevice);
      });
    },

    close() {
      database.close();
    },
  };
}

// A browser keeps a `__Host-` cookie only with `Secure`, which the plain HTTP of the desk cannot have.
const COOKIES = { desk: { name: 'fabraik-companion', secure: '' }, tailnet: { name: '__Host-fabraik-companion', secure: 'Secure; ' } };
const ROUTES = new Map([['/', 'links'], ['/pair', 'pair'], ['/api/inbox', 'inbox']]);
const SHOT_ADDRESS = /^\/api\/screenshots\/([0-9a-f]{64})$/;

// The session token of `channel` in a Cookie header, or undefined where it holds none or more than one.
function tokenIn(channel, cookies = '') {
  const start = `${COOKIES[channel].name}=`;
  const own = cookies.split(';').map((cookie) => cookie.trim()).filter((cookie) => cookie.startsWith(start));
  return own.length === 1 ? own[0].slice(start.length) : undefined;
}

function cookieFor(channel, token) {
  const { name, secure } = COOKIES[channel];
  return `${name}=${token}; ${secure}HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / SECOND}`;
}

// The name a browser uses for this computer: Tailscale's own ends with a dot.
const hostOf = (name) => name.replace(/\.$/, '');

// The whole policy on which requests are accepted: `{ route, channel }`, with the session's `token` and the screenshot's `hash`
// where the route has one, or `{ status, cause }` for a refusal. `use` renews the session, so it is called last. A forwarded
// request is one on the tailnet: Tailscale Serve sets its marks itself, after removing any the sender wrote.
/**
 * @param {{ method?: string, url?: string, headers: import('node:http').IncomingHttpHeaders }} request
 * @param {{ port: number, use: (token: string, channel: 'desk' | 'tailnet') => boolean, tailnet?: { name: string, login: string } }} known
 * @returns {{ route: string, channel: 'desk' | 'tailnet', token?: string, hash?: string, status?: undefined }
 *   | { status: number, cause: string, route?: undefined, channel?: undefined, token?: undefined }}
 */
export function decide({ method, url = '', headers }, { port, use, tailnet }) {
  const isForwarded = Object.keys(headers).some((name) => name.startsWith('x-forwarded-') || name.startsWith('tailscale-'));
  if (isForwarded && !tailnet) return { status: 403, cause: CAUSES.forwarded };
  const channel = isForwarded ? 'tailnet' : 'desk';
  const host = isForwarded ? hostOf(tailnet?.name) : `127.0.0.1:${port}`;
  if (headers.host !== host) return { status: 403, cause: CAUSES.wrongHost };
  const isOwners = headers['x-forwarded-proto'] === 'https' && headers['tailscale-funnel-request'] === undefined
    && headers['tailscale-user-login'] === tailnet?.login;
  if (isForwarded && !isOwners) return { status: 403, cause: CAUSES.forwarded };

  const hash = SHOT_ADDRESS.exec(url)?.[1];
  const route = hash ? 'screenshot' : ROUTES.get(url);
  if (!route) return { status: 404, cause: CAUSES.noRoute };
  if (method !== (route === 'pair' ? 'POST' : 'GET')) return { status: 405, cause: CAUSES.wrongMethod };

  const { origin, 'sec-fetch-site': site } = headers;
  const isOwnOrigin = origin === `${isForwarded ? 'https' : 'http'}://${host}` || (origin === undefined && route !== 'pair');
  if (!isOwnOrigin || (route !== 'links' && site !== 'same-origin')) return { status: 403, cause: CAUSES.otherOrigin };
  if (route === 'pair') return { route, channel };

  // The owner typing the address sends `none`; a link on another site gets the form.
  const mayRead = route !== 'links' || site === 'same-origin' || site === 'none';
  const token = tokenIn(channel, headers.cookie);
  if (mayRead && token !== undefined && use(token, channel)) return { route, channel, token, ...(hash && { hash }) };
  return route === 'links' ? { route: 'form', channel } : { status: 401, cause: CAUSES.noSession };
}

// The panel's answer, of which the companion itself reads these fields and the browser gets the whole.
/**
 * @typedef {{ ask: { deadline?: number, questions?: { question: string }[] } | null, item?: { title?: string, summary?: string } | null,
 *   shots: string[], shotsUnread?: string | null }} PanelItem
 * @typedef {{ waiting: number, unsure: boolean, problems: string[], items: PanelItem[] }} PanelAnswer
 */

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isTexts = (value) => Array.isArray(value) && value.every((text) => typeof text === 'string');
const isQuestions = (value) => Array.isArray(value) && value.every((entry) => isRecord(entry) && typeof entry.question === 'string');
// A permission or a plan has no questions.
const isAsk = (ask) => isRecord(ask) && (ask.questions === undefined || isQuestions(ask.questions));
// The panel counts a session that a stopped job names once, so the count may be below the number of items.
const isCountOf = (waiting, items) => Number.isInteger(waiting) && waiting >= 0 && waiting <= items.length && (waiting > 0 || items.length === 0);
const isPanelAnswer = (answer) => isRecord(answer) && answer.format === 1 && answer.refused === undefined
  && typeof answer.unsure === 'boolean' && isTexts(answer.problems) && Array.isArray(answer.items) && isCountOf(answer.waiting, answer.items)
  && answer.items.every((item) => isRecord(item) && isTexts(item.shots) && (item.ask === null || isAsk(item.ask)));

// Runs one `tailscale` command and gives the text it prints.
/**
 * @param {string[]} args
 * @param {(program: string, args: string[], options: { timeout: number, env: NodeJS.ProcessEnv }, done: (error: Error | null, stdout: string, stderr: string) => void) => unknown} [launch]
 * @returns {Promise<string>}
 */
export function runTailscale(args, launch = execFile) {
  return new Promise((resolve, reject) => {
    // PATH alone, because Node's own diagnostics can print a child's whole environment, credentials included.
    launch('tailscale', args, { timeout: 5 * SECOND, env: { PATH: process.env.PATH } }, (error, stdout) => {
      if (error) reject(error);
      else resolve(stdout);
    });
  });
}

const isFilled = (value) => typeof value === 'string' && value !== '';
const unsafe = (cause) => ({ verdict: /** @type {const} */ ('unsafe'), cause });

// What Tailscale exposes of this computer, asked afresh, with its name and its owner's login where that is safe. Never rejects.
// Safe is one of two exact shapes, so any setting not known here is unsafe without being interpreted.
/**
 * @param {(args: string[]) => Promise<string>} run
 * @returns {Promise<{ verdict: 'empty' | "the companion's mapping", name: string, login: string, cause?: undefined } | { verdict: 'unsafe', cause: string }>}
 */
export async function checkTailscale(run) {
  let texts;
  try {
    texts = await Promise.all([run(['status', '--json', '--peers=false']), run(['serve', 'status', '--json'])]);
  } catch {
    return unsafe(CAUSES.tailscaleSilent);
  }
  let status;
  let serve;
  try {
    [status, serve] = texts.map((text) => JSON.parse(text));
  } catch {
    return unsafe(CAUSES.tailscaleUnreadable);
  }

  const self = status?.Self;
  // Tailscale leaves the list out also while it has no network information, so its absence does not show that Funnel is off.
  if (!isRecord(self?.CapMap) || Object.keys(self.CapMap).length === 0) return unsafe(CAUSES.tailscaleUnreadable);
  // These keys normally carry null, so the presence of this one decides.
  if (Object.hasOwn(self.CapMap, 'funnel')) return unsafe(CAUSES.mayFunnel);
  const name = self.DNSName;
  const login = status.User?.[self.UserID]?.LoginName;
  if (self.Tags || !isFilled(name) || !isFilled(login)) return unsafe(CAUSES.noOwner);

  if (serve === null || isDeepStrictEqual(serve, {})) return { verdict: 'empty', name, login };
  const mapping = { TCP: { 443: { HTTPS: true } }, Web: { [`${hostOf(name)}:443`]: { Handlers: { '/': { Proxy: `http://127.0.0.1:${PORT}` } } } } };
  return isDeepStrictEqual(serve, mapping) ? { verdict: "the companion's mapping", name, login } : unsafe(CAUSES.otherSetting);
}

const LOOK_MS = 50;
const ANSWER_MS = 3 * SECOND;
// The name of an answer's file: its value and, for a piece, its number.
const ANSWER_NAME = /^answer-([0-9a-f]{32})(?:-(\d+))?\.json$/;

// The companion's one asker of the panel, through the files of `folder`. `ask()` resolves to an answer the panel made after the
// call, or rejects with the fixed cause. `close()` lets a running exchange end, then removes late answers.
/** @param {string} folder @param {{ wait: (ms: number) => Promise<unknown> }} seams */
export function askPanel(folder, { wait }) {
  const request = join(folder, 'request.json');
  // The values this run asked with whose answers it has not removed. One that timed out can still be answered later.
  const owed = new Set();
  /** @type {Promise<unknown>} */
  let running = Promise.resolve();
  /** @type {Promise<PanelAnswer> | undefined} */
  let next;

  // Runs work on the folder's files, giving any error but a refusal as its fixed cause.
  const exchanging = async (work) => {
    try {
      return await work();
    } catch (error) {
      throw error instanceof Refusal ? error : new Refusal(CAUSES.exchangeFailed);
    }
  };

  const removeAnswers = async () => {
    // Sorted, an answer's pieces come before its last file, `answer-<value>.json`, since `-` sorts before `.`.
    for (const name of (await readdir(folder)).sort()) {
      const [, value, piece] = ANSWER_NAME.exec(name) ?? [];
      if (!owed.has(value)) continue;
      await rm(join(folder, name));
      if (piece === undefined) owed.delete(value);
    }
  };

  const look = async (file) => {
    try {
      return await readFile(file, 'utf8');
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return undefined;
      throw error;
    }
  };

  // What `text` holds, or undefined where it is missing or does not parse.
  const parsed = (text) => {
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  };

  // The first text of `file` that parses. Until then the panel may still be writing it.
  const awaitAnswer = async (file) => {
    let isThere = false;
    for (let waited = 0; waited < ANSWER_MS; waited += LOOK_MS) {
      await wait(LOOK_MS);
      const text = await look(file);
      if (text === undefined) continue;
      isThere = true;
      const answer = parsed(text);
      if (answer !== undefined) return answer;
    }
    throw new Refusal(isThere ? CAUSES.panelUnreadable : CAUSES.panelSilent);
  };

  // The answer whose pieces 1 to `parts` the panel wrote before it gave that count, so a missing one is never waited for.
  const joinPieces = async (value, parts) => {
    if (!Number.isInteger(parts) || parts < 2) throw new Refusal(CAUSES.panelUnreadable);
    let text = '';
    for (let n = 1; n <= parts; n += 1) {
      const piece = parsed(await look(join(folder, `answer-${value}-${n}.json`)));
      if (typeof piece !== 'string') throw new Refusal(CAUSES.panelUnreadable);
      text += piece;
    }
    return parsed(text);
  };

  const exchange = async () => {
    const value = randomBytes(16).toString('hex');
    owed.add(value);
    try {
      await writeFile(request, JSON.stringify({ value }), { mode: 0o600 });
      const first = await awaitAnswer(join(folder, `answer-${value}.json`));
      const answer = first?.format === 1 && first.parts !== undefined ? await joinPieces(value, first.parts) : first;
      if (answer?.format === 1 && answer.refused === 'two-inboxes') throw new Refusal(CAUSES.twoInboxes);
      if (!isPanelAnswer(answer)) throw new Refusal(CAUSES.panelUnreadable);
      return answer;
    } finally {
      await writeFile(request, '{}', { mode: 0o600 });
      await removeAnswers();
    }
  };

  return {
    // A call during an exchange waits for the next one, which every call made until it starts shares.
    ask() {
      if (!next) {
        next = running.then(() => {
          next = undefined;
          return exchanging(exchange);
        });
        running = next.catch(() => {});
      }
      return next;
    },
    async close() {
      await running;
      await exchanging(removeAnswers);
    },
  };
}

const SHOT_PATH = /^fabraik-queue\/shots\/([0-9a-f]{64})\.(png|jpe?g|gif|webp)$/;
const SHOT_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const SHOT_BYTES = 8 * 1024 * 1024;

// The bytes and type of the screenshot `hash`, or null where no item of `answer` names a file that holds it and still waits. One
// picture can be stored under several names, as `.jpg` and `.jpeg`, so each is tried.
/**
 * @param {string} home @param {string} hash @param {Pick<PanelAnswer, 'items'>} answer
 * @param {() => number} now @param {(handle: import('node:fs/promises').FileHandle) => Promise<Buffer>} [read]
 */
export async function openShot(home, hash, answer, now, read = (handle) => handle.readFile()) {
  const paths = new Set(answer.items.flatMap(({ shots }) => shots.filter((path) => SHOT_PATH.exec(path)?.[1] === hash)));
  for (const path of paths) {
    const bytes = await readShot(join(home, path), read);
    if (!bytes || hashOf(bytes).toString('hex') !== hash) continue;
    // Last, so that the reply begins in the turn of this check, because a held question's deadline can pass during the read.
    const time = now();
    if (answer.items.some(({ ask, shots }) => shots.includes(path) && (ask?.deadline === undefined || time < ask.deadline))) {
      return { bytes, type: SHOT_TYPES[path.slice(path.lastIndexOf('.') + 1)] };
    }
  }
  return null;
}

// The bytes of a screenshot's file, or null where it is missing, reached through a link, not a regular file or too large.
async function readShot(file, read) {
  let handle;
  try {
    if (realpathSync.native(file) !== file) return null;
    // Without O_NONBLOCK, opening a pipe would wait for a writer.
    handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const facts = await handle.stat();
    return facts.isFile() && facts.size <= SHOT_BYTES ? await read(handle) : null;
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'ELOOP'].includes(/** @type {NodeJS.ErrnoException} */ (error).code ?? '')) return null;
    throw error;
  } finally {
    await handle?.close();
  }
}

const REPLY_HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'cross-origin-resource-policy': 'same-origin',
  'content-security-policy': "default-src 'none'; form-action 'self'; frame-ancestors 'none'",
  // `no-referrer` would make a browser send `Origin: null` with the form, which refuses every pairing.
  'referrer-policy': 'same-origin',
};
const HTML = 'text/html; charset=utf-8';
const PAIR_BYTES = 1024;

const escaped = (text) => String(text).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
// The escaped text with a break point after every 20 characters of an unbroken run, so a long address never widens a phone's page.
const breakable = (text) => escaped(text).replace(/(?:&#\d+;|[^\s&]){20}(?=\S)/gu, '$&<wbr>');
const page = (title, body) => `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title></head>
<body><main><h1>${title}</h1>
${body}
</main></body>
</html>
`;
const FORM_PAGE = page('Pair this browser', `<form method="post" action="/pair">
<p><label for="code">Pairing code</label> <input id="code" name="code" required autocomplete="off" autocapitalize="characters" spellcheck="false"></p>
<p><button>Pair</button></p>
</form>`);

// An item's own words: its questions, a retro's title or a stopped job's summary.
function wordsOf({ ask, item }) {
  const words = ask?.questions?.map(({ question }) => question).join(' ') || item?.title || item?.summary;
  return words || 'A session needs you. Herdr gave no question for it.';
}

function linksPage({ waiting, unsure, problems, items }) {
  const shotLinks = (shots) => shots.flatMap((path) => SHOT_PATH.exec(path)?.[1] ?? [])
    .map((hash, at) => ` <a href="/api/screenshots/${hash}">Screenshot ${at + 1}</a>`).join('');
  const limit = unsure ? ', but not everything was read' : problems.length > 0 ? ', but the problems below may hide more' : '';
  return page('Queue Inbox', [
    `<p>${waiting} waiting${limit}. <a href="/api/inbox">All details</a></p>`,
    ...problems.map((problem) => `<p>${breakable(problem)}</p>`),
    ...(items.length === 0 ? [] : [
      '<ul>',
      ...items.map((item) => `<li>${breakable(wordsOf(item))}${item.shotsUnread ? ` ${escaped(item.shotsUnread)}` : ''}${shotLinks(item.shots)}</li>`),
      '</ul>',
    ]),
  ].join('\n'));
}

// The text of a pairing request, or null past its limit, where the rest is left unread.
async function readPairing(request) {
  const chunks = [];
  let size = 0;
  // Ending a plain iteration early would destroy the connection before the refusal is sent.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > PAIR_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const CHECK_MS = 30 * SECOND;

// Serves until `signal` aborts or a later check of Tailscale is unsafe, then ends every connection and removes late answers.
// `tailnet` is this computer's name and its owner's login from the check made before the start.
async function serve(home, store, { now, output, port, wait, log, signal, tailscale, every, tailnet }) {
  const panel = askPanel(join(home, 'fabraik-companion'), { wait });
  // Node would answer a missing Host itself, without REPLY_HEADERS; `decide` refuses it.
  const server = createServer({ requireHostHeader: false });
  try {
    await once(server.listen(port, '127.0.0.1'), 'listening');
  } catch {
    throw new Refusal(CAUSES.portUnavailable);
  }
  const known = { port: /** @type {import('node:net').AddressInfo} */ (server.address()).port, use: store.use, tailnet };

  // Each accepted route's reply. A returned `cause` is a refusal; a thrown one is the panel or the store failing.
  const replies = {
    form: () => ({ status: 200, type: HTML, body: FORM_PAGE }),
    links: async () => ({ status: 200, type: HTML, body: linksPage(await panel.ask()) }),
    pair: async ({ channel }, request) => {
      const body = await readPairing(request);
      if (body === null) return { status: 413, cause: CAUSES.bodyTooLong, headers: { connection: 'close' } };
      const token = store.exchange(new URLSearchParams(body).get('code') ?? '', channel);
      return token === null ? { status: 403, cause: CAUSES.wrongCode } : { status: 303, token, headers: { location: '/' } };
    },
    inbox: async () => ({ status: 200, type: 'application/json', body: JSON.stringify(await panel.ask()) }),
    screenshot: async ({ hash }) => {
      const shot = await openShot(home, hash, await panel.ask(), now);
      return shot ? { status: 200, type: shot.type, body: shot.bytes } : { status: 404, cause: CAUSES.shotNotServed };
    },
  };

  const respond = async (request, response) => {
    let decision;
    let reply;
    try {
      decision = decide(request, known);
      reply = decision.route ? await replies[decision.route](decision, request) : decision;
    } catch (error) {
      reply = error instanceof Refusal ? { status: 503, cause: error.message } : { status: 500, cause: CAUSES.unexpected };
    }
    // An accepted use renewed the session, so its cookie is renewed too.
    const { status, cause, type = 'text/plain; charset=utf-8', body = cause, headers, token = decision?.token } = reply;
    response.writeHead(status, { ...REPLY_HEADERS, 'content-type': type, ...headers,
      ...(token && { 'set-cookie': cookieFor(decision.channel, token) }) });
    response.end(body);
    // After the reply, so that writing the line cannot delay it past a question's deadline. A request refused before it has a route
    // is logged as `none`.
    log([new Date(now()).toISOString(), decision?.route ?? 'none', status, ...(cause ? [reasonOf(cause)] : [])].join(' '));
  };
  server.on('request', respond);
  // Node's own replies to these two would lack REPLY_HEADERS: an Expect it does not know is ignored, and what is not HTTP gets none.
  server.on('checkExpectation', respond);
  server.on('clientError', (_error, socket) => { socket.destroy(); });

  // Only the first call decides how the server ended; a check that finishes later finds it closed and changes nothing.
  /** @type {PromiseWithResolvers<string | undefined>} */
  const { promise: ended, resolve: end } = Promise.withResolvers();
  /** @type {(cause?: string) => void} */
  const stop = (cause) => {
    server.close();
    server.closeAllConnections();
    end(cause);
  };
  const endChecks = every(CHECK_MS, async () => {
    const checked = await checkTailscale(tailscale);
    if (checked.verdict === 'unsafe') stop(checked.cause);
    else known.tailnet = checked;
  });
  output(`Listening on http://127.0.0.1:${known.port}\n`);

  if (signal.aborted) stop();
  else signal.addEventListener('abort', () => stop(), { once: true });
  const cause = await ended;
  endChecks();
  const closed = panel.close();
  if (cause === undefined) return closed;
  // The cause that stopped the server is the one to give, even where late answers could not be removed.
  await closed.catch(() => {});
  throw new Refusal(cause);
}

// A cause's name in CAUSES, as `panel-unreadable`.
const reasonOf = (cause) => Object.keys(CAUSES).find((name) => CAUSES[name] === cause)?.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

// What a job's terminal sets, the owner's own Herdr terminals included. This catches an accident, not a program that clears its environment.
const JOB_VARIABLES = ['HC_SESSION', 'HC_TERMINAL_ID', 'HC_TERMINAL_SOCKET', 'HC_SCOPE', 'FABRAIK_COORDINATED_JOB',
  'FABRAIK_COORDINATED_COORDINATOR', 'FABRAIK_WORKFLOW_ROOT', 'CODEX_THREAD_ID'];
const isInJob = (env) => Object.keys(env).some((name) => JOB_VARIABLES.includes(name) || name.startsWith('PRE_APPROVED_RUN_'));

const DEVICE_NAME = /^[A-Za-z0-9 ._-]{1,40}$/;
const OPERANDS = {
  serve: (operands) => operands.length === 0,
  pair: ([name, ...extra]) => DEVICE_NAME.test(name ?? '') && extra.length === 0,
  devices: (operands) => operands.length === 0,
  revoke: ([id, ...extra]) => Boolean(id) && extra.length === 0,
  status: (operands) => operands.length === 0,
};

// Each desk command's work on the open store, returning what it prints.
const COMMANDS = {
  pair: (store, name) => `Pairing code: ${store.pair(name)}\nIt works once, within 5 minutes.`,
  devices: (store) => store.devices().map(({ id, name, channel, paired, used }) =>
    [id, name, channel, new Date(paired).toISOString(), new Date(used).toISOString()].join('\t')).join('\n') || 'No device is paired.',
  revoke: (store, id) => {
    store.revoke(id);
    return id === 'all' ? 'No device is paired now, and no pairing code waits.' : `Device ${id} is revoked.`;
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

// Runs `work` every `ms` until the function it returns is called.
function repeat(ms, work) {
  const timer = setInterval(work, ms);
  return () => clearInterval(timer);
}

// Resolves to the exit code, for `serve` once the server has ended. `output` takes all the command prints, causes included, and
// `log` each line of the server's log.
/**
 * @param {string[]} [args]
 * @param {{ env?: Record<string, string | undefined>, output?: (text: string) => void, isTerminal?: boolean, now?: () => number, port?: number,
 *   wait?: (ms: number) => Promise<unknown>, log?: (line: string) => void, signal?: AbortSignal,
 *   tailscale?: (args: string[]) => Promise<string>, every?: (ms: number, work: () => Promise<void>) => () => void }} [seams]
 */
export async function main(args = process.argv.slice(2), seams = {}) {
  const { env = process.env, output = (text) => { process.stdout.write(text); }, isTerminal = process.stdout.isTTY === true, now = Date.now,
    port = PORT, wait = (ms) => setTimeout(ms), log = (line) => output(`${line}\n`), signal = new AbortController().signal,
    tailscale = runTailscale, every = repeat } = seams;
  const asked = readArguments(args, env);
  if (!asked) {
    output(`${USAGE}\n`);
    return 2;
  }
  const { command, operands: [operand], home } = asked;
  try {
    if (process.platform !== 'linux') throw new Refusal(CAUSES.notLinux);
    if ((command === 'serve' || command === 'pair') && isInJob(env)) throw new Refusal(CAUSES.inJob);
    if (command === 'pair' && !isTerminal) throw new Refusal(CAUSES.notTerminal);
    if (command === 'status') {
      const { verdict, cause } = await checkTailscale(tailscale);
      output(`${verdict}${cause === undefined ? '' : `: ${cause}`}\n`);
      return cause === undefined ? 0 : 1;
    }
    const checked = command === 'serve' ? await checkTailscale(tailscale) : undefined;
    if (checked?.verdict === 'unsafe') throw new Refusal(checked.cause);
    const folder = realHome(home);
    const store = openStore(folder, now);
    try {
      if (command === 'serve') await serve(folder, store, { now, output, port, wait, log, signal, tailscale, every, tailnet: checked });
      else output(`${COMMANDS[command](store, operand)}\n`);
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
  const stop = new AbortController();
  for (const name of ['SIGTERM', 'SIGINT']) process.once(name, () => stop.abort());
  process.exitCode = await main(undefined, { signal: stop.signal });
}
