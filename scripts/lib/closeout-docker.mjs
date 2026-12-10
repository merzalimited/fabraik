// Docker endpoint, filesystem proof and container inventory for closeout.

import { join, posix } from 'node:path';

const CONTAINER_ID = /^[0-9a-f]{64}$/;
const VANISHED = /^Error(?: response from daemon)?: No such container: ([0-9a-f]{64})$/;
// eslint-disable-next-line no-control-regex -- a path argument holding a control character is refused
const CONTROL = /[\u0000-\u001f\u007f]/;
const NON_BIND_MOUNT_TYPES = new Set(['volume', 'tmpfs', 'npipe', 'cluster', 'image']);
// Only a name this plain reaches the command line; any other, whatever Docker would accept, is refused as unreadable.
const VOLUME_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;

// These small response and shape helpers stay local so the adapter stays independent of closeout-cleanup.mjs.
const unique = (values) => [...new Set(values)];
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const completeCommand = (result) => result.status === 0 && result.stderr === '';
const completeLine = (text) => typeof text === 'string' && text.endsWith('\n') && !text.slice(0, -1).includes('\n') ? text.slice(0, -1) : null;

// Subprocess text as one report line: its first non-blank line, at most 200 characters.
function firstLine(text) {
  return (text.split('\n').map((line) => line.trimEnd()).find(Boolean) ?? '').slice(0, 200);
}

function describe(result) {
  if (result.absent) return 'not installed';
  if (result.failed) return `failed: ${result.failed}`;
  return firstLine(result.stderr) || `exit status ${result.status}`;
}

// { absent: true, verify } when Docker is missing, { failure } when it cannot be verified, or a pinned inventory.
// sources(record) returns translated host path values, including malformed ones, or an unresolved volume reason.
// volumeDevices(record) preserves the device spelling Docker printed for mount-field checks.
export function dockerSnapshot({ run, platform, home }) {
  const inspectionEnv = { ...process.env };
  const metadata = run('docker', ['context', 'inspect', '--format', '{{json .Endpoints.docker}}'], { env: inspectionEnv });
  if (metadata.absent) return { absent: true, verify: () => null };
  if (!completeCommand(metadata)) return { failure: dockerUnverifiable('endpoint inspection failed') };
  let endpoint;
  try {
    endpoint = JSON.parse(metadata.stdout);
  } catch {
    return { failure: dockerUnverifiable('endpoint metadata is unreadable') };
  }
  if (!isObject(endpoint) || typeof endpoint.Host !== 'string' || !endpoint.Host || CONTROL.test(endpoint.Host)) {
    return { failure: dockerUnverifiable('endpoint metadata is unreadable') };
  }
  const env = { ...inspectionEnv };
  delete env.DOCKER_CONTEXT;
  delete env.DOCKER_HOST;
  const proof = proveDockerFilesystem(endpoint.Host, run, platform, env, home);
  if (proof.failure) return proof;
  const command = (...args) => run('docker', ['--host', proof.host, ...args], { env });
  const finish = (records) => {
    const volumes = new Map(unique(records.flatMap(volumeNames)).map((name) => [name, readVolume(name, command)]));
    const read = (record) => volumeNames(record).map((name) => volumes.get(name)).filter((volume) => volume != null);
    return {
      records,
      verify: proof.verify,
      containerStep: (step, id) => containerStep(command, step, id),
      reinspectStopped: (ids) => reinspectStopped(command, ids),
      readsBindNames: proof.readsBindNames,
      sources: (record) => [
        ...bindSources(record).map((source) => ({ hostPath: proof.hostPath(source) })),
        ...read(record).map((volume) => volume.unresolved ? volume : { hostPath: proof.hostPath(volume.device) }),
      ],
      volumeDevices: (record) => read(record).map(({ device }) => device).filter((device) => typeof device === 'string'),
    };
  };
  const list = command('container', 'ls', '--all', '--quiet', '--no-trunc');
  if (list.status !== 0) return { failure: describe(list) };
  const ids = list.stdout.split('\n').filter(Boolean);
  if (ids.some((id) => !CONTAINER_ID.test(id))) return { failure: 'docker listed an unrecognised container ID' };
  if (!ids.length) return finish([]);
  const inspect = command('inspect', '--type', 'container', '--format', '{{json .}}', ...ids);
  if (inspect.status === undefined) return { failure: describe(inspect) };
  let gone = [];
  if (inspect.status !== 0) {
    const errors = inspect.stderr.split('\n').filter(Boolean);
    gone = errors.map((line) => VANISHED.exec(line)?.[1]);
    if (!errors.length || gone.some((id) => !ids.includes(id))) return { failure: describe(inspect) };
  }
  const expected = ids.filter((id) => !gone.includes(id));
  const records = [];
  for (const line of inspect.stdout.split('\n').filter(Boolean)) {
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      return { failure: 'docker inspect printed a line that is not JSON' };
    }
    if (!isObject(record) || !expected.includes(record.Id) || records.some(({ Id }) => Id === record.Id)) {
      return { failure: 'docker inspect printed a record for no listed container' };
    }
    records.push(record);
  }
  if (records.length !== expected.length) {
    return { failure: `docker inspect printed ${records.length} records for ${expected.length} containers` };
  }
  return finish(records);
}

