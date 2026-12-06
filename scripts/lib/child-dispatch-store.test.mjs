import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

const storeUrl = new URL('../../src/scripts/lib/child-dispatch-store.mjs', import.meta.url).href;
const NO_OWNER_CHECKS = typeof process.getuid !== 'function' && 'the archive refuses a platform without owner and mode checks';

function privateDirectory(t) {
  const directory = mkdtempSync(join(tmpdir(), 'child-dispatch-store-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return realpathSync.native(directory);
}

function occurrence(sendId, body, target, session = 'fixture-parent') {
  return {
    'runtime': 'codex',
    'session': session,
    'sendId': sendId,
    'operation': target === null ? 'start' : 'follow',
    'target': target,
    'body': body,
  };
}

function withProjectionLocked(directory, observe) {
  const database = new DatabaseSync(join(directory, 'records.sqlite'));
  try {
    database.exec('BEGIN IMMEDIATE');
    // Dirty a page so the fixture includes a rollback journal while the projection is locked.
    database.exec('UPDATE records SET created_at = created_at + 1');
    observe();
  } finally {
    database.close();
  }
}

function readRows(directory, databaseName, table) {
  const database = new DatabaseSync(join(directory, databaseName), { readOnly: true });
  try {
    return database.prepare('SELECT * FROM ' + table).all();
  } finally {
    database.close();
  }
}

function assertRows(rows, expected) {
  assert.equal(rows.length, expected.length, 'stored occurrence count');
  for (const [entry, bytes, bodyKind] of expected) {
    const row = rows.find(({ runtime, session, send_id }) =>
      runtime === entry.runtime && session === entry.session && send_id === entry.sendId);
    assert.ok(row, 'missing occurrence ' + entry.sendId);
    assert.ok(row.operation === entry.operation && row.target === entry.target, 'stored occurrence metadata');
    assert.ok(row.body instanceof Uint8Array && Buffer.from(row.body).equals(bytes), 'stored occurrence bytes');
    if (bodyKind !== undefined) assert.equal(row.body_kind, bodyKind, 'stored occurrence kind');
  }
}

function assertOutcome(actual, expected, message) {
  assert.ok(isDeepStrictEqual(actual, expected), message);
}

function repairInFreshProcess(directory, expectedCount, expectedState = 'complete') {
  return spawnSync(process.execPath, ['--input-type=module', '--eval', [
    "import { isDeepStrictEqual } from 'node:util';",
    'const { reconcileOccurrences } = await import(process.argv[1]);',
    'const result = reconcileOccurrences(process.argv[2]);',
    'if (!isDeepStrictEqual(result, { state: process.argv[4], inserted: Number(process.argv[3]) })) process.exitCode = 1;',
  ].join('\n'), storeUrl, directory, String(expectedCount), expectedState], { encoding: 'utf8' });
}

test('recovered child sends retain distinct occurrences and exact bytes', { skip: NO_OWNER_CHECKS }, async (t) => {
  const { recordOccurrence, reconcileOccurrences } = await import(storeUrl);
  const directory = privateDirectory(t);
  const launchBytes = Buffer.from('Start the synthetic child.');
  const followBytes = Buffer.from('Revoir le café  \r\nPuis vérifier 🪁  ');
  const launch = occurrence('fixture-launch', launchBytes.toString(), null);
  const first = occurrence('fixture-follow-one', followBytes.toString(), '/root/fixture_child');
  const second = occurrence('fixture-follow-two', followBytes.toString(), '/root/fixture_child');
  const launchRows = [[launch, launchBytes]];
  const followRows = [[first, followBytes], [second, followBytes]];

  assertOutcome(recordOccurrence(directory, launch), { state: 'recorded', inserted: 1 }, 'launch projected');
  withProjectionLocked(directory, () => {
    for (const [entry] of followRows) {
      assertOutcome(recordOccurrence(directory, entry), { state: 'pending', inserted: 0 }, 'follow-up queued');
    }
    assertRows(readRows(directory, 'queue.sqlite', 'pending'), followRows);
    assertRows(readRows(directory, 'records.sqlite', 'records'), launchRows);
  });

  const freshRepair = repairInFreshProcess(directory, 2);
  assert.equal(freshRepair.status, 0, 'fresh process repaired exactly two occurrences with a content-free result');
  assertRows(readRows(directory, 'queue.sqlite', 'pending'), []);
  assertRows(readRows(directory, 'records.sqlite', 'records'), [...launchRows, ...followRows]);

  assertOutcome(reconcileOccurrences(directory), { state: 'complete', inserted: 0 }, 'empty repair is idempotent');
  assertRows(readRows(directory, 'queue.sqlite', 'pending'), []);
  assertRows(readRows(directory, 'records.sqlite', 'records'), [...launchRows, ...followRows]);
});

test('a conflicting child send preserves its original and other senders', { skip: NO_OWNER_CHECKS }, async (t) => {
  const { recordOccurrence, reconcileOccurrences } = await import(storeUrl);
  const directory = privateDirectory(t);
  const originalBytes = Buffer.from('Keep the original assignment.');
  const siblingBytes = Buffer.from('Continue the synthetic work.');
  const original = occurrence('fixture-send', originalBytes.toString(), '/root/fixture_child');
  const sibling = occurrence('fixture-sibling', siblingBytes.toString(), '/root/fixture_child');
  const otherSender = occurrence('fixture-send', siblingBytes.toString(), '/root/fixture_child', 'fixture-other-parent');

  assertOutcome(recordOccurrence(directory, original), { state: 'recorded', inserted: 1 }, 'original projected');
  withProjectionLocked(directory, () => {
    assertOutcome(recordOccurrence(directory, sibling), { state: 'pending', inserted: 0 }, 'valid sibling queued');
    assertRows(readRows(directory, 'queue.sqlite', 'pending'), [[sibling, siblingBytes]]);
  });

  const conflict = recordOccurrence(directory, { ...original, body: siblingBytes.toString() });
  assert.ok(conflict.state === 'conflict', 'same sender and send ID with different bytes reports a conflict');
  reconcileOccurrences(directory);
  assertRows(readRows(directory, 'records.sqlite', 'records'), [[original, originalBytes], [sibling, siblingBytes]]);

  assertOutcome(recordOccurrence(directory, otherSender), { state: 'recorded', inserted: 1 }, 'another sender reused the ID');
  assertRows(readRows(directory, 'records.sqlite', 'records'), [
    [original, originalBytes],
    [sibling, siblingBytes],
    [otherSender, siblingBytes],
  ]);
});

test('redacted child sends survive projection contention without storing credentials', { skip: NO_OWNER_CHECKS }, async (t) => {
  const { recordOccurrence, reconcileOccurrences } = await import(storeUrl);
  const directory = privateDirectory(t);
  const launch = occurrence('fixture-launch', 'Initialize the synthetic store.', null);
  const launchRows = [[launch, Buffer.from(launch.body), 'exact']];
  const canary = 'DispatchPrefixFixtureB187C2D4';
  const blockedText = 'DispatchExcludedFixtureB5735C91';
  const providerToken = ['sk', canary.repeat(3)].join('-');
  const openaiKey = ['OPENAI', 'API', 'KEY'].join('_');
  const bounded = `Revoir le café 🪁\n${openaiKey}: ${canary}  `;
  const safe = Buffer.from(`Revoir le café 🪁\n${openaiKey}: [REDACTED]  `);
  const first = occurrence('fixture-redacted-one', bounded, '/root/fixture_child');
  const second = occurrence('fixture-redacted-two', bounded, '/root/fixture_child');
  const standalone = occurrence('fixture-provider', providerToken, '/root/fixture_child');
  const exact = occurrence('fixture-literal', '[REDACTED]', '/root/fixture_child');
  const prefixes = [['GITHUB', 'TOKEN'], ['DATABASE', 'PASSWORD']].map((parts) => parts.join('_'));
  const redactedRows = [
    [first, safe, 'redacted'], [second, safe, 'redacted'],
    [standalone, Buffer.from('[REDACTED]'), 'redacted'], [exact, Buffer.from('[REDACTED]'), 'exact'],
    ...prefixes.map((key, index) => [
      occurrence('fixture-prefixed-' + index, key + ': ' + canary, '/root/fixture_child'),
      Buffer.from(key + ': [REDACTED]'), 'redacted',
    ]),
  ];
  const blocked = [
    ['secret', `${blockedText}\npassword=two ${canary}`],
    ['invalid', blockedText + '\uD800'],
    ['oversize', blockedText + 'é'.repeat(32_768)],
  ];
  const assertPrivateFiles = () => {
    for (const name of readdirSync(directory)) {
      const bytes = readFileSync(join(directory, name));
      assert.ok(!bytes.includes(canary) && !bytes.includes(blockedText), 'private input absent from database and journal bytes');
    }
  };

  assertOutcome(recordOccurrence(directory, launch), { state: 'recorded', inserted: 1 }, 'harmless launch projected');
  withProjectionLocked(directory, () => {
    assert.ok(readdirSync(directory).includes('records.sqlite-journal'), 'fixture has a real rollback journal');
    for (const [entry] of redactedRows) {
      assertOutcome(recordOccurrence(directory, entry), { state: 'pending', inserted: 0 }, 'safe occurrence queued under projection lock');
    }
    assertOutcome(recordOccurrence(directory, { ...standalone, body: ['sk', canary.repeat(4)].join('-') }),
      { state: 'pending', inserted: 0 }, 'same safe representation and kind deduplicate the retry');
    assertOutcome(recordOccurrence(directory, { ...standalone, body: exact.body }),
      { state: 'conflict', inserted: 0 }, 'same display bytes with an exact kind conflict');
    for (const [reason, body] of blocked) {
      const entry = occurrence('fixture-' + reason, body, '/root/fixture_child');
      assertOutcome(recordOccurrence(directory, entry), { state: 'skipped', inserted: 0, reason }, 'content-free excluded send: ' + reason);
    }
    assertPrivateFiles();
    assertRows(readRows(directory, 'queue.sqlite', 'pending'), redactedRows);
    assertRows(readRows(directory, 'records.sqlite', 'records'), launchRows);
  });

  const repair = repairInFreshProcess(directory, redactedRows.length);
  assert.equal(repair.status, 0, 'fresh process projected each queued occurrence');
  assert.ok([repair.stdout, repair.stderr].every((output) => !output.includes(canary) && !output.includes(blockedText)),
    'repair output preserves input privacy');
  assertOutcome(reconcileOccurrences(directory), { state: 'complete', inserted: 0 }, 'second repair inserted nothing');
  assertRows(readRows(directory, 'queue.sqlite', 'pending'), []);
  assertRows(readRows(directory, 'records.sqlite', 'records'), [...launchRows, ...redactedRows]);
  assertPrivateFiles();

  const controls = [
    prefixes[0] + ':',
    openaiKey + ': ""',
    prefixes[1] + ": ''",
    'Deployment note: review the synthetic example.',
    'token',
  ];
  for (const [index, body] of controls.entries()) {
    const entry = occurrence('fixture-allowed-' + index, body, '/root/fixture_child');
    assertOutcome(recordOccurrence(directory, entry), { state: 'recorded', inserted: 1 }, 'eligible control ' + index);
  }
});

test('child dispatch replay isolates an unsafe queued row before projection', { skip: NO_OWNER_CHECKS }, async (t) => {
  const { recordOccurrence, reconcileOccurrences } = await import(storeUrl);
  const directory = privateDirectory(t);
  const launch = occurrence('fixture-launch', 'Initialize the synthetic store.', null);
  const corrupt = occurrence('fixture-corrupt', 'Keep this synthetic draft pending.', '/root/fixture_child');
  const sibling = occurrence('fixture-sibling', 'Retain the valid synthetic sibling.', '/root/fixture_child');
  const corruptCanary = 'DispatchReplayCorruptionFixture427D9';
  const corruptBytes = Buffer.from(`Review the synthetic credential: Bearer ${corruptCanary}`);
  const queuePath = join(directory, 'queue.sqlite');

  assertOutcome(recordOccurrence(directory, launch), { state: 'recorded', inserted: 1 }, 'harmless launch projected');
  withProjectionLocked(directory, () => {
    for (const entry of [corrupt, sibling]) {
      assertOutcome(recordOccurrence(directory, entry), { state: 'pending', inserted: 0 }, 'synthetic occurrence queued');
    }
    const queue = new DatabaseSync(queuePath);
    try {
      const result = queue.prepare('UPDATE pending SET body = ? WHERE runtime = ? AND session = ? AND send_id = ?')
        .run(corruptBytes, corrupt.runtime, corrupt.session, corrupt.sendId);
      assert.equal(result.changes, 1, 'corruption fixture updated one known row');
    } finally {
      queue.close();
    }
  });

  assertOutcome(reconcileOccurrences(directory), { state: 'conflict', inserted: 1 }, 'only the valid sibling repairs and the conflict remains visible');
  assertOutcome(reconcileOccurrences(directory), { state: 'conflict', inserted: 0 }, 'subsequent replay still reports the conflict');
  assertRows(readRows(directory, 'queue.sqlite', 'pending'), [[corrupt, corruptBytes, 'exact']]);
  assertRows(readRows(directory, 'records.sqlite', 'records'), [
    [launch, Buffer.from(launch.body), 'exact'], [sibling, Buffer.from(sibling.body), 'exact'],
  ]);
  for (const name of readdirSync(directory).filter((name) => name.startsWith('records.sqlite'))) {
    assert.ok(!readFileSync(join(directory, name)).includes(corruptCanary), 'unsafe queued bytes never entered the projection');
  }

  const old = privateDirectory(t);
  assertOutcome(recordOccurrence(old, launch), { state: 'recorded', inserted: 1 }, 'initialized the separate version fixture');
  withProjectionLocked(old, () => {
    assertOutcome(recordOccurrence(old, sibling), { state: 'pending', inserted: 0 }, 'version refusal fixture contains a pending row');
  });
  const oldQueue = new DatabaseSync(join(old, 'queue.sqlite'));
  try {
    oldQueue.exec('PRAGMA user_version = 1');
  } finally {
    oldQueue.close();
  }
  const files = readdirSync(old);
  const original = files.map((name) => readFileSync(join(old, name)));
  const unavailable = { state: 'failed', inserted: 0, reason: 'unavailable' };
  assertOutcome(reconcileOccurrences(old), unavailable, 'unsupported queue version refuses replay');
  assertOutcome(recordOccurrence(old, corrupt), unavailable, 'unsupported queue version refuses an incoming send');
  assert.deepEqual(readdirSync(old), files, 'version refusal leaves the file set intact');
  for (const [index, name] of files.entries()) {
    assert.ok(readFileSync(join(old, name)).equals(original[index]), 'version refusal leaves every file byte unchanged');
  }
});

test('child dispatch replay rejects redacted rows without a replacement marker', { skip: NO_OWNER_CHECKS }, async (t) => {
  const { recordOccurrence, reconcileOccurrences } = await import(storeUrl);
  const directory = privateDirectory(t);
  const launch = occurrence('fixture-launch', 'Initialize the synthetic store.', null);
  const markerless = occurrence('fixture-markerless', 'SyntheticMarkerlessCanary3E7B', '/root/fixture_child');
  const impossible = occurrence('fixture-impossible-date', 'SyntheticTimestampCanary7FDB', '/root/fixture_child');
  const sibling = occurrence('fixture-sibling', 'Retain the valid synthetic sibling.', '/root/fixture_child');
  const literal = occurrence('fixture-literal', '[REDACTED]', '/root/fixture_child');
  const keyData = 'SyntheticDecodedLookingKeyMaterial6EC52';
  const joined = Buffer.from(keyData).toString('base64');
  const wrapped = joined.slice(0, 24) + '\r\n' + joined.slice(24);
  const begin = ['-----BEGIN ', 'PRIVATE KEY', '-----'].join('');
  const end = ['-----END ', 'PRIVATE KEY', '-----'].join('');
  const key = occurrence('fixture-key', `${begin}\r\n${wrapped}\r\n${end}\r\nCopie ${joined} 🪁  `, '/root/fixture_child');
  const privateFiles = () => readdirSync(directory).map((name) => readFileSync(join(directory, name)));
  const latestDate = 8_640_000_000_000_000;
  let lockedFiles = /** @type {Buffer[]} */ ([]);

  assertOutcome(recordOccurrence(directory, launch), { state: 'recorded', inserted: 1 }, 'harmless launch projected');
  withProjectionLocked(directory, () => {
    assert.ok(readdirSync(directory).includes('records.sqlite-journal'), 'fixture has a real rollback journal');
    for (const entry of [markerless, impossible, sibling, literal, key]) {
      assertOutcome(recordOccurrence(directory, entry), { state: 'pending', inserted: 0 }, 'synthetic occurrence queued');
    }
    lockedFiles = privateFiles();
    const queue = new DatabaseSync(join(directory, 'queue.sqlite'));
    try {
      const kind = queue.prepare("UPDATE pending SET body_kind = 'redacted' WHERE send_id = ?").run(markerless.sendId);
      const time = queue.prepare('UPDATE pending SET created_at = ? WHERE send_id = ?');
      assert.equal(kind.changes, 1, 'corruption fixture relabelled one markerless row');
      assert.equal(time.run(latestDate + 1, impossible.sendId).changes, 1, 'corruption fixture gave one row an impossible date');
      assert.equal(time.run(latestDate, sibling.sendId).changes, 1, 'valid sibling has the latest representable date');
    } finally {
      queue.close();
    }
  });

  const replay = reconcileOccurrences(directory);
  assert.equal(replay.inserted, 3, 'only three valid occurrences may project');
  assertOutcome(replay, { state: 'conflict', inserted: 3 }, 'both corrupt rows remain visible as conflicts');
  const repair = repairInFreshProcess(directory, 0, 'conflict');
  assert.equal(repair.status, 0, 'fresh replay still reports the conflict without projecting more rows');
  assert.ok([repair.stdout, repair.stderr].every((output) =>
    [markerless.body, impossible.body, keyData, joined, wrapped].every((value) => !output.includes(value))),
    'replay output preserves input privacy');

  const pending = readRows(directory, 'queue.sqlite', 'pending');
  assertRows(pending, [[markerless, Buffer.from(markerless.body), 'redacted'], [impossible, Buffer.from(impossible.body), 'exact']]);
  assert.equal(pending.find((row) => row.send_id === impossible.sendId)?.created_at, latestDate + 1, 'impossible date row stays pending');
  const records = readRows(directory, 'records.sqlite', 'records');
  assertRows(records, [
    [launch, Buffer.from(launch.body), 'exact'], [sibling, Buffer.from(sibling.body), 'exact'],
    [literal, Buffer.from('[REDACTED]'), 'exact'], [key, Buffer.from('[REDACTED]\r\nCopie [REDACTED] 🪁  '), 'redacted'],
  ]);
  assert.equal(records.find((row) => row.send_id === sibling.sendId)?.created_at, latestDate, 'valid date boundary projects unchanged');
  for (const bytes of [...lockedFiles, ...privateFiles()]) {
    assert.ok([keyData, joined, wrapped].every((value) => !bytes.includes(value)), 'key data absent from database and journal bytes');
  }
  for (const name of readdirSync(directory).filter((name) => name.startsWith('records.sqlite'))) {
    const bytes = readFileSync(join(directory, name));
    assert.ok([markerless.body, impossible.body].every((value) => !bytes.includes(value)), 'corrupt rows never entered the projection');
  }
});

test('restore with only a child projection reports an archive gap', { skip: NO_OWNER_CHECKS }, async (t) => {
  const { recordOccurrence, reconcileOccurrences } = await import(storeUrl);
  const directory = privateDirectory(t);
  const empty = privateDirectory(t);
  const launch = occurrence('fixture-launch', 'Initialize the synthetic store.', null);
  const projection = join(directory, 'records.sqlite');

  assert.deepEqual(reconcileOccurrences(empty), { state: 'complete', inserted: 0 }, 'unused store has no archive gap');
  assertOutcome(recordOccurrence(directory, launch), { state: 'recorded', inserted: 1 }, 'harmless launch projected');
  const originalProjection = readFileSync(projection);
  rmSync(join(directory, 'queue.sqlite'));

  const outcome = reconcileOccurrences(directory);
  assert.deepEqual(readdirSync(directory), ['records.sqlite'], 'the primary stays absent');
  assert.ok(readFileSync(projection).equals(originalProjection), 'the surviving projection is byte-for-byte unchanged');
  assert.deepEqual(outcome, { state: 'failed', inserted: 0, reason: 'unavailable' }, 'missing primary reports an archive gap');
});
