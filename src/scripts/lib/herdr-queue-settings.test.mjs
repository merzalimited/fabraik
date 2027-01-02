// herdr-queue-settings.test.mjs: the panel's settings view: seat edits, saves, settings pull requests and the scope filters. Fixtures shared with the other Herdr queue test files are in herdr-queue-fixtures.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pullDoc, called, isDisabled, loadPanel, flatText, walk, buttonsIn, labelOf, OK, HOME, panelCache, nameOf, strings, nodesOf, queueCall, ran,
  named, iconPaths, nextTurn, refreshControl, readHeader, tabsOf, SPACE_COMMANDS, viewSpec, inRepository, floorBoard,
  floorScene, SHEET_ID, nodeWithId, trackedFocused, titleOf, boardScene, moveCache, centreOf, IN_READY, handlerOf, dragOn, keyIn,
  settingsProject, settingsReadOf, readReply, settingsScene, CLAUDE_SEATS, CODEX_SEATS, SEAT_NAMES, seatProject, seatRead, controlsIn, spoken,
  control, isCurrent, press, collapsesIn, seatRows, runtimeControl, showRuntime, openSeat, FLOWGAUGE, FALLBACKS, choice, choiceProject, choiceRead,
  printed, refusedWith, choiceScene, optionName, optionsOf, actionsIn, action, ADD_REST, ADD_MAIN, openEditor,
  slimRowOf, MOCKUP, MOCKUP_SHADES, GRAPHITE_SCENE, lastCall, sizeOf, pathTo, colourOf,
  REVEAL, revealOf, focusablesIn, idsLost, revealProblems, tabWindow, over, contrast, presetScene, PAPER_SCENE, flowOf, assertInOrder } from './herdr-queue-fixtures.mjs';
/** @typedef {import('./herdr-queue-fixtures.mjs').ExecResult} ExecResult */
/** @typedef {import('./herdr-queue-fixtures.mjs').PanelHost} PanelHost */

// The panel's controls that open the Decisions view, the Floor, the Board and the Settings view over the window.
const VIEW_BUTTONS = ['fabraik-queue-open-decisions', 'fabraik-queue-open-floor', 'fabraik-queue-open-board', 'fabraik-queue-open-settings'];

const SETTINGS_OLDER = 'its Fabraik release has no settings reader; update it to read its settings here';

const commandsOf = (host, name) => ran(host).filter(({ args }) => args[1] === name);
// Every drawn line of text, its spans joined.
const linesOf = (tree) => [...walk(tree)].map(([node]) => node).filter((node) => node.kids.some((kid) => typeof kid === 'string')).map(flatText);
const problemLines = (tree) => linesOf(tree).filter((line) => line.startsWith('Problem:'));

// new behaviour
test("the Inbox's Settings control and the Settings tab open the settings view in the one overlay", async () => {
  const inbox = await loadPanel(OK);
  const settings = named(inbox.render(), 'Settings');
  assert.deepEqual([iconPaths(settings), nameOf(settings)], [['mods/workspace-chrome/settings.svg'], ''], "the Inbox's Settings control is its icon alone, named Settings");
  await inbox.click(settings);
  assert.deepEqual(inbox.overlays, [viewSpec('settings', undefined)], "the Inbox's Settings control opens the Settings view in the one keyed overlay");
  assert.deepEqual(inbox.runs.filter(([run]) => SPACE_COMMANDS.includes(run)), [], 'the control makes no space or tab');

  const host = await settingsScene(settingsReadOf());
  const tabs = tabsOf(host.render());
  assert.equal(tabs[3].click, null, 'the current tab, Settings, takes no press');
  assert.ok(labelOf(tabs[3])?.endsWith('current view'), `the Settings tab is marked current: ${labelOf(tabs[3])}`);
  assert.equal(commandsOf(host, 'settings-read').length, 1, 'opening the view reads the settings once');
  assert.deepEqual(commandsOf(host, 'settings-read')[0], queueCall('settings-read'), 'the read is settings-read with the home');
  assert.ok(strings(host.render()).includes('Everything is saved'), 'with no draft staged the header middle reads Everything is saved');

  // Refresh reads again, with no 30 second reuse of the read just made.
  await host.click(named(host.render(), 'Refresh'));
  assert.equal(commandsOf(host, 'settings-read').length, 2, 'a Refresh press reads the settings again');

  await host.click(tabsOf(host.render())[1]);
  assert.deepEqual(host.overlays, [viewSpec('floor', undefined)], 'the Floor tab opens the Floor in the same overlay');
});

// new behaviour
test('the machine scope saves the cap at once with its receipt, refuses a bad cap inline and offers Retry after a failed save', async () => {
  /** @type {() => ExecResult} */
  let reply = () => ({ code: 0, stdout: 'The cap is saved and applies at once.\n', stderr: '' });
  const host = await settingsScene(settingsReadOf({ cap: { value: 3 } }), () => reply());
  const [box] = nodesOf(host.render(), 'input');
  assert.ok(box, 'the machine scope draws the cap box');
  assert.equal(box.state.value(), '3', 'the cap box holds the cap that was read');
  assert.ok(!buttonsIn(host.render()).some((button) => /^Save\b/.test(nameOf(button))), 'the cap has no Save button');

  // A value that is neither `off` nor a whole number from 1 writes nothing and shows an inline problem.
  for (const bad of ['0', 'on', '01', '1.5', '']) {
    host.type(box, bad);
    await host.task(() => host.emit(box, 'submit'));
    assert.deepEqual(commandsOf(host, 'settings-cap'), [], `Enter on "${bad}" runs no settings-cap`);
    assert.equal(problemLines(host.render()).length, 1, `Enter on "${bad}" shows one inline Problem: note`);
  }

  // Enter saves at once and the receipt reads as the plan says.
  host.type(box, '5');
  await host.task(() => host.emit(box, 'submit'));
  assert.deepEqual(commandsOf(host, 'settings-cap'), [queueCall('settings-cap', '5')], 'Enter alone saves the cap through settings-cap');
  assert.ok(strings(host.render()).includes('Saved on this machine. Applies at once.'), 'the receipt is drawn');
  assert.deepEqual(problemLines(host.render()), [], 'a saved cap leaves no problem note');

  // A failed save names the writer's text and offers Retry, which runs the same save again.
  reply = () => ({ code: 1, stdout: '', stderr: 'This repository has Herdr turned off.\n' });
  host.type(box, 'off');
  await host.task(() => host.emit(box, 'submit'));
  assert.ok(strings(host.render()).includes('Save failed: This repository has Herdr turned off.'), `the failure is drawn: ${strings(host.render()).join(' | ')}`);
  assert.ok(!strings(host.render()).includes('Saved on this machine. Applies at once.'), 'a failed save leaves no receipt');
  reply = () => ({ code: 0, stdout: 'The cap is saved and applies at once.\n', stderr: '' });
  await host.click(named(host.render(), 'Retry'));
  assert.deepEqual(commandsOf(host, 'settings-cap').slice(1), [queueCall('settings-cap', 'off'), queueCall('settings-cap', 'off')], 'Retry saves the same cap again');
  assert.ok(strings(host.render()).includes('Saved on this machine. Applies at once.'), 'the retried save draws the receipt');
});

// new behaviour
test("Enrolled projects show each clone path and Open settings switches to that project's scope", async () => {
  const host = await settingsScene(settingsReadOf({ projects: [
    settingsProject('flowgauge', { clone: '/clones/flowgauge' }),
    settingsProject('RentCottage', { runtimes: ['codex'] }),
  ] }));
  const tree = host.render();
  assert.ok(linesOf(tree).some((line) => line.includes('/clones/flowgauge')), 'the enrolled clone path is drawn');
  assert.ok(linesOf(tree).includes('Runs Codex only.'), 'a project with one runtime says so');
  const opens = buttonsIn(tree).filter((button) => nameOf(button) === 'Open settings');
  assert.equal(opens.length, 2, 'each project has an Open settings control');
  assert.ok(buttonsIn(tree).find((button) => nameOf(button) === 'This machine')?.click === null, 'the machine scope is current at first');

  await host.click(opens[0]);
  const after = host.render();
  assert.equal(buttonsIn(after).find((button) => nameOf(button) === 'flowgauge')?.click, null, "the project's pill is now the current scope");
  assert.notEqual(buttonsIn(after).find((button) => nameOf(button) === 'This machine')?.click, null, 'the machine pill takes a press again');
  assert.ok(linesOf(after).includes('Saves to main in one commit.'), "the project's scope opens on Seats");
  assert.deepEqual(nodesOf(after, 'input'), [], "the machine scope's cap box is not drawn in a project's scope");
});

// new behaviour
test('the Settings view names each unread project, an older release and an unreadable cap as problem lines', async () => {
  const host = await settingsScene(settingsReadOf({
    cap: { problem: 'the first registered repository is not read as a project of its own' },
    projects: [
      settingsProject('flowgauge'),
      { repository: '/repos/oldie', folder: 'oldie', problem: SETTINGS_OLDER },
      { repository: '/repos/broken', folder: 'broken', problem: 'settings: the reader failed' },
    ],
  }));
  const tree = host.render();
  const lines = problemLines(tree);
  assert.equal(lines.length, 3, `one problem line each for the cap and the two unread projects: ${lines.join(' | ')}`);
  assert.ok(lines.some((line) => line.includes('the first registered repository is not read as a project of its own')), 'the unreadable cap is a problem line');
  assert.ok(lines.some((line) => line.includes('oldie') && line.includes(SETTINGS_OLDER)), 'an older release is a problem line naming the project');
  assert.ok(lines.some((line) => line.includes('broken') && line.includes('settings: the reader failed')), 'an unread project is a problem line naming the project');
  assert.deepEqual(nodesOf(tree, 'input'), [], 'no cap box is drawn for a cap that was not read');
});

const EFFORT_LABELS = ['Low', 'Medium', 'High', 'Extra high', 'Max'];

// Whether some drawn node reads `text` as one line, its spans joined.
const draws = (tree, text) => [...walk(tree)].some(([node]) => flatText(node) === text);
const contains = (node, target) => [...walk(node)].some(([found]) => found === target);
// The footer's Save, whose count the plan's copy carries: "Save <n> seat changes to main".
function saveControl(tree) {
  const found = controlsIn(tree).filter((node) => /^Save \d+ seat changes? to main$/.test(spoken(node)));
  assert.equal(found.length, 1, `exactly one Save control is drawn, found ${found.length}`);
  return found[0];
}
const turnsBox = (tree) => {
  const boxes = nodesOf(tree, 'input');
  assert.equal(boxes.length, 1, `the open editor draws one Turns box, found ${boxes.length}`);
  return boxes[0];
};
const effortsIn = (tree) => controlsIn(tree).map(spoken).filter((name) => EFFORT_LABELS.includes(name));

const chipsOf = (host, seat) => strings(seatRows(host.render()).get(seat).row).filter((text) => text === 'Changed' || text === 'Unsaved');

async function openProject(host, folder) {
  const found = controlsIn(host.render()).filter((node) => labelOf(node) === `Open settings for ${folder}`);
  assert.equal(found.length, 1, `one Open settings control for ${folder}`);
  await press(host, found[0]);
}

// new behaviour
test('seat edits across both runtimes batch into one settings-save and show working, saved and failed with Retry', async () => {
  const COMMIT = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  const SAVED = () => ({ code: 0, stdout: `${JSON.stringify({ saved: COMMIT })}\n`, stderr: '' });
  const FAILED = 'settings: main moved on while saving; nothing was saved';
  const NAMING = '2 seat changes unsaved: oracle on Claude Code and builder on Codex.';
  const CHANGES = ['seat.claude.oracle.effort=medium', 'seat.codex.builder.model_reasoning_effort=low'];
  /** @type {Promise<void> | null} */
  let gate = null;
  let reply = SAVED;
  const host = await settingsScene(seatRead(), undefined, async () => {
    if (gate !== null) await gate;
    return reply();
  });
  const stage = async (scene) => {
    await openProject(scene, 'flowgauge');
    await showRuntime(scene, 'Claude Code');
    await openSeat(scene, 'oracle');
    await press(scene, control(scene.render(), 'Medium'));
    await showRuntime(scene, 'Codex');
    await openSeat(scene, 'builder');
    await press(scene, control(scene.render(), 'Low'));
  };
  const saveCalls = (scene) => commandsOf(scene, 'settings-save');
  const changesOf = ({ program, args }) => {
    assert.deepEqual([program, ...args.slice(0, 3), ...args.slice(-2)],
      ['node', `${HOME}/mods/fabraik-queue/queue.mjs`, 'settings-save', '/repos/flowgauge', '--home', HOME], 'the save names the project and the home');
    return args.slice(3, -2).sort();
  };

  await stage(host);
  let tree = host.render();
  assert.equal(spoken(runtimeControl(tree, 'Claude Code')), 'Claude Code 1 unsaved', 'the Claude Code segment counts its draft');
  assert.equal(spoken(runtimeControl(tree, 'Codex')), 'Codex 1 unsaved', 'the Codex segment counts its draft');
  assert.ok(draws(tree, '2 unsaved in flowgauge'), 'the header middle counts the staged seats and names their project');
  assert.ok(!draws(tree, 'Everything is saved'), 'with drafts staged the header does not read Everything is saved');
  assert.ok(draws(tree, NAMING), 'the footer names the staged seats');
  assert.ok(draws(tree, 'Applies to next jobs; running jobs stay pinned.'), 'the footer carries the pinning note');
  assert.ok(!isDisabled(control(tree, 'Save 2 seat changes to main')), 'Save is on');
  assert.ok(!isDisabled(control(tree, 'Discard')), 'Discard is on');
  assert.deepEqual(saveCalls(host), [], 'nothing is saved before Save');

  // While the save runs the footer says so and both controls are off.
  /** @type {() => void} */
  let open = () => {};
  gate = new Promise((resolve) => { open = resolve; });
  const reads = commandsOf(host, 'settings-read').length;
  const saving = press(host, control(tree, 'Save 2 seat changes to main'));
  await new Promise((resolve) => { setImmediate(resolve); });
  tree = host.render();
  assert.ok(draws(tree, 'Saving to main'), 'the footer reads Saving to main while the save runs');
  assert.ok(isDisabled(saveControl(tree)) && isDisabled(control(tree, 'Discard')), 'Save and Discard are off while the save runs');
  gate = null;
  open();
  await saving;
  assert.equal(saveCalls(host).length, 1, 'one settings-save for the project, not one per runtime');
  assert.deepEqual(changesOf(saveCalls(host)[0]), CHANGES, 'the one save carries the seat of each runtime');
  tree = host.render();
  assert.ok(draws(tree, 'Saved to main as a1b2c3d'), 'the receipt names the first 7 of the commit');
  assert.ok(draws(tree, 'Everything is saved') && !draws(tree, '2 unsaved in flowgauge'), 'after the save the header middle reads Everything is saved');
  assert.equal(commandsOf(host, 'settings-read').length, reads + 1, 'a read follows the save');

  // A failed save names the writer's text, keeps the drafts, and Retry runs the same save again.
  reply = () => ({ code: 1, stdout: '', stderr: `${FAILED}\n` });
  const failing = await settingsScene(seatRead(), undefined, () => reply());
  await stage(failing);
  await press(failing, saveControl(failing.render()));
  tree = failing.render();
  assert.ok(draws(tree, `Save failed: ${FAILED}`), `the failure is drawn: ${strings(tree).join(' | ')}`);
  assert.ok(draws(tree, NAMING), 'a failed save keeps the drafts');
  assert.ok(!draws(tree, 'Saved to main as a1b2c3d'), 'a failed save draws no receipt');
  reply = SAVED;
  await press(failing, control(tree, 'Retry'));
  assert.equal(saveCalls(failing).length, 2, 'Retry runs one more save');
  assert.deepEqual(saveCalls(failing).map(changesOf), [CHANGES, CHANGES], 'Retry saves the same changes again');
  assert.ok(draws(failing.render(), 'Saved to main as a1b2c3d'), 'the retried save draws the receipt');
});

// new behaviour: what Settings has unsaved stands in a slim row under the top bar, and the Settings button counts it.
test('the Settings row under the top bar says what is unsaved, and the Settings button counts it', async () => {
  const mockup = MOCKUP.graphite;
  const host = await settingsScene(seatRead());
  Object.assign(host, GRAPHITE_SCENE, { settingsValue: { font_family: 'Fira Code' } });
  const pillsIn = (tree) => [...walk(nodeWithId(tree, 'fabraik-queue-view-tab-settings'))].map(([node]) => node)
    .filter((node) => lastCall(node, 'h') === 18);

  let tree = host.render();
  let row = slimRowOf(tree);
  assert.equal(lastCall(row, 'bg'), mockup.surface, 'the row is on surface');
  assert.equal(called(row, 'border_b').length, 1, 'the row has a bottom border');
  assert.equal(lastCall(row, 'border_color'), mockup.border, 'the row is bordered in border');
  assert.equal(sizeOf(row, 'Settings'), 14, 'the row is titled Settings at 14');
  assert.ok(pathTo(row, 'Settings').some((node) => called(node, 'font_semibold').length > 0), 'the title is semibold');
  assert.equal(colourOf(row, '|'), mockup.dim, 'a dim bar follows the title');
  assert.ok(draws(row, 'Everything is saved'), 'with no draft the row reads Everything is saved');
  assert.deepEqual(pillsIn(tree), [], 'with no draft the Settings button draws no pill');

  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  await openSeat(host, 'oracle');
  await press(host, control(host.render(), 'Medium'));
  await showRuntime(host, 'Codex');
  await openSeat(host, 'builder');
  await press(host, control(host.render(), 'Low'));
  tree = host.render();
  row = slimRowOf(tree);
  assert.ok(draws(row, '2 unsaved in flowgauge'), 'the row counts the staged seats and names their project');
  const pills = pillsIn(tree);
  assert.deepEqual(pills.map(flatText), ['2'], 'the Settings button counts the two drafts');
  const [pill] = pills;
  assert.equal(lastCall(pill, 'bg'), `${mockup.working}29`, 'the pill is tinted working');
  assert.deepEqual([...new Set([...walk(pill)].flatMap(([node]) => called(node, 'text_color')).map(([colour]) => colour))],
    [MOCKUP_SHADES.graphite.working], "the pill reads in working's shade");
});

// new behaviour
test('a Codex seat has no Turns input and says Codex seats carry no turn limit', async () => {
  const host = await settingsScene(seatRead([
    seatProject('flowgauge'),
    seatProject('RentCottage', { runtimes: ['codex'], seats: CODEX_SEATS }),
  ]));
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  for (const { seat } of CLAUDE_SEATS) {
    await openSeat(host, seat);
    const tree = host.render();
    assert.equal(collapsesIn(tree).length, 1, `${seat}: one seat is open at a time`);
    assert.equal(nodesOf(tree, 'input').length, 1, `${seat} on Claude Code has a Turns box`);
    assert.deepEqual(effortsIn(tree), EFFORT_LABELS, `${seat}: all five efforts on its model`);
    assert.ok(!draws(tree, 'Codex seats carry no turn limit.'), `${seat} on Claude Code has a turn limit`);
  }

  await showRuntime(host, 'Codex');
  for (const { seat } of CODEX_SEATS) {
    await openSeat(host, seat);
    const tree = host.render();
    assert.equal(collapsesIn(tree).length, 1, `${seat}: one seat is open at a time`);
    assert.deepEqual(nodesOf(tree, 'input'), [], `${seat} on Codex has no Turns box`);
    assert.ok(draws(tree, 'Codex seats carry no turn limit.'), `${seat} on Codex says it carries no turn limit`);
    assert.deepEqual(effortsIn(tree), EFFORT_LABELS, `${seat}: all five efforts on its model`);
    assert.ok([...walk(tree)].some(([node]) => flatText(node).startsWith('Release default: ')), `${seat}: the editor reads its release default`);
    assert.deepEqual(strings(tree).filter((text) => /\bturns\b/i.test(text)), [], `${seat}: no Codex line or label counts turns`);
  }

  await press(host, control(host.render(), 'RentCottage'));
  const tree = host.render();
  assert.ok(draws(tree, 'RentCottage runs Codex only.'), 'a project with one runtime says so in place of the runtime control');
  assert.deepEqual(controlsIn(tree).filter((node) => spoken(node).startsWith('Claude Code')), [], 'a Codex-only project draws no Claude Code control');
});

// new behaviour
test('oracle above 90 and security-reviewer above 150 refuse inline and turn Save off until fixed', async () => {
  const host = await settingsScene(seatRead());
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  // Types `value` into the open seat's Turns box and says whether it is refused: a Problem: note stands and Save is off.
  const refused = (value) => {
    host.type(turnsBox(host.render()), value);
    const tree = host.render();
    const problems = problemLines(tree).length;
    assert.equal(problems > 0, isDisabled(saveControl(tree)), `"${value}": Save is off exactly while a Problem: note stands`);
    return problems === 1;
  };

  await openSeat(host, 'oracle');
  assert.equal(turnsBox(host.render()).state.value(), '60', "the box holds oracle's saved turns");
  assert.ok(flatText(host.render()).includes('From 1 to 90.'), "oracle's range is its cap");
  assert.equal(refused('91'), true, 'oracle refuses 91');
  assert.equal(refused('90'), false, 'oracle takes 90');
  assert.equal(refused('0'), true, 'oracle refuses 0');
  assert.equal(refused('1'), false, 'oracle takes 1');

  await openSeat(host, 'security-reviewer');
  assert.ok(flatText(host.render()).includes('From 1 to 150.'), "security-reviewer's range is its cap");
  assert.equal(refused('151'), true, 'security-reviewer refuses 151');
  assert.equal(refused('91'), false, 'security-reviewer takes 91, so its cap is its own');
  assert.equal(refused('0'), true, 'security-reviewer refuses 0');
  assert.equal(refused('150'), false, 'security-reviewer takes 150');

  await openSeat(host, 'architect');
  assert.equal(refused('91'), false, 'a seat with no cap of its own takes 91');

  // A refusal left in a collapsed seat keeps Save off until it is fixed.
  await openSeat(host, 'oracle');
  assert.equal(refused('91'), true, 'oracle refuses 91 again');
  await openSeat(host, 'architect');
  assert.ok(isDisabled(saveControl(host.render())), "Save stays off while oracle's refusal stands");
  await openSeat(host, 'oracle');
  assert.equal(refused('90'), false, 'oracle takes 90');
  assert.ok(!isDisabled(saveControl(host.render())), 'Save is on once every refusal is fixed');
});

// new behaviour
test('a collapsed seat whose turns are refused keeps Save off and the footer names it', async () => {
  const SENTENCE = 'Save is off until the turns on oracle on Claude Code are fixed.';
  const host = await settingsScene(seatRead());
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  // The footer is the sibling after the scroll area, as the footer test finds it.
  const footerStrings = (tree) => {
    const [[scroll, parent]] = [...walk(tree)].filter(([node]) => called(node, 'overflow_y_scrollbar').length > 0);
    return parent.kids.slice(parent.kids.indexOf(scroll) + 1).filter((kid) => typeof kid !== 'string').flatMap((kid) => strings(kid));
  };

  await openSeat(host, 'oracle');
  host.type(turnsBox(host.render()), '91');
  await press(host, collapsesIn(host.render())[0]);
  let tree = host.render();
  assert.deepEqual(collapsesIn(tree), [], 'oracle is collapsed');
  assert.ok(isDisabled(saveControl(tree)), 'Save is off while the collapsed seat is refused');
  assert.equal(footerStrings(tree).filter((text) => text === SENTENCE).length, 1, `the footer names the seat: ${footerStrings(tree).join(' | ')}`);
  assert.deepEqual(problemLines(tree), [], 'no Problem: line is drawn while the editor is collapsed');

  await openSeat(host, 'oracle');
  host.type(turnsBox(host.render()), '90');
  tree = host.render();
  assert.ok(!footerStrings(tree).includes(SENTENCE), 'the footer no longer holds the sentence once the turns are fixed');
  assert.ok(!isDisabled(saveControl(tree)), 'Save is on once the turns are fixed');
});

