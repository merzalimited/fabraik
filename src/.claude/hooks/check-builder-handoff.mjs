#!/usr/bin/env node
// PreToolUse(Agent) guard: refuses an unreadable envelope and forwards the runtime's caller type separately from the
// child request. Shared handoff logic and tests live in scripts/lib/handoff-check.mjs; exit 2 blocks the request. An
// admitted builder dispatch records the job's `build` event, which never changes the admission.
import { isAbsolute } from "node:path";
import { BUILDER_SEATS, checkHandoff } from "../../scripts/lib/handoff-check.mjs";

// Why the request in the parsed envelope is refused, or null.
function refusal(envelope) {
  if (envelope === null || typeof envelope !== "object" || Array.isArray(envelope)) {
    return "agent handoff payload is unreadable";
  }
  const res = checkHandoff(envelope.tool_input, { callerType: envelope.agent_type });
  return res.ok ? null : /** @type {string} */ (res.reason);
}

// Records `build` and returns the failure line, or null. The history module is imported here, only for an admitted
// builder, so a refusal or any other seat loads nothing more. The Codex builder-start hook keeps its own copy because
// each runtime's hooks are installed without the other's.
async function recordBuild({ cwd, session_id }) {
  /** @type {string | null} */
  let line = null;
  try {
    const { recordJobEvent } = await import("../../scripts/lib/job-history.mjs");
    recordJobEvent("build", { root: cwd, runtime: "claude", session: session_id }, { output: (text) => { line = text; } });
  } catch {
    line = "job history: not recorded (build): module-unavailable";
  }
  return line;
}

let raw = "";
process.stdin.on("data", (d) => (raw += d));
process.stdin.on("end", async () => {
  let envelope;
  try { envelope = JSON.parse(raw); } catch { envelope = null; }
  const reason = refusal(envelope);
  if (reason === null) {
    if (!BUILDER_SEATS.includes(envelope.tool_input?.subagent_type)) return;
    // The envelope's cwd is the job's root, so an envelope without an absolute one has no job to attribute.
    if (typeof envelope.cwd !== "string" || !isAbsolute(envelope.cwd)) return;
    const line = await recordBuild(envelope);
    // Claude Code shows a hook's systemMessage to the user and discards the error output of a hook that exits 0.
    if (line !== null) console.log(JSON.stringify({ systemMessage: line }));
    return;
  }
  // The exit code is set, never forced with process.exit, which drops whatever of a long reason a full pipe has not
  // yet taken.
  console.error(`Blocked: ${reason}.`);
  process.exitCode = 2;
});