/**
 * @returns {{ outcome: 'done' } | { outcome: 'vanished' } | { outcome: 'failed', description: string }}
 */
function containerStep(command, step, id) {
  const result = command(step, id);
  if (result.status === 0) return { outcome: 'done' };
  if (result.status !== undefined && VANISHED.exec(firstLine(result.stderr))?.[1] === id) return { outcome: 'vanished' };
  return { outcome: 'failed', description: describe(result) };
}

// Whether a container's processes can run, from Docker's State.Status: running, paused and restarting are live;
// created, exited and dead are stopped and hold nothing; any other or missing status is unreadable.
const LIVE_STATUSES = new Set(['running', 'paused', 'restarting']);
const STOPPED_STATUSES = new Set(['created', 'exited', 'dead']);
export function containerLiveness(record) {
  const status = record.State?.Status;
  if (LIVE_STATUSES.has(status)) return 'live';
  return STOPPED_STATUSES.has(status) ? 'stopped' : 'unreadable';
}

// Read the batch of stopped IDs in caller order, leaving out containers Docker confirms are gone.
// Return the first non-stopped state, a detail for an unverifiable read, or null when all are settled.
function reinspectStopped(command, ids) {
  const unverified = (detail) => ({ unverifiable: detail });
  const result = command('inspect', '--type', 'container', '--format', '{{json .State}}', ...ids);
  if (result.status === undefined) return unverified(describe(result));
  let gone = [];
  if (result.status !== 0) {
    const errors = result.stderr.split('\n').filter(Boolean);
    gone = errors.map((line) => VANISHED.exec(line)?.[1]);
    if (!errors.length || gone.some((id) => !ids.includes(id))) return unverified(describe(result));
  } else if (result.stderr !== '') return unverified(describe(result));
  const present = ids.filter((id) => !gone.includes(id));
  const lines = result.stdout.split('\n').filter(Boolean);
  if (lines.length !== present.length) return unverified(`docker printed ${lines.length} states for ${present.length} containers`);
  for (const [index, id] of present.entries()) {
    let state;
    try {
      state = JSON.parse(lines[index]);
    } catch {
      return unverified('docker printed a state that is not JSON');
    }
    const liveness = containerLiveness({ State: state });
    if (liveness === 'stopped') continue;
    return { id, liveness };
  }
  return null;
}

const dockerUnverifiable = (stage) => `Docker filesystem relationship is unverifiable: ${stage}`;
const fail = (stage) => ({ failure: dockerUnverifiable(stage) });
const nativeEnvironment = (env) => ({ ...(env.PATH === undefined ? {} : { PATH: env.PATH }), LC_ALL: 'C' });
// Docker Desktop reports a host path under its virtual machine's mount of the host.
const desktopHostPath = (source) => {
  if (source === '/host_mnt') return '/';
  return typeof source === 'string' && source.startsWith('/host_mnt/') ? source.slice('/host_mnt'.length) : source;
};