// new behaviour
test('Changed marks a seat that differs from its shipped default and Changed only reads Changed only (n) with no spaces', async () => {
  const host = await settingsScene(seatRead());
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  assert.deepEqual([...seatRows(host.render()).keys()], SEAT_NAMES, 'every Claude seat is drawn, as the read lists them');
  for (const seat of SEAT_NAMES) {
    assert.deepEqual(chipsOf(host, seat), seat === 'oracle' ? ['Changed'] : [], `${seat}: Changed only where the read says it differs`);
  }

  // The filter's label is one run of text: no space and no gap between "(", the count and ")".
  const filterOf = (tree) => {
    const found = controlsIn(tree).filter((node) => spoken(node).startsWith('Changed only'));
    assert.equal(found.length, 1, `one Changed only control, found ${found.length}`);
    return found[0];
  };
  const filter = filterOf(host.render());
  assert.equal(flatText(filter), 'Changed only (1)', 'the filter reads Changed only (1) with no spaces');
  const label = [...walk(filter)].map(([node]) => node).filter((node) => flatText(node) === 'Changed only (1)').at(-1);
  assert.deepEqual(called(label, 'gap').filter(([size]) => size !== 0), [], 'no gap separates the label from its count');
  await press(host, filter);
  assert.deepEqual([...seatRows(host.render()).keys()], ['oracle'], 'Changed only lists only the changed seat');
  await press(host, filterOf(host.render()));
  assert.deepEqual([...seatRows(host.render()).keys()], SEAT_NAMES, 'pressed again, every seat is listed');

  // Unsaved marks a draft that differs from what was read, and leaves once the draft matches it again.
  await openSeat(host, 'architect');
  await press(host, control(host.render(), 'Medium'));
  assert.deepEqual(chipsOf(host, 'architect'), ['Unsaved'], 'a staged seat is Unsaved, not Changed');
  await press(host, control(host.render(), 'High'));
  assert.deepEqual(chipsOf(host, 'architect'), [], 'a draft back at its saved value is not staged');

  // The open seat reads its release default, and Reset to default stages it.
  await openSeat(host, 'oracle');
  let tree = host.render();
  const release = [...walk(tree)].map(([node]) => flatText(node)).filter((text) => text.startsWith('Release default: '));
  assert.ok(release.includes('Release default: fable, high, 90 turns'), `oracle's release default is fable, high, 90 turns: ${release.join(' | ')}`);
  assert.ok(!isDisabled(control(tree, 'Reset to default')), 'Reset is on while the seat differs from its default');
  await press(host, control(tree, 'Reset to default'));
  tree = host.render();
  assert.equal(turnsBox(tree).state.value(), '90', 'Reset puts the default turns in the box');
  assert.ok(isDisabled(control(tree, 'Reset to default')), 'Reset is off once the draft equals the default');
  assert.deepEqual(chipsOf(host, 'oracle').sort(), ['Changed', 'Unsaved'], 'the reset seat is still Changed as read and now Unsaved');

  await press(host, collapsesIn(host.render())[0]);
  tree = host.render();
  assert.deepEqual(collapsesIn(tree), [], 'Collapse closes the open seat');
  assert.deepEqual(nodesOf(tree, 'input'), [], 'with no seat open no Turns box is drawn');
});

// new behaviour
test('the save footer is drawn outside the settings scroll area', async () => {
  const host = await settingsScene(seatRead());
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  await openSeat(host, 'oracle');
  host.type(turnsBox(host.render()), '91');
  const tree = host.render();
  const scrolls = [...walk(tree)].filter(([node]) => called(node, 'overflow_y_scrollbar').length > 0);
  assert.equal(scrolls.length, 1, `the Settings view has one scroll area, found ${scrolls.length}`);
  const [[scroll, parent]] = scrolls;
  const problem = [...walk(tree)].map(([node]) => node).find((node) => flatText(node).startsWith('Problem:'));
  assert.ok(contains(scroll, collapsesIn(tree)[0]) && problem && contains(scroll, problem), 'the open editor and its inline problem scroll');
  const save = saveControl(tree);
  const discard = control(tree, 'Discard');
  assert.ok(!contains(scroll, save) && !contains(scroll, discard), 'Save and Discard are not inside the scroll area');
  const below = parent.kids.slice(parent.kids.indexOf(scroll) + 1);
  assert.ok(below.some((kid) => typeof kid !== 'string' && contains(kid, save) && contains(kid, discard)),
    'the footer holding Save and Discard is a sibling below the scroll area');
});

// Card #104 review repair. Each test drives a reviewer's failure scenario; the expected copy, bars and roles are the repair
// plan's claims and the Settings section of DESIGN-SYSTEM-VIEWS.md, its States table included. `main` is what the next
// settings-read prints, so a test moves main on between reads as another save would.
const REPAIR_COMMIT = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
// `replaced` is what main held before the save, oracle's shipped effort unless given; undefined for a save that names none.
const savedReply = (/** @type {Record<string, unknown> | undefined} */ replaced = { 'seat.claude.oracle.effort': 'high' }) => (
  { code: 0, stdout: `${JSON.stringify({ saved: REPAIR_COMMIT, replaced })}\n`, stderr: '' });
const REPAIR_FAILED = 'settings: main moved on while saving; nothing was saved';
const NOT_CONFIRMED = 'Save not confirmed: Refresh to see whether main changed before Retry.';
const ORACLE_STAGED = '1 seat change unsaved: oracle on Claude Code.';
// The flowgauge read with oracle's fields replaced by `fields`.
const withOracle = (fields) => seatRead([seatProject('flowgauge', {
  seats: [...CLAUDE_SEATS.map((seat) => (seat.seat === 'oracle' ? { ...seat, ...fields } : seat)), ...CODEX_SEATS],
})]);
// The save footer: the sibling after the view's one scroll area.
function footerOf(tree) {
  const [[scroll, parent]] = [...walk(tree)].filter(([node]) => called(node, 'overflow_y_scrollbar').length > 0);
  const [footer] = parent.kids.slice(parent.kids.indexOf(scroll) + 1).filter((kid) => typeof kid !== 'string');
  assert.ok(footer, 'the save footer is drawn');
  return footer;
}
// Whether nothing is drawn after the view's one scroll area, so no save footer.
function noSeatFooter(tree) {
  const scrolls = [...walk(tree)].filter(([node]) => called(node, 'overflow_y_scrollbar').length > 0);
  assert.equal(scrolls.length, 1, `the Settings view has one scroll area, found ${scrolls.length}`);
  const [[scroll, parent]] = scrolls;
  return parent.kids.slice(parent.kids.indexOf(scroll) + 1).every((kid) => typeof kid === 'string');
}
// The role the footer's 3 wide left bar is drawn in.
function footerBar(tree) {
  const bar = [...walk(footerOf(tree))].map(([node]) => node).find((node) => node.kind === 'div' && called(node, 'w').at(-1)?.[0] === 3);
  assert.ok(bar, 'the footer draws its 3 wide bar');
  return called(bar, 'bg').at(-1)?.[0];
}
const footerLines = (tree) => linesOf(footerOf(tree));
// The role the nearest node holding `text`, or one around it, carries for assistive technology.
function roleOf(tree, text) {
  const parents = new Map([...walk(tree)].map(([node, parent]) => [node, parent]));
  const holding = [...walk(tree)].map(([node]) => node).filter((node) => flatText(node) === text);
  const deepest = holding.find((node) => !holding.some((other) => other !== node && contains(node, other)));
  assert.ok(deepest, `"${text}" is drawn`);
  for (let node = deepest; node; node = parents.get(node)) {
    const role = called(node, 'role').at(-1)?.[0];
    if (role !== undefined) return role;
  }
  return undefined;
}
const seatSummaryOf = (host, seat) => strings(seatRows(host.render()).get(seat).row).find((text) => /\bturns$/.test(text));
async function stageOracle(host, effort = 'Medium') {
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  await openSeat(host, 'oracle');
  await press(host, control(host.render(), effort));
}
// Lets every promise already settling run on, the reads a finished one starts included, since no press awaits them.
async function settleTurns() {
  for (let turn = 0; turn < 10; turn += 1) await nextTurn();
}

// Claim A.
// new behaviour
test('a staged seat change saves only the settings the owner changed, whatever a Refresh brings', async () => {
  let main = seatRead();
  const host = await settingsScene(() => readReply(main), undefined, savedReply);
  await stageOracle(host);
  // Another save moves oracle's model on main; the owner staged only its effort.
  main = withOracle({ override: { maxTurns: 60, model: 'opus' }, changed: ['maxTurns', 'model'] });
  await press(host, refreshControl(host.render()));
  await press(host, saveControl(host.render()));
  const saves = commandsOf(host, 'settings-save');
  assert.equal(saves.length, 1, 'one save');
  assert.deepEqual(saves[0].args.slice(3, -2), ['seat.claude.oracle.effort=medium'], 'the save carries only the staged effort');
});

// Claim B.
// new behaviour
test("a seat save the panel's command limit ends unanswered reads Save not confirmed and keeps the drafts", async () => {
  const host = await settingsScene(seatRead(), undefined, () => { throw new Error('the command timed out'); });
  await stageOracle(host);
  await press(host, saveControl(host.render()));
  const tree = host.render();
  assert.ok(footerLines(tree).includes(NOT_CONFIRMED), `the footer says the save is not confirmed: ${footerLines(tree).join(' | ')}`);
  assert.ok(!footerLines(tree).some((line) => line.startsWith('Save failed:')), 'an unanswered save is not called failed');
  assert.equal(footerBar(tree), 'blocked', 'the footer takes the blocked bar');
  assert.ok(draws(tree, ORACLE_STAGED) && draws(tree, '1 unsaved in flowgauge'), 'the drafts are kept');
});

// Claim C.
// new behaviour
test('a Refresh that leaves nothing staged clears a failed save, and Retry is off while a staged seat\'s turns are refused', async () => {
  let main = seatRead();
  const failing = () => ({ code: 1, stdout: '', stderr: `${REPAIR_FAILED}\n` });
  const host = await settingsScene(() => readReply(main), undefined, failing);
  await stageOracle(host);
  await press(host, saveControl(host.render()));
  assert.ok(draws(host.render(), `Save failed: ${REPAIR_FAILED}`), 'the save failed');
  // Main catches up with the draft, so nothing is staged.
  main = withOracle({ override: { maxTurns: 60, effort: 'medium' }, changed: ['maxTurns', 'effort'] });
  await press(host, refreshControl(host.render()));
  let tree = host.render();
  assert.ok(noSeatFooter(tree), 'with nothing staged and the failure cleared, no save footer is drawn');

  // A staged seat whose turns a Refresh makes refused keeps Retry off.
  main = seatRead();
  const refused = await settingsScene(() => readReply(main), undefined, failing);
  await openProject(refused, 'flowgauge');
  await showRuntime(refused, 'Claude Code');
  await openSeat(refused, 'oracle');
  refused.type(turnsBox(refused.render()), '80');
  await press(refused, saveControl(refused.render()));
  main = withOracle({ turnCap: 70 });
  await press(refused, refreshControl(refused.render()));
  tree = refused.render();
  assert.ok(footerLines(tree).includes('Save is off until the turns on oracle on Claude Code are fixed.'), `the turns are refused: ${footerLines(tree).join(' | ')}`);
  assert.ok(isDisabled(control(tree, 'Retry')), 'Retry is off while the turns are refused');
});

// Claim E.
// new behaviour
test('a failed Refresh keeps the project\'s last read and its drafts and says Refresh failed', async () => {
  const CAUSE = 'settings: main could not be fetched from origin';
  let main = seatRead();
  const host = await settingsScene(() => readReply(main));
  await stageOracle(host);
  main = seatRead([{ repository: '/repos/flowgauge', folder: 'flowgauge', problem: CAUSE }]);
  await press(host, refreshControl(host.render()));
  const tree = host.render();
  assert.ok(linesOf(tree).some((line) => line.startsWith('Refresh failed: ') && line.includes(CAUSE)), `Refresh failed names the cause: ${linesOf(tree).join(' | ')}`);
  assert.ok(draws(tree, '1 unsaved in flowgauge'), 'the header still counts the draft');
  assert.ok(draws(tree, ORACLE_STAGED), "the project's last read and its draft are still drawn");
});

// Claim S. One settings read runs at a time: no Refresh starts a second, no save reads during a read, and a save that
// lands reads main once when it ends.
// new behaviour
test('Settings runs one read at a time: Refresh and Save are off while a read runs, Refresh is off while a save runs, and a save reads once when it ends', async () => {
  let main = seatRead();
  /** @type {Promise<void> | null} */
  let readGate = null;
  /** @type {Promise<void> | null} */
  let saveGate = null;
  /** @type {() => void} */
  let openRead = () => {};
  /** @type {() => void} */
  let openSave = () => {};
  const host = await settingsScene(async () => {
    const printed = main;
    if (readGate !== null) await readGate;
    return readReply(printed);
  }, undefined, async () => {
    if (saveGate !== null) await saveGate;
    return savedReply();
  });
  const takesNoPress = (node) => node.click === null || isDisabled(node);
  await stageOracle(host);

  readGate = new Promise((resolve) => { openRead = resolve; });
  const refreshing = host.click(refreshControl(host.render()));
  await nextTurn();
  let tree = host.render();
  const header = readHeader(tree);
  assert.ok(header.before.includes('Reading'), `the header says a read runs: ${header.before.join(' | ')}`);
  assert.equal(header.label, 'Refresh, reading now', 'Refresh is labelled as reading now');
  assert.ok(takesNoPress(refreshControl(tree)), 'Refresh takes no press while a read runs');
  assert.ok(takesNoPress(saveControl(tree)), 'Save takes no press while a read runs');
  readGate = null;
  openRead();
  await refreshing;
  await settleTurns();
  const reads = commandsOf(host, 'settings-read').length;
  assert.equal(reads, 2, 'the opening read and the Refresh');

  saveGate = new Promise((resolve) => { openSave = resolve; });
  main = withOracle({ override: { maxTurns: 60, effort: 'medium' }, changed: ['maxTurns', 'effort'] });
  const saving = press(host, saveControl(host.render()));
  await nextTurn();
  tree = host.render();
  assert.ok(takesNoPress(refreshControl(tree)), 'Refresh takes no press while a save runs');
  saveGate = null;
  openSave();
  await saving;
  await settleTurns();
  assert.equal(commandsOf(host, 'settings-read').length, reads + 1, 'the save reads main once when it ends');
  assert.equal(seatSummaryOf(host, 'oracle'), 'fable, medium, 60 turns', 'the seat shows main after the save');
});

// Claim G.
// new behaviour
test('a setting back at its release default is saved as default', async () => {
  const host = await settingsScene(seatRead(), undefined, savedReply);
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  await openSeat(host, 'oracle');
  await press(host, control(host.render(), 'Reset to default'));
  await openSeat(host, 'architect');
  await press(host, control(host.render(), 'Medium'));
  await press(host, saveControl(host.render()));
  const saves = commandsOf(host, 'settings-save');
  assert.equal(saves.length, 1, 'one save');
  assert.deepEqual(saves[0].args.slice(3, -2).sort(), ['seat.claude.architect.effort=medium', 'seat.claude.oracle.maxTurns=default'],
    "oracle's turns go back to its release default as default; architect's new effort is its value");
});

// Claim L.
// new behaviour
test("an open seat's Turns box follows a Refresh while it holds no draft", async () => {
  let main = seatRead();
  const host = await settingsScene(() => readReply(main));
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  await openSeat(host, 'oracle');
  assert.equal(turnsBox(host.render()).state.value(), '60', "the box holds oracle's saved turns");
  main = withOracle({ override: { maxTurns: 45 } });
  await press(host, refreshControl(host.render()));
  assert.equal(seatSummaryOf(host, 'oracle'), 'fable, high, 45 turns', 'the read changed the turns');
  assert.equal(turnsBox(host.render()).state.value(), '45', 'the box follows the read');
});

// Claim M.
// new behaviour
test('the cap and Turns boxes are outlined in muted, and save receipts and failures carry status and alert roles', async () => {
  const CAP_FAILED = 'This repository has Herdr turned off.';
  let capReply = () => ({ code: 0, stdout: 'The cap is saved and applies at once.\n', stderr: '' });
  const machine = await settingsScene(settingsReadOf({ cap: { value: 3 } }), () => capReply());
  const [box] = nodesOf(machine.render(), 'input');
  assert.equal(called(box, 'border_color').at(-1)?.[0], 'muted', 'the cap box is outlined in muted');
  machine.type(box, '5');
  await machine.task(() => machine.emit(box, 'submit'));
  assert.equal(roleOf(machine.render(), 'Saved on this machine. Applies at once.'), 'status', "the cap's receipt is a status");
  capReply = () => ({ code: 1, stdout: '', stderr: `${CAP_FAILED}\n` });
  machine.type(box, 'off');
  await machine.task(() => machine.emit(box, 'submit'));
  assert.equal(roleOf(machine.render(), `Save failed: ${CAP_FAILED}`), 'alert', "the cap's failure is an alert");

  const saved = await settingsScene(seatRead(), undefined, savedReply);
  await stageOracle(saved);
  assert.equal(called(turnsBox(saved.render()), 'border_color').at(-1)?.[0], 'muted', 'the Turns box is outlined in muted');
  await press(saved, saveControl(saved.render()));
  assert.equal(roleOf(saved.render(), 'Saved to main as a1b2c3d'), 'status', "the seats' receipt is a status");

  const failed = await settingsScene(seatRead(), undefined, () => ({ code: 1, stdout: '', stderr: `${REPAIR_FAILED}\n` }));
  await stageOracle(failed);
  await press(failed, saveControl(failed.render()));
  assert.equal(roleOf(failed.render(), `Save failed: ${REPAIR_FAILED}`), 'alert', "the seats' failure is an alert");

  const unanswered = await settingsScene(seatRead(), undefined, () => { throw new Error('the command timed out'); });
  await stageOracle(unanswered);
  await press(unanswered, saveControl(unanswered.render()));
  assert.equal(roleOf(unanswered.render(), NOT_CONFIRMED), 'alert', 'Save not confirmed is an alert');
});

// Claim P. A draft is what the owner changed from main; once main holds it, it is no draft, so a later move of main is
// shown as main's and stages nothing.
// new behaviour
test('a draft main confirms is dropped, so a later Refresh that moves main stages nothing and shows main\'s value', async () => {
  let main = seatRead();
  const host = await settingsScene(() => readReply(main));
  await stageOracle(host);
  host.type(turnsBox(host.render()), '50');
  // Another save puts the owner's draft on main.
  main = withOracle({ override: { maxTurns: 50, effort: 'medium' }, changed: ['maxTurns', 'effort'] });
  await press(host, refreshControl(host.render()));
  assert.ok(noSeatFooter(host.render()), 'main holds the draft, so no save footer is drawn');
  // A later save moves oracle on again.
  main = withOracle({ override: { maxTurns: 75, effort: 'low' }, changed: ['maxTurns', 'effort'] });
  await press(host, refreshControl(host.render()));
  const tree = host.render();
  assert.ok(noSeatFooter(tree), 'nothing is staged, so no save footer is drawn');
  assert.ok(draws(tree, 'Everything is saved'), 'the header reads Everything is saved');
  assert.equal(seatSummaryOf(host, 'oracle'), 'fable, low, 75 turns', "the seat shows main's values");
  assert.equal(turnsBox(tree).state.value(), '75', "the open seat's Turns box follows main");
});

// Claim W. `settings-save` prints `{"saved":"<commit>","warning":"<line>"}` for a save the writer confirmed on main and then
// failed to clean up after.
// new behaviour
test('a save confirmed with a cleanup warning shows the saved receipt and the warning as a problem note', async () => {
  const WARNING = 'settings: the private ref refs/fabraik/settings-save could not be removed';
  let main = seatRead();
  const host = await settingsScene(() => readReply(main), undefined,
    () => ({ code: 0, stdout: `${JSON.stringify({ saved: REPAIR_COMMIT, warning: WARNING })}\n`, stderr: '' }));
  await stageOracle(host);
  main = withOracle({ override: { maxTurns: 60, effort: 'medium' }, changed: ['maxTurns', 'effort'] });
  await press(host, saveControl(host.render()));
  await settleTurns();
  const tree = host.render();
  const lines = footerLines(tree);
  assert.ok(lines.includes('Saved to main as a1b2c3d'), `the footer draws the receipt: ${lines.join(' | ')}`);
  assert.ok(lines.includes(`Problem: ${WARNING}`), `the warning is a problem note under the receipt: ${lines.join(' | ')}`);
  assert.ok(lines.indexOf(`Problem: ${WARNING}`) > lines.indexOf('Saved to main as a1b2c3d'), 'the note comes after the receipt');
  assert.ok(!draws(tree, ORACLE_STAGED) && draws(tree, 'Everything is saved'), 'the saved drafts are cleared');
});

// Claim R. A Home whose roster cannot be read carries `rosterProblem`, and the clones it enrolls are missing from the read.
// new behaviour
test('an unreadable Home roster shows a problem note and keeps the projects it hid with their drafts', async () => {
  const CAUSE = 'its project roster could not be read: its output is not a project roster';
  const CLONE = '/repos/home/projects/flowgauge';
  const home = seatProject('home');
  let main = seatRead([home, seatProject('flowgauge', { repository: CLONE, clone: CLONE })]);
  const host = await settingsScene(() => readReply(main));
  await stageOracle(host);
  main = seatRead([{ ...home, rosterProblem: CAUSE }]);
  await press(host, refreshControl(host.render()));
  let tree = host.render();
  assert.ok(linesOf(tree).includes(`Refresh failed: flowgauge: ${CAUSE}`), `the hidden project says its Refresh failed: ${linesOf(tree).join(' | ')}`);
  assert.ok(draws(tree, '1 unsaved in flowgauge') && draws(tree, ORACLE_STAGED), "the hidden project's last read and its draft are kept");
  await press(host, control(tree, 'This machine'));
  tree = host.render();
  assert.ok(problemLines(tree).includes(`Problem: home: ${CAUSE}`), `the machine scope names the Home's roster problem: ${problemLines(tree).join(' | ')}`);
});

// Claim N. The Enrolled projects card shows each project's path in muted at 12: an enrolled clone's clone path, else the
// repository's own.
// new behaviour
test('every enrolled project shows its path: a clone its clone path, a registered repository its own', async () => {
  const host = await settingsScene(settingsReadOf({ projects: [
    settingsProject('flowgauge', { clone: '/clones/flowgauge' }),
    settingsProject('RentCottage'),
  ] }));
  const tree = host.render();
  for (const path of ['/clones/flowgauge', '/repos/RentCottage']) {
    const drawn = [...walk(tree)].map(([node]) => node).filter((node) => node.kids.includes(path));
    assert.equal(drawn.length, 1, `${path} is drawn once`);
    assert.deepEqual([called(drawn[0], 'text_color').at(-1)?.[0], called(drawn[0], 'text_size').at(-1)?.[0]], ['muted', 12], `${path} is muted at 12`);
  }
});

