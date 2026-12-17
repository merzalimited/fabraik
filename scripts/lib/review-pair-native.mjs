import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { longRealpath } from './factory-sync.mjs';
import { isNativeThreadId, NATIVE_THREAD_ID_PATTERN } from './review-result.mjs';

const ROLLOUT = new RegExp(
  `^rollout-(\\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01]))T(?:[01]\\d|2[0-3])-[0-5]\\d-[0-5]\\d-(${NATIVE_THREAD_ID_PATTERN})\\.jsonl$`,
);
// The same encrypted-token form as its twin in .codex/hooks/record-factory-dispatch.mjs.
const ENCRYPTED = /^gAAAAA[A-Za-z0-9_-]{92,}={0,2}$/u;
const RUST_TRIM = /^\p{White_Space}+|\p{White_Space}+$/gu;

class NativeRefusal extends Error {}

export function timestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return NaN;
  // Date.parse rolls an impossible date such as 2026-11-31 over to the next month; the wall-clock fields must survive.
  const time = Date.parse(value);
  if (Number.isNaN(time)) return NaN;
  return new Date(time + offsetMs(value)).toISOString().slice(0, 19) === value.slice(0, 19) ? time : NaN;
}

function offsetMs(value) {
  const offset = /([+-])(\d{2}):(\d{2})$/.exec(value);
  return offset ? (offset[1] === '-' ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3])) * 60_000 : 0;
}

function during(value, { start, end }) {
  const time = timestamp(value);
  return time >= start && time <= end;
}

function sessionDirectory(root, parts) {
  let dir = root;
  for (const part of ['', ...parts]) {
    if (part) dir = join(dir, part);
    const status = lstatSync(dir, { throwIfNoEntry: false });
    if (!status) return null;
    if (!status.isDirectory()) throw new NativeRefusal('the native session directory is linked or not a directory');
  }
  return dir;
}

export function resolveSqliteHome(root) {
  let contents;
  try {
    contents = readFileSync(join(root, 'config.toml'), 'utf8');
  } catch (error) {
    if ((/** @type {NodeJS.ErrnoException} */ (error)).code !== 'ENOENT') throw error;
  }
  const configured = contents === undefined ? undefined
    : createRequire(import.meta.url)('../../.agents/upstream/squirrelchat-smol-toml/dist/index.cjs')
      .parse(contents).sqlite_home;
  if (configured !== undefined && typeof configured !== 'string') {
    throw new NativeRefusal('the native index location in the Codex configuration is invalid');
  }
  const fromEnv = process.env.CODEX_SQLITE_HOME?.replace(RUST_TRIM, '');
  const path = configured ?? fromEnv;
  if (path === undefined) return root;
  if (path === '~') return homedir();
  if (path.startsWith('~/') || (process.platform === 'win32' && path.startsWith('~' + sep))) {
    return join(homedir(), path.slice(2));
  }
  return resolve(configured === undefined && fromEnv ? process.cwd() : root, path);
}

export function within(root, path) {
  const subpath = relative(root, path);
  return subpath === '' || (!isAbsolute(subpath) && subpath !== '..' && !subpath.startsWith(`..${sep}`));
}

// Throws unless the index in the physical Codex home records exactly one spawn edge from `parentId` to `childId`. A job
// can write an index it would be trusted to read, so the home must not overlap any of `writableRoots`, each physical,
// and must keep its own index as a single-link file the user owns.
export function nativeSpawnEdge(codexHome, writableRoots, parentId, childId) {
  const indexPath = join(codexHome, 'state_5.sqlite');
  if (!isAbsolute(codexHome) || longRealpath(codexHome) !== codexHome
      || writableRoots.some((root) => within(root, codexHome) || within(codexHome, root))
      || resolveSqliteHome(codexHome) !== codexHome || longRealpath(indexPath) !== indexPath) {
    throw new NativeRefusal('the native Codex home or its index lies where a job can write');
  }
  const index = lstatSync(indexPath);
  if (!index.isFile() || index.nlink !== 1 || index.uid !== process.getuid?.()) {
    throw new NativeRefusal('the native index is not a single-link file the user owns');
  }
  const { n } = queryNativeIndex(() => indexPath, (db) => db.prepare(
    'SELECT COUNT(*) AS n FROM thread_spawn_edges WHERE parent_thread_id = ? AND child_thread_id = ?',
  ).get(parentId, childId));
  if (n !== 1) throw new NativeRefusal('the native index records no unique spawn edge from the parent to the child');
}