const isCleanPosixAbsolute = (path) =>
  posix.isAbsolute(path) && path === posix.normalize(path) && (path === '/' || !path.endsWith('/')) && !CONTROL.test(path);
const safeSocketPath = (path) => typeof path === 'string' && /^\/[A-Za-z0-9/._-]*$/.test(path) && isCleanPosixAbsolute(path);

// The user service manager's units do not inherit no_new_privs. --pipe with --wait returns the command's streams and
// exit status, oneshot makes a signal-killed command a failure, --quiet keeps systemd-run's notices out of stderr,
// --collect leaves no failed unit, --no-ask-password never prompts and --setenv keeps the parse locale.
// --expand-environment=no is omitted: it needs systemd 254 and no operand holds a $, since socket paths pass
// safeSocketPath and the rest are digits and literals.
const SERVICE_MANAGER_ROUTE = ['--user', '--pipe', '--wait', '--quiet', '--collect', '--no-ask-password',
  '--service-type=oneshot', '--setenv=LC_ALL=C', '--'];
const NO_NEW_PRIVS_REFUSAL = 'no_new_privs blocks sudo in this process and the user service manager route did not complete';

// This process's no_new_privs flag and real user from its /proc status, or null unless each appears once in its canonical form.
function processPrivilege(stdout) {
  if (typeof stdout !== 'string' || !stdout.endsWith('\n')) return null;
  const lines = stdout.slice(0, -1).split('\n');
  const only = (prefix, pattern) => {
    const matching = lines.filter((line) => line.startsWith(prefix));
    return matching.length === 1 ? pattern.exec(matching[0]) : null;
  };
  const flag = only('NoNewPrivs:', /^NoNewPrivs:\t([01])$/);
  const user = only('Uid:', /^Uid:\t(0|[1-9][0-9]*)\t[0-9]+\t[0-9]+\t[0-9]+$/);
  return flag && user ? { noNewPrivs: flag[1] === '1', uid: user[1] } : null;
}

// Socket diagnostics identify both the filesystem socket and the distinct kernel socket behind its descriptor.
function dockerListener(stdout, sockets) {
  const line = completeLine(stdout);
  if (!line) return null;
  const match = /^u_str[ \t]+LISTEN[ \t]+[0-9]+[ \t]+[0-9]+[ \t]+(\S+)[ \t]+([0-9]+)[ \t]+\*[ \t]+0[ \t]+(?:users:\((\("[A-Za-z0-9._-]+",pid=[0-9]+,fd=[0-9]+\)(?:,\("[A-Za-z0-9._-]+",pid=[0-9]+,fd=[0-9]+\))?)\)[ \t]+)?(?:(?:<->|<--|-->|---)[ \t]+)?ino:([0-9]+)[ \t]+dev:([0-9]+)\/([0-9]+)(?:[ \t]+peers:(?:[ \t]+[0-9]+)*)?[ \t]*$/.exec(line);
  if (!match || !sockets.includes(match[1])) return null;
  const [kernel, inode, printedMajor, printedMinor] = [match[2], ...match.slice(4)].map((value) => BigInt(value));
  if (kernel <= 0n || inode <= 0n || printedMajor > 0xfffn || printedMinor > 0xfffffn) return null;
  const owners = [...(match[3] ?? '').matchAll(/\("[A-Za-z0-9._-]+",pid=([0-9]+),fd=([0-9]+)\)/g)]
    .map((owner) => ({ pid: BigInt(owner[1]), fd: BigInt(owner[2]) }));
  if (owners.some(({ pid, fd }) => pid <= 0n || pid > 2147483647n || fd > 2147483647n) ||
    new Set(owners.map(({ pid }) => pid)).size !== owners.length) return null;
  owners.sort((left, right) => left.pid < right.pid ? -1 : 1);
  // ss prints the kernel's 32-bit device through libc's different major/minor encoding.
  return { kernel, inode, major: printedMinor >> 8n, minor: (printedMajor << 8n) | (printedMinor & 0xffn), owners };
}