// Keys and focus (card #104, plan S5). The expectations are written by hand from the card's "Esc collapses open seat then
// closes overlay returning focus to opener" and "Tab focus trap", the preview observations, and, for Tab, the Floor sheet
// test's step table: the Decisions tab is the view's first control and an empty end stop closes the view.
const SETTINGS_OVERLAY = { view: 'settings', overlay: 'overlay-3' };
const SETTINGS_TRAP_ID = 'fabraik-queue-settings-view';
const SETTINGS_END_ID = 'fabraik-queue-settings-end';

// new behaviour
test('Esc collapses the open seat, then closes the settings overlay', async () => {
  const host = await settingsScene(seatRead(), undefined, undefined, SETTINGS_OVERLAY);
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  await openSeat(host, 'oracle');
  assert.equal(collapsesIn(host.render()).length, 1, 'oracle is open');

  await host.press('escape');
  const tree = host.render();
  assert.deepEqual(collapsesIn(tree), [], 'the first Esc collapses the open seat');
  assert.deepEqual(host.closedOverlays, [], 'and leaves the overlay open');
  const { button } = seatRows(tree).get('oracle');
  assert.equal(spoken(button), 'Edit', "the oracle row's control reads Edit again");
  assert.ok(trackedFocused(button), "the oracle row's Edit holds the keyboard");

  await host.press('escape');
  assert.deepEqual(host.closedOverlays, ['overlay-3'], 'the next Esc closes the overlay');
});

// Card #105 review repair R3e: a seat's own button, pressed, takes the keyboard to the button that replaces it, through the
// handle Esc's return uses, as Esc already does. The drawn button of each seat that holds the keyboard is read after each press.
// new behaviour
test('opening and collapsing a seat by its button keeps the keyboard on that button', async () => {
  const host = await settingsScene(seatRead(), undefined, undefined, SETTINGS_OVERLAY);
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  const seatButton = (seat) => seatRows(host.render()).get(seat).button;
  const holders = () => [...seatRows(host.render())].filter(([, { button }]) => trackedFocused(button)).map(([seat, { button }]) => `${seat}: ${spoken(button)}`);
  const seen = [];
  for (const [what, seat] of [
    ['Edit architect', 'architect'], ['Collapse architect', 'architect'], ['Edit builder', 'builder'], ['Collapse builder', 'builder'],
    ['Edit architect', 'architect'], ['Edit builder, architect still open', 'builder'],
  ]) {
    await press(host, seatButton(seat));
    seen.push(`${what} -> ${holders().join(', ') || 'no seat button'}`);
  }
  await host.press('escape');
  seen.push(`Esc -> ${holders().join(', ') || 'no seat button'}`);

  assert.deepEqual(seen, [
    'Edit architect -> architect: Collapse',
    'Collapse architect -> architect: Edit',
    'Edit builder -> builder: Collapse',
    'Collapse builder -> builder: Edit',
    'Edit architect -> architect: Collapse',
    'Edit builder, architect still open -> builder: Collapse',
    'Esc -> builder: Edit',
  ], 'after each press and the next render, the seat button that replaces the pressed one holds the keyboard');
  assert.deepEqual(host.closedOverlays, [], 'Esc collapsed the seat and left the overlay open');
});

// Card #104 review repair, claim I: a change that leaves the open seat undrawn collapses it, so Esc has no seat to collapse.
// new behaviour
test('a scope, runtime or filter change that hides the open seat collapses it, so Esc closes the overlay', async (t) => {
  const changes = /** @type {[string, (host: PanelHost) => Promise<void>][]} */ ([
    ['scope', (host) => press(host, control(host.render(), 'This machine'))],
    ['runtime', (host) => showRuntime(host, 'Codex')],
    ['filter', (host) => press(host, controlsIn(host.render()).find((node) => spoken(node).startsWith('Changed only')))],
  ]);
  for (const [name, change] of changes) {
    await t.test(name, async () => {
      const host = await settingsScene(seatRead(), undefined, undefined, SETTINGS_OVERLAY);
      await openProject(host, 'flowgauge');
      await showRuntime(host, 'Claude Code');
      await openSeat(host, 'architect');
      await change(host);
      assert.deepEqual(collapsesIn(host.render()), [], `the ${name} change hides the open seat`);
      await host.press('escape');
      assert.deepEqual(host.closedOverlays, ['overlay-3'], `after the ${name} change one Esc closes the overlay`);
    });
  }
});

// new behaviour
test('Tab and Shift-Tab wrap inside the settings view', async (t) => {
  const host = await settingsScene(settingsReadOf(), undefined, undefined, SETTINGS_OVERLAY);

  // The Floor sheet test's scripted window, repeated here so that test stays as it is: each move records its direction
  // and where focus was, then focus goes where `lands` says. A press also dispatches an action, which the window records.
  /** @type {{ focus: () => void } | null} */
  let lands = null;
  const moves = [];
  const dispatched = [];
  const moveTo = (direction) => () => { moves.push([direction, focusedName()]); assert.ok(lands, 'the test says where focus lands'); lands.focus(); };
  // @ts-expect-error a scripted window stands in for Herdr's
  globalThis.window = { focus_next: moveTo('next'), focus_prev: moveTo('prev'), dispatch_action: (name) => { dispatched.push(name); } };
  // @ts-expect-error the scripted window is removed again
  t.after(() => { delete globalThis.window; });

  const opened = host.render();
  const handleOf = (node, why) => {
    assert.ok(node, `${why} is drawn`);
    const handle = called(node, 'track_focus').at(-1)?.[0];
    assert.ok(handle && typeof handle.focus === 'function', `${why} tracks a focus handle`);
    return handle;
  };
  const container = handleOf(nodeWithId(opened, SETTINGS_TRAP_ID), 'the settings view');
  const first = handleOf(tabsOf(opened)[0], 'the Decisions tab');
  const end = handleOf(nodeWithId(opened, SETTINGS_END_ID), 'the end stop');
  const control = host.cx.focus_handle();
  const handleNames = new Map([[container, 'view'], [first, 'Decisions'], [end, 'end stop'], [control, 'control']]);
  assert.equal(handleNames.size, 4, 'the view, the Decisions tab, the end stop and a body control are four handles');
  const focusedName = () => {
    const focused = host.handles.filter((handle) => handle.is_focused());
    assert.ok(focused.length <= 1, `at most one handle holds focus, found ${focused.length}`);
    return focused.length === 0 ? 'none' : handleNames.get(focused[0]) ?? 'another handle';
  };

  // The end stop is the last child of the view, drawn after whatever its body and footer draw.
  const last = nodeWithId(opened, SETTINGS_TRAP_ID).kids.at(-1);
  assert.equal(last?.elementId, SETTINGS_END_ID, 'the last child of the view is the end stop');
  assert.deepEqual(called(last, 'tab_stop').at(-1), [true], 'the end stop is a tab stop');
  assert.deepEqual(last.kids, [], 'the end stop draws nothing');

  // A press of Tab or Shift+Tab reaches the view as the action its binding names.
  const press = (start, landsOn, keystroke) => {
    start.focus();
    moves.length = 0;
    lands = landsOn;
    const action = keystroke === 'shift-tab' ? 'fabraik-queue-settings-prev' : 'fabraik-queue-settings-next';
    const found = called(nodeWithId(host.render(), SETTINGS_TRAP_ID), 'on_action').find(([name]) => name === action);
    assert.ok(found, `the settings view handles ${action}`);
    found[1]({ action }, host.cx);
    return { moves: [...moves], focused: focusedName() };
  };

  assert.equal(focusedName(), 'view', 'opening puts focus on the settings view');
  const before = host.stopped;
  for (const [number, start, landsOn, keystroke, asked, after] of [
    [1, container, first, 'tab', [['next', 'view']], 'Decisions'],
    [2, first, control, 'tab', [['next', 'Decisions']], 'control'],
    [3, control, end, 'tab', [['next', 'control']], 'Decisions'],
    [4, first, control, 'shift-tab', [['prev', 'end stop']], 'control'],
    [5, control, first, 'shift-tab', [['prev', 'control']], 'Decisions'],
    [6, container, control, 'shift-tab', [['prev', 'end stop']], 'control'],
    [7, end, control, 'tab', [], 'Decisions'],
  ]) {
    assert.deepEqual(press(start, landsOn, keystroke), { moves: asked, focused: after }, `step ${number}: ${keystroke} from ${handleNames.get(start)}`);
  }
  assert.equal(host.stopped, before + 7, 'each press stops there, so Herdr takes no step of its own');
  assert.deepEqual(host.bindings.filter(({ context }) => context === 'FabraikQueueSettings'), [
    { keystroke: 'tab', action: 'fabraik-queue-settings-next', context: 'FabraikQueueSettings' },
    { keystroke: 'shift-tab', action: 'fabraik-queue-settings-prev', context: 'FabraikQueueSettings' },
  ], 'the settings view binds Tab and Shift+Tab to its own actions');
  assert.deepEqual(called(nodeWithId(host.render(), SETTINGS_TRAP_ID), 'key_context').at(-1), ['FabraikQueueSettings'], 'the settings view is the context those bindings name');
});

const SETTINGS_SCROLL_ID = 'fabraik-queue-settings';
// What the Settings column owes the keyboard: the rules of any scroll area, and no child shared by two seats or two choice settings.
function columnProblems(host, tree, scrolling, scene) {
  const problems = revealProblems(host, tree, scrolling, scene, SETTINGS_TRAP_ID, 'Settings');
  const childOf = (node) => scrolling.kids.findIndex((kid) => contains(kid, node));
  const addons = ['runtimes', 'herdr', 'greptile', 'docsSite', 'crossFamilyReview'];
  for (const [what, pattern] of /** @type {[string, RegExp][]} */ ([['seats', /^fabraik-queue-seat-(?:claude|codex)-(.+)$/], ['choice settings', /^fabraik-queue-choice-([A-Za-z]+)-/]])) {
    const named = new Map();
    for (const node of focusablesIn(scrolling)) {
      const found = pattern.exec(node.elementId ?? '');
      if (!found || addons.includes(found[1])) continue;
      named.set(childOf(node), new Set([...(named.get(childOf(node)) ?? []), found[1]]));
    }
    for (const [child, shared] of named) if (shared.size > 1) problems.push(`${scene}: child ${child} holds ${what} ${[...shared].join(' and ')}`);
  }
  return problems;
}

// new behaviour
test("Tab in Settings asks for the focused control's own row, and every row of the column scrolls itself into view", async (t) => {
  const tabOnto = tabWindow(t);
  const problems = [];
  // Draws the view, checks the column's rows, then presses Tab with the keyboard landing on each control of the column.
  const check = (host, scene) => {
    const tree = host.render();
    const scrolling = nodeWithId(tree, SETTINGS_SCROLL_ID);
    const found = columnProblems(host, tree, scrolling, scene);
    problems.push(...found);
    const handle = called(scrolling, 'track_scroll').at(-1)?.[0];
    if (found.length > 0 && !handle) return tree;
    for (const control of focusablesIn(scrolling)) {
      handle.requests.length = 0;
      const dispatched = tabOnto(host, tree, SETTINGS_TRAP_ID, 'fabraik-queue-settings-next', control);
      const want = scrolling.kids.findIndex((kid) => contains(kid, control));
      if (dispatched.join() !== REVEAL || JSON.stringify(handle.requests) !== JSON.stringify([want])) {
        problems.push(`${scene}: Tab onto ${control.elementId ?? control.kind} dispatched [${dispatched}] and asked ${JSON.stringify(handle.requests)}, wanted ${want}`);
      }
    }
    return tree;
  };

  // This machine, with a readable cap and two projects.
  check(await settingsScene(seatRead([seatProject('flowgauge'), seatProject('RentCottage')])), 'This machine');

  // A project scope with a seat open, a choice staged, then the filter that leaves Codex no seat to list.
  const project = await projectScene(() => choiceRead());
  await showRuntime(project, 'Claude Code');
  await openSeat(project, 'oracle');
  const before = check(project, 'a seat open');
  await pick(project, 'Wait for you', 'Always');
  problems.push(...idsLost(before, check(project, 'a choice staged')).map((line) => `a choice staged: ${line}`));
  await showRuntime(project, 'Codex');
  await press(project, controlsIn(project.render()).find((node) => spoken(node).startsWith('Changed only')));
  const none = check(project, 'Codex, changed only');
  if (!linesOf(none).includes('No Codex seat differs from its release default.')) problems.push('Codex, changed only: the sentence that no Codex seat differs is not drawn');

  // The same scope with the add-ons editor open.
  const addons = await projectScene(() => choiceRead(ADD_MAIN));
  await openEditor(addons);
  check(addons, 'the add-ons editor');

  // A failed Refresh puts its note above the column, with a project's own, and moves no row's id.
  let failing = false;
  const unread = { repository: '/repos/broken', folder: 'broken', problem: 'settings: the reader failed' };
  const failed = await settingsScene(() => (failing ? refusedWith('settings: main could not be fetched from origin') : readReply(seatRead([choiceProject(), unread]))));
  await openProject(failed, 'flowgauge');
  const clean = check(failed, 'before a failed Refresh');
  failing = true;
  await press(failed, refreshControl(failed.render()));
  const noted = check(failed, 'a failed Refresh');
  problems.push(...idsLost(clean, noted).map((line) => `a failed Refresh: ${line}`));
  for (const note of [linesOf(noted).some((line) => line.startsWith('Refresh failed: ')), linesOf(noted).includes('Problem: broken: settings: the reader failed')]) {
    if (!note) problems.push('a failed Refresh: a note above the column is not drawn');
  }

  assert.deepEqual(problems, [], 'every row asks for its own index, each Tab asks for the focused control\'s row, and no id moves');
});