function queryNativeIndex(indexPath, select) {
  try {
    const db = new DatabaseSync(indexPath(), { readOnly: true, timeout: 5000 });
    try {
      return select(db);
    } finally {
      db.close();
    }
  } catch (error) {
    if (error instanceof NativeRefusal) throw error;
    throw new NativeRefusal('the native Codex index or its configuration is missing, unreadable or incompatible');
  }
}

function indexedRollout(db, id, subject) {
  const matches = db.prepare('SELECT rollout_path FROM threads WHERE id = ? LIMIT 2').all(id);
  if (matches.length !== 1) throw new NativeRefusal(`the native index has no unique ${subject} record`);
  return matches[0].rollout_path;
}

function indexedThreads(root, launcherId, agentPath) {
  return queryNativeIndex(() => join(resolveSqliteHome(root), 'state_5.sqlite'), (db) => {
    const launcherPath = indexedRollout(db, launcherId, 'launcher');
    const children = db.prepare(`
      SELECT threads.id, threads.rollout_path
      FROM thread_spawn_edges
      JOIN threads ON threads.id = thread_spawn_edges.child_thread_id
      WHERE thread_spawn_edges.parent_thread_id = ? AND threads.agent_path = ?
      LIMIT 2
    `).all(launcherId, agentPath);
    if (children.length !== 1) throw new NativeRefusal('the native index has no unique child for the launcher and logical path');
    return { launcherPath, child: children[0] };
  });
}

function readSession(root, canonicalRoot, path, id, interval) {
  // A UUIDv7 stores Unix epoch milliseconds in its first 48 bits (RFC 9562, section 5.7).
  const createdAt = Number.parseInt(id.slice(0, 13).replace('-', ''), 16);
  if (id[14] !== '7' || !'89ab'.includes(id[19]) || !(createdAt >= interval.start && createdAt <= interval.end)) {
    throw new NativeRefusal('the indexed native thread ID is outside the launch interval');
  }
  if (typeof path !== 'string' || !isAbsolute(path)) {
    throw new NativeRefusal('an indexed native session path is invalid');
  }
  // Codex can canonicalize its home through an ancestor alias. Both spellings come from the trusted home.
  const indexedRoot = path.startsWith(root + sep) ? root : canonicalRoot;
  const parts = relative(indexedRoot, path).split(sep);
  const [sessions, year, month, day, name] = parts;
  const filename = ROLLOUT.exec(name);
  if (parts.length !== 5 || sessions !== 'sessions' || join(indexedRoot, ...parts) !== path
    || filename?.[1] !== [year, month, day].join('-') || filename?.[2] !== id) {
    throw new NativeRefusal('an indexed native session path is invalid');
  }
  const dir = sessionDirectory(root, parts.slice(0, -1));
  const file = dir && join(dir, name);
  const named = file && lstatSync(file, { throwIfNoEntry: false });
  if (!file || !named) throw new NativeRefusal('a native session record is missing');
  if (!named.isFile() || named.nlink !== 1) throw new NativeRefusal('a native session record is linked or not a regular file');
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== named.dev || opened.ino !== named.ino) {
      throw new NativeRefusal('a native session record changed while being opened');
    }
    return rowsFrom(fd);
  } finally {
    closeSync(fd);
  }
}