function dockerIdentityRows(stdout, types) {
  if (typeof stdout !== 'string' || !stdout.endsWith('\n')) return null;
  const lines = stdout.slice(0, -1).split('\n');
  if (lines.length !== types.length) return null;
  const rows = [];
  for (const line of lines) {
    const row = /^([0-9]+):([0-9]+):([0-9]+):([0-9]+):(socket|directory|regular file|regular empty file)$/.exec(line);
    if (!row) return null;
    rows.push({ numbers: row.slice(1, 5).map((value) => BigInt(value)), type: row[5] });
  }
  return rows.some(({ type }, index) => types[index] === 'namespace'
    ? !['regular file', 'regular empty file'].includes(type) : type !== types[index]) ? null : rows;
}

function dockerIdentity(stdout, listener, role) {
  const rows = dockerIdentityRows(stdout,
    ['socket', 'socket', 'namespace', 'namespace', 'directory', 'directory', 'regular file', 'regular file']);
  if (!rows) return { failure: 'filesystem identity observation is unsupported or malformed' };
  const [socket, descriptor] = rows.map(({ numbers }) => numbers);
  if (socket[1] !== listener.inode) return { failure: 'filesystem socket inode does not match listener' };
  if (socket[2] !== listener.major || socket[3] !== listener.minor) return { failure: 'filesystem socket device does not match listener' };
  if (descriptor[1] !== listener.kernel) return { failure: 'socket descriptor does not match listener' };
  for (const [index, failure] of /** @type {Array<[number, string]>} */ ([
    [2, `${role} mount namespace differs from local process`],
    [4, `${role} root differs from local root`],
    [6, `${role} executable differs from resolved executable`],
  ])) {
    if (rows[index].numbers[0] !== rows[index + 1].numbers[0] || rows[index].numbers[1] !== rows[index + 1].numbers[1]) return { failure };
  }
  return { identity: rows.map(({ numbers, type }) => `${numbers.join(':')}:${type}`).join('\n') };
}

// A verifier that re-observes until the first failure or change, and from then on repeats that reason.
function latchedVerify(observe, identity) {
  /** @type {string | null} */
  let failure = null;
  return () => {
    if (!failure) {
      const current = observe();
      if (current.failure) failure = dockerUnverifiable(`native identity changed or became unreadable: ${current.failure}`);
      else if (current.identity !== identity) failure = dockerUnverifiable('native identity changed since initial observation');
    }
    return failure;
  };
}

// BSD stat's `<type>:<owner>:<device>:<inode>` rows as { type, owner }, or null unless exactly `count` complete rows.
function desktopStatRows(stdout, count) {
  if (!stdout.endsWith('\n')) return null;
  const rows = stdout.slice(0, -1).split('\n').map((line) => /^([A-Za-z ]+):([0-9]+):[0-9]+:[0-9]+$/.exec(line));
  return rows.length === count && rows.every(Boolean) ? rows.map(([, type, owner]) => ({ type, owner })) : null;
}

// The server name `docker version` printed as its one JSON string line, or null.
function desktopDaemonName(result) {
  if (!completeCommand(result)) return null;
  const line = completeLine(result.stdout);
  if (line === null) return null;
  try {
    const name = JSON.parse(line);
    return typeof name === 'string' ? name : null;
  } catch {
    return null;
  }
}

