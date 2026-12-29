#!/usr/bin/env node
// PreToolUse(Bash) guard: apply Git and Home checkout refusals, then grant cleanup-specific permission only
// from this installed root. The classifier documents the accident-catcher's wider limits.
// The run's mark reaches the publishing rule here: under PRE_APPROVED_RUN_SESSION a session publishes in its own
// checkout and origin, pushes only its own branch, and readies or merges nothing while its card carries show-me-first;
// an unreadable call is refused, not passed. PRE_APPROVED_RUN_CARD, which the coordinator sets on each job session it
// starts, binds that session to the one card it names, and PRE_APPROVED_RUN_REPO, which the Home sets on a job it starts
// for an enrolled project, binds it to that repository's id and the job checkout registered for the one enrolled clone
// recording that id. FABRAIK_COORDINATED_JOB=1, which a Herdr coordinator sets on the
// job it starts, makes the guard take the Herdr path, which also needs the head its review named.
// A session the desktop app started in its sidebar has no such environment, so with no mark in the
// environment the first is read as a whole line of the first message of the transcript the payload
// names. In the desktop app a first message that cannot be read refuses every publish.
import { join } from "node:path";
import { blockReason, cleanupPermission } from "../../scripts/lib/unsafe-git.mjs";
import { checkoutContext, cleanupTrust, homeJobWorktrees, isHomeRootCheckout } from "../../scripts/lib/checkout-context.mjs";
import { gitRunner } from "../../scripts/lib/factory-sync.mjs";
import { coordinatedHomeProjects, homeJobOf, homeRepositories, launchableEntryAt, readJobPolicy } from "../../scripts/lib/home-project.mjs";
import { fileRunMarks } from "../../scripts/lib/run-marks.mjs";
import { LOCAL_HERDR_TERMINAL, treeSettings } from "../../scripts/lib/runtimes.mjs";
import { workflowRoots } from "../../scripts/lib/workflow-pin.mjs";

const { code, operating: installedRoot } = workflowRoots(import.meta.url);

const environmentMarks = {
  preApprovedStart: process.env.PRE_APPROVED_RUN_SESSION,
  boundCard: process.env.PRE_APPROVED_RUN_CARD,
  boundRepository: process.env.PRE_APPROVED_RUN_REPO,
  coordinated: process.env.FABRAIK_COORDINATED_JOB === "1",
};
const environmentMarked = environmentMarks.preApprovedStart !== undefined;
const inDesktopApp = process.env.CLAUDE_CODE_ENTRYPOINT === "claude-desktop";

// The clone a bound job publishes from. In a Home, the clone at <home>/projects/<name> of the one coordinated entry
// recording `repositoryId` that launchableEntry admits; zero or several such entries throw, so a slug or a registered
// checkout alone binds nothing (AGENTS.md guarantee 1). Outside a Home, the installed root.
function boundClone(repositoryId) {
  if (homeRepositories(installedRoot) === null) return installedRoot;
  const { runtimes } = readJobPolicy({ cwd: installedRoot, home: installedRoot });
  const clones = coordinatedHomeProjects(installedRoot).flatMap(({ root }) => {
    try {
      const entry = launchableEntryAt(installedRoot, root, runtimes);
      return entry.repositoryId === repositoryId ? [join(installedRoot, "projects", entry.name)] : [];
    } catch {
      return [];
    }
  });
  if (clones.length !== 1) throw new Error(`${clones.length} enrolled projects of ${installedRoot} record the repository ID ${repositoryId}`);
  return clones[0];
}

// A bound job's registered checkout, read only on the bound path so every other path loads without herdr-checkout.mjs.
// A failed load or selection refuses the bound publish instead of crashing the hook, whose crash would let the call through.
async function boundBinding(repositoryId, card) {
  let checkedJobCheckout;
  try {
    ({ checkedJobCheckout } = await import("../../scripts/lib/herdr-checkout.mjs"));
  } catch (error) {
    checkedJobCheckout = () => {
      throw error;
    };
  }
  return {
    repositoryId,
    worktree: () => {
      const clone = boundClone(repositoryId);
      return checkedJobCheckout(clone, card, gitRunner(clone)).worktree;
    },
  };
}

