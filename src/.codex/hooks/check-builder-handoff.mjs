import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const RECORD = "record-bound-handoff";
const HOOK = fileURLToPath(import.meta.url);
// The archive keeps an assignment of at most this many bytes. The guard holds the number itself, so that it loads no
// archive module, and the hook test fails where the two numbers differ.
const KEPT_BYTES = 65_536;
const digest = (text) => createHash("sha256").update(text).digest("hex");

// The handoff bound to a starting builder is its assignment in plain text, so the child dispatch archive keeps it
// under the root session and a send identifier naming the builder. A separate process stores it. The guard starts it
// in the worktree that holds the handoff and tells it only the session, the builder and a digest of the text handed
// over; the process reads the bound file from that worktree with the reader the guard used, which refuses a link it
// finds on the path, and stores it only while it still carries that text. The guard gives the process no input, output
// or Node option of its own and does not wait for it, so nothing the archive does delays or changes its answer. The
// process has nowhere to report: a handoff the archive cannot keep leaves no record.
function startRecorder({ worktree, session, builder, text }) {
  try {
    const recorder = spawn(process.execPath, [HOOK, RECORD, session, builder, digest(text)], {
      cwd: worktree, detached: true, stdio: "ignore", windowsHide: true,
    });
    recorder.on("error", () => {});
    recorder.unref();
  } catch {
    // A recorder that cannot start leaves the guard's answer as it stands.
  }
}

// Records `build` for the bound builder and returns the failure line, or null. The history module is imported here, only
// for a bound builder, so no other tool call loads it. The Claude handoff hook keeps its own copy because each runtime's
// hooks are installed without the other's.
async function recordBuild({ worktree, session }) {
  /** @type {string | null} */
  let line = null;
  try {
    const { recordJobEvent } = await import("../../scripts/lib/job-history.mjs");
    recordJobEvent("build", { root: worktree, runtime: "codex", session }, { output: (text) => { line = text; } });
  } catch {
    line = "job history: not recorded (build): module-unavailable";
  }
  return line;
}

function guard(operatingRoot, codexHandoffHook) {
  let raw = "";
  process.stdin.on("data", (d) => (raw += d));
  process.stdin.on("end", async () => {
    const { status, stdout, stderr, bound } = await codexHandoffHook(raw, { operatingRoot });
    const line = bound ? await recordBuild(bound) : null;
    // Codex adds plain stdout as context but shows a warning only from JSON, so a failure line moves the exact context
    // into `additionalContext` beside it.
    process.stdout.write(line === null ? stdout : JSON.stringify({
      systemMessage: line, hookSpecificOutput: { hookEventName: "SubagentStart", additionalContext: stdout },
    }));
    process.stderr.write(stderr);
    process.exitCode = status;
    // A text has at least as many bytes as its length, so one longer than the archive keeps is never stored.
    if (bound && bound.text.length <= KEPT_BYTES) startRecorder(bound);
  });
}

if (process.argv[2] === RECORD) {
  const { containedEntry, readContainedEntry } = await import("../../scripts/lib/checkout-context.mjs");
  const { HANDOFF_DIRS } = await import("../../scripts/lib/codex-hook-adapters.mjs");
  const [session, builder, handedOver] = process.argv.slice(3);
  const text = readContainedEntry(containedEntry(".", [...HANDOFF_DIRS, session, builder + ".md"]));
  if (digest(text) === handedOver) {
    const archive = await import("../../scripts/lib/child-dispatch-archive.mjs");
    archive.captureChildDispatch(".", {
      runtime: "codex", session, sendId: "handoff-" + builder, operation: "start", target: null, body: text,
    });
  }
} else {
  // A Codex Herdr job, and a direct reviewer whose launch names a workflow snapshot, runs that version's copy of this
  // file. The pin module is loaded here, so failing to load it blocks as any other unverified version does;
  // block-unsafe-git.mjs carries the same message for that reason.
  let operatingRoot;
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
    // Loaded only now, so a checkout whose adapter is broken cannot stop a pinned version's guard.
    let adapters;
    try {
      adapters = await import("../../scripts/lib/codex-hook-adapters.mjs");
    } catch (error) {
      console.error(`Blocked: the guard's modules could not be loaded: ${/** @type {Error} */ (error).message}.`);
      process.exit(2);
    }
    guard(operatingRoot, adapters.codexHandoffHook);
  }
}