// A local Docker Desktop proof and a latched verifier. Desktop's daemon runs in a virtual machine, so this identifies
// the endpoint and compares no namespaces: the exact socket of this home, in real directories, all this user's, whose
// daemon names itself Docker Desktop. A daemon that does not answer is reported, never classified as stopped, because
// its containers' binds cannot be read without it.
function proveDesktopFilesystem(host, run, env, home) {
  const directory = join(home, '.docker');
  const socket = join(directory, 'run', 'docker.sock');
  if (host !== `unix://${socket}`) return fail('unsupported endpoint');
  const nativeEnv = nativeEnvironment(env);
  const caller = run('/usr/bin/id', ['-u'], { env: nativeEnv });
  const owner = completeCommand(caller) ? completeLine(caller.stdout) : null;
  if (!owner || !/^[0-9]+$/.test(owner)) return fail('caller identity observation did not complete cleanly');
  const socketMalformed = { failure: 'Docker Desktop socket observation is unsupported or malformed' };
  const observe = () => {
    const stat = run('/usr/bin/stat', ['-f', '%HT:%u:%d:%i', '--', directory, join(directory, 'run'), socket], { env: nativeEnv });
    const clean = completeCommand(stat);
    // A stat that fails on one path still prints the rows of the others. Desktop removes its socket on a clean stop.
    if (!clean && !(stat.status > 0 && stat.stdout)) return { failure: 'Docker Desktop socket observation did not complete cleanly' };
    const socketMissing = !clean && stat.stderr === `stat: ${socket}: stat: No such file or directory\n`;
    if (!clean && !socketMissing) return socketMalformed;
    const rows = desktopStatRows(stat.stdout, socketMissing ? 2 : 3);
    if (!rows) return socketMalformed;
    if (rows.some((row, index) => row.owner !== owner || row.type !== ['Directory', 'Directory', 'Socket'][index])) {
      return { failure: 'Docker Desktop socket is not a socket this user owns in real directories' };
    }
    const version = run('docker', ['--host', host, 'version', '--format', '{{json .Server.Platform.Name}}'], { env });
    if (version.status !== 0) {
      return { failure: `Docker Desktop daemon did not answer: ${describe(version)}; no stopped container's binds can be read without it, so run this again once it answers` };
    }
    if (socketMissing) return socketMalformed;
    const name = desktopDaemonName(version);
    if (name === null) return { failure: 'daemon identity observation is unsupported or malformed' };
    if (!name.startsWith('Docker Desktop ')) return { failure: 'daemon does not report itself as Docker Desktop' };
    return { identity: `${stat.stdout}${name}` };
  };
  const initial = observe();
  if (initial.failure) return fail(initial.failure);
  return { host, hostPath: desktopHostPath, readsBindNames: true, verify: latchedVerify(observe, initial.identity) };
}