// The checkout a coordinated job's read witnesses: its own folder for `git rev-parse HEAD`, and for a Home-root session's
// `git -C <worktree> rev-parse HEAD` the job worktree homeJobOf finds in the clone bound to its repository ID, as a
// bound publish selects it. Any other worktree throws, so it records nothing. The worktree is written unquoted with no
// blank or quote, or wholly in single or double quotes with no quote, backslash, `$` or backtick inside; any other
// spelling is not this read.
const HOME_READ = /^git -C (?:([^\s'"]+)|'([^'"\\$`]+)'|"([^'"\\$`]+)") rev-parse HEAD$/;
function witnessedCheckout(cmd, payload, marks) {
  const read = HOME_READ.exec(cmd);
  const path = read?.[1] ?? read?.[2] ?? read?.[3];
  if (path === undefined) return { root: installedRoot, worktree: payload.cwd };
  const job = homeJobOf(path, installedRoot);
  const clone = boundClone(marks.boundRepository);
  if (!job || job.entry.repositoryId !== marks.boundRepository || join(installedRoot, "projects", job.entry.name) !== clone) {
    throw new Error(`${path} is not a job worktree of the clone bound to this session`);
  }
  return { root: clone, worktree: job.worktree };
}

/** @returns {never} */
function refusePublishing(session, why) {
  console.error(`Blocked: ${session} ${why}.`);
  process.exit(2);
}

// This session's marks: the environment's where it holds one, else its first message's. Outside the desktop
// app no session is started with a mark in its first message, so one that cannot be read there is unmarked.
function sessionMarks(payload) {
  if (environmentMarked) return environmentMarks;
  const path = payload?.transcript_path;
  const marks = typeof path === "string" && path.length > 0 ? fileRunMarks(path) : { unreadable: "the hook payload names no transcript" };
  return marks.unreadable && !inDesktopApp ? {} : marks;
}

// The session that may publish, or whose mark cannot be read, as its refusals name it.
function publishingSession(marks) {
  if (marks.preApprovedStart !== undefined) return "a pre-approved run session";
  return marks.unreadable ? "a desktop app session whose run mark cannot be read" : null;
}

let raw = "";
process.stdin.on("data", (d) => (raw += d));
process.stdin.on("end", async () => {
  let payload;
  // Uninspectable input keeps existing Git checks fail-open, with a diagnostic, but can
  // never confer cleanup permission. There is no static cleanup allowance to fall back to.
  // A session that may publish is refused instead.
  try {
    payload = JSON.parse(raw);
  } catch {
    const session = publishingSession(sessionMarks(null));
    if (session) refusePublishing(session, "is refused a call whose hook payload is unparseable");
    console.error("block-unsafe-git: unparseable hook payload; rules NOT applied to this call.");
    process.exit(0);
  }
  const marks = sessionMarks(payload);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)
      || typeof payload.tool_input?.command !== "string") {
    const session = publishingSession(marks);
    if (session) refusePublishing(session, "is refused a call whose hook payload holds no string command");
    console.error("block-unsafe-git: no string command in hook payload; rules NOT applied to this call.");
    process.exit(0);
  }
  const cmd = payload.tool_input.command;
  const hasCwd = typeof payload.cwd === "string" && payload.cwd.length > 0;
  if (!hasCwd) console.error("block-unsafe-git: no string cwd; cleanup permission unavailable.");
  // The process directory preserves the existing Git-check fallback, never cleanup approval.
  const sessionCwd = hasCwd ? payload.cwd : process.cwd();
  const { checkout, unresolved } = checkoutContext(sessionCwd, installedRoot);
  if (unresolved) {
    console.error(`block-unsafe-git: ${unresolved.slice(0, 400)}; the integration-checkout rule is NOT applied to this call.`);
  }
  const bound = marks.preApprovedStart !== undefined && marks.boundRepository !== undefined
    ? { bound: await boundBinding(marks.boundRepository, marks.boundCard) } : {};
  const reason = blockReason(cmd, checkout, {
    preApproved: marks.preApprovedStart === undefined ? null : { boundCard: marks.boundCard, coordinated: marks.coordinated === true, ...bound },
    runMarkUnreadable: marks.unreadable ?? "",
    homeJobs: () => homeJobWorktrees(installedRoot),
    isEnrolledHomeRoot: environmentMarks.boundRepository === undefined ? undefined : (dir) => isHomeRootCheckout(dir, installedRoot),
  });
  if (reason) {
    console.error(`Blocked: ${reason}. Guards Claude's tool calls only; run it in your own terminal if you truly need it.`);
    process.exit(2);
  }
  if (cleanupPermission(cmd, false) === "deny") {
    const { trusted, cause } = cleanupTrust(installedRoot, payload.cwd, process.cwd());
    const permission = cleanupPermission(cmd, trusted);
    if (permission === "deny") {
      console.error(`Blocked: cleanup requires the current trusted root ${installedRoot}: ${cause}. Run a current verified helper from that root, or, if the root is not current, invoke the current verified helper by absolute path under ordinary runtime review.`);
      process.exit(2);
    }
    if (permission === "allow") {
      console.log(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "allow",
          permissionDecisionReason: `Cleanup runs the verified helper in the trusted root ${installedRoot}`,
        },
      }));
    }
  } else if ((cmd === "git rev-parse HEAD" || (HOME_READ.test(cmd) && payload.cwd === installedRoot)) && process.platform === "linux" && code !== installedRoot && code === process.env.FABRAIK_WORKFLOW_ROOT
      && environmentMarked && marks.coordinated && hasCwd && LOCAL_HERDR_TERMINAL.test(process.env.HC_TERMINAL_ID ?? "")
      && payload.hook_event_name === "PreToolUse" && payload.tool_name === "Bash") {
    try {
      if (treeSettings(code).herdr) {
        const { recordClaudeCheckoutWitness } = await import("../../scripts/lib/herdr-cleanup.mjs");
        const cause = await recordClaudeCheckoutWitness({ ...witnessedCheckout(cmd, payload, marks), launchRoot: installedRoot, code, payload, marks });
        if (cause) {
          console.error(`block-unsafe-git: checkout witness unavailable: ${cause}`);
          console.log(JSON.stringify({ hookSpecificOutput: {
            hookEventName: "PreToolUse",
            additionalContext: `Checkout witness unavailable: ${cause}. If this job resumed after a restart, relay this cause to the Coordinator once.`,
          } }));
        }
      }
    } catch {
      // An unverified checkout is not a job read. Never echo a path or a tool error to the session.
    }
  }
  process.exit(0);
});
