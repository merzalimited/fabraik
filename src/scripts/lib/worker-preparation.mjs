// worker-preparation.mjs — decides whether a worker is ready to take a card. worker-home.mjs imports it from the verified
// copy of the reviewed commit, never from the live Home, in a process secureHomeGit has made safe.

import { join } from 'node:path';
import { reviewedHomeProblem, runGit } from './worker-home.mjs';

/** @param {string} folder */
function fetchedMain(folder) {
  const { status, stdout } = runGit(['-C', folder, 'rev-parse', '--verify', 'refs/remotes/origin/main^{commit}']);
  if (status !== 0) throw new Error('origin/main could not be read');
  return stdout.trimEnd();
}

/**
 * The verdict on preparing a job of `project`: ready, with the commits it read, or a refusal code. `pin` is the copy this
 * module runs from.
 * @param {{ home: string, pin: string, project: string, card: string, commit: string }} job
 */
export function prepareWorkerJob({ home, project, commit }) {
  const homeMain = fetchedMain(home);
  const cloneMain = fetchedMain(join(home, 'projects', project));
  // Last, so that a Home changed while preparation ran is refused.
  const problem = reviewedHomeProblem(home, commit);
  return problem ? { ready: false, code: problem } : { ready: true, commit, homeMain, cloneMain };
}