// A local filesystem proof and a latched verifier: Linux below, Docker Desktop on macOS, every other platform refused.
// Native observation never inherits redirection variables.
function proveDockerFilesystem(host, run, platform, env, home) {
  if (platform === 'darwin') return proveDesktopFilesystem(host, run, env, home);
  const original = host.slice(7);
  if (platform !== 'linux' || !host.startsWith('unix://') || !safeSocketPath(original)) return fail('unsupported endpoint');
  const nativeEnv = nativeEnvironment(env);
  const native = (command, args) => run(command, args, { env: nativeEnv });
  const link = native('readlink', ['-e', '--', original]);
  if (!completeCommand(link)) return fail('socket path observation command did not complete cleanly');
  const socket = completeLine(link.stdout);
  if (!safeSocketPath(socket)) return fail('socket path observation is unsupported or malformed');
  const sockets = unique([original, socket]);
  const ssArgs = sockets.length === 1 ? ['-H', '-xlnpe', 'src', socket] :
    ['-H', '-xlnpe', '(', 'src', original, 'or', 'src', socket, ')'];
  const located = native('sh', ['-c', 'command -v dockerd']);
  if (!completeCommand(located)) return fail('daemon executable lookup command did not complete cleanly');
  const executable = completeLine(located.stdout);
  if (!executable || !isCleanPosixAbsolute(executable)) return fail('daemon executable observation is unsupported or malformed');
  // Command-scoped -k bypasses cached credentials without invalidating or updating the cache.
  const sudoArgs = (command, args) => ['-kn', '-u', 'root', '-g', 'root', '--', `/usr/bin/${command}`, ...args];
  // Chosen on the first privileged retry from this process's no_new_privs flag, then pinned for every recheck.
  let privileged;
  let refusal = '';
  const statArgs = ['-L', '-c', '%d:%i:%Hd:%Ld:%F', '--'];
  const observationTypes = ['socket', 'namespace', 'directory', 'regular file'];
  const callerObservation = (expected) => native('stat', [...statArgs, socket, '/proc/self/ns/mnt', '/', expected]);
  const observe = (mode, initial = false) => {
    const result = mode === 'native' ? native('ss', ssArgs) : privileged('ss', ssArgs);
    if (!completeCommand(result)) return { failure: mode === 'native'
      ? 'listener observation command did not complete cleanly' : `passwordless listener observation was unavailable${refusal}` };
    const listener = dockerListener(result.stdout, sockets);
    const ownershipFailure = { failure: 'listener ownership observation is missing, ambiguous or unsupported' };
    if (!listener) return ownershipFailure;
    if (!listener.owners.length) return initial ? { retry: true } : ownershipFailure;
    if (listener.owners.length === 2 && listener.owners[0].pid !== 1n) return ownershipFailure;
    const identities = [];
    for (const { pid, fd } of listener.owners) {
      const role = listener.owners.length === 2 && pid === 1n ? 'systemd' : 'daemon';
      const expected = role === 'systemd' ? '/usr/lib/systemd/systemd' : executable;
      let stdout;
      if (mode === 'native') {
        const stat = native('stat', [...statArgs, socket, `/proc/${pid}/fd/${fd}`,
          '/proc/self/ns/mnt', `/proc/${pid}/ns/mnt`, '/', `/proc/${pid}/root`, expected, `/proc/${pid}/exe`]);
        if (!completeCommand(stat)) return { failure: 'filesystem identity observation command did not complete cleanly' };
        stdout = stat.stdout;
      } else {
        // Caller identity must remain unprivileged: the privileged observer's namespace and root are not the caller's.
        const local = callerObservation(expected);
        if (!completeCommand(local)) return { failure: 'caller filesystem identity observation command did not complete cleanly' };
        if (!dockerIdentityRows(local.stdout, observationTypes)) return { failure: 'caller filesystem identity observation is unsupported or malformed' };
        const remote = privileged('stat', [...statArgs, `/proc/${pid}/fd/${fd}`, `/proc/${pid}/ns/mnt`, `/proc/${pid}/root`, `/proc/${pid}/exe`]);
        if (!completeCommand(remote)) return { failure: `passwordless ${role} filesystem identity observation was unavailable${refusal}` };
        if (!dockerIdentityRows(remote.stdout, observationTypes)) {
          return { failure: 'filesystem identity observation is unsupported or malformed' };
        }
        const processRows = remote.stdout.slice(0, -1).split('\n');
        stdout = local.stdout.slice(0, -1).split('\n').flatMap((row, index) => [row, processRows[index]]).join('\n') + '\n';
      }
      const observed = dockerIdentity(stdout, listener, role);
      if (observed.failure) return observed;
      identities.push(`${pid}:${fd}\n${observed.identity}`);
    }
    return { identity: `${listener.kernel}:${listener.inode}:${listener.major}:${listener.minor}\n${identities.join('\n')}` };
  };
  let mode = 'native';
  let initial = observe(mode, true);
  if (initial.retry) {
    // cat inherits this process's no_new_privs flag and user, so its own status is this process's.
    const status = native('cat', ['/proc/self/status']);
    if (!completeCommand(status)) return fail('process privilege status observation command did not complete cleanly');
    const privilege = processPrivilege(status.stdout);
    if (!privilege) return fail('process privilege status observation is unsupported or malformed');
    if (privilege.noNewPrivs) {
      const routeEnv = { ...nativeEnv, XDG_RUNTIME_DIR: `/run/user/${privilege.uid}` };
      privileged = (command, args) =>
        run('/usr/bin/systemd-run', [...SERVICE_MANAGER_ROUTE, '/usr/bin/sudo', ...sudoArgs(command, args)], { env: routeEnv });
      refusal = `: ${NO_NEW_PRIVS_REFUSAL}`;
    } else {
      privileged = (command, args) => native('/usr/bin/sudo', sudoArgs(command, args));
    }
    mode = 'privileged';
    initial = observe(mode);
  }
  if (initial.failure) return fail(initial.failure);
  return {
    host: `unix://${socket}`,
    hostPath: (source) => source,
    verify: latchedVerify(() => observe(mode), initial.identity),
  };
}