function json(text) {
  if (typeof text !== 'string') return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function freshMetadata(row, id, interval) {
  return row?.type === 'session_meta' && row.payload?.id === id
    && during(row.timestamp, interval) && during(row.payload.timestamp, interval);
}

function rowsFrom(fd) {
  const bytes = readFileSync(fd);
  const malformed = 'a matched native session record is malformed';
  let contents;
  try {
    contents = new TextDecoder('utf8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new NativeRefusal(malformed);
  }
  const [metadata, ...lines] = contents.split('\n');
  const rows = [json(metadata), ...lines.filter((line) => line.trim() !== '').map(json)];
  if (rows.some((row) => typeof row?.type !== 'string' || !Number.isFinite(timestamp(row.timestamp)))) {
    throw new NativeRefusal(malformed);
  }
  return rows;
}

function verifySpawn(records, interval, launcherId, agentPath, seat, requested, expectedDispatch) {
  const responses = records.filter(({ type }) => type === 'response_item');
  if (responses.some(({ payload }) => payload?.type === 'function_call'
    && ['send_input', 'send_message', 'followup_task'].includes(payload.name))) {
    throw new NativeRefusal('the native launcher sent a follow-up to the frozen assignment');
  }
  const calls = responses.filter(({ payload }) => payload?.type === 'function_call' && payload.name === 'spawn_agent');
  const successes = calls.flatMap((call) => {
    const key = call.payload.call_id;
    if (typeof key !== 'string' || key === '') return [];
    return responses.flatMap((output) => {
      const { payload } = output;
      if (payload?.type !== 'function_call_output' || payload.call_id !== key) return [];
      const path = json(payload.output)?.task_name;
      return typeof path === 'string' && path !== '' ? [{ call, output, path }] : [];
    });
  });
  if (successes.length !== 1 || successes[0].path !== agentPath) {
    throw new NativeRefusal('the launcher must have exactly one successful spawn, for the logical child path');
  }
  const [{ call, output }] = successes;
  const key = call.payload.call_id;
  if (responses.filter(({ payload }) => payload?.call_id === key).length !== 2
    || !during(call.timestamp, interval) || !during(output.timestamp, interval)
    || records.indexOf(call) >= records.indexOf(output) || timestamp(call.timestamp) > timestamp(output.timestamp)) {
    throw new NativeRefusal('the native spawn call and its output do not form one fresh dispatch');
  }
  const args = json(call.payload.arguments);
  if (typeof args?.task_name !== 'string' || `/root/${args.task_name}` !== agentPath || args.agent_type !== seat) {
    throw new NativeRefusal('the native spawn request has a mismatched child path or role');
  }
  if (args.fork_turns !== 'none') throw new NativeRefusal('the native spawn request did not use fresh context');
  if (('model' in args && args.model !== requested.model)
    || ('reasoning_effort' in args && args.reasoning_effort !== requested.effort)) {
    throw new NativeRefusal('the native spawn request has a mismatched model or effort');
  }
  if (expectedDispatch !== undefined && args.message !== expectedDispatch) {
    if (typeof args.message === 'string' && ENCRYPTED.test(args.message)) {
      throw new NativeRefusal('the runtime encrypted the child assignment, so it cannot be compared with the frozen review dispatch');
    }
    throw new NativeRefusal('the native child assignment does not match the frozen review dispatch');
  }
  const started = records.flatMap(({ type, payload, timestamp: recordedAt }) => {
    if (type !== 'event_msg') return [];
    if (payload?.type === 'item_completed' && payload.item?.type === 'SubAgentActivity'
      && payload.item.kind === 'started' && payload.item.id === key) {
      return [{ activity: payload.item, recordedAt, owner: payload.thread_id }];
    }
    if (payload?.type === 'sub_agent_activity' && payload.kind === 'started' && payload.event_id === key) {
      return [{ activity: payload, recordedAt, owner: launcherId }];
    }
    return [];
  });
  const [witness] = started;
  if (started.length !== 1 || witness.owner !== launcherId || !during(witness.recordedAt, interval)
    || witness.activity.agent_path !== agentPath || !isNativeThreadId(witness.activity.agent_thread_id)
    || witness.activity.agent_thread_id === launcherId) {
    throw new NativeRefusal('the launcher has no unique fresh native start for the logical child path');
  }
  const { model, reasoning_effort: effort, agent_thread_id: childId } = witness.activity;
  if ((model != null && model !== requested.model) || (effort != null && effort !== requested.effort)) {
    throw new NativeRefusal('the native start activity has a mismatched model or effort');
  }
  return childId;
}

function completedNativeTurn(records, interval, subject) {
  const completions = records.filter(({ type, payload }) => type === 'event_msg' && payload?.type === 'task_complete');
  const complete = completions[0];
  const turn = complete?.payload?.turn_id;
  if (completions.length !== 1 || typeof turn !== 'string' || turn === ''
    || !during(complete.timestamp, interval)) {
    throw new NativeRefusal(`the native ${subject} has no unique completed turn in the launch interval`);
  }
  // A failed turn can still have a final message.
  if (complete.payload.error != null) {
    throw new NativeRefusal(`the native ${subject} turn ended with a terminal error`);
  }
  return { complete, turn };
}

function verifyChild(records, interval, requested, review) {
  const { complete, turn } = completedNativeTurn(records, interval, 'child');
  // The runtime may omit reroutes from persistence. Refuse those it recorded.
  if (records.some(({ type, payload }) => type === 'event_msg' && payload?.type === 'model_reroute')) {
    throw new NativeRefusal('the native child recorded a model reroute');
  }
  const completionIndex = records.indexOf(complete);
  const completedAt = timestamp(complete.timestamp);
  // Compaction can record another context for the same turn.
  /** @type {{ model: string, effort: string } | null} */
  let settings = null;
  for (const [index, context] of records.entries()) {
    if (context.type !== 'turn_context' || context.payload?.turn_id !== turn) continue;
    if (!during(context.timestamp, interval) || index >= completionIndex || timestamp(context.timestamp) > completedAt) {
      throw new NativeRefusal('the native child has a context outside the launch interval or after completion');
    }
    const { model, effort } = context.payload;
    if (model !== requested.model || effort !== requested.effort) {
      throw new NativeRefusal('the completed native turn used a mismatched model or effort');
    }
    settings ??= { model, effort };
  }
  if (!settings) throw new NativeRefusal('the native child has no context for the completed turn');
  const message = complete.payload.last_agent_message;
  if (typeof message !== 'string' || !['', '\n', '\r\n'].some((ending) => review.equals(Buffer.from(message + ending)))) {
    throw new NativeRefusal('the native child final message differs from the saved relay');
  }
  return settings;
}

function restrictedPermissionEntries(profile) {
  const entries = profile?.file_system?.entries;
  if (!Array.isArray(entries) || !isDeepStrictEqual(profile, {
    type: 'managed', file_system: { type: 'restricted', entries }, network: 'restricted',
  })) return null;
  const permissions = [];
  for (const entry of entries) {
    if (isDeepStrictEqual(entry, { path: { type: 'special', value: { kind: 'minimal' } }, access: 'read' })) {
      permissions.push([':minimal', 'read']);
      continue;
    }
    const path = entry?.path?.path;
    const access = entry?.access;
    if (typeof path !== 'string' || !isAbsolute(path) || !['read', 'deny'].includes(access)
      || !isDeepStrictEqual(entry, { path: { type: 'path', path }, access })) return null;
    permissions.push([path, access]);
  }
  return permissions.sort();
}

function matchesDirectPermissions(profile, expectedPermissions, codexHome) {
  const permissions = restrictedPermissionEntries(profile);
  if (!permissions) return false;
  // Codex can add one read for its Linux runtime directory under the pinned physical home.
  const generatedPrefix = join(codexHome, 'tmp', 'arg0-linux', 'codex-arg0');
  const generated = permissions.filter(([path, access]) => access === 'read' && path.startsWith(generatedPrefix)
    && /^[A-Za-z0-9]{6}$/.test(path.slice(generatedPrefix.length)));
  if (generated.length > 1) return false;
  return isDeepStrictEqual(permissions, expectedPermissions)
    || (generated.length === 1
      && isDeepStrictEqual(permissions.filter((entry) => entry !== generated[0]), expectedPermissions));
}

function verifyDirectSettings(settings, effort, { cwd, requested, activeProfileId, codexHome }, expectedPermissions) {
  if (settings.cwd !== cwd || settings.model !== requested.model || effort !== requested.effort) {
    throw new NativeRefusal('the standalone review used a mismatched checkout, model or effort');
  }
  if (settings.approval_policy !== 'never'
    || !isDeepStrictEqual(settings.active_permission_profile, { id: activeProfileId })
    || !matchesDirectPermissions(settings.permission_profile, expectedPermissions, codexHome)) {
    throw new NativeRefusal('the standalone review did not use the pinned no-approval read profile');
  }
}

// Codex `exec -s read-only` writes its sandbox policy only in `turn_context`, never in `thread_settings_applied`.
function verifyExecSettings(settings, effort, { cwd, requested, permissionProfile }, context) {
  if ((context && settings.cwd !== cwd) || settings.model !== requested.model || effort !== requested.effort) {
    throw new NativeRefusal('the standalone review used a mismatched checkout, model or effort');
  }
  if (settings.approval_policy !== 'never' || !isDeepStrictEqual(settings.permission_profile, permissionProfile)
    || (context && (!isDeepStrictEqual(settings.sandbox_policy, { type: 'read-only' })
      || settings.active_permission_profile != null))) {
    throw new NativeRefusal('the standalone review did not use the read-only no-approval sandbox');
  }
}

function exactMessageText(payload, type) {
  if (!Array.isArray(payload.content) || payload.content.length !== 1) return null;
  const [item] = payload.content;
  return item?.type === type && typeof item.text === 'string' ? item.text : null;
}

function verifyDirectMessages(records, { charter, prompt, review }, finalMessage) {
  const messages = records.filter(({ type, payload }) => type === 'response_item' && payload?.type === 'message');
  const charters = messages.flatMap(({ payload }, index) => {
    if (payload.role !== 'developer' || !Array.isArray(payload.content)) return [];
    return payload.content.filter((item) => item?.type === 'input_text' && typeof item.text === 'string'
      && item.text === charter).map(() => index);
  });
  // Codex records workspace context as a user-role message before the actual stdin prompt.
  const user = messages.findLast(({ payload }) => payload.role === 'user');
  const promptText = user && exactMessageText(user.payload, 'input_text');
  if (charters.length !== 1 || !user || charters[0] >= messages.indexOf(user)
    || typeof promptText !== 'string' || !prompt.equals(Buffer.from(promptText))) {
    throw new NativeRefusal('the standalone review has no matching loaded charter and user prompt');
  }
  const assistant = messages.findLast(({ payload }) => payload.role === 'assistant');
  // Codex exec appends one LF when writing its final output file.
  if (typeof finalMessage !== 'string' || !assistant || messages.indexOf(assistant) <= messages.indexOf(user)
    || exactMessageText(assistant.payload, 'output_text') !== finalMessage
    || !['', '\n'].some((ending) => review.equals(Buffer.from(finalMessage + ending)))) {
    throw new NativeRefusal('the standalone review final message differs from the saved review');
  }
}

function verifyDirectTurn(records, interval, input, expectedPermissions) {
  const { complete, turn } = completedNativeTurn(records, interval, 'standalone review');
  const starts = records.filter(({ type, payload }) => type === 'event_msg' && payload?.type === 'task_started');
  const [started] = starts;
  const start = records.indexOf(started);
  const end = records.indexOf(complete);
  if (starts.length !== 1 || started.payload.turn_id !== turn || start >= end || !during(started.timestamp, interval)
    || timestamp(started.timestamp) > timestamp(complete.timestamp)) {
    throw new NativeRefusal('the standalone review has no unique fresh turn start for its completion');
  }
  const turnInterval = { start: timestamp(started.timestamp), end: timestamp(complete.timestamp) };
  const turnRecords = records.slice(start + 1, end);
  const contexts = records.filter(({ type }) => type === 'turn_context');
  const settingsEvents = records.filter(({ type, payload }) => type === 'event_msg'
    && payload?.type === 'thread_settings_applied');
  if (records.some(({ type, payload }) => type === 'session_meta' ? payload !== records[0].payload
    : (type === 'event_msg' || type === 'turn_context')
      && ((payload?.turn_id != null && payload.turn_id !== turn)
        || (payload?.root_turn_id != null && payload.root_turn_id !== turn)
        || ['error', 'model_reroute', 'task_failed', 'turn_aborted'].includes(payload?.type)))) {
    throw new NativeRefusal('the standalone review contains contradictory turn or terminal records');
  }
  if (contexts.length === 0 || [...contexts, ...settingsEvents].some((row) =>
    !turnRecords.includes(row) || !during(row.timestamp, turnInterval))) {
    throw new NativeRefusal('the standalone review has no consistent in-turn settings record');
  }
  for (const { payload } of contexts) {
    if (payload?.turn_id !== turn || !['v1', 'v2'].includes(payload.multi_agent_version)) {
      throw new NativeRefusal('the standalone review has a mismatched native turn context');
    }
    if (input.transport === 'herdr-direct') verifyDirectSettings(payload, payload.effort, input, expectedPermissions);
    else verifyExecSettings(payload, payload.effort, input, true);
  }
  for (const { payload } of settingsEvents) {
    const settings = payload.thread_settings;
    if (payload.thread_id !== input.threadId || !settings) {
      throw new NativeRefusal('the standalone review has a mismatched native settings update');
    }
    if (input.transport === 'herdr-direct') {
      verifyDirectSettings(settings, settings.reasoning_effort, input, expectedPermissions);
    } else verifyExecSettings(settings, settings.reasoning_effort, input, false);
  }
  verifyDirectMessages(turnRecords.filter((row) => during(row.timestamp, turnInterval)), input,
    complete.payload.last_agent_message);
  return turn;
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// Code Mode can spawn from an exec cell with no parent `spawn_agent` call, so the index edges are checked on their own.
function indexedDirectThreads(db, threadId) {
  const path = indexedRollout(db, threadId, 'standalone review');
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'thread_spawn_edges'").get()) {
    throw new NativeRefusal('the native index has no spawn edges for the standalone review');
  }
  const children = db.prepare(`
    SELECT thread_spawn_edges.child_thread_id AS id, threads.rollout_path, threads.agent_path, threads.agent_role
    FROM thread_spawn_edges
    LEFT JOIN threads ON threads.id = thread_spawn_edges.child_thread_id
    WHERE thread_spawn_edges.parent_thread_id = ?
  `).all(threadId);
  return { path, children };
}

function verifyExplorerChildren(records, children, { threadId, codexHome }, interval) {
  for (const { payload } of records) {
    if (payload?.type !== 'function_call' || payload.name !== 'spawn_agent') continue;
    if (payload.encrypted_function_args != null) {
      throw new NativeRefusal('the standalone review spawned a child whose arguments the runtime encrypted');
    }
    if (json(payload.arguments)?.agent_type !== 'explorer') {
      throw new NativeRefusal('the standalone review spawned a child that is not an explorer');
    }
    // A successful spawn's output names the child's logical path, which must be one of the indexed children.
    const key = payload.call_id;
    const outputs = typeof key === 'string' && key !== '' ? records.filter((row) =>
      row.payload?.type === 'function_call_output' && row.payload.call_id === key) : [];
    for (const { payload: output } of outputs) {
      const path = json(output.output)?.task_name;
      if (typeof path === 'string' && path !== '' && !children.some((child) => child.agent_path === path)) {
        throw new NativeRefusal('the native index has no child edge for a successful spawn of the standalone review');
      }
    }
  }
  for (const child of children) {
    if (!isNativeThreadId(child.id) || child.rollout_path == null) {
      throw new NativeRefusal('the native index has no record for a child of the standalone review');
    }
    if (child.agent_role !== 'explorer') {
      throw new NativeRefusal('the native index names a child of the standalone review that is not an explorer');
    }
    const [meta] = readSession(codexHome, codexHome, child.rollout_path, child.id, interval);
    const spawn = childSource(meta);
    if (!freshMetadata(meta, child.id, interval) || spawn?.agent_role !== 'explorer'
      || spawn.parent_thread_id !== threadId) {
      throw new NativeRefusal('a child of the standalone review is not an explorer spawned by it');
    }
  }
}

export function verifyDirectNativeReview(input) {
  try {
    const { threadId, codexHome, indexPath, cwd, seat, requested, prompt, permissionProfile, review } = input;
    const interval = { start: timestamp(input.launchedAt), end: timestamp(input.exitedAt) };
    if (!isNativeThreadId(threadId) || !isAbsolute(codexHome) || !isAbsolute(indexPath) || !isAbsolute(cwd)
      || !sessionDirectory(codexHome, []) || longRealpath(codexHome) !== codexHome
      || longRealpath(indexPath) !== indexPath || !lstatSync(indexPath).isFile()) {
      throw new NativeRefusal('the standalone review has no trusted native thread or pinned index');
    }
    if (!['herdr-direct', 'direct-exec'].includes(input.transport)) {
      throw new NativeRefusal('the standalone review names no known transport');
    }
    const expectedPermissions = restrictedPermissionEntries(permissionProfile);
    if (input.transport === 'herdr-direct'
      ? !expectedPermissions?.some(([path, access]) => path === cwd && access === 'read')
        || typeof input.activeProfileId !== 'string' || !input.activeProfileId
      : typeof permissionProfile !== 'object' || permissionProfile === null) {
      throw new NativeRefusal('the standalone review has no pinned read profile for its checkout');
    }
    const { path, children } = queryNativeIndex(() => indexPath, (db) => indexedDirectThreads(db, threadId));
    const records = readSession(codexHome, codexHome, path, threadId, interval);
    const [meta] = records;
    if (!freshMetadata(meta, threadId, interval) || meta.payload.source !== 'exec' || meta.payload.cwd !== cwd
      || (meta.payload.session_id != null && meta.payload.session_id !== threadId)) {
      throw new NativeRefusal('the standalone review metadata does not match the fresh exec launch');
    }
    const turnId = verifyDirectTurn(records, interval, input, expectedPermissions);
    verifyExplorerChildren(records, children, input, interval);
    return { cause: null, proof: { threadId, turnId, role: seat, ...requested,
      reviewSha256: sha256(review), promptSha256: sha256(prompt) } };
  } catch (error) {
    return nativeFailure(error);
  }
}

function nativeFailure(error) {
  // Parsing and filesystem exceptions can contain private record bytes and absolute session paths.
  return { cause: error instanceof NativeRefusal ? error.message : 'the native session records could not be read', proof: null };
}

const childSource = (row) => row?.payload?.source?.subagent?.thread_spawn;

export function isNativeAgentPath(value) {
  return typeof value === 'string' && /^\/root\/[\w-]+$/.test(value);
}

export function verifyNativeReview({ seat, threadIds, paths, review, requested, launchedAt, exitedAt,
  expectedDispatch = /** @type {string | undefined} */ (undefined) }) {
  try {
    const [launcherThreadId] = threadIds;
    const [agentPath] = paths;
    if (threadIds.length !== 1 || !isNativeThreadId(launcherThreadId)) {
      throw new NativeRefusal('the events hold no unique native launcher thread ID');
    }
    if (paths.length !== 1 || !isNativeAgentPath(agentPath)) {
      throw new NativeRefusal('the events hold no unique logical path for the native child');
    }
    const interval = { start: timestamp(launchedAt), end: timestamp(exitedAt) };
    const codexHome = process.env.CODEX_HOME;
    const root = resolve(codexHome || join(homedir(), '.codex'));
    if (!sessionDirectory(root, [])) throw new NativeRefusal('the native session home is missing');
    const canonicalRoot = longRealpath(root);
    const { launcherPath, child } = indexedThreads(codexHome ? canonicalRoot : root, launcherThreadId, agentPath);
    const launcherRecords = readSession(root, canonicalRoot, launcherPath, launcherThreadId, interval);
    const [launcherMeta] = launcherRecords;
    if (!freshMetadata(launcherMeta, launcherThreadId, interval) || launcherMeta.payload.source !== 'exec') {
      throw new NativeRefusal('the native launcher metadata is malformed or does not match this launch');
    }
    const childId = verifySpawn(launcherRecords, interval, launcherThreadId, agentPath, seat, requested, expectedDispatch);
    if (child.id !== childId) {
      throw new NativeRefusal('the native index child does not match the launcher start activity');
    }

    const childRecords = readSession(root, canonicalRoot, child.rollout_path, childId, interval);
    const [childMeta] = childRecords;
    const spawn = childSource(childMeta);
    if (!freshMetadata(childMeta, childId, interval) || spawn?.parent_thread_id !== launcherThreadId
      || spawn.agent_path !== agentPath) {
      throw new NativeRefusal('the native child metadata is malformed or does not match the launcher and logical path');
    }
    if (spawn.agent_role !== seat) throw new NativeRefusal('the native child metadata names the wrong role');
    const settings = verifyChild(childRecords, interval, requested, review);
    return {
      cause: null,
      proof: {
        version: 1, launcherThreadId, childThreadId: childId, agentPath, role: seat,
        ...settings, reviewSha256: sha256(review),
      },
    };
  } catch (error) {
    return nativeFailure(error);
  }
}
