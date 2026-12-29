#!/usr/bin/env node
// PreToolUse(Bash) guard — stop Codex bypassing the local gates.
// Governs Codex's Bash tool calls ONLY (a manual commit in your own terminal is not a
// tool call), so your escape hatch survives. It is not a security boundary: the head of
// scripts/lib/unsafe-git.mjs says what does and does not limit a push. blockReason() judges the
// command using its checkout and the session's run restrictions. The run can be marked by the
// launcher or bound to a native app session. A failed native lookup cannot drop those restrictions.
// A Codex Herdr job's calls, and a direct reviewer's whose launch names a workflow snapshot, are judged by that version's
// copy of this file, which this one runs in its place.
// PRE_APPROVED_RUN_CARD, which the coordinator sets on each job session it starts, binds that session to the one card it names.
import { pathToFileURL } from "node:url";
import { lstatSync } from "node:fs";
import { join } from "node:path";

// Loaded only once this copy is known to judge the call, so a checkout whose guard modules are broken or have moved on
// cannot stop a pinned version's guard.
const loadGuard = async () => ({
  ...await import("../../scripts/lib/unsafe-git.mjs"),
  ...await import("../../scripts/lib/checkout-context.mjs"),
  ...await import("../../scripts/lib/codex-hook-adapters.mjs"),
  ...await import("../../scripts/lib/runtimes.mjs"),
});

/** @returns {never} */
function refuse(reason, terminalHint = false) {
  const hint = terminalHint ? " Guards Codex's tool calls only; run it in your own terminal if you truly need it." : "";
  console.error(`Blocked: ${reason}.${hint}`);
  process.exit(2);
}

/** @returns {never} */
function refusePreApproved(why) {
  refuse(`a pre-approved run session ${why}`);
}

let operatingRoot = "";

/**
 * @param {string} raw
 * @param {Awaited<ReturnType<typeof loadGuard>>} guard
 */