// The host paths a container record binds: Mounts and HostConfig.Mounts of type bind, and each HostConfig.Binds
// entry whose host part is a path rather than a named volume. A malformed HostConfig, list or entry, a mount whose
// Type is neither bind nor one of Docker's other mount types included, gives a null source.
function bindSources(record) {
  const sources = [];
  const fromMounts = (mounts) => {
    if (mounts == null) return;
    if (!Array.isArray(mounts)) return sources.push(null);
    for (const mount of mounts) {
      if (isObject(mount) && mount.Type === 'bind') sources.push(mount.Source);
      else if (!isObject(mount) || !NON_BIND_MOUNT_TYPES.has(mount.Type)) sources.push(null);
    }
    return undefined;
  };
  fromMounts(record.Mounts);
  if (record.HostConfig != null && !isObject(record.HostConfig)) sources.push(null);
  const binds = record.HostConfig?.Binds;
  if (binds != null && !Array.isArray(binds)) sources.push(null);
  for (const bind of Array.isArray(binds) ? binds : []) {
    if (typeof bind !== 'string') sources.push(null);
    else if (bind.startsWith('/')) sources.push(bind.split(':', 1)[0]);
  }
  fromMounts(record.HostConfig?.Mounts);
  return sources;
}

// The volume names a container record mounts: Mounts and HostConfig.Mounts of type volume, and each HostConfig.Binds
// entry whose host part is not a path. An anonymous HostConfig.Mounts volume has no Source and is read by its Name in
// Mounts. A missing or malformed name stays in the list, to be refused as unreadable.
function volumeNames(record) {
  const list = (value) => Array.isArray(value) ? value : [];
  return [
    ...list(record.Mounts).filter((mount) => isObject(mount) && mount.Type === 'volume').map(({ Name }) => Name),
    ...list(record.HostConfig?.Mounts)
      .filter((mount) => isObject(mount) && mount.Type === 'volume' && mount.Source !== undefined && mount.Source !== '')
      .map(({ Source }) => Source),
    ...list(record.HostConfig?.Binds)
      .filter((bind) => typeof bind === 'string' && !bind.startsWith('/'))
      .map((bind) => bind.split(':', 1)[0]),
  ];
}

// What `docker volume inspect` says of one mounted volume: null when its options bind no device, { device } when the
// local driver's `o` list holds bind or rbind, or { unresolved } with the reason the volume cannot be trusted.
function readVolume(name, command) {
  if (typeof name !== 'string' || !VOLUME_NAME.test(name)) return { unresolved: 'a volume name is unreadable' };
  const unreadable = (why) => ({ unresolved: `volume ${name} options could not be read: ${why}` });
  const result = command('volume', 'inspect', '--format', '{{json .}}', name);
  if (result.status !== 0) return unreadable(describe(result));
  let volume;
  try {
    volume = JSON.parse(result.stdout);
  } catch {
    return unreadable('docker printed no readable record');
  }
  const readable = isObject(volume) && volume.Name === name && typeof volume.Driver === 'string' && volume.Driver.trim() &&
    (volume.Options === null || (isObject(volume.Options) && (volume.Options.o === undefined || typeof volume.Options.o === 'string')));
  if (!readable) return unreadable('docker printed no readable record');
  const { Driver: driver, Options: options } = volume;
  if (!options?.o?.split(',').some((flag) => flag === 'bind' || flag === 'rbind')) return null;
  if (driver !== 'local') return { unresolved: `volume ${name} uses driver ${driver}, whose bind options cannot be trusted` };
  return { device: options.device };
}