// Card #105 review repair R5h: a group's pull request lines are separate rows of the column, so Tab onto one brings that
// line into view, however many the group holds.
// new behaviour
test('each pull request line of a group is its own row and scrolls itself into view', async () => {
  const GATES = [12, 3, 8];
  const ADDONS = [9, 14, 5];
  const gate = (number) => pullDoc(number, { changes: [{ key: 'waitForOwner', from: 'on-screen', to: 'when-needed' }] });
  const addon = (number) => addonPull(number, ['herdr', true, false]);
  const host = await projectScene(() => choiceRead(ADD_MAIN), {
    'settings-pulls': () => printed({ pulls: GATES.flatMap((number, at) => [gate(number), addon(ADDONS[at])]) }),
  });
  // A staged choice draws the foot of Owner gates; Add-ons always has one.
  await pick(host, 'Wait for you', 'Always');
  const tree = host.render();
  const scrolling = nodeWithId(tree, SETTINGS_SCROLL_ID);
  const problems = columnProblems(host, tree, scrolling, 'three pull requests in each group');
  const handle = called(scrolling, 'track_scroll').at(-1)?.[0];
  const viewsIn = (kid) => controlsIn(kid).map((node) => Number(/^View pull request #(\d+)$/.exec(labelOf(node) ?? spoken(node))?.[1])).filter((number) => !Number.isNaN(number));
  const rowOf = (node) => scrolling.kids.findIndex((kid) => contains(kid, node));
  const lines = [...GATES, ...ADDONS].map((number) => {
    const row = rowOf(action(tree, `View pull request #${number}`));
    handle.requests.length = 0;
    revealOf(scrolling.kids[row])?.({ action: REVEAL }, host.cx);
    return { number, rowHolds: viewsIn(scrolling.kids[row]), asksForItself: handle.requests.join() === String(row) };
  });
  // Each group's lines in the order drawn, then whether its foot stands in a later row than them all.
  const drawn = (group, foot) => ({
    order: scrolling.kids.flatMap(viewsIn).filter((number) => group.includes(number)),
    footBelow: group.every((number) => rowOf(action(tree, `View pull request #${number}`)) < rowOf(foot)),
  });
  assert.deepEqual({ problems, lines, gates: drawn(GATES, action(tree, SAVE)), addons: drawn(ADDONS, action(tree, ADD_REST)) }, {
    problems: [],
    lines: [...GATES, ...ADDONS].map((number) => ({ number, rowHolds: [number], asksForItself: true })),
    gates: { order: GATES, footBelow: true },
    addons: { order: ADDONS, footBelow: true },
  }, 'each line is a row of its own that asks for itself, in the order of the reply and above its foot');
});

// Card #105 review repair R3d: Decisions keeps Tab inside itself through the Settings view's stepping.
// new behaviour
test('Tab and Shift-Tab wrap inside Decisions', async (t) => {
  const DECISIONS_ID = 'fabraik-queue-decisions';
  const DECISIONS_END_ID = 'fabraik-queue-decisions-end';
  const host = await loadPanel(OK, { view: 'decisions', overlay: 'overlay-4' }, { lifecycle: true });
  host.setCache(panelCache([inRepository('a', 'merge', 5)]));
  await host.started();

  // The Settings test's scripted window, with the dispatch recorded among the moves so the order is asserted.
  /** @type {{ focus: () => void } | null} */
  let lands = null;
  const moves = [];
  const moveTo = (direction) => () => { moves.push([direction, focusedName()]); assert.ok(lands, 'the test says where focus lands'); lands.focus(); };
  // @ts-expect-error a scripted window stands in for Herdr's
  globalThis.window = { focus_next: moveTo('next'), focus_prev: moveTo('prev'), dispatch_action: (name) => { moves.push(['dispatch', name]); } };
  // @ts-expect-error the scripted window is removed again
  t.after(() => { delete globalThis.window; });

  const tree = host.render();
  const trap = nodeWithId(tree, DECISIONS_ID);
  assert.ok(trap, `the view is an element with the id ${DECISIONS_ID}`);
  const handleOf = (node, why) => {
    assert.ok(node, `${why} is drawn`);
    const handle = called(node, 'track_focus').at(-1)?.[0];
    assert.ok(handle && typeof handle.focus === 'function', `${why} tracks a focus handle`);
    return handle;
  };
  assert.ok(isDisabled(tabsOf(tree)[0]), "the current view's own tab takes no focus");
  const container = handleOf(nodeWithId(tree, 'fabraik-queue'), 'the view root');
  const first = handleOf(tabsOf(tree)[1], 'the Floor tab');
  const endNode = nodeWithId(tree, DECISIONS_END_ID);
  const end = handleOf(endNode, 'the end stop');
  const control = host.cx.focus_handle();
  const handleNames = new Map([[container, 'view'], [first, 'Floor'], [end, 'end stop'], [control, 'control']]);
  assert.equal(handleNames.size, 4, 'the view, the Floor tab, the end stop and a body control are four handles');
  const focusedName = () => {
    const focused = host.handles.filter((handle) => handle.is_focused());
    assert.ok(focused.length <= 1, `at most one handle holds focus, found ${focused.length}`);
    return focused.length === 0 ? 'none' : handleNames.get(focused[0]) ?? 'another handle';
  };

  // The end stop is drawn in the view, after every control of it, and draws nothing.
  const drawn = [...walk(trap)].map(([node]) => node);
  assert.ok(contains(trap, endNode), 'the end stop lies in the Decisions view');
  assert.ok(focusablesIn(trap).every((found) => drawn.indexOf(found) < drawn.indexOf(endNode)), 'the end stop follows every control of the view');
  assert.deepEqual(called(endNode, 'tab_stop').at(-1), [true], 'the end stop is a tab stop');
  assert.deepEqual(endNode.kids, [], 'the end stop draws nothing');

  const press = (start, landsOn, keystroke) => {
    start.focus();
    moves.length = 0;
    lands = landsOn;
    const action = keystroke === 'shift-tab' ? 'fabraik-queue-decisions-prev' : 'fabraik-queue-decisions-next';
    const found = called(nodeWithId(host.render(), DECISIONS_ID), 'on_action').find(([name]) => name === action);
    assert.ok(found, `the Decisions view handles ${action}`);
    found[1]({ action }, host.cx);
    return { moves: [...moves], focused: focusedName() };
  };
  const dispatch = ['dispatch', REVEAL];
  assert.equal(focusedName(), 'view', 'opening puts focus on the view');
  const before = host.stopped;
  for (const [number, start, landsOn, keystroke, asked, after] of [
    [1, container, first, 'tab', [['next', 'view'], dispatch], 'Floor'],
    [2, first, control, 'tab', [['next', 'Floor'], dispatch], 'control'],
    [3, control, end, 'tab', [['next', 'control'], dispatch], 'Floor'],
    [4, first, control, 'shift-tab', [['prev', 'end stop'], dispatch], 'control'],
    [5, control, first, 'shift-tab', [['prev', 'control'], dispatch], 'Floor'],
    [6, container, control, 'shift-tab', [['prev', 'end stop'], dispatch], 'control'],
    [7, end, control, 'tab', [dispatch], 'Floor'],
  ]) {
    assert.deepEqual(press(start, landsOn, keystroke), { moves: asked, focused: after }, `step ${number}: ${keystroke} from ${handleNames.get(start)}`);
  }
  assert.equal(host.stopped, before + 7, 'each press stops there, so Herdr takes no step of its own');
  assert.deepEqual(host.bindings.filter(({ context }) => context === 'FabraikQueueDecisions'), [
    { keystroke: 'tab', action: 'fabraik-queue-decisions-next', context: 'FabraikQueueDecisions' },
    { keystroke: 'shift-tab', action: 'fabraik-queue-decisions-prev', context: 'FabraikQueueDecisions' },
  ], 'Decisions binds Tab and Shift+Tab to its own actions');
  const after = host.render();
  assert.deepEqual(called(nodeWithId(after, DECISIONS_ID), 'key_context').at(-1), ['FabraikQueueDecisions'], 'the Decisions view is the context those bindings name');
  assert.deepEqual(called(nodeWithId(after, 'fabraik-queue'), 'key_context').at(-1), ['FabraikQueuePanel'], 'the page root keeps its own key context');
});

// Card #105 review repair R3d. Herdr keeps the keyboard on a control by its id, so two controls drawn together never share one.
// The Claude fallback draws a model toggle and an effort toggle, and the chosen model's own effort has the same id as the model.
// new behaviour
test('no two controls of the Settings view share an id, whatever is chosen', async () => {
  const repeated = (tree) => {
    const ids = controlsIn(tree).map((node) => node.elementId).filter((id) => id !== undefined);
    return [...new Set(ids.filter((id, at) => ids.indexOf(id) !== at))];
  };
  const found = {};
  for (const model of [null, ...FALLBACKS]) {
    const host = await projectScene(() => choiceRead({ claudeReviewFallback: model === null ? null : fallbackTo(model) }, OPUS_HIGH));
    found[`fallback ${model ?? 'off'}`] = repeated(host.render());
  }
  const seat = await projectScene(() => choiceRead());
  await showRuntime(seat, 'Claude Code');
  await openSeat(seat, 'oracle');
  found['a seat open'] = repeated(seat.render());
  const addons = await projectScene(() => choiceRead(ADD_MAIN));
  await openEditor(addons);
  found['the add-ons editor open'] = repeated(addons.render());
  found['This machine'] = repeated((await settingsScene(seatRead([seatProject('flowgauge'), seatProject('RentCottage')]))).render());

  assert.deepEqual(found, {
    'fallback off': [], ...Object.fromEntries(FALLBACKS.map((model) => [`fallback ${model}`, []])),
    'a seat open': [], 'the add-ons editor open': [], 'This machine': [],
  }, 'each control has an id of its own, whatever is chosen');
});

// Card #104, plan repair R2. The stand-in handle is the control the pointer focused; a press that disables or removes it
// leaves nothing holding the keyboard, so the Settings view's own handle, where opening puts it, must take it back.
// new behaviour
test('a Settings press that disables or removes its own control gives the keyboard to the Settings view', async (t) => {
  const FAILED = 'settings: main moved on while saving; nothing was saved';
  const CAP_FAILED = 'This repository has Herdr turned off.';
  let saveReply = () => OK;
  let capReply = () => ({ code: 0, stdout: 'The cap is saved and applies at once.\n', stderr: '' });
  const scene = (read) => settingsScene(read, () => capReply(), () => saveReply(), SETTINGS_OVERLAY);
  const stageOracle = async (host) => {
    await openProject(host, 'flowgauge');
    await showRuntime(host, 'Claude Code');
    await openSeat(host, 'oracle');
    await press(host, control(host.render(), 'Medium'));
  };
  const failedSave = async () => {
    saveReply = () => ({ code: 1, stdout: '', stderr: `${FAILED}\n` });
    const host = await scene(seatRead());
    await stageOracle(host);
    await press(host, saveControl(host.render()));
    return host;
  };

  // Each press: the state where its control shows, then the control to press from that state.
  const presses = /** @type {[string, () => Promise<Awaited<ReturnType<typeof settingsScene>>>, (tree: unknown) => unknown][]} */ ([
    ['Save', async () => { const host = await scene(seatRead()); await stageOracle(host); return host; }, saveControl],
    ['the seats footer Retry', failedSave, (tree) => control(tree, 'Retry')],
    ['Discard', async () => { const host = await scene(seatRead()); await stageOracle(host); return host; }, (tree) => control(tree, 'Discard')],
    ['Reset to default', async () => {
      const host = await scene(seatRead());
      await openProject(host, 'flowgauge');
      await showRuntime(host, 'Claude Code');
      await openSeat(host, 'oracle');
      return host;
    }, (tree) => control(tree, 'Reset to default')],
    ['the cap Retry', async () => {
      capReply = () => ({ code: 1, stdout: '', stderr: `${CAP_FAILED}\n` });
      const host = await scene(settingsReadOf({ cap: { value: 3 } }));
      const [box] = nodesOf(host.render(), 'input');
      host.type(box, 'off');
      await host.task(() => host.emit(box, 'submit'));
      return host;
    }, (tree) => control(tree, 'Retry')],
    ['Open settings on an Enrolled project', () => scene(seatRead()), (tree) => controlsIn(tree).find((node) => labelOf(node) === 'Open settings for flowgauge')],
  ]);
  for (const [name, setup, find] of presses) {
    await t.test(name, async () => {
      saveReply = () => OK;
      capReply = () => ({ code: 0, stdout: 'The cap is saved and applies at once.\n', stderr: '' });
      const host = await setup();
      const stand = host.cx.focus_handle();
      stand.focus();
      const target = find(host.render());
      assert.ok(target, `${name} is drawn`);
      await press(host, target);
      assert.ok(trackedFocused(nodeWithId(host.render(), SETTINGS_TRAP_ID)), `the Settings view holds the keyboard after ${name}`);
      assert.ok(!stand.is_focused(), `the control the pointer focused does not after ${name}`);
    });
  }
});

// Review routes, Owner gates and pull request lines (card #105, plan S3). Every expected text, argument list and state is
// written by hand from the plan's Visual direction and claims table and the settled preview. The stub replies are what
// `queue.mjs` prints for settings-read, settings-save, settings-pull, settings-undo and settings-pulls; `choices` is the
// reader's judgement of each offered value, so a test says by hand which way each choice goes.
const PR_MARK = 'requires protected PR + owner approval';

const NEON = { runtime: 'antigravity', model: 'gemini-4-neon-high' };
const fallbackTo = (model) => ({ runtime: 'antigravity', model });

// What changes in those choices where main holds a fallback of Claude Opus 5.5 at High.
const OPUS_HIGH = {
  fallback: [choice('claudeReviewFallback', null, 2, 'tighten'),
    ...FALLBACKS.filter((model) => model !== 'claude-opus-5-5-high').map((model) => choice('claudeReviewFallback', model, 3, 'change'))],
};

// The choice scene opened on flowgauge's scope.
async function projectScene(/** @type {() => object} */ read, /** @type {Record<string, (operands: string[]) => ExecResult | Promise<ExecResult>>} */ replies = {}) {
  const host = await choiceScene(read, replies);
  await openProject(host, 'flowgauge');
  return host;
}

function option(tree, group, label) {
  const found = optionsOf(tree, group).filter((node) => [`${group}, ${label}`, `${group}, ${label}, ${PR_MARK}`].includes(optionName(node)));
  assert.equal(found.length, 1, `exactly one "${group}, ${label}" option is drawn, found ${found.length}`);
  return found[0];
}
const pick = (host, group, label) => press(host, option(host.render(), group, label));
// Whether an option carries the marker, which its chip and its accessible name must say alike.
function isMarked(node) {
  const said = optionName(node).endsWith(`, ${PR_MARK}`);
  assert.equal(flatText(node).includes(PR_MARK), said, `${optionName(node)}: the chip and the accessible name agree`);
  return said;
}

const takesPress = (node) => node.click !== null && !isDisabled(node);
const says = (tree, text) => assert.ok(draws(tree, text), `"${text}" is drawn: ${linesOf(tree).join(' | ')}`);
const saysNot = (tree, text) => assert.ok(!flatText(tree).includes(text), `"${text}" is not drawn`);
function isSent(host, command, ...calls) {
  assert.deepEqual(commandsOf(host, command), calls.map((operands) => queueCall(command, FLOWGAUGE, ...operands)), `the ${command} commands sent`);
}
const SAVE = 'Save to main';
const OPEN = 'Open protected settings pull request';
const UNDO = 'Undo (opens protected PR)';
const SAVED_LINE = 'Saved to main as a1b2c3d';

// Claim K.
// new behaviour
test("the Claude fallback's Model and Effort compose each of the six values, and Off disables it", async () => {
  const MODEL = 'Antigravity Claude fallback model';
  const EFFORT = 'Antigravity Claude fallback effort';
  const NONE = 'No Claude pass runs on Antigravity. When a usage limit, a login failure or an outage stops Claude Code from reviewing a job Codex built, a Codex reviewer takes over automatically.';
  const cases = [
    ['Claude Opus 5.5', 'Low', 'claude-opus-5-5-low'],
    ['Claude Opus 5.5', 'Medium', 'claude-opus-5-5-medium'],
    ['Claude Opus 5.5', 'High', 'claude-opus-5-5-high'],
    ['Claude Sonnet 5.5', 'Low', 'claude-sonnet-5-5-low'],
    ['Claude Sonnet 5.5', 'Medium', 'claude-sonnet-5-5-medium'],
    ['Claude Sonnet 5.5', 'High', 'claude-sonnet-5-5-high'],
  ];
  for (const [model, effort, value] of cases) {
    const host = await projectScene(() => choiceRead(), { 'settings-pull': () => printed({ pull: 7 }) });
    let tree = host.render();
    assert.ok(isCurrent(option(tree, MODEL, 'Off')), 'with no fallback on main, Off is chosen');
    assert.deepEqual(optionsOf(tree, EFFORT), [], 'Effort is drawn only with a model');
    says(tree, NONE);

    await pick(host, MODEL, model);
    assert.ok(isCurrent(option(host.render(), EFFORT, 'Medium')), 'with no effort on main, Effort starts at Medium');
    if (effort !== 'Medium') await pick(host, EFFORT, effort);
    tree = host.render();
    assert.ok(isCurrent(option(tree, MODEL, model)) && isCurrent(option(tree, EFFORT, effort)), `${model} at ${effort} is chosen`);
    says(tree, `When a usage limit, a login failure or an outage stops Claude Code from reviewing a job Codex built, ${model} reviews it through Antigravity first. If that does not finish, a Codex reviewer takes over automatically.`);
    says(tree, `Saves as ${value}. Any change but Off requires protected PR + owner approval.`);
    says(tree, `Antigravity Claude fallback: ${value}.`);
    await press(host, action(tree, OPEN));
    isSent(host, 'settings-pull', [`claudeReviewFallback=${value}`]);
  }

  // With a fallback on main, another model keeps its effort, and Off is a tightening that takes the fallback away.
  const host = await projectScene(() => choiceRead({ claudeReviewFallback: fallbackTo('claude-opus-5-5-high') }, OPUS_HIGH),
    { 'settings-save': () => printed({ saved: REPAIR_COMMIT, undo: true }) });
  assert.ok(isCurrent(option(host.render(), MODEL, 'Claude Opus 5.5')) && isCurrent(option(host.render(), EFFORT, 'High')), "main's fallback is chosen");
  await pick(host, MODEL, 'Claude Sonnet 5.5');
  says(host.render(), 'Antigravity Claude fallback: claude-sonnet-5-5-high.');
  await pick(host, MODEL, 'Off');
  const tree = host.render();
  assert.deepEqual(optionsOf(tree, EFFORT), [], 'Off takes Effort away');
  says(tree, NONE);
  says(tree, 'Antigravity Claude fallback: Off.');
  await press(host, action(tree, SAVE));
  isSent(host, 'settings-save', ['claudeReviewFallback=off']);
  isSent(host, 'settings-pull');
});

// Claim Y.
// new behaviour
test('a supplemental reviewer choice saves directly to main and shows its commit with no Undo', async () => {
  const GROUP = 'Supplemental reviewer';
  let main = choiceRead();
  const host = await projectScene(() => main, {
    'settings-save': () => {
      main = choiceRead({ supplementalReviewer: NEON }, { supplemental: [choice('supplementalReviewer', null, 2, null)] });
      return printed({ saved: REPAIR_COMMIT });
    },
  });
  let tree = host.render();
  assert.ok(isCurrent(option(tree, GROUP, 'Default seat')), 'the default seat is chosen');
  says(tree, "The repository's own supplemental reviewer seat.");
  assert.ok(!isMarked(option(tree, GROUP, 'gemini-4-neon-high on Antigravity')), 'a choice main takes directly carries no marker');

  await pick(host, GROUP, 'gemini-4-neon-high on Antigravity');
  tree = host.render();
  says(tree, "Uses Antigravity where this machine has it, else the repository's own seat.");
  says(tree, 'Unsaved');
  says(tree, 'Saves directly to main');
  saysNot(tree, 'Tightens:');
  says(tree, 'Supplemental reviewer: gemini-4-neon-high on Antigravity.');
  assert.deepEqual(actionsIn(tree, OPEN), [], 'no pull request is offered');
  await press(host, action(tree, SAVE));
  isSent(host, 'settings-save', ['supplementalReviewer=antigravity']);
  tree = host.render();
  says(tree, SAVED_LINE);
  assert.ok(isCurrent(option(tree, GROUP, 'gemini-4-neon-high on Antigravity')), 'the saved choice is chosen');
  says(tree, 'Everything is saved');
  assert.deepEqual(actionsIn(tree, UNDO), [], 'a save that did not tighten offers no Undo');
  isSent(host, 'settings-pull');
  isSent(host, 'settings-undo');

  // A model main already names other than the default is named by its own id.
  const other = await projectScene(() => choiceRead({ supplementalReviewer: { runtime: 'antigravity', model: 'gemini-5-pro' } },
    { supplemental: [choice('supplementalReviewer', null, 2, null), choice('supplementalReviewer', 'antigravity', 2, null)] }));
  option(other.render(), GROUP, 'gemini-5-pro on Antigravity');
});

// A default runtime for fresh jobs. Every expected text is written by hand from the card's third criterion and
// the approved visual direction.
const JOBS = 'Default job runtime';
const JOBS_NOTE = 'The next fresh start reads this.';
const JOBS_KEPT = "Resumed jobs keep their runtime. A Home's setting covers the projects it runs.";
const JOBS_UNSET_HELP = `A fresh job uses its coordinator's runtime. Under Antigravity it uses Claude Code, or Codex where Claude Code is not installed. ${JOBS_KEPT}`;
const jobsHelp = (runtime, limit = '') => `A fresh job starts on ${runtime} unless that start names another runtime or model. ${limit}${JOBS_KEPT}`;
const CODEX_HELP = jobsHelp('Codex', 'A worker machine runs Claude Code jobs only. ');
const jobChoice = (value) => choice('defaultJobRuntime', value, 2, null);
const jobsRead = (value, offered, fields = {}) => choiceRead({ defaultJobRuntime: value, ...(fields.runtimes ? { runtimes: fields.runtimes } : {}) },
  { jobs: offered.map(jobChoice) }, fields);
const CODEX_ONLY = { runtimes: ['codex'], seats: CODEX_SEATS };
const jobOptions = (tree) => optionsOf(tree, JOBS).map(optionName);
const jobNames = (...labels) => labels.map((label) => `${JOBS}, ${label}`);

// new behaviour
test('776 Fresh jobs offers Default and the installed runtimes, and each choice saves directly to main', async () => {
  let main = jobsRead(null, ['claude', 'codex']);
  const host = await projectScene(() => main, {
    'settings-save': () => {
      main = jobsRead('codex', [null, 'claude']);
      return printed({ saved: REPAIR_COMMIT });
    },
  });
  let tree = host.render();
  assert.deepEqual(jobOptions(tree), jobNames('Default', 'Claude Code', 'Codex'), 'Default and the installed runtimes, in that order');
  assertInOrder(flowOf(tree), ['security-reviewer', 'Fresh jobs', JOBS_NOTE, JOBS, 'Review routes'], 'Fresh jobs sits between the seats and Review routes');
  says(tree, 'Fresh jobs');
  says(tree, JOBS_NOTE);
  assert.ok(isCurrent(option(tree, JOBS, 'Default')), 'Default is chosen');
  says(tree, JOBS_UNSET_HELP);
  assert.deepEqual(['Default', 'Claude Code', 'Codex'].map((label) => isMarked(option(tree, JOBS, label))), [false, false, false],
    'no choice needs a pull request');

  await pick(host, JOBS, 'Codex');
  tree = host.render();
  says(tree, CODEX_HELP);
  says(tree, 'Unsaved');
  says(tree, 'Saves directly to main');
  saysNot(tree, 'Tightens:');
  says(tree, 'Default job runtime: Codex.');
  assert.deepEqual(actionsIn(tree, OPEN), [], 'no pull request is offered');
  await press(host, action(tree, SAVE));
  isSent(host, 'settings-save', ['defaultJobRuntime=codex']);
  tree = host.render();
  says(tree, SAVED_LINE);
  assert.ok(isCurrent(option(tree, JOBS, 'Codex')), 'the saved choice is chosen');
  says(tree, 'Everything is saved');
  assert.deepEqual(actionsIn(tree, UNDO), [], 'the save offers no Undo');
  isSent(host, 'settings-pull');

  // Default takes the setting off main.
  const back = await projectScene(() => jobsRead('codex', [null, 'claude']), { 'settings-save': () => printed({ saved: REPAIR_COMMIT }) });
  assert.ok(isCurrent(option(back.render(), JOBS, 'Codex')), "main's runtime is chosen");
  await pick(back, JOBS, 'Default');
  await press(back, action(back.render(), SAVE));
  isSent(back, 'settings-save', ['defaultJobRuntime=default']);
  isSent(back, 'settings-pull');

  const claude = await projectScene(() => jobsRead(null, ['claude', 'codex']));
  await pick(claude, JOBS, 'Claude Code');
  says(claude.render(), jobsHelp('Claude Code'));

  const codexOnly = await projectScene(() => jobsRead(null, ['codex'], CODEX_ONLY));
  assert.deepEqual(jobOptions(codexOnly.render()), jobNames('Default', 'Codex'), 'only the installed runtime is offered');
});

// new behaviour
test('776 a reader that gives no default job runtime draws no Fresh jobs, and a Refresh drops a staged runtime it no longer offers', async () => {
  let main = jobsRead(null, ['claude', 'codex']);
  const host = await projectScene(() => main);
  await pick(host, JOBS, 'Claude Code');
  says(host.render(), '1 unsaved in flowgauge');
  main = jobsRead(null, ['codex'], CODEX_ONLY);
  await press(host, refreshControl(host.render()));
  let tree = host.render();
  assert.deepEqual(jobOptions(tree), jobNames('Default', 'Codex'), 'Claude Code is not offered');
  assert.ok(isCurrent(option(tree, JOBS, 'Default')), "main's value is chosen");
  says(tree, 'Everything is saved');
  saysNot(tree, 'Unsaved');
  assert.deepEqual(actionsIn(tree, SAVE), [], 'nothing is left to save');

  // A staged runtime the Refresh still offers stays.
  let kept = jobsRead(null, ['claude', 'codex']);
  const still = await projectScene(() => kept);
  await pick(still, JOBS, 'Claude Code');
  kept = jobsRead(null, ['claude'], { runtimes: ['claude'], seats: CLAUDE_SEATS });
  await press(still, refreshControl(still.render()));
  tree = still.render();
  assert.deepEqual(jobOptions(tree), jobNames('Default', 'Claude Code'), 'the Refresh was read');
  assert.ok(isCurrent(option(tree, JOBS, 'Claude Code')), 'the staged runtime stays chosen');
  says(tree, '1 unsaved in flowgauge');
  action(tree, SAVE);

  // A reader from before the setting gives no value or choice for it.
  const older = await projectScene(() => choiceRead());
  tree = older.render();
  says(tree, 'Review routes');
  says(tree, 'Owner gates');
  says(tree, 'Add-ons');
  saysNot(tree, 'Fresh jobs');
  saysNot(tree, JOBS);
});

// Claim L, protected.
// new behaviour
test('a tightening saves to main and offers Undo, which opens a pull request and shows it pending', async () => {
  let main = choiceRead();
  /** @type {() => void} */
  let openSave = () => {};
  const saveGate = new Promise((resolve) => { openSave = () => resolve(undefined); });
  const host = await projectScene(() => main, {
    'settings-save': async () => {
      await saveGate;
      main = choiceRead({ planApproval: true }, { plan: [choice('planApproval', false, 3, 'loosen')] });
      return printed({ saved: REPAIR_COMMIT, undo: true });
    },
    'settings-undo': () => printed({ pull: 7 }),
    'settings-pulls': (operands) => printed({ pulls: operands.includes('7') ? [pullDoc(7, { changes: [{ key: 'planApproval', from: true, to: false }] })] : [] }),
  });
  await pick(host, 'Plan approval', 'Required');
  let tree = host.render();
  says(tree, 'Each plan waits for your approval before anything is built.');
  says(tree, 'Tightens: saves directly to main');
  says(tree, 'Plan approval: Required.');
  assert.deepEqual(actionsIn(tree, OPEN), [], 'a tightening offers no pull request');

  const saving = press(host, action(tree, SAVE));
  await nextTurn();
  tree = host.render();
  says(tree, 'Saving to main');
  assert.ok(!takesPress(refreshControl(tree)), 'Refresh is off while the save runs');
  openSave();
  await saving;
  isSent(host, 'settings-save', ['planApproval=true']);
  isSent(host, 'settings-pull');
  tree = host.render();
  says(tree, SAVED_LINE);
  assert.equal(roleOf(tree, SAVED_LINE), 'status', 'the receipt is a status');
  saysNot(tree, 'Undo restores');
  assert.ok(isCurrent(option(tree, 'Plan approval', 'Required')), 'the saved choice is chosen');

  await press(host, action(tree, UNDO));
  isSent(host, 'settings-undo', [REPAIR_COMMIT]);
  assert.deepEqual(commandsOf(host, 'settings-pulls').at(-1), queueCall('settings-pulls', FLOWGAUGE, '7'), 'the opened pull request is read by its number');
  tree = host.render();
  says(tree, 'Pull request #7 opened — Pending (awaiting owner approval). Applied once read back from main.');
  says(tree, 'Plan approval: Required to Off.');
  assert.deepEqual(actionsIn(tree, UNDO), [], 'Undo is not offered again once its pull request is open');
  await press(host, action(tree, 'View pull request #7'));
  assert.deepEqual(host.opened, ['https://github.com/standin/settings/pull/7'], 'the link opens the pull request');

  // A save whose reply names no undo offers none, whatever direction the choice had.
  let plainMain = choiceRead();
  const plain = await projectScene(() => plainMain, {
    'settings-save': () => {
      plainMain = choiceRead({ planApproval: true }, { plan: [choice('planApproval', false, 3, 'loosen')] });
      return printed({ saved: REPAIR_COMMIT });
    },
  });
  await pick(plain, 'Plan approval', 'Required');
  await press(plain, action(plain.render(), SAVE));
  says(plain.render(), SAVED_LINE);
  assert.deepEqual(actionsIn(plain.render(), UNDO), [], 'no Undo without `undo` in the reply');
});

// Claim M, protected.
// new behaviour
test('a loosening opens a protected pull request and never a save, and is marked before it is chosen', async () => {
  const WAIT = 'Wait for you';
  const PENDING = 'Pull request #7 opened — Pending (awaiting owner approval). Applied once read back from main.';
  let opened = false;
  /** @type {() => void} */
  let openRead = () => {};
  const readGate = new Promise((resolve) => { openRead = () => resolve(undefined); });
  const host = await projectScene(() => choiceRead(), {
    'settings-pull': () => { opened = true; return printed({ pull: 7 }); },
    'settings-pulls': async () => {
      if (!opened) return printed({ pulls: [] });
      await readGate;
      return printed({ pulls: [pullDoc(7, { changes: [{ key: 'waitForOwner', from: 'on-screen', to: 'when-needed' }] })] });
    },
  });
  let tree = host.render();
  assert.deepEqual(['Always', 'On screen', 'When needed'].map((label) => isMarked(option(tree, WAIT, label))), [false, false, true],
    'only the loosening is marked, before anything is chosen');
  assert.deepEqual(['Off', 'Claude Opus 5.5', 'Claude Sonnet 5.5'].map((label) => isMarked(option(tree, 'Antigravity Claude fallback model', label))), [false, true, true],
    'each fallback model is marked and Off is not');

  await pick(host, WAIT, 'When needed');
  tree = host.render();
  says(tree, 'A card merges on its evidence unless a wait reason holds.');
  says(tree, 'Loosens: requires your approval');
  says(tree, 'Wait for you: When needed.');
  assert.deepEqual(actionsIn(tree, SAVE), [], 'no save is offered for a loosening');
  const opening = press(host, action(tree, OPEN));
  await settleTurns();
  isSent(host, 'settings-pull', ['waitForOwner=when-needed']);
  tree = host.render();
  says(tree, 'Opening the pull request');
  assert.ok(!takesPress(refreshControl(tree)), 'Refresh is off until the read after the opening lands');
  openRead();
  await opening;
  tree = host.render();
  saysNot(tree, 'Opening the pull request');
  says(tree, PENDING);
  says(tree, 'Wait for you: On screen to When needed.');
  assert.ok(isCurrent(option(tree, WAIT, 'On screen')), "the choice shows main's value until it is applied");
  says(tree, 'Everything is saved');

  // The same key chosen again says another pull request already proposes it.
  await pick(host, WAIT, 'When needed');
  says(host.render(), 'Pull request #7 already proposes a change to this. Opening another leaves both waiting.');
  isSent(host, 'settings-save');

  // Another fallback in place of the one on main is a change, not a loosening.
  const changed = await projectScene(() => choiceRead({ claudeReviewFallback: fallbackTo('claude-opus-5-5-high') }, OPUS_HIGH));
  assert.deepEqual(['Claude Opus 5.5', 'Claude Sonnet 5.5'].map((label) => isMarked(option(changed.render(), 'Antigravity Claude fallback model', label))), [false, true],
    'the model main holds is not marked');
  await pick(changed, 'Antigravity Claude fallback model', 'Claude Sonnet 5.5');
  says(changed.render(), 'Changes the fallback: requires your approval');
  action(changed.render(), OPEN);

  // The reader judges: where its tiers are the other way round, the panel follows them.
  const inverted = await projectScene(() => choiceRead({}, {
    wait: [choice('waitForOwner', 'always', 3, 'loosen'), choice('waitForOwner', 'when-needed', 2, 'tighten')],
  }), { 'settings-pull': () => printed({ pull: 7 }), 'settings-save': () => printed({ saved: REPAIR_COMMIT }) });
  assert.deepEqual(['Always', 'On screen', 'When needed'].map((label) => isMarked(option(inverted.render(), WAIT, label))), [true, false, false],
    "the marker follows the reader's tier");
  await pick(inverted, WAIT, 'When needed');
  says(inverted.render(), 'Tightens: saves directly to main');
  action(inverted.render(), SAVE);
  await pick(inverted, WAIT, 'Always');
  says(inverted.render(), 'Loosens: requires your approval');
  await press(inverted, action(inverted.render(), OPEN));
  isSent(inverted, 'settings-pull', ['waitForOwner=always']);
  isSent(inverted, 'settings-save');
});

// Claim N.
// new behaviour
test('a mixed group saves what main takes first and keeps the rest staged', async () => {
  let main = choiceRead({ waitForOwner: 'when-needed', planApproval: true }, {
    wait: [choice('waitForOwner', 'always', 2, 'tighten'), choice('waitForOwner', 'on-screen', 2, 'tighten')],
    plan: [choice('planApproval', false, 3, 'loosen')],
  });
  const host = await projectScene(() => main, {
    'settings-save': () => {
      main = choiceRead({ waitForOwner: 'always', planApproval: true }, {
        wait: [choice('waitForOwner', 'on-screen', 3, 'loosen'), choice('waitForOwner', 'when-needed', 3, 'loosen')],
        plan: [choice('planApproval', false, 3, 'loosen')],
      });
      return printed({ saved: REPAIR_COMMIT, undo: true });
    },
    'settings-pull': () => printed({ pull: 7 }),
  });
  await pick(host, 'Plan approval', 'Off');
  await pick(host, 'Wait for you', 'Always');
  let tree = host.render();
  says(tree, '2 unsaved in flowgauge');
  says(tree, 'Tightens: saves directly to main');
  says(tree, 'Wait for you: Always.');
  says(tree, 'Plan approval needs your approval, so it stays here and goes by pull request next.');
  assert.deepEqual(actionsIn(tree, OPEN), [], 'one action at a time: the save goes first');

  await press(host, action(tree, SAVE));
  isSent(host, 'settings-save', ['waitForOwner=always']);
  isSent(host, 'settings-pull');
  tree = host.render();
  says(tree, SAVED_LINE);
  saysNot(tree, 'Undo restores');
  assert.ok(isCurrent(option(tree, 'Plan approval', 'Off')), 'the held choice stays staged');
  says(tree, '1 unsaved in flowgauge');
  says(tree, 'Loosens: requires your approval');
  says(tree, 'Plan approval: Off.');
  await press(host, action(tree, OPEN));
  isSent(host, 'settings-pull', ['planApproval=false']);
  isSent(host, 'settings-save', ['waitForOwner=always']);

  // Two choices main takes go in one save in the group's own order, not the order pressed.
  const both = await projectScene(() => choiceRead(), { 'settings-save': () => printed({ saved: REPAIR_COMMIT, undo: true }) });
  await pick(both, 'Plan approval', 'Required');
  await pick(both, 'Wait for you', 'Always');
  says(both.render(), 'Wait for you: Always. Plan approval: Required.');
  await press(both, action(both.render(), SAVE));
  isSent(both, 'settings-save', ['waitForOwner=always', 'planApproval=true']);

  // A save that also held a choice with no direction says directly, not tightens, and what its Undo restores.
  const routes = await projectScene(() => choiceRead({ claudeReviewFallback: fallbackTo('claude-opus-5-5-high') }, OPUS_HIGH),
    { 'settings-save': () => printed({ saved: REPAIR_COMMIT, undo: true }) });
  await pick(routes, 'Antigravity Claude fallback model', 'Off');
  await pick(routes, 'Supplemental reviewer', 'gemini-4-neon-high on Antigravity');
  tree = routes.render();
  says(tree, 'Saves directly to main');
  says(tree, 'Supplemental reviewer: gemini-4-neon-high on Antigravity. Antigravity Claude fallback: Off.');
  await press(routes, action(tree, SAVE));
  isSent(routes, 'settings-save', ['supplementalReviewer=antigravity', 'claudeReviewFallback=off']);
  says(routes.render(), 'Undo restores Antigravity Claude fallback only.');
});

// Claim O, protected.
// new behaviour
test('each settings pull request state draws its own line, and a view opened again reads a pending one to Applied', async () => {
  const changes = {
    11: [{ key: 'waitForOwner', from: 'on-screen', to: 'when-needed' }],
    12: [{ key: 'planApproval', from: true, to: false }, { key: 'supplementalReviewer', from: null, to: NEON }],
    13: [{ key: 'claudeReviewFallback', from: null, to: fallbackTo('claude-opus-5-5-high') }],
  };
  const NUMBERS = [11, 12, 13, 14, 15, 16, 17];
  /** @type {{ pulls: object[], more: number }} */
  let listing = { pulls: NUMBERS.map((number) => pullDoc(number)), more: 2 };
  const host = await projectScene(() => choiceRead(), { 'settings-pulls': () => printed(listing) });
  says(host.render(), '2 more open settings pull requests are not shown here.');
  isSent(host, 'settings-pulls', []);

  // [number, what the queue reads, the line, its dot's role]. Roles by name: the stub's done is ansi2.
  const OWED = 'Pull request #11 opened — Pending (awaiting owner approval). Applied once read back from main.';
  const UNREAD = 'Problem: pull request #17 could not be read: GitHub could not be reached. Refresh to try again.';
  /** @type {[number, object, string, string][]} */
  const states = [
    [11, pullDoc(11, { changes: changes[11] }), OWED, 'ansi5'],
    [12, pullDoc(12, { hold: 'none', changes: changes[12], other: true }), 'Pull request #12 opened, pending. Applied once read back from main.', 'ansi5'],
    [13, pullDoc(13, { hold: 'approved', changes: changes[13] }), 'Pull request #13 approved, waiting to merge. Applied once read back from main.', 'ansi5'],
    [14, pullDoc(14, { state: 'applied', hold: null }), 'Pull request #14 applied. Read back from main.', 'ansi2'],
    [15, pullDoc(15, { state: 'merged-not-read-back', hold: null, changes: [], other: true }),
      'Pull request #15 merged, but main does not hold this change. A later change may have replaced it.', 'working'],
    [16, pullDoc(16, { state: 'closed', hold: null }), 'Pull request #16 closed without merging. Nothing changed.', 'muted'],
    [17, { number: 17, problem: 'GitHub could not be reached' }, UNREAD, 'blocked'],
  ];
  listing = { pulls: states.map(([, read]) => read), more: 1 };
  await press(host, refreshControl(host.render()));
  const named = (call) => call.args.slice(3, -2).map(Number).sort((a, b) => a - b);
  assert.deepEqual(named(commandsOf(host, 'settings-pulls').at(-1)), NUMBERS, 'a Refresh asks for each pull request read pending by its number');
  const tree = host.render();
  const parents = new Map([...walk(tree)].map(([node, parent]) => [node, parent]));
  const isDot = (node) => called(node, 'size').at(-1)?.[0] === 6 || (called(node, 'w').at(-1)?.[0] === 6 && called(node, 'h').at(-1)?.[0] === 6);
  // The role the dot beside `text` is drawn in: the dot in the nearest node around the text that holds one.
  const dotOf = (text) => {
    let around = [...walk(tree)].map(([node]) => node).filter((node) => flatText(node) === text).at(-1);
    while (around && ![...walk(around)].some(([node]) => isDot(node))) around = parents.get(around);
    const dot = [...walk(around)].map(([node]) => node).find(isDot);
    return called(dot, 'bg').at(-1)?.[0];
  };
  for (const [number, , line, role] of states) {
    says(tree, line);
    assert.equal(dotOf(line), role, `#${number}'s dot is ${role}`);
    assert.equal(roleOf(tree, line), number === 17 ? 'alert' : 'status', `#${number}'s role for assistive technology`);
    assert.equal(actionsIn(tree, `View pull request #${number}`).length, number === 17 ? 0 : 1, `#${number}: a link only where one was read`);
  }
  for (const detail of ['Wait for you: On screen to When needed.', 'Plan approval: Required to Off', 'Supplemental reviewer: Default seat to gemini-4-neon-high on Antigravity',
    'Other settings change too.', 'Antigravity Claude fallback: Off to claude-opus-5-5-high.']) {
    assert.ok(flatText(tree).includes(detail), `"${detail}" is drawn`);
  }
  says(tree, '1 more open settings pull request is not shown here.');
  // Each line stands in the first group that holds one of its keys, and one with no known key above the sections.
  const placeOf = (text) => [...walk(tree)].findIndex(([node]) => flatText(node) === text);
  const [seats, routes, gates] = ['Seats', 'Review routes', 'Owner gates'].map(placeOf);
  assert.ok(seats !== -1 && seats < routes && routes < gates, 'the sections stand in order: Seats, Review routes, Owner gates');
  const lineOf = new Map(states.map(([number, , line]) => [number, line]));
  for (const number of [12, 13]) {
    const place = placeOf(lineOf.get(number));
    assert.ok(place > routes && place < gates, `#${number} stands in Review routes`);
  }
  for (const number of [11, 14, 16]) assert.ok(placeOf(lineOf.get(number)) > gates, `#${number} stands in Owner gates`);
  for (const number of [15, 17]) assert.ok(placeOf(lineOf.get(number)) < seats, `#${number}, with no known key, stands under the intro line`);
  await press(host, action(tree, 'View pull request #13'));
  assert.deepEqual(host.opened, ['https://github.com/standin/settings/pull/13'], 'the link opens its own pull request');

  // A final state read is not asked for again; one pending or unread is.
  await press(host, refreshControl(host.render()));
  assert.deepEqual(named(commandsOf(host, 'settings-pulls').at(-1)), [11, 12, 13, 17], 'only what is still pending or unread is named');

  // A list that could not be read says so, under the project's intro line.
  const failed = await projectScene(() => choiceRead(), { 'settings-pulls': () => refusedWith('settings: GitHub could not be reached') });
  const listProblem = problemLines(failed.render()).find((line) => line.startsWith('Problem: settings pull requests could not be read: '));
  assert.ok(listProblem?.endsWith('settings: GitHub could not be reached. Refresh to try again.'), `the failed list is a problem line: ${problemLines(failed.render()).join(' | ')}`);

  // A pull request opened with its content unconfirmed, whose read then fails, says so with no link until a Refresh reads it.
  let reach = true;
  const unconfirmed = await projectScene(() => choiceRead(), {
    'settings-pull': () => { reach = false; return printed({ pull: 8, unconfirmed: true }); },
    'settings-pulls': (operands) => (reach ? printed({ pulls: operands.includes('8') ? [pullDoc(8, { changes: changes[11] })] : [] })
      : refusedWith('settings: GitHub could not be reached')),
  });
  await pick(unconfirmed, 'Wait for you', 'When needed');
  await press(unconfirmed, action(unconfirmed.render(), OPEN));
  says(unconfirmed.render(), 'Pull request #8 opened, but its content could not be confirmed. Refresh to read it.');
  assert.deepEqual(actionsIn(unconfirmed.render(), 'View pull request #8'), [], 'no link before a read gives one');
  reach = true;
  await press(unconfirmed, refreshControl(unconfirmed.render()));
  says(unconfirmed.render(), 'Pull request #8 opened — Pending (awaiting owner approval). Applied once read back from main.');

  // The pull request merges while the view is closed, so the open list no longer holds it: a second view made from the same
  // module asks for it by its number, reads Applied, and a third asks for it no more.
  let merged = false;
  const again = await projectScene(() => choiceRead(), {
    'settings-pulls': (operands) => {
      if (!merged) return printed({ pulls: [pullDoc(21)] });
      return printed({ pulls: operands.includes('21') ? [pullDoc(21, { state: 'applied', hold: null })] : [] });
    },
  });
  says(again.render(), 'Pull request #21 opened — Pending (awaiting owner approval). Applied once read back from main.');
  merged = true;
  await again.reopen();
  await openProject(again, 'flowgauge');
  assert.deepEqual(commandsOf(again, 'settings-pulls').at(-1), queueCall('settings-pulls', FLOWGAUGE, '21'), 'the second view asks for the number the first read pending');
  says(again.render(), 'Pull request #21 applied. Read back from main.');
  await again.reopen();
  await openProject(again, 'flowgauge');
  isSent(again, 'settings-pulls', [], ['21'], []);
});

// Card #105 review repair R3a. A pull request whose approval the release cannot tell, one the panel opened that may have
// landed on a new branch, and one merged before main was read again, each say so, and the merged one stays named until a read
// settles it.
// new behaviour
test('a pull request of unknown hold, one that may have landed and one merged before main was read again each draw their own line', async () => {
  const named = (call) => call.args.slice(3, -2).map(Number).sort((a, b) => a - b);
  const UNKNOWN = 'Pull request #45 opened, pending. This release cannot tell whether it needs your approval. Applied once read back from main.';
  const MAY_HAVE = 'the change may have reached GitHub on a new branch. Refresh to look for it before';
  const merged = (number) => `Pull request #${number} merged. Refresh to read it back from main.`;
  const WITH_CHANGE = (number) => `Pull request #${number} merged, but main does not hold this change. A later change may have replaced it.`;
  const seen = {};

  // A hold the release cannot tell draws its own line, a status.
  try {
    const unknown = await projectScene(() => choiceRead(), { 'settings-pulls': () => printed({ pulls: [pullDoc(45, { hold: 'unknown' })] }) });
    const tree = unknown.render();
    seen.unknown = [linesOf(tree).includes(UNKNOWN), roleOf(tree, UNKNOWN)];
  } catch (error) {
    seen.unknown = `the view could not be drawn: ${/** @type {Error} */ (error).message}`;
  }

  // A reply that says the change may have reached GitHub is not confirmed: an alert, the choices kept, Retry or Undo held.
  const heldRetry = async (reply) => {
    const host = await projectScene(() => choiceRead(), { 'settings-pull': reply });
    await pick(host, 'Wait for you', 'When needed');
    await press(host, action(host.render(), OPEN));
    const line = linesOf(host.render()).find((text) => text.startsWith('Pull request not confirmed: ') && text.includes(MAY_HAVE));
    const before = [line, line && roleOf(host.render(), line), isCurrent(option(host.render(), 'Wait for you', 'When needed')), takesPress(action(host.render(), `Retry: ${OPEN}`))];
    await press(host, refreshControl(host.render()));
    return [...before, takesPress(action(host.render(), `Retry: ${OPEN}`))];
  };
  seen.pull = await heldRetry(() => printed({ pull: null, unsure: true }));
  let held = choiceRead();
  const undone = await projectScene(() => held, {
    'settings-save': () => {
      held = choiceRead({ waitForOwner: 'always' }, { wait: [choice('waitForOwner', 'on-screen', 3, 'loosen'), choice('waitForOwner', 'when-needed', 3, 'loosen')] });
      return printed({ saved: REPAIR_COMMIT, undo: true });
    },
    'settings-undo': () => printed({ pull: null, unsure: true }),
  });
  await pick(undone, 'Wait for you', 'Always');
  await press(undone, action(undone.render(), SAVE));
  await press(undone, action(undone.render(), UNDO));
  const undoLine = linesOf(undone.render()).find((text) => text.startsWith('Undo not confirmed: ') && text.includes(MAY_HAVE));
  const undoBefore = [undoLine, undoLine && roleOf(undone.render(), undoLine), takesPress(action(undone.render(), UNDO))];
  await press(undone, refreshControl(undone.render()));
  seen.undo = [...undoBefore, takesPress(action(undone.render(), UNDO))];

  // A pull request merged before main was read again draws one line, and is named on each read until it reads another state.
  let listing = [41, 42, 43, 44].map((number) => pullDoc(number));
  const host = await projectScene(() => choiceRead(), { 'settings-pulls': () => printed({ pulls: listing }) });
  const lines = (tree) => [41, 42, 43, 44].map((number) => [merged(number), WITH_CHANGE(number)].find((text) => linesOf(tree).includes(text)) ?? null);
  const refresh = async () => { await press(host, refreshControl(host.render())); return host.render(); };
  listing = [41, 42, 43, 44].map((number) => pullDoc(number, { state: 'merged-not-read-back', hold: null, changes: [] }));
  const first = await refresh();
  seen.firstRefresh = [named(commandsOf(host, 'settings-pulls').at(-1)), lines(first)];
  listing = [pullDoc(41, { state: 'applied', hold: null }), pullDoc(42, { state: 'merged-not-read-back', hold: null, changes: [{ key: 'waitForOwner', from: 'on-screen', to: 'always' }] }),
    pullDoc(43, { state: 'closed', hold: null }), pullDoc(44, { state: 'merged-not-read-back', hold: null, changes: [] })];
  seen.secondRefresh = [lines(await refresh()), named(commandsOf(host, 'settings-pulls').at(-1))];
  await refresh();
  seen.thirdRefresh = named(commandsOf(host, 'settings-pulls').at(-1));

  assert.deepEqual(seen, {
    unknown: [true, 'status'],
    pull: [`Pull request not confirmed: ${MAY_HAVE} Retry.`, 'alert', true, false, true],
    undo: [`Undo not confirmed: ${MAY_HAVE} pressing Undo again.`, 'alert', false, true],
    firstRefresh: [[41, 42, 43, 44], [merged(41), merged(42), merged(43), merged(44)]],
    secondRefresh: [[null, WITH_CHANGE(42), null, merged(44)], [41, 42, 43, 44]],
    thirdRefresh: [44],
  }, 'each state draws its own line, and the merged one stays named until a read settles it');
});

// Claim P, protected.
// new behaviour
test('an unconfirmed save or pull request keeps the choices and holds Retry until a Refresh where it must', async () => {
  const CAUSE = 'settings: main could not be fetched from origin';
  const UNSEEN = 'Pull request not confirmed: the change is on a new branch, but no pull request was seen. Refresh to look for it before Retry.';
  const LIMIT = 'Pull request not confirmed: Refresh to look for it before Retry.';
  const RETRY_SAVE = 'Retry: Save to main';
  const RETRY_OPEN = `Retry: ${OPEN}`;
  /** @type {() => ExecResult} */
  const ended = () => { throw new Error('the command timed out'); };
  const keeps = (host, label) => {
    assert.ok(isCurrent(option(host.render(), 'Wait for you', label)), `${label} stays chosen`);
    says(host.render(), '1 unsaved in flowgauge');
  };

  // A save the panel's limit ended is not called failed; a Refresh that finds it on main clears it.
  let main = choiceRead();
  let saveReply = ended;
  const save = await projectScene(() => main, { 'settings-save': () => saveReply() });
  await pick(save, 'Wait for you', 'Always');
  await press(save, action(save.render(), SAVE));
  says(save.render(), NOT_CONFIRMED);
  assert.equal(roleOf(save.render(), NOT_CONFIRMED), 'alert', 'Save not confirmed is an alert');
  saysNot(save.render(), 'Save failed');
  keeps(save, 'Always');
  assert.ok(takesPress(action(save.render(), RETRY_SAVE)), 'Retry of a save is on: saving the same value twice changes nothing');
  main = choiceRead({ waitForOwner: 'always' }, { wait: [choice('waitForOwner', 'on-screen', 3, 'loosen'), choice('waitForOwner', 'when-needed', 3, 'loosen')] });
  await press(save, refreshControl(save.render()));
  saysNot(save.render(), NOT_CONFIRMED);
  says(save.render(), 'Everything is saved');

  // A refused save names its cause, and Retry sends the same choice.
  main = choiceRead();
  saveReply = () => refusedWith(CAUSE);
  const refused = await projectScene(() => main, { 'settings-save': () => saveReply() });
  await pick(refused, 'Wait for you', 'Always');
  await press(refused, action(refused.render(), SAVE));
  assert.ok(linesOf(refused.render()).some((line) => line.startsWith('Save failed: ') && line.endsWith(CAUSE)), `the cause is drawn: ${linesOf(refused.render()).join(' | ')}`);
  keeps(refused, 'Always');
  saveReply = savedReply;
  await press(refused, action(refused.render(), RETRY_SAVE));
  isSent(refused, 'settings-save', ['waitForOwner=always'], ['waitForOwner=always']);
  says(refused.render(), SAVED_LINE);

  // A refused pull request opened nothing, so Retry is on at once.
  const failed = await projectScene(() => choiceRead(), { 'settings-pull': () => refusedWith(CAUSE) });
  await pick(failed, 'Wait for you', 'When needed');
  await press(failed, action(failed.render(), OPEN));
  assert.ok(linesOf(failed.render()).some((line) => line.startsWith('Pull request failed: ') && line.endsWith(`${CAUSE}. Your choices are kept.`)),
    `the cause is drawn: ${linesOf(failed.render()).join(' | ')}`);
  keeps(failed, 'When needed');
  assert.ok(takesPress(action(failed.render(), RETRY_OPEN)), 'Retry is on after a refused pull request');

  // One that may be open holds Retry until a Refresh has looked for it, so no second one is opened by mistake.
  for (const [name, reply, text] of /** @type {[string, () => ExecResult, string][]} */ ([
    ['a branch with no pull request seen', () => printed({ pull: null }), UNSEEN],
    ["the panel's limit", ended, LIMIT],
  ])) {
    const host = await projectScene(() => choiceRead(), { 'settings-pull': reply });
    await pick(host, 'Wait for you', 'When needed');
    await press(host, action(host.render(), OPEN));
    says(host.render(), text);
    assert.equal(roleOf(host.render(), text), 'alert', `${name}: the result is an alert`);
    saysNot(host.render(), 'Pull request failed');
    keeps(host, 'When needed');
    assert.ok(!takesPress(action(host.render(), RETRY_OPEN)), `${name}: Retry is off before a Refresh`);
    await press(host, refreshControl(host.render()));
    keeps(host, 'When needed');
    const retry = action(host.render(), RETRY_OPEN);
    assert.ok(takesPress(retry), `${name}: Retry is on once a Refresh has landed`);
    await press(host, retry);
    isSent(host, 'settings-pull', ['waitForOwner=when-needed'], ['waitForOwner=when-needed']);
  }

  // An Undo that opened no pull request, or may have, leaves the save it would undo standing, and is held the same way.
  const savedAlways = async (/** @type {() => ExecResult} */ undoReply) => {
    let held = choiceRead();
    const host = await projectScene(() => held, {
      'settings-save': () => {
        held = choiceRead({ waitForOwner: 'always' }, { wait: [choice('waitForOwner', 'on-screen', 3, 'loosen'), choice('waitForOwner', 'when-needed', 3, 'loosen')] });
        return printed({ saved: REPAIR_COMMIT, undo: true });
      },
      'settings-undo': undoReply,
    });
    await pick(host, 'Wait for you', 'Always');
    await press(host, action(host.render(), SAVE));
    await press(host, action(host.render(), UNDO));
    isSent(host, 'settings-undo', [REPAIR_COMMIT]);
    says(host.render(), SAVED_LINE);
    return host;
  };
  const undoRefused = await savedAlways(() => refusedWith(CAUSE));
  const undoFailed = linesOf(undoRefused.render()).find((line) => line.startsWith('Undo failed: ') && line.endsWith(`${CAUSE}. main is unchanged.`));
  assert.ok(undoFailed, `the cause is drawn: ${linesOf(undoRefused.render()).join(' | ')}`);
  assert.equal(roleOf(undoRefused.render(), undoFailed), 'alert', 'Undo failed is an alert');
  assert.ok(takesPress(action(undoRefused.render(), UNDO)), 'Undo is on after a refused one');
  for (const [name, reply, text] of /** @type {[string, () => ExecResult, string][]} */ ([
    ['an Undo branch with no pull request seen', () => printed({ pull: null }),
      'Undo not confirmed: the change is on a new branch, but no pull request was seen. Refresh to look for it before pressing Undo again.'],
    ["an Undo the panel's limit ended", ended, 'Undo not confirmed: Refresh to look for it before pressing Undo again.'],
  ])) {
    const host = await savedAlways(reply);
    says(host.render(), text);
    assert.equal(roleOf(host.render(), text), 'alert', `${name}: the result is an alert`);
    saysNot(host.render(), 'Undo failed');
    assert.ok(!takesPress(action(host.render(), UNDO)), `${name}: Undo is off before a Refresh`);
    await press(host, refreshControl(host.render()));
    const undo = action(host.render(), UNDO);
    assert.ok(takesPress(undo), `${name}: Undo is on once a Refresh has landed`);
    await press(host, undo);
    isSent(host, 'settings-undo', [REPAIR_COMMIT], [REPAIR_COMMIT]);
  }
});

// new behaviour: #736. Only the owning repository offers local settings and reads its pull requests.
test('Home-governed projects show where to change seats and workflow settings', async () => {
  const clone = '/clones/widgets';
  const governed = { repository: clone, folder: 'widgets', clone, governingHome: '/repos/home', runtimes: [], seats: [] };
  const guidance = 'Manage seats and workflow settings in the Home at /repos/home.';
  const host = await settingsScene(settingsReadOf({ projects: [governed, choiceProject()] }));
  const machine = host.render();
  says(machine, clone);
  says(machine, guidance);
  assert.deepEqual(problemLines(machine), []);

  const checkScope = () => {
    const tree = host.render();
    assert.ok(controlsIn(tree).some((node) => labelOf(node) === 'widgets, current scope'));
    says(tree, guidance);
    assert.deepEqual(problemLines(tree), []);
    saysNot(tree, 'Update the Home first');
    saysNot(tree, 'settings live in its repository');
    for (const heading of ['Seats', 'Review routes', 'Owner gates', 'Add-ons']) assert.ok(!draws(tree, heading), heading);
    assert.equal(seatRows(tree).size, 0);
    assert.deepEqual(nodesOf(tree, 'input'), []);
    assert.ok(noSeatFooter(tree));
    assert.deepEqual(commandsOf(host, 'settings-pulls'), []);
  };
  await openProject(host, 'widgets');
  checkScope();
  await press(host, refreshControl(host.render()));
  assert.equal(commandsOf(host, 'settings-read').length, 2);
  checkScope();

  await press(host, control(host.render(), 'This machine'));
  await stageOracle(host);
  assert.ok(!isDisabled(saveControl(host.render())));
  assert.ok(isCurrent(option(host.render(), 'Wait for you', 'On screen')));
  await pick(host, 'Wait for you', 'Always');
  assert.ok(isCurrent(option(host.render(), 'Wait for you', 'Always')));
  isSent(host, 'settings-pulls', []);
});

// Claim Q.
// new behaviour
test('Settings opened for a project shows that project, and an unread project or an older release says why', async () => {
  const CAUSE = 'settings: the reader failed';
  const older = (folder, fields) => seatProject(folder, fields);
  const read = () => seatRead([
    choiceProject(),
    /** @type {any} */ ({ repository: '/repos/broken', folder: 'broken', problem: CAUSE }), // any because an unread project has none of a read one's fields
    older('RentCottage', { clone: '/clones/RentCottage' }),
    older('standalone', {}),
  ]);
  const openedFor = (folder) => choiceScene(read, {}, /** @type {typeof import('./herdr-queue-fixtures.mjs').SETTINGS_VIEW} */ ({ view: 'settings', repository: `/repos/${folder}` }));
  const currentScopes = (tree) => controlsIn(tree).filter((node) => (labelOf(node) ?? '').endsWith('current scope')).map(labelOf);

  const host = await openedFor('flowgauge');
  assert.deepEqual(currentScopes(host.render()), ['flowgauge, current scope'], "the project's scope is current at once");
  for (const line of ['Saves to main in one commit.', 'Running jobs read this at their next review.', 'Running jobs read this at delivery.']) says(host.render(), line);
  assert.deepEqual(nodesOf(host.render(), 'input'), [], "the machine scope's cap box is not drawn");
  isSent(host, 'settings-pulls', []);

  const broken = await openedFor('broken');
  const unread = () => {
    assert.deepEqual(currentScopes(broken.render()), ['broken, current scope'], 'an unread project keeps its pill');
    says(broken.render(), `Problem: broken: ${CAUSE}`);
    assert.deepEqual(nodesOf(broken.render(), 'input'), [], "the machine scope is not drawn in the unread project's place");
  };
  unread();
  await press(broken, refreshControl(broken.render()));
  unread();
  assert.deepEqual(commandsOf(broken, 'settings-pulls'), [], 'no pull request is read for an unread project');

  for (const [folder, sentence] of [
    ['RentCottage', "RentCottage's Home runs a Fabraik release that cannot open settings pull requests from here. Update the Home first."],
    ['standalone', 'standalone runs a Fabraik release that cannot open settings pull requests from here. Update it first.'],
  ]) {
    const old = await openedFor(folder);
    assert.deepEqual(currentScopes(old.render()), [`${folder}, current scope`], `${folder}'s scope is current`);
    says(old.render(), 'Saves to main in one commit.');
    says(old.render(), sentence);
    for (const heading of ['Review routes', 'Owner gates']) assert.ok(!draws(old.render(), heading), `${folder}: ${heading} is not drawn`);
    await press(old, refreshControl(old.render()));
    assert.deepEqual(commandsOf(old, 'settings-pulls'), [], `${folder}: no pull request is read for an older release`);
  }
});

// Card #105 review repair R3c. A scope whose project a read no longer lists stays the scope, says so, and shows no other
// project's settings in its place.
// new behaviour
test('a project missing from a Refresh stays the chosen scope and is named as gone, and shows again when it returns', async () => {
  const GONE = "Problem: flowgauge is no longer among this machine's projects, so its settings are not shown. Choose another scope above.";
  let projects = [choiceProject(), seatProject('other')];
  const currentScopes = (tree) => controlsIn(tree).filter((node) => (labelOf(node) ?? '').endsWith('current scope')).map(labelOf);
  const view = (tree) => ({
    current: currentScopes(tree),
    gone: linesOf(tree).includes(GONE),
    footer: noSeatFooter(tree),
    inputs: nodesOf(tree, 'input').length,
    introduced: linesOf(tree).some((line) => line.includes('settings live in its repository')),
  });
  const missing = async () => {
    const host = await projectScene(() => seatRead(projects));
    projects = [seatProject('other')];
    await press(host, refreshControl(host.render()));
    return host;
  };

  const host = await missing();
  const stays = view(host.render());
  const toMachine = controlsIn(host.render()).find((node) => (labelOf(node) ?? '').startsWith('This machine'));
  const pressable = takesPress(toMachine);
  if (pressable) await press(host, toMachine);
  const machine = { pressable, current: currentScopes(host.render()), inputs: nodesOf(host.render(), 'input').length > 0 };

  projects = [choiceProject(), seatProject('other')];
  const again = await missing();
  projects = [choiceProject(), seatProject('other')];
  await press(again, refreshControl(again.render()));
  const back = view(again.render());

  assert.deepEqual({ stays, machine, back }, {
    stays: { current: ['flowgauge, current scope'], gone: true, footer: true, inputs: 0, introduced: false },
    machine: { pressable: true, current: ['This machine, current scope'], inputs: true },
    back: { current: ['flowgauge, current scope'], gone: false, footer: true, inputs: 0, introduced: true },
  }, 'the missing project stays the scope with its own line, This machine opens as usual, and the project shows again when a read lists it');
});

// Claim R.
// new behaviour
test('the seats footer is drawn only with a staged seat, a running save or a result, and the header counts every draft', async () => {
  let main = choiceRead();
  /** @type {() => void} */
  let openSave = () => {};
  const saveGate = new Promise((resolve) => { openSave = () => resolve(undefined); });
  const host = await projectScene(() => main, {
    'settings-save': async () => {
      await saveGate;
      main = choiceRead({}, {}, { seats: [
        ...CLAUDE_SEATS.map((seat) => (seat.seat === 'oracle' ? { ...seat, override: { maxTurns: 60, effort: 'medium' }, changed: ['maxTurns', 'effort'] } : seat)),
        ...CODEX_SEATS.map((seat) => (seat.seat === 'builder' ? { ...seat, override: { model_reasoning_effort: 'low' }, changed: ['model_reasoning_effort'] } : seat)),
      ] });
      return printed({ saved: REPAIR_COMMIT });
    },
  });
  const counts = (count) => {
    const tree = host.render();
    says(tree, count === 0 ? 'Everything is saved' : `${count} unsaved in flowgauge`);
    const pills = controlsIn(tree).map((node) => labelOf(node) ?? '').filter((label) => label.startsWith('flowgauge, '));
    assert.deepEqual(pills, [count === 0 ? 'flowgauge, current scope' : `flowgauge, ${count} unsaved, current scope`], 'the scope pill counts the same drafts');
  };
  assert.ok(noSeatFooter(host.render()), 'with nothing staged no seats footer is drawn');
  counts(0);
  await pick(host, 'Wait for you', 'Always');
  assert.ok(noSeatFooter(host.render()), 'a staged gate draws no seats footer');
  counts(1);

  await showRuntime(host, 'Claude Code');
  await openSeat(host, 'oracle');
  await press(host, control(host.render(), 'Medium'));
  const staged = host.render();
  assert.ok(contains(footerOf(staged), control(staged, 'Save 1 seat change to main')), 'a staged seat draws the footer with its Save');
  counts(2);
  await showRuntime(host, 'Codex');
  await openSeat(host, 'builder');
  await press(host, control(host.render(), 'Low'));
  counts(3);

  const saving = press(host, control(host.render(), 'Save 2 seat changes to main'));
  await nextTurn();
  assert.ok(footerLines(host.render()).includes('Saving to main'), 'the footer says the save runs');
  openSave();
  await saving;
  isSent(host, 'settings-save', ['seat.claude.oracle.effort=medium', 'seat.codex.builder.model_reasoning_effort=low']);
  assert.ok(footerLines(host.render()).includes(SAVED_LINE), 'the footer holds the receipt with no seat staged');
  counts(1);

  await openSeat(host, 'architect');
  await press(host, control(host.render(), 'Low'));
  counts(2);
  await press(host, control(footerOf(host.render()), 'Discard'));
  assert.ok(noSeatFooter(host.render()), 'Discard leaves no seat staged and no result, so no footer');
  counts(1);
  await press(host, action(host.render(), 'Discard changes to Owner gates'));
  assert.ok(isCurrent(option(host.render(), 'Wait for you', 'On screen')), "Discard puts the gate back at main's value");
  counts(0);
});

const ADD_OPEN = 'Open pull request';
const ADD_CANCEL = 'Cancel add-on changes';
const ADD_NOTE = 'Changed by pull request with your sign-off.';
const ADD_CHOOSE = 'Choose the changes first. Nothing opens until you confirm.';
const ADD_NONE = 'Change an add-on to open a pull request.';
const LAST_RUNTIME = 'A project runs at least one runtime. Cross-family review needs both, so it is off.';
const BRANCH_WORK = 'This draft holds only the settings change. Its checks cannot pass until a job follows "Settings chosen at install" in the update guide on its branch.';

// Seats with no saved change on main, so a runtime may be turned off.
const UNSAVED_SEATS = [...CLAUDE_SEATS.map((seat) => ({ ...seat, override: {}, changed: [] })), ...CODEX_SEATS];
const pending = (number) => `Pull request #${number} opened — Pending (awaiting owner approval). Applied once read back from main.`;
const addonPull = (number, ...changes) => pullDoc(number, { changes: changes.map(([key, from, to]) => ({ key, from, to })) });
// The editor's solid control, which is not the button that opens the editor.
function solidControl(tree, name) {
  const found = controlsIn(tree).filter((node) => spoken(node) === name && labelOf(node) !== ADD_REST);
  assert.equal(found.length, 1, `exactly one "${name}" editor control is drawn, found ${found.length}`);
  return found[0];
}

// The strings Add-ons draws as facts, each label then its value, in order.
function factsOf(tree) {
  const all = strings(tree);
  const heading = all.filter((text) => text === 'Add-ons');
  assert.equal(heading.length, 1, `one Add-ons heading is drawn, found ${heading.length}`);
  const labels = ['Runtimes', 'Herdr', 'Greptile', 'Docs site', 'Cross-family review'];
  let at = all.indexOf('Add-ons');
  const places = labels.map((label) => { at = all.indexOf(label, at + 1); assert.notEqual(at, -1, `the fact "${label}" is drawn after the heading`); return at; });
  return places.map((place, index) => all.slice(place + 1, places[index + 1] ?? place + 2));
}
const factValues = (...values) => values.map((value) => [value]);

// Claim S.
// new behaviour
test('Add-ons lists all five settings, and one press opens one pull request with every change', async () => {
  const CAUSE = 'settings: main could not be fetched from origin';
  const OTHER = pending(9);
  const OTHER_CHANGES = [['waitForOwner', 'on-screen', 'always'], ['herdr', true, false]];
  let opened = false;
  /** @type {() => void} */
  let openRead = () => {};
  const readGate = new Promise((resolve) => { openRead = () => resolve(undefined); });
  const host = await projectScene(() => choiceRead(ADD_MAIN), {
    'settings-pull': () => { opened = true; return printed({ pull: 7 }); },
    'settings-pulls': async () => {
      if (!opened) return printed({ pulls: [addonPull(9, ...OTHER_CHANGES)] });
      await readGate;
      return printed({ pulls: [addonPull(7, ['herdr', true, false], ['greptile', false, true], ['docsSite', 'local', 'online']), addonPull(9, ...OTHER_CHANGES)] });
    },
  });
  let tree = host.render();
  const placeOf = (text) => [...walk(tree)].findIndex(([node]) => flatText(node) === text);
  const [gates, addons] = ['Owner gates', 'Add-ons'].map(placeOf);
  assert.ok(gates !== -1 && gates < addons, 'Add-ons stands after Owner gates');
  says(tree, ADD_NOTE);
  assert.deepEqual(factsOf(tree), factValues('Claude Code, Codex', 'On', 'Off', 'Local', 'On'), "the facts are main's values, in order");
  assert.ok(placeOf(OTHER) > gates && placeOf(OTHER) < addons, 'a pull request that holds a gate key and an add-on key stands in Owner gates');
  says(tree, ADD_CHOOSE);
  isSent(host, 'settings-pull');

  await openEditor(host);
  isSent(host, 'settings-pull');
  tree = host.render();
  assert.deepEqual(['Runtimes', 'Herdr', 'Greptile', 'Docs site', 'Cross-family review'].map((group) => optionsOf(tree, group).map(optionName).sort()), [
    ['Runtimes, Claude Code', 'Runtimes, Codex'], ['Herdr, Off', 'Herdr, On'], ['Greptile, Off', 'Greptile, On'],
    ['Docs site, Local', 'Docs site, Off', 'Docs site, Online'], ['Cross-family review, Off', 'Cross-family review, On']], 'each setting offers its own choices');
  for (const group of ['Runtimes', 'Herdr', 'Greptile', 'Docs site', 'Cross-family review']) {
    for (const node of optionsOf(tree, group)) assert.ok(!isMarked(node), `${optionName(node)} carries no pull request chip`);
  }
  assert.ok(isCurrent(option(tree, 'Runtimes', 'Claude Code')) && isCurrent(option(tree, 'Runtimes', 'Codex')), 'both runtimes may be chosen');
  assert.ok(isCurrent(option(tree, 'Herdr', 'On')) && isCurrent(option(tree, 'Docs site', 'Local')), "main's values are chosen");
  says(tree, ADD_NONE);
  assert.ok(isDisabled(solidControl(tree, ADD_OPEN)), 'the solid control is off while nothing differs');
  action(tree, ADD_CANCEL);

  await pick(host, 'Herdr', 'Off');
  await pick(host, 'Greptile', 'On');
  await pick(host, 'Docs site', 'Online');
  tree = host.render();
  assert.ok(flatText(tree).includes('Herdr: On to Off. Greptile: Off to On. Docs site: Local to Online.'), 'the changes are named in the order of the facts');
  assert.deepEqual(factsOf(tree), factValues('Claude Code, Codex', 'On', 'Off', 'Local', 'On'), 'the facts still read main');
  says(tree, '3 unsaved in flowgauge');
  assert.deepEqual(controlsIn(tree).map((node) => labelOf(node) ?? '').filter((label) => label.startsWith('flowgauge, ')), ['flowgauge, 3 unsaved, current scope'],
    'the scope pill counts each changed add-on');
  isSent(host, 'settings-pull');
  const solid = solidControl(tree, 'Open pull request with 3 changes');
  assert.ok(takesPress(solid), 'the solid control is on once something differs');

  const opening = press(host, solid);
  await settleTurns();
  isSent(host, 'settings-pull', ['herdr=false', 'greptile=true', 'docsSite=online']);
  isSent(host, 'settings-save');
  says(host.render(), 'Opening the pull request');
  openRead();
  await opening;
  tree = host.render();
  saysNot(tree, 'Opening the pull request');
  assert.deepEqual(optionsOf(tree, 'Herdr'), [], 'the editor closes');
  action(tree, ADD_REST);
  says(tree, 'Everything is saved');
  says(tree, ADD_CHOOSE);
  says(tree, pending(7));
  assert.ok(flatText(tree).includes('Herdr: On to Off. Greptile: Off to On. Docs site: Local to Online.'), 'the pull line names its changes with the same words');
  const place = [...walk(tree)].findIndex(([node]) => flatText(node) === pending(7));
  assert.ok(place > [...walk(tree)].findIndex(([node]) => flatText(node) === 'Add-ons'), 'the pull line stands in Add-ons');
  await press(host, action(tree, 'View pull request #7'));
  assert.deepEqual(host.opened, ['https://github.com/standin/settings/pull/7'], 'the link opens exactly the address the read gave');

  // A refused pull request keeps the editor and its changes and offers Retry.
  const failed = await projectScene(() => choiceRead(ADD_MAIN), { 'settings-pull': () => refusedWith(CAUSE) });
  await openEditor(failed);
  await pick(failed, 'Herdr', 'Off');
  await press(failed, solidControl(failed.render(), 'Open pull request with 1 change'));
  tree = failed.render();
  assert.ok(linesOf(tree).some((line) => line.startsWith('Pull request failed: ') && line.endsWith(`${CAUSE}. Your choices are kept.`)), `the cause is drawn: ${linesOf(tree).join(' | ')}`);
  assert.ok(isCurrent(option(tree, 'Herdr', 'Off')), 'the editor keeps its choice');
  assert.ok(flatText(tree).includes('Herdr: On to Off.'), 'the editor keeps its change');
  await press(failed, action(tree, 'Retry'));
  isSent(failed, 'settings-pull', ['herdr=false'], ['herdr=false']);
});

// Card #105 review repair, claim P for Add-ons: the editor draws its own Retry, held as the one in Owner gates is.
// new behaviour
test("an add-ons pull request that may be open holds the editor's Retry until a Refresh has looked for it", async () => {
  const UNSEEN = 'Pull request not confirmed: the change is on a new branch, but no pull request was seen. Refresh to look for it before Retry.';
  const LIMIT = 'Pull request not confirmed: Refresh to look for it before Retry.';
  const RETRY = 'Retry: Open pull request';
  /** @type {() => ExecResult} */
  const ended = () => { throw new Error('the command timed out'); };
  for (const [name, reply, text] of /** @type {[string, () => ExecResult, string][]} */ ([
    ['a branch with no pull request seen', () => printed({ pull: null }), UNSEEN],
    ["the panel's limit", ended, LIMIT],
  ])) {
    const host = await projectScene(() => choiceRead(ADD_MAIN), { 'settings-pull': reply });
    await openEditor(host);
    await pick(host, 'Herdr', 'Off');
    await press(host, solidControl(host.render(), 'Open pull request with 1 change'));
    says(host.render(), text);
    assert.equal(roleOf(host.render(), text), 'alert', `${name}: the result is an alert`);
    assert.ok(isCurrent(option(host.render(), 'Herdr', 'Off')), `${name}: the editor is open and Herdr, Off stays chosen`);
    assert.ok(!takesPress(action(host.render(), RETRY)), `${name}: Retry is off before a Refresh`);
    isSent(host, 'settings-pull', ['herdr=false']);
    await press(host, refreshControl(host.render()));
    assert.ok(isCurrent(option(host.render(), 'Herdr', 'Off')), `${name}: Herdr, Off stays chosen after the Refresh`);
    const retry = action(host.render(), RETRY);
    assert.ok(takesPress(retry), `${name}: Retry is on once a Refresh has landed`);
    isSent(host, 'settings-pull', ['herdr=false']);
    await press(host, retry);
    isSent(host, 'settings-pull', ['herdr=false'], ['herdr=false']);
  }
});

// Card #105 review repair R5b: a Refresh that could not read every pull request it lists has not looked for the one that may
// be open, so it releases no held Retry or Undo.
// new behaviour
test('a Refresh that could not read every listed pull request holds an unconfirmed press until one does', async () => {
  const UNSEEN = 'not confirmed: the change is on a new branch, but no pull request was seen. Refresh to look for it before';
  const RETRY_LINE = `Pull request ${UNSEEN} Retry.`;
  const observed = {};
  for (const [name, { command, operand, before, kept, pressed, held, line }] of /** @type {[string, { command: string, operand: string, before: (host: any) => Promise<void>, kept: [string, string], pressed: (tree: any) => any, held: string, line: string }][]} any because the stand-in host and trees are the test's own loose objects */ ([
    ['Owner gates', {
      command: 'settings-pull', operand: 'waitForOwner=when-needed', before: (host) => pick(host, 'Wait for you', 'When needed'), kept: ['Wait for you', 'When needed'],
      pressed: (tree) => action(tree, OPEN), held: `Retry: ${OPEN}`, line: RETRY_LINE,
    }],
    ['Add-ons', {
      command: 'settings-pull', operand: 'herdr=false', before: async (host) => { await openEditor(host); await pick(host, 'Herdr', 'Off'); }, kept: ['Herdr', 'Off'],
      pressed: (tree) => solidControl(tree, 'Open pull request with 1 change'), held: 'Retry: Open pull request', line: RETRY_LINE,
    }],
    ['Undo', {
      command: 'settings-undo', operand: REPAIR_COMMIT, before: async (host) => { await pick(host, 'Wait for you', 'Always'); await press(host, action(host.render(), SAVE)); }, kept: ['Wait for you', 'Always'],
      pressed: (tree) => action(tree, UNDO), held: UNDO, line: `Undo ${UNSEEN} pressing Undo again.`,
    }],
  ])) {
    let main = choiceRead(ADD_MAIN);
    /** @type {object[]} */
    let listing = [];
    const host = await projectScene(() => main, {
      'settings-save': () => {
        main = choiceRead({ ...ADD_MAIN, waitForOwner: 'always' }, { wait: [choice('waitForOwner', 'on-screen', 3, 'loosen'), choice('waitForOwner', 'when-needed', 3, 'loosen')] });
        return printed({ saved: REPAIR_COMMIT, undo: true });
      },
      [command]: () => printed({ pull: null }),
      'settings-pulls': () => printed({ pulls: listing }),
    });
    const now = () => {
      const tree = host.render();
      return {
        takesPress: takesPress(action(tree, held)), saysNotConfirmed: draws(tree, line), kept: isCurrent(option(tree, ...kept)),
        sent: commandsOf(host, command).map(({ args }) => args.slice(3, -2)),
      };
    };
    await before(host);
    await press(host, pressed(host.render()));
    const ended = now();
    listing = [{ number: 9, problem: 'settings: pull request #9 could not be read' }];
    await press(host, refreshControl(host.render()));
    const unread = now();
    // The same pull request read whole proposes another setting, so it is not the one that may be open.
    listing = [pullDoc(9)];
    await press(host, refreshControl(host.render()));
    const whole = takesPress(action(host.render(), held));
    await press(host, action(host.render(), held));
    observed[name] = { operand, ended, unread, whole, again: now().sent };
  }
  const holding = (operand) => ({ takesPress: false, saysNotConfirmed: true, kept: true, sent: [[operand]] });
  assert.deepEqual(observed, Object.fromEntries([['Owner gates', 'waitForOwner=when-needed'], ['Add-ons', 'herdr=false'], ['Undo', REPAIR_COMMIT]].map(([name, operand]) => [name, {
    operand, ended: holding(operand), unread: holding(operand), whole: true, again: [[operand], [operand]],
  }])), 'only a Refresh that read every listed pull request lets the press be made again');
});

// Card #105 review repair R5b: discarding a choice does not release its unconfirmed press, so a Refresh that could not read
// every listed pull request still holds it and choosing the same value again cannot send it twice.
// new behaviour
test('a discarded choice whose press is unconfirmed is still held when a Refresh could not read every listed pull request', async () => {
  const RETRY = `Retry: ${OPEN}`;
  let listing = [];
  const host = await projectScene(() => choiceRead(ADD_MAIN), {
    'settings-pull': () => printed({ pull: null }),
    'settings-pulls': () => printed({ pulls: listing }),
  });
  await pick(host, 'Wait for you', 'When needed');
  await press(host, action(host.render(), OPEN));
  await press(host, action(host.render(), 'Discard changes to Owner gates'));
  assert.ok(isCurrent(option(host.render(), 'Wait for you', 'On screen')), "Discard puts the gate back at main's value");
  listing = [{ number: 9, problem: 'settings: pull request #9 could not be read' }];
  await press(host, refreshControl(host.render()));
  await pick(host, 'Wait for you', 'When needed');
  const tree = host.render();
  assert.ok(!takesPress(action(tree, RETRY)), 'the control that opens the pull request takes no press');
  assert.ok(draws(tree, 'Pull request not confirmed: the change is on a new branch, but no pull request was seen. Refresh to look for it before Retry.'), 'the not-confirmed Retry line is drawn');
  assert.equal(commandsOf(host, 'settings-pull').length, 1, 'settings-pull was sent once');
  listing = [pullDoc(9)];
  await press(host, refreshControl(host.render()));
  assert.ok(takesPress(action(host.render(), RETRY)), 'a Refresh that read every listed pull request releases the press');
  await press(host, action(host.render(), RETRY));
  assert.equal(commandsOf(host, 'settings-pull').length, 2, 'settings-pull was sent a second time');
});

// Claim T.
// new behaviour
test('a project keeps one runtime, and one runtime turns cross-family review off in the same pull request', async () => {
  const host = await projectScene(() => choiceRead(ADD_MAIN, {}, { seats: UNSAVED_SEATS }), { 'settings-pull': () => printed({ pull: 7 }) });
  await openEditor(host);
  let tree = host.render();
  assert.ok(!isDisabled(option(tree, 'Cross-family review', 'On')), 'with both runtimes cross-family review may be chosen');
  saysNot(tree, LAST_RUNTIME);

  await pick(host, 'Runtimes', 'Claude Code');
  tree = host.render();
  assert.ok(!isCurrent(option(tree, 'Runtimes', 'Claude Code')) && isCurrent(option(tree, 'Runtimes', 'Codex')), 'Claude Code is turned off');
  says(tree, LAST_RUNTIME);
  assert.ok(isCurrent(option(tree, 'Cross-family review', 'Off')), 'one runtime turns cross-family review off');
  assert.ok(isDisabled(option(tree, 'Cross-family review', 'On')), 'and its On cannot be chosen');
  assert.ok(flatText(tree).includes('Runtimes: Claude Code, Codex to Codex. Cross-family review: On to Off.'), 'both changes are named');
  solidControl(tree, 'Open pull request with 2 changes');
  const last = option(tree, 'Runtimes', 'Codex');
  if (!isDisabled(last) && called(last, 'on_change').length > 0) await press(host, last);
  assert.ok(isCurrent(option(host.render(), 'Runtimes', 'Codex')), 'the only runtime left takes no press');
  says(host.render(), LAST_RUNTIME);

  // The runtime back on leaves cross-family review off until it is chosen.
  await pick(host, 'Runtimes', 'Claude Code');
  tree = host.render();
  saysNot(tree, LAST_RUNTIME);
  assert.ok(isCurrent(option(tree, 'Cross-family review', 'Off')) && !isDisabled(option(tree, 'Cross-family review', 'On')), 'cross-family review stays off but may be chosen');
  assert.ok(flatText(tree).includes('Cross-family review: On to Off.') && !flatText(tree).includes('Runtimes:'), 'only cross-family review differs');
  solidControl(tree, 'Open pull request with 1 change');

  await pick(host, 'Runtimes', 'Claude Code');
  isSent(host, 'settings-pull');
  await press(host, solidControl(host.render(), 'Open pull request with 2 changes'));
  isSent(host, 'settings-pull', ['runtimes=codex', 'crossFamilyReview=false']);
  action(host.render(), ADD_REST);

  // Each form of the runtimes argument, with cross-family review off on main and left alone.
  for (const [runtimes, toggled, sent] of /** @type {[string[], string, string][]} */ ([
    [['claude'], 'Codex', 'runtimes=claude,codex'],
    [['claude', 'codex'], 'Codex', 'runtimes=claude'],
  ])) {
    const scene = await projectScene(() => choiceRead({ ...ADD_MAIN, runtimes, crossFamilyReview: false }, {}, { seats: UNSAVED_SEATS }), { 'settings-pull': () => printed({ pull: 7 }) });
    await openEditor(scene);
    if (runtimes.length === 1) says(scene.render(), LAST_RUNTIME);
    await pick(scene, 'Runtimes', toggled);
    tree = scene.render();
    assert.ok(isCurrent(option(tree, 'Cross-family review', 'Off')), 'cross-family review is off');
    await press(scene, solidControl(tree, 'Open pull request with 1 change'));
    isSent(scene, 'settings-pull', [sent]);
  }
});

// Card #105 review repair R3b. A runtime with a saved seat change on main stays on while the editor is open, and the editor
// names the seats to reset first; one that is off on main can always be turned on.
// new behaviour
test('a runtime stays on in the add-ons editor while a seat of it holds a saved change, and the editor names the seats', async () => {
  const withSaved = (claude, codex) => [
    ...CLAUDE_SEATS.map((seat) => ({ ...seat, override: claude.includes(seat.seat) ? { maxTurns: 60 } : {}, changed: claude.includes(seat.seat) ? ['maxTurns'] : [] })),
    ...CODEX_SEATS.map((seat) => ({ ...seat, override: codex.includes(seat.seat) ? { model_reasoning_effort: 'low' } : {}, changed: codex.includes(seat.seat) ? ['model_reasoning_effort'] : [] })),
  ];
  const stays = (name, seats) => `${name} stays on while it has saved seat changes: ${seats}. Reset each to its default first.`;
  /** @param {(host: any) => Promise<void>} [before] any because the stand-in host is the test's own loose object */
  const observed = async (values, seats, before) => {
    const host = await projectScene(() => choiceRead(values, {}, { seats }));
    await before?.(host);
    await openEditor(host);
    const tree = host.render();
    return {
      claudeHeld: isDisabled(option(tree, 'Runtimes', 'Claude Code')),
      codexHeld: isDisabled(option(tree, 'Runtimes', 'Codex')),
      lines: linesOf(tree).filter((line) => line.includes('stays on while it has saved seat changes')),
    };
  };
  const seen = {
    claude: await observed(ADD_MAIN, withSaved(['architect', 'oracle'], [])),
    codex: await observed(ADD_MAIN, withSaved([], ['builder'])),
    both: await observed(ADD_MAIN, withSaved(['oracle'], ['architect', 'builder'])),
    neither: await observed(ADD_MAIN, withSaved([], [])),
    // The saved override stays while its reset is only staged.
    staged: await observed(ADD_MAIN, withSaved(['oracle'], []), async (host) => {
      await showRuntime(host, 'Claude Code');
      await openSeat(host, 'oracle');
      await press(host, control(host.render(), 'Reset to default'));
    }),
    // A runtime that is off on main may be turned on, whatever its seats hold.
    off: await observed({ ...ADD_MAIN, runtimes: ['codex'], crossFamilyReview: false }, withSaved(['oracle'], [])),
  };

  assert.deepEqual(seen, {
    claude: { claudeHeld: true, codexHeld: false, lines: [stays('Claude Code', 'architect, oracle')] },
    codex: { claudeHeld: false, codexHeld: true, lines: [stays('Codex', 'builder')] },
    both: { claudeHeld: true, codexHeld: true, lines: [stays('Claude Code', 'oracle'), stays('Codex', 'architect, builder')] },
    neither: { claudeHeld: false, codexHeld: false, lines: [] },
    staged: { claudeHeld: true, codexHeld: false, lines: [stays('Claude Code', 'oracle')] },
    off: { claudeHeld: false, codexHeld: true, lines: [] },
  }, 'a runtime takes no press while it is on with a saved seat change, and the line names those seats');
});

// Card #105 review repair R5d: main may come to hold a seat change of a runtime whose removal is staged; that runtime then
// stays on, so the removal goes and the other staged changes stay.
// new behaviour
test('a staged runtime removal goes when main comes to hold a seat change of that runtime', async () => {
  const savedOn = (runtime, override) => UNSAVED_SEATS.map((seat) => (
    seat.runtime === runtime && seat.seat === 'builder' ? { ...seat, override, changed: Object.keys(override) } : seat));
  const afterRefresh = async (seats) => {
    let main = choiceRead(ADD_MAIN, {}, { seats: UNSAVED_SEATS });
    const host = await projectScene(() => main, { 'settings-pull': () => printed({ pull: 7 }) });
    await openEditor(host);
    await pick(host, 'Runtimes', 'Codex');
    await pick(host, 'Herdr', 'Off');
    solidControl(host.render(), 'Open pull request with 3 changes');
    main = choiceRead(ADD_MAIN, {}, { seats });
    await press(host, refreshControl(host.render()));
    const tree = host.render();
    const chosen = ['Runtimes', 'Herdr', 'Cross-family review'].flatMap((group) => optionsOf(tree, group)).filter(isCurrent).map(optionName).sort();
    const [solid] = controlsIn(tree).filter((node) => /^Open pull request with \d+ changes?$/.test(spoken(node)));
    assert.ok(solid, 'the solid control offers what is still staged');
    await press(host, solid);
    return {
      chosen, namesRuntimes: flatText(tree).includes('Runtimes:'),
      stays: linesOf(tree).filter((line) => line.includes('stays on while it has saved seat changes')),
      sent: commandsOf(host, 'settings-pull').map(({ args }) => args.slice(3, -2)),
    };
  };
  assert.deepEqual({
    codexSeat: await afterRefresh(savedOn('codex', { model_reasoning_effort: 'low' })),
    claudeSeat: await afterRefresh(savedOn('claude', { maxTurns: 60 })),
  }, {
    codexSeat: {
      chosen: ['Cross-family review, Off', 'Herdr, Off', 'Runtimes, Claude Code', 'Runtimes, Codex'], namesRuntimes: false,
      stays: ['Codex stays on while it has saved seat changes: builder. Reset each to its default first.'], sent: [['herdr=false', 'crossFamilyReview=false']],
    },
    claudeSeat: {
      chosen: ['Cross-family review, Off', 'Herdr, Off', 'Runtimes, Claude Code'], namesRuntimes: true,
      stays: ['Claude Code stays on while it has saved seat changes: builder. Reset each to its default first.'], sent: [['runtimes=claude', 'herdr=false', 'crossFamilyReview=false']],
    },
  }, 'a saved Codex seat change drops the staged removal of Codex alone, and one of a Claude Code seat leaves it');
});

// Card #105 review repair R5g: a control that is off takes no keyboard, so opening the editor gives it to the first toggle
// that takes a press, and a press that changes which toggle is first does not move it.
// new behaviour
test('opening the add-ons editor gives the keyboard to its first toggle that takes a press', async () => {
  const savedOn = (...runtimes) => UNSAVED_SEATS.map((seat) => {
    const override = seat.runtime === 'claude' ? { maxTurns: 60 } : { model_reasoning_effort: 'low' };
    return runtimes.includes(seat.runtime) && seat.seat === 'builder' ? { ...seat, override, changed: Object.keys(override) } : seat;
  });
  const CLAUDE_ONLY = { ...ADD_MAIN, runtimes: ['claude'], crossFamilyReview: false };
  const claudeSeats = UNSAVED_SEATS.filter(({ runtime }) => runtime === 'claude');
  const opened = async (values, seats) => {
    const host = await choiceScene(() => choiceRead(values, {}, { seats }), {}, SETTINGS_OVERLAY);
    await openProject(host, 'flowgauge');
    await openEditor(host);
    return host;
  };
  // Each control that holds the keyboard, and whether it is off.
  const holders = (host) => focusablesIn(host.render()).filter(trackedFocused).map((node) => `${optionName(node)}${isDisabled(node) ? ' (off)' : ''}`);
  const afterPress = async (host, label) => { await pick(host, 'Runtimes', label); return holders(host); };

  const both = await opened(ADD_MAIN, UNSAVED_SEATS);
  const claudeSaved = await opened(ADD_MAIN, savedOn('claude'));
  const claudeOnly = await opened(CLAUDE_ONLY, claudeSeats);
  const bothSaved = await opened(ADD_MAIN, savedOn('claude', 'codex'));
  const draft = await opened(ADD_MAIN, UNSAVED_SEATS);
  await pick(draft, 'Runtimes', 'Claude Code');
  await draft.press('escape');
  await openEditor(draft);
  const opening = { both: holders(both), claudeSaved: holders(claudeSaved), claudeOnly: holders(claudeOnly), bothSaved: holders(bothSaved), draft: holders(draft) };
  const pressed = {
    both: await afterPress(both, 'Claude Code'),
    claudeSaved: await afterPress(claudeSaved, 'Codex'),
    // Codex on lets Claude Code be turned off, so it becomes the first toggle that takes a press.
    claudeOnly: await afterPress(claudeOnly, 'Codex'),
  };
  assert.deepEqual({ opening, pressed }, {
    opening: {
      both: ['Runtimes, Claude Code'], claudeSaved: ['Runtimes, Codex'], claudeOnly: ['Runtimes, Codex'], bothSaved: ['Herdr, On'], draft: ['Runtimes, Claude Code'],
    },
    pressed: { both: ['Runtimes, Claude Code'], claudeSaved: ['Runtimes, Codex'], claudeOnly: ['Runtimes, Codex'] },
  }, 'the keyboard is on the first toggle that takes a press, and stays on it through its own press');
});

// Claim U.
// new behaviour
test('the add-ons editor opens nothing until confirmed, and Esc closes it and returns focus to its button', async () => {
  const host = await choiceScene(() => choiceRead(ADD_MAIN), { 'settings-pull': () => printed({ pull: 7 }) }, SETTINGS_OVERLAY);
  await openProject(host, 'flowgauge');
  const tree = host.render();
  action(tree, ADD_REST);
  says(tree, ADD_CHOOSE);
  isSent(host, 'settings-pull');

  await openEditor(host);
  isSent(host, 'settings-pull');
  assert.equal(optionsOf(host.render(), 'Herdr').length, 2, 'the press opens the editor');
  says(host.render(), ADD_NONE);

  // Cancel drops the changes, closes the editor and gives its button the keyboard.
  await pick(host, 'Herdr', 'Off');
  await press(host, action(host.render(), ADD_CANCEL));
  assert.deepEqual(optionsOf(host.render(), 'Herdr'), [], 'Cancel closes the editor');
  says(host.render(), ADD_CHOOSE);
  says(host.render(), 'Everything is saved');
  assert.ok(trackedFocused(action(host.render(), ADD_REST)), 'Cancel gives the button the keyboard');
  await openEditor(host);
  assert.ok(isCurrent(option(host.render(), 'Herdr', 'On')), 'the dropped change is gone');
  says(host.render(), ADD_NONE);

  // Esc closes the editor and keeps its changes; a second Esc closes the overlay.
  await pick(host, 'Herdr', 'Off');
  await host.press('escape');
  assert.deepEqual(optionsOf(host.render(), 'Herdr'), [], 'Esc closes the editor');
  assert.deepEqual(host.closedOverlays, [], 'and leaves the overlay open');
  assert.ok(trackedFocused(action(host.render(), ADD_REST)), 'Esc gives the button the keyboard');
  says(host.render(), '1 change chosen, not sent yet.');
  says(host.render(), '1 unsaved in flowgauge');
  isSent(host, 'settings-pull');
  await host.press('escape');
  assert.deepEqual(host.closedOverlays, ['overlay-3'], 'the next Esc closes the overlay');

  // The changes were kept, and only the second press of the solid control sends them.
  await openEditor(host);
  assert.ok(isCurrent(option(host.render(), 'Herdr', 'Off')), 'the kept change is chosen again');
  assert.ok(flatText(host.render()).includes('Herdr: On to Off.'), 'and named');
  isSent(host, 'settings-pull');
  await press(host, solidControl(host.render(), 'Open pull request with 1 change'));
  isSent(host, 'settings-pull', ['herdr=false']);

  // Opening the editor collapses an open seat, and opening a seat closes the editor.
  const seats = await projectScene(() => choiceRead(ADD_MAIN));
  await showRuntime(seats, 'Claude Code');
  await openSeat(seats, 'oracle');
  assert.equal(collapsesIn(seats.render()).length, 1, 'oracle is open');
  await openEditor(seats);
  assert.deepEqual(collapsesIn(seats.render()), [], 'opening the editor collapses the seat');
  assert.equal(optionsOf(seats.render(), 'Herdr').length, 2, 'and the editor is open');
  await openSeat(seats, 'architect');
  assert.deepEqual(optionsOf(seats.render(), 'Herdr'), [], 'opening a seat closes the editor');
  assert.equal(collapsesIn(seats.render()).length, 1, 'and the seat is open');
});

// Card #105 review repair R3c. Esc closes the add-ons editor while a write runs and leaves the keyboard on the Settings view,
// as the button it would return to takes no press then; with no write it returns to that button, as Cancel does.
// new behaviour
test('leaving the add-ons editor while a write runs gives the keyboard to the Settings view', async () => {
  /** @type {() => void} */
  let openSave = () => {};
  const saveGate = new Promise((resolve) => { openSave = () => resolve(undefined); });
  const host = await choiceScene(() => choiceRead(ADD_MAIN), { 'settings-save': async () => { await saveGate; return printed({ saved: REPAIR_COMMIT }); } }, SETTINGS_OVERLAY);
  const holders = () => {
    const tree = host.render();
    return {
      settings: trackedFocused(nodeWithId(tree, SETTINGS_TRAP_ID)),
      openButton: trackedFocused(action(tree, ADD_REST)),
      editorOpen: optionsOf(tree, 'Herdr').length > 0,
    };
  };

  // With no write running, Esc and Cancel both give the Open pull request button the keyboard.
  await openProject(host, 'flowgauge');
  const idle = {};
  await openEditor(host);
  await host.press('escape');
  idle.esc = holders();
  await openEditor(host);
  await press(host, action(host.render(), ADD_CANCEL));
  idle.cancel = holders();

  // A seat save running: Cancel takes no press, and Esc closes the editor and gives the Settings view the keyboard.
  await showRuntime(host, 'Claude Code');
  await openSeat(host, 'oracle');
  await press(host, control(host.render(), 'Medium'));
  await openEditor(host);
  const saving = press(host, saveControl(host.render()));
  await nextTurn();
  const writing = { cancelHeld: isDisabled(action(host.render(), ADD_CANCEL)) };
  await host.press('escape');
  writing.esc = holders();
  openSave();
  await saving;

  assert.deepEqual({ idle, writing }, {
    idle: { esc: { settings: false, openButton: true, editorOpen: false }, cancel: { settings: false, openButton: true, editorOpen: false } },
    writing: { cancelHeld: true, esc: { settings: true, openButton: false, editorOpen: false } },
  }, 'Esc while a write runs gives the Settings view the keyboard, and with no write the Open pull request button');
});

// Claim V.
// new behaviour
test("an adopter's add-on pull request says its branch needs more work on its opening receipt only", async () => {
  const opens = async (/** @type {object} */ reply) => {
    let opened = false;
    const host = await projectScene(() => choiceRead(ADD_MAIN), {
      'settings-pull': () => { opened = true; return printed(reply); },
      'settings-pulls': () => printed({ pulls: opened ? [addonPull(7, ['herdr', true, false])] : [] }),
    });
    await openEditor(host);
    await pick(host, 'Herdr', 'Off');
    await press(host, solidControl(host.render(), 'Open pull request with 1 change'));
    isSent(host, 'settings-pull', ['herdr=false']);
    return host;
  };
  const lineIndex = (tree, text) => linesOf(tree).findIndex((line) => line.includes(text));

  // With the flag, the line stands under its pull line, and the automatic read after the opening keeps it.
  const host = await opens({ pull: 7, branchWork: true });
  let tree = host.render();
  says(tree, pending(7));
  assert.ok(lineIndex(tree, BRANCH_WORK) !== -1, `the branch work line is drawn: ${linesOf(tree).join(' | ')}`);
  assert.ok(lineIndex(tree, BRANCH_WORK) > lineIndex(tree, pending(7)), 'under the pull line');

  // A Refresh while the pull request is still pending removes it.
  await press(host, refreshControl(tree));
  tree = host.render();
  says(tree, pending(7));
  assert.equal(lineIndex(tree, BRANCH_WORK), -1, 'a Refresh removes the branch work line');

  // A view opened again never draws it.
  await host.reopen();
  await openProject(host, 'flowgauge');
  says(host.render(), pending(7));
  assert.equal(lineIndex(host.render(), BRANCH_WORK), -1, 'a reopened view does not draw the line');

  // A reply without the flag never does.
  const plain = await opens({ pull: 7 });
  says(plain.render(), pending(7));
  assert.equal(lineIndex(plain.render(), BRANCH_WORK), -1, 'no flag, no line');
});

// Views over the window. The expectations are written by hand from card #858's criteria 1 and 5 (the workflow makes no
// space; a view opens over the window and closes with Esc, leaving sessions as they were) and Herdr's overlay contract in
// herdr.d.ts: a window overlay is dragged by any press its mod does not stop, takes no keyboard unless the mod focuses
// itself, and closes through closeOverlay(props().overlay).
test("the panel's Decisions and Floor controls and the Floor's Open board open one overlay over the window and make no space or tab", async () => {
  const panel = await loadPanel(OK);
  const controls = buttonsIn(panel.render()).filter((button) => VIEW_BUTTONS.includes(button.elementId));
  assert.deepEqual(controls.map(labelOf), ['Decisions', 'Floor', 'Board', 'Settings'], 'the panel draws a Decisions, a Floor, a Board and a Settings control');
  // The plan's Visual direction makes them ghost controls: a 1 px outline in foreground plus the clear alpha "00" at rest.
  for (const control of controls) {
    assert.deepEqual([called(control, 'h').at(-1), called(control, 'border_1').length, called(control, 'border_color').at(-1)], [[26], 1, ['foreground00']],
      `${labelOf(control)} is a ghost control 26 high`);
  }
  await panel.click(named(panel.render(), 'Decisions'));
  await panel.click(named(panel.render(), 'Floor'));
  await panel.click(named(panel.render(), 'Settings'));
  assert.deepEqual(panel.overlays, [viewSpec('decisions', undefined), viewSpec('floor', undefined), viewSpec('settings', undefined)],
    'each opens its view in the one keyed window overlay, so Floor takes the place of Decisions and Settings the place of Floor');

  const floor = await floorScene({ ...panelCache([]), boards: [floorBoard('a'), floorBoard('b')] });
  await floor.click(named(floor.render(), 'Open the b board'));
  assert.deepEqual(floor.overlays, [viewSpec('board', '/repos/b')], "Open board opens that project's Board in the same overlay");

  for (const host of [panel, floor]) {
    assert.deepEqual(host.runs.filter(([name]) => SPACE_COMMANDS.includes(name)), [], 'no press makes, shows or closes a space or tab');
    assert.deepEqual(host.closedOverlays, [], 'no press closes an overlay');
  }
});

test('a view in an overlay takes the keyboard, keeps presses from dragging the window, and Esc ends a drag, then closes the sheet, then the overlay', async () => {
  const host = await loadPanel(OK, { view: 'board', repository: '/repos/a', overlay: 'overlay-7' }, { lifecycle: true });
  host.setCache(moveCache());
  await host.started();
  assert.ok(host.panel.focusHandle.is_focused(), 'the overlay copy holds the keyboard from its start');
  assert.deepEqual(host.runs.filter(([name]) => SPACE_COMMANDS.includes(name)), [], 'its start makes, shows or closes no space or tab');
  const tree = host.render();
  assert.deepEqual(called(tree, 'track_focus'), [[host.panel.focusHandle]], 'its root tracks the handle it focused');
  const before = host.stopped;
  handlerOf(tree, 'on_mouse_down')({ button: 'left', click_count: 1, position: IN_READY }, host.cx);
  assert.equal(host.stopped, before + 1, 'a press that reaches its root stops there, so it drags no window');

  // Esc during a drag ends the drag only.
  const drag = dragOn(host);
  drag.press(1, centreOf(1));
  drag.move(IN_READY);
  assert.notEqual(host.panel.drag, null, 'the drag is under way');
  await host.press('escape');
  assert.equal(host.panel.drag, null, 'Esc ends the drag');
  assert.deepEqual(host.closedOverlays, [], 'and leaves the overlay open');

  // Esc with the sheet open closes the sheet only, whether it reaches the sheet first or the root.
  for (const [why, esc] of /** @type {[string, () => unknown][]} */ ([['in the sheet', () => keyIn(host, 'escape')], ['at the root', () => host.press('escape')]])) {
    await host.click(titleOf(host.render(), 1));
    assert.ok(nodeWithId(host.render(), SHEET_ID), `${why}: the sheet is open`);
    assert.equal(nodeWithId(host.render(), 'fabraik-queue-view-close').click, null, `${why}: Close lies inert beneath the sheet`);
    await esc();
    assert.equal(nodeWithId(host.render(), SHEET_ID), undefined, `${why}: Esc closes the sheet`);
    assert.deepEqual(host.closedOverlays, [], `${why}: and leaves the overlay open`);
  }

  // A second Esc, with no drag or sheet, closes the overlay, as its header's Close does.
  await host.press('escape');
  assert.deepEqual(host.closedOverlays, ['overlay-7'], 'the next Esc closes the overlay');
  const close = nodeWithId(host.render(), 'fabraik-queue-view-close');
  assert.equal(labelOf(close), 'Close overlay', 'the header draws Close');
  await host.click(close);
  assert.deepEqual(host.closedOverlays, ['overlay-7', 'overlay-7'], 'Close closes the overlay');
  assert.deepEqual(host.runs.filter(([name]) => SPACE_COMMANDS.includes(name)), [], 'closing makes, shows or closes no space or tab');

  // A copy in its place in the layout keeps its keyboard as the owner left it, lets presses through and draws no Close.
  const placed = await boardScene('/repos/a', moveCache());
  assert.equal(placed.panel.focusHandle.is_focused(), false, 'a copy outside an overlay takes no keyboard');
  handlerOf(placed.render(), 'on_mouse_down')({ button: 'left', click_count: 1, position: IN_READY }, placed.cx);
  assert.equal(placed.stopped, 0, 'and stops no press');
  assert.equal(nodeWithId(placed.render(), 'fabraik-queue-view-close'), undefined, 'and draws no Close');
  await placed.press('escape');
  assert.deepEqual(placed.closedOverlays, [], 'and Esc closes no overlay');
});

// new behaviour
test('the Settings column and the scope bar hold 960 of content inside 24 sides', async () => {
  const tree = (await settingsScene(seatRead())).render();
  const widths = [...walk(tree)].map(([node]) => node).filter((node) => lastCall(node, 'px') === 24).map((node) => lastCall(node, 'max_w'));
  assert.ok(widths.length > 1, 'the scope bar and the column are drawn');
  assert.deepEqual([...new Set(widths)], [1008], 'each is at most 960 wide between its sides');
});

// new behaviour
test('an unsaved pill stands on the edited project and runtime only, and reads at 4.5:1 or better in every mockup theme', async () => {
  const low = [];
  for (const [theme, scene] of [['graphite', GRAPHITE_SCENE], ['ink', presetScene('ink', '20')], ['paper', PAPER_SCENE]]) {
    const host = await settingsScene(seatRead([seatProject('flowgauge'), seatProject('RentCottage')]));
    Object.assign(host, scene);
    await stageOracle(host);
    const tree = host.render();
    const holding = controlsIn(tree).filter((node) => flatText(node).endsWith('1 unsaved'));
    assert.deepEqual(holding.map(labelOf), ['flowgauge, 1 unsaved, current scope', 'Claude Code, 1 unsaved, current runtime'], `${theme}: the pill is scoped to the edit`);
    for (const node of [...holding]) {
      const parents = new Map(walk(node));
      const chip = [...parents.keys()].find((found) => lastCall(found, 'h') === 19);
      assert.ok(chip, `${theme}: the count is a chip`);
      const shade = lastCall(chip, 'text_color');
      assert.equal(shade, MOCKUP_SHADES[theme].working, `${theme}: the pill reads in working's shade`);
      const layers = [];
      for (let found = chip; found !== node; found = parents.get(found)) layers.unshift(lastCall(found, 'bg'));
      const ground = [lastCall(node, 'bg'), ...layers].filter(Boolean).reduce((under, colour) => over(colour, under), [0, 0, 0]);
      const ratio = contrast(over(shade, ground), ground);
      if (!(ratio >= 4.5)) low.push(`${theme}, ${labelOf(node)}: ${ratio.toFixed(2)}`);
    }
  }
  assert.deepEqual(low, [], `each pill reads at 4.5:1 or better:\n${low.join('\n')}`);
});

// new behaviour
test('a Claude seat names its model with no version and says Claude Code picks it, and a Codex seat keeps its exact name', async () => {
  const host = await settingsScene(seatRead());
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  await openSeat(host, 'architect');
  let tree = host.render();
  assert.equal(seatSummaryOf(host, 'architect'), 'Claude Opus, high, 150 turns');
  assert.deepEqual(optionsOf(tree, 'Model').map(spoken), ['Claude Opus', 'Claude Sonnet', 'Claude Haiku', 'fable']);
  await press(host, control(tree, 'Claude Sonnet'));
  tree = host.render();
  assert.ok(draws(tree, 'Saves as sonnet. Claude Code picks the version when a job starts, normally the newest your account offers.'), 'the editor names the saved word');
  assert.ok(draws(tree, 'Turn limit') && labelOf(turnsBox(tree)) === 'Turn limit for architect', 'the turn limit is named');
  await showRuntime(host, 'Codex');
  await openSeat(host, 'architect');
  tree = host.render();
  assert.ok(isCurrent(control(tree, 'gpt-6.2-sol')), 'a Codex seat reads its exact model');
  assert.ok(!flatText(tree).includes('Claude Code picks the version'), 'a Codex seat has no alias line');
});

const SEAT_UNDO = 'Undo the seat save, putting the old values back as unsaved edits';
const UNDO_LINE = 'Applies to next jobs; running jobs stay pinned. Undo puts the old values back as unsaved edits.';
const seatUndo = (tree) => controlsIn(tree).filter((node) => labelOf(node) === SEAT_UNDO);
const MEDIUM = { override: { maxTurns: 60, effort: 'medium' }, changed: ['maxTurns', 'effort'] };
const MEDIUM_75 = { override: { maxTurns: 75, effort: 'medium' }, changed: ['maxTurns', 'effort'] };
const HIGH_60 = { 'seat.claude.oracle.effort': 'high', 'seat.claude.oracle.maxTurns': 60 };
const undoOffered = (host) => {
  const tree = host.render();
  const offered = seatUndo(tree).length === 1;
  assert.equal(footerLines(tree).includes(UNDO_LINE), offered, 'the line about Undo is drawn only with Undo');
  return offered;
};
// A flowgauge scene whose oracle was saved at Medium, and at 75 turns where `turns` is given, the save printing `reply` and
// main then holding `after`; `move` sets what the next read gives.
async function savedOracle(after, reply = savedReply(), /** @type {string | undefined} */ turns = undefined) {
  let next = readReply(seatRead());
  const host = await settingsScene(() => next, undefined, () => { next = readReply(after); return reply; });
  await stageOracle(host);
  if (turns !== undefined) host.type(turnsBox(host.render()), turns);
  await press(host, saveControl(host.render()));
  await settleTurns();
  return { host, move: async (/** @type {ExecResult} */ reply) => { next = reply; await press(host, refreshControl(host.render())); } };
}

// new behaviour
test('Undo on a seat save puts the old values back as unsaved edits, and Save to main sends them with no pull request', async () => {
  let main = seatRead();
  const host = await settingsScene(() => readReply(main), undefined, () => { main = withOracle(MEDIUM_75); return savedReply(HIGH_60); });
  await stageOracle(host);
  host.type(turnsBox(host.render()), '75');
  await press(host, saveControl(host.render()));
  await settleTurns();
  let tree = host.render();
  assert.ok(footerLines(tree).includes(UNDO_LINE), `the receipt says what Undo does: ${footerLines(tree).join(' | ')}`);
  const [undo] = seatUndo(tree);
  assert.ok(undo && contains(footerOf(tree), undo), 'the receipt holds Undo');
  const [[scroll]] = [...walk(tree)].filter(([node]) => called(node, 'overflow_y_scrollbar').length > 0);
  assert.deepEqual(called(footerOf(tree), 'text_size'), called(scroll, 'text_size'), 'the footer, Undo included, reads at the size of the settings above it');
  await press(host, undo);
  tree = host.render();
  assert.ok(draws(tree, ORACLE_STAGED), 'the old value is staged');
  assert.equal(seatSummaryOf(host, 'oracle'), 'fable, high, 60 turns', 'the seat reads its old values');
  assert.deepEqual(collapsesIn(tree), [], 'the open seat is collapsed');
  assert.deepEqual(seatUndo(tree), [], 'the receipt is gone');
  assert.ok(trackedFocused(saveControl(tree)), 'Save holds the keyboard');
  assert.equal(commandsOf(host, 'settings-save').length, 1, 'Undo itself saves nothing');
  await press(host, saveControl(tree));
  assert.deepEqual(commandsOf(host, 'settings-save').at(-1).args.slice(3, -2), ['seat.claude.oracle.effort=default', 'seat.claude.oracle.maxTurns=60'], 'the values main held go back, the shipped one as default');
  assert.deepEqual([...commandsOf(host, 'settings-pull'), ...commandsOf(host, 'settings-undo')], [], 'no pull request is opened');
});

// new behaviour
test('Undo on a seat save shows only while the latest read of main holds every value it saved', async () => {
  const saved = async (/** @type {() => object} */ after, reply = savedReply()) => {
    let main = seatRead();
    const host = await settingsScene(() => readReply(main), undefined, () => { main = after(); return reply; });
    await stageOracle(host);
    await press(host, saveControl(host.render()));
    await settleTurns();
    return { host, move: (next) => { main = next; } };
  };
  const offered = ({ host }) => seatUndo(host.render()).length === 1;
  const warned = { code: 0, stdout: `${JSON.stringify({ saved: REPAIR_COMMIT, replaced: { 'seat.claude.oracle.effort': 'high' }, warning: 'cleanup failed' })}\n`, stderr: '' };
  assert.ok(offered(await saved(() => withOracle(MEDIUM), warned)), 'a save that landed with a warning can be undone');

  const unread = await saved(() => seatRead([{ repository: '/repos/flowgauge', folder: 'flowgauge', problem: 'main could not be fetched' }]));
  assert.ok(footerLines(unread.host.render()).includes('Applies to next jobs; running jobs stay pinned.'), 'with no Undo the line does not name it');
  assert.ok(!offered(unread), 'a read that failed after the save confirms nothing');
  unread.move(withOracle(MEDIUM));
  await press(unread.host, refreshControl(unread.host.render()));
  assert.ok(offered(unread), 'a later read that confirms the save offers it');

  const moved = await saved(() => withOracle(MEDIUM));
  assert.ok(offered(moved), 'offered before main moves');
  moved.move(seatRead());
  await press(moved.host, refreshControl(moved.host.render()));
  assert.ok(!offered(moved), 'main holds another value');
  const gone = await saved(() => withOracle(MEDIUM));
  gone.move(seatRead([seatProject('flowgauge', { seats: [...CLAUDE_SEATS.filter(({ seat }) => seat !== 'oracle'), ...CODEX_SEATS] })]));
  await press(gone.host, refreshControl(gone.host.render()));
  assert.ok(!offered(gone), 'main no longer has the seat');

  const edited = await saved(() => withOracle(MEDIUM));
  await openSeat(edited.host, 'architect');
  await press(edited.host, control(edited.host.render(), 'Low'));
  assert.ok(!offered(edited), 'a new edit clears the receipt');
});

// new behaviour
test('Undo on a seat save stages the value the save replaced, not the older one the panel last read', async () => {
  const { host, move } = await savedOracle(withOracle(MEDIUM_75), savedReply({ 'seat.claude.oracle.effort': 'low', 'seat.claude.oracle.maxTurns': 75 }), '75');
  await press(host, seatUndo(host.render())[0]);
  assert.equal(seatSummaryOf(host, 'oracle'), 'fable, low, 75 turns', 'the values another session saved before this save go back');
  await move(readReply(withOracle({ override: { maxTurns: 70, effort: 'medium' }, changed: ['maxTurns', 'effort'] })));
  assert.equal(seatSummaryOf(host, 'oracle'), 'fable, low, 70 turns', 'a value the save did not change is not staged, so it follows main');
  await press(host, saveControl(host.render()));
  assert.deepEqual(commandsOf(host, 'settings-save').at(-1).args.slice(3, -2), ['seat.claude.oracle.effort=low'], 'Save sends that value');
});

// new behaviour
test('Undo on a seat save is not offered unless every replaced value is known and one differs from the value saved', async () => {
  const offered = async (/** @type {Record<string, unknown> | null} */ replaced) => {
    const reply = replaced === null ? { code: 0, stdout: `${JSON.stringify({ saved: REPAIR_COMMIT })}\n`, stderr: '' } : savedReply(replaced);
    const { host } = await savedOracle(withOracle(MEDIUM_75), reply, '75');
    assert.ok(footerLines(host.render()).includes('Saved to main as a1b2c3d'), 'the receipt stands');
    return undoOffered(host);
  };
  assert.deepEqual({
    all: await offered(HIGH_60),
    none: await offered(null),
    one: await offered({ 'seat.claude.oracle.effort': 'high' }),
    same: await offered({ 'seat.claude.oracle.effort': 'medium', 'seat.claude.oracle.maxTurns': 75 }),
  }, { all: true, none: false, one: false, same: false });
});

// new behaviour
test('a failed Refresh takes Undo off a seat save until a read succeeds', async () => {
  const after = withOracle(MEDIUM);
  const CAUSE = 'settings: main could not be fetched from origin';
  /** @type {[string, ExecResult][]} */
  const failures = [
    ['the whole read', { code: 1, stdout: '', stderr: CAUSE }],
    ['the project', readReply(seatRead([{ repository: FLOWGAUGE, folder: 'flowgauge', problem: CAUSE }]))],
  ];
  for (const [failed, reply] of failures) {
    const { host, move } = await savedOracle(after);
    assert.ok(undoOffered(host), 'offered once a read confirms the save');
    await move(reply);
    assert.ok(linesOf(host.render()).some((line) => line.startsWith('Refresh failed: ')), `${failed} failed`);
    assert.ok(!undoOffered(host), `not offered while ${failed} failed`);
    await move(readReply(after));
    assert.ok(undoOffered(host), `offered again after ${failed} succeeds`);
  }
});

// new behaviour
test('Undo on a seat save is not offered once main moves one of the two values it saved', async () => {
  for (const [moved, override] of Object.entries({ effort: { maxTurns: 75, effort: 'low' }, turns: { maxTurns: 70, effort: 'medium' } })) {
    const { host, move } = await savedOracle(withOracle(MEDIUM_75), savedReply(HIGH_60), '75');
    assert.ok(undoOffered(host), 'offered while main holds both');
    await move(readReply(withOracle({ override, changed: ['maxTurns', 'effort'] })));
    assert.ok(!undoOffered(host), `not offered once main moves the ${moved}`);
  }
});

// new behaviour
test('Undo on a seat save is off while the machine cap saves', async () => {
  let main = choiceRead();
  /** @type {() => void} */
  let open = () => {};
  const gate = new Promise((resolve) => { open = () => resolve(undefined); });
  const host = await projectScene(() => main, {
    'settings-save': () => {
      main = choiceRead({}, {}, { seats: [...CLAUDE_SEATS.map((seat) => (seat.seat === 'oracle' ? { ...seat, ...MEDIUM } : seat)), ...CODEX_SEATS] });
      return savedReply();
    },
    'settings-cap': async () => { await gate; return { code: 0, stdout: 'The cap is saved and applies at once.\n', stderr: '' }; },
  });
  await showRuntime(host, 'Claude Code');
  await openSeat(host, 'oracle');
  await press(host, control(host.render(), 'Medium'));
  await press(host, saveControl(host.render()));
  await settleTurns();
  await press(host, control(host.render(), 'This machine'));
  const [box] = nodesOf(host.render(), 'input');
  host.type(box, '5');
  const saving = host.task(() => host.emit(box, 'submit'));
  await nextTurn();
  await openProject(host, 'flowgauge');
  assert.equal(commandsOf(host, 'settings-cap').length, 1, 'the cap save runs');
  assert.ok(isDisabled(seatUndo(host.render())[0]), 'off while the cap saves');
  open();
  await saving;
  assert.ok(!isDisabled(seatUndo(host.render())[0]), 'on once it ends');
});

// new behaviour
test('Undo on a seat save is off while main is read or another write runs', async () => {
  const isOff = (host) => {
    const [undo] = seatUndo(host.render());
    assert.ok(undo, 'Undo is drawn');
    return isDisabled(undo);
  };
  const withEffort = () => choiceRead({}, {}, { seats: [...CLAUDE_SEATS.map((seat) => (seat.seat === 'oracle' ? { ...seat, ...MEDIUM } : seat)), ...CODEX_SEATS] });
  let main = choiceRead();
  /** @type {() => void} */
  let open = () => {};
  const gate = new Promise((resolve) => { open = () => resolve(undefined); });
  const writing = await projectScene(() => main, {
    'settings-save': async (operands) => {
      if (operands.includes('waitForOwner=always')) await gate;
      else main = withEffort();
      return savedReply();
    },
  });
  await showRuntime(writing, 'Claude Code');
  await openSeat(writing, 'oracle');
  await press(writing, control(writing.render(), 'Medium'));
  await press(writing, saveControl(writing.render()));
  await settleTurns();
  assert.ok(!isOff(writing), 'on at rest');
  await pick(writing, 'Wait for you', 'Always');
  const saving = press(writing, action(writing.render(), SAVE));
  await nextTurn();
  assert.ok(isOff(writing), 'off while the gate saves');
  open();
  await saving;

  let seats = seatRead();
  /** @type {Promise<void> | null} */
  let readGate = null;
  const reading = await settingsScene(async () => {
    if (readGate !== null) await readGate;
    return readReply(seats);
  }, undefined, () => { seats = withOracle(MEDIUM); return savedReply(); });
  await stageOracle(reading);
  await press(reading, saveControl(reading.render()));
  await settleTurns();
  assert.ok(!isOff(reading), 'on once the read confirms the save');
  readGate = new Promise((resolve) => { open = () => resolve(undefined); });
  const refreshing = press(reading, refreshControl(reading.render()));
  await nextTurn();
  assert.ok(isOff(reading), 'off while main is read');
  open();
  await refreshing;
});

// new behaviour
test('Undo to a turn limit now above the cap stages it refused, with Save off and the keyboard in the view', async () => {
  let main = withOracle({ override: { maxTurns: 80 } });
  const host = await settingsScene(() => readReply(main), undefined, () => { main = withOracle({ override: { maxTurns: 60 }, turnCap: 70 }); return savedReply({ 'seat.claude.oracle.maxTurns': 80 }); }, SETTINGS_OVERLAY);
  await openProject(host, 'flowgauge');
  await showRuntime(host, 'Claude Code');
  await openSeat(host, 'oracle');
  host.type(turnsBox(host.render()), '60');
  await press(host, saveControl(host.render()));
  await settleTurns();
  const [undo] = seatUndo(host.render());
  assert.ok(undo, 'the receipt offers Undo');
  await press(host, undo);
  const tree = host.render();
  assert.ok(footerLines(tree).includes('Save is off until the turns on oracle on Claude Code are fixed.'), 'the refusal names the seat');
  assert.ok(isDisabled(saveControl(tree)), 'Save is off');
  assert.ok(trackedFocused(nodeWithId(tree, SETTINGS_TRAP_ID)), 'the view holds the keyboard');
});