async function judge(raw, {
  READ_ONLY_SEAT, blockReason, checkoutContext, homeJobWorktrees, isHomeRootCheckout, CODEX_HERDR_BIND, bindCodexHerdrJob, codexCommandForGuard,
  codexCwdForGuard, homeCodexLaunch, readCodexAppRun, readCodexHerdrDeliveryBinding, readCodexHerdrTerminal, SEAT_ROLE_ENV,
  treeSettings,
}) {
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    // Classify from the session anchor even when the command payload cannot be parsed.
  }
  let sessionCwd;
  try {
    sessionCwd = process.cwd();
  } catch {
    // A removed session directory leaves an unavailable anchor.
  }
  // A read-only seat launch meets the restricted floor without its terminal or run marks being read.
  const seat = process.env[SEAT_ROLE_ENV] !== undefined;
  const herdr = seat ? null : readCodexHerdrTerminal({ operatingRoot });
  const connection = seat ? null : herdr ?? readCodexAppRun({ sessionCwd, payload, operatingRoot });
  let runUnavailable = seat ? READ_ONLY_SEAT : connection?.runUnavailable;
  const appJob = connection?.kind === "pre-approved" ? { card: connection.card, worktree: connection.worktree } : undefined;
  const preApprovedStart = seat ? undefined : connection === null ? process.env.PRE_APPROVED_RUN_SESSION : appJob && connection.runStart;
  const boundCard = seat || connection !== null ? undefined : process.env.PRE_APPROVED_RUN_CARD;

  if (payload === undefined) {
    if (runUnavailable) refuse(runUnavailable);
    if (preApprovedStart !== undefined) refusePreApproved("is refused a call whose hook payload is unparseable");
    // An ordinary session stays available when the hook payload format changes, with an advisory.
    console.error("block-unsafe-git: unparseable hook payload — rules NOT applied to this call.");
    process.exit(0);
  }

  const cmd = codexCommandForGuard(payload?.tool_input);
  if (cmd === "" && (connection !== null || seat)) {
    refuse(runUnavailable ?? "a native app run session is refused a call whose hook payload holds no string command");
  }
  const binding = herdr && (cmd === CODEX_HERDR_BIND || payload?.tool_input?.command === CODEX_HERDR_BIND);
  // Binding checks the actual integration root and never opens a cwd supplied by the submitted command.
  const { checkout, unresolved } = binding ? {} : checkoutContext(codexCwdForGuard(payload) || sessionCwd, operatingRoot);
  if (unresolved) {
    const message = connection === null ? unresolved : "git cannot resolve the command working directory";
    console.error(`block-unsafe-git: ${message} — the integration-checkout rule is NOT applied to this call.`);
  }
  if (cmd === "" && preApprovedStart !== undefined) refusePreApproved("is refused a call whose hook payload holds no string command");
  let codexHerdr;
  let observedCheckout;
  let unverifiedWorktree;
  let homeCodex = seat ? { refusal: READ_ONLY_SEAT, worktree: "" } : undefined;
  // A marker lookup that fails counts as a home, so the floor below still applies.
  const atHome = () => {
    try { return lstatSync(join(operatingRoot, ".agents", "home-projects.json"), { throwIfNoEntry: false }) !== undefined; } catch { return true; }
  };
  if (herdr && !herdr.terminal && herdr.runUnavailable && atHome()) {
    // At a home, a terminal whose identity cannot be read may be one of its jobs without its marks, so it meets the
    // restricted floor. On Linux the dispatch below refuses one whose marks remain before this runs.
    homeCodex = { refusal: herdr.runUnavailable, worktree: "" };
  } else if (herdr?.terminal && !binding) {
    let launchRefusal = "";
    let bound;
    try {
      codexHerdr = await readCodexHerdrDeliveryBinding({ herdr, payload, operatingRoot,
        observeCheckout: (observation) => { observedCheckout = observation; },
      });
      runUnavailable = codexHerdr.runUnavailable;
    } catch (error) {
      runUnavailable = /** @type {Error} */ (error).message;
      if (/** @type {Error} */ (error).cause === "launch") launchRefusal = runUnavailable;
      ({ bound, worktree: unverifiedWorktree } = /** @type {Error & { bound?: { card: number, project: string }, worktree?: string }} */ (error));
    }
    // A home-launched job, or any job at a home, meets the restricted floor without the launch proof; a home-launched job
    // works only in its bound worktree, and claims and starts only its bound card and project, before and after that
    // worktree exists.
    if (homeCodexLaunch(herdr.terminal) || (launchRefusal && atHome())) homeCodex = { refusal: launchRefusal, worktree: codexHerdr?.worktree ?? "", ...(codexHerdr?.bound ?? bound) };
  }
  const reason = blockReason(cmd, checkout, {
    preApproved: (codexHerdr?.runStart ?? preApprovedStart) === undefined ? null : { appJob, boundCard, codexHerdr },
    appRun: Boolean(connection?.kind || codexHerdr),
    runUnavailable,
    herdrTerminal: Boolean(herdr?.terminal || homeCodex),
    homeJobs: () => homeJobWorktrees(operatingRoot),
    isEnrolledHomeRoot: process.env.PRE_APPROVED_RUN_REPO === undefined ? undefined : (dir) => isHomeRootCheckout(dir, operatingRoot),
    homeCodex,
  });
  if (reason) refuse(reason, connection === null);
  // The worktree whose HEAD check owes a witness: a verified root thread's, or the one found before its checkout proof failed.
  const witnessWorktree = codexHerdr ? observedCheckout && codexHerdr.worktree : unverifiedWorktree;
  const workdir = Object.hasOwn(payload?.tool_input ?? {}, "workdir") ? payload.tool_input.workdir : payload?.cwd;
  if (binding) {
    const bindReason = await bindCodexHerdrJob({ herdr, payload, operatingRoot, sessionCwd });
    if (bindReason) refuse(bindReason);
  } else if (typeof workdir === "string" && workdir === witnessWorktree
      && (cmd === "git rev-parse HEAD"
        || cmd === `cd "${workdir.replace(/["\\$`]/g, "\\$&")}" && git rev-parse HEAD`)) {
    try {
      if (treeSettings(operatingRoot).herdr) {
        if (!codexHerdr) throw new Error("the checkout proof failed");
        const { recordCodexCheckoutWitness } = await import("../../scripts/lib/herdr-cleanup.mjs");
        await recordCodexCheckoutWitness(codexHerdr, observedCheckout);
      }
    } catch (error) {
      // Fixed text only: the error can quote the record's content.
      const { witnessFault } = /** @type {Error & { witnessFault?: "lock" | "existing" }} */ (error);
      const cause = witnessFault === "lock" ? "another cleanup holds the lock"
        : witnessFault === "existing" ? "an existing witness is unreadable or conflicts"
          : "the checkout or its record could not be verified or written";
      refuse(`the checkout witness for this job could not be recorded: ${cause}. Run the same command again. If it fails twice, report this cause and continue: only this command is refused, and the root update holds unless it can verify this job's witness`);
    }
  }
  process.exit(0);
}

// The pin module is loaded here, not at the top, so failing to load it blocks as any other unverified version does. Each
// blocking Codex hook carries this message itself for the same reason.
let pinned;
try {
  const { pinnedCodexHook, workflowRoots } = await import("../../scripts/lib/workflow-pin.mjs");
  operatingRoot = workflowRoots(import.meta.url).operating;
  pinned = pinnedCodexHook(import.meta.url);
  if (pinned) await import(pathToFileURL(pinned).href);
} catch (error) {
  console.error(`Blocked: this Codex job's workflow version could not be verified: ${/** @type {Error} */ (error).message}. Retry once Herdr answers, or resume the job through the coordinator.`);
  process.exit(2);
}
if (!pinned) {
  const guard = await loadGuard().catch((error) => refuse(`the guard's modules could not be loaded: ${error.message}`));
  let raw = "";
  process.stdin.on("data", (d) => (raw += d));
  process.stdin.on("end", () => judge(raw, guard));
}
