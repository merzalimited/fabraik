// init-manual.mjs — how `fabraik init` puts the shared workflow section into the customer's AGENTS.md.
//
// insertSharedRegion(existing, region, tail, title): returns { text, changed }, or throws a refusal. `existing` is the
// manual's text, or undefined where the repository holds none; `region` is the text between the two markers; `tail` is
// the product part that follows them; `title` heads a manual written from nothing. An existing manual is only ever
// added to at its end, so every byte the customer wrote stays where it was.
//
// manualTailProblem(manual, exists): nothing, or one sentence naming the first fault in the part of a manual after its
// shared section. `exists(path)` answers whether the installed tree will hold a repository-relative path. It is the
// check the installed contract test makes of that part, made before an existing manual is accepted as it is.
//
// Neither reads or writes a file.

import { REGION_END, REGION_START, regionText } from '../../src/scripts/lib/factory-sync.mjs';
import { productTailShapeProblem } from '../../src/scripts/lib/repository-shape.mjs';

const MANUAL = 'AGENTS.md';

const sharedPart = (region, tail) => `${REGION_START}\n${region}${REGION_END}\n\n${tail}`;

// Every line holding a marker string, whole or inside other text: the installed contract test counts the marker
// strings anywhere in the file, so a marker in a sentence breaks an install as surely as a second marker line.
function markerLines(text) {
  return text.split('\n').flatMap((line, index) =>
    [REGION_START, REGION_END].filter((marker) => line.includes(marker)).map((marker) => ({ marker, number: index + 1, alone: line === marker })));
}

// The first appearance that keeps the two markers from being one start line followed by one end line.
function strayMarker(found) {
  const repeated = (hit, index) => found.findIndex((other) => other.marker === hit.marker) !== index;
  const stray = found.find((hit) => !hit.alone) ?? found.find(repeated);
  if (stray) return stray;
  return found.length === 2 && found[0].marker === REGION_START ? undefined : found[0];
}

export function insertSharedRegion(existing, region, tail, title) {
  if (existing === undefined) return { text: `# ${title}\n\n${sharedPart(region, tail)}`, changed: true };
  const found = markerLines(existing);
  if (found.length === 0) {
    return { text: `${existing}${existing.endsWith('\n') ? '' : '\n'}\n${sharedPart(region, tail)}`, changed: true };
  }
  const stray = strayMarker(found);
  if (stray) {
    throw new Error(
      `${MANUAL} line ${stray.number} holds the marker string "${stray.marker}" where it cannot be read as the shared workflow section: "${REGION_START}" and "${REGION_END}" may each appear once only in the file, alone on its line, the start before the end. Reword or remove line ${stray.number} and run again.`,
    );
  }
  if (regionText(existing, MANUAL) !== region) {
    throw new Error(
      `${MANUAL} already holds a shared workflow section, and it differs from the one this command installs. Updating an install is not what this command does: a repository that already carries the workflow is brought up to date with \`fabraik update\`, as docs/INSTALL.md says.`,
    );
  }
  return { text: existing, changed: false };
}

const firstCell = (row) => row.split('|')[1].trim();

export function manualSecurityLinkTargets(manual) {
  const end = manual.indexOf(REGION_END);
  if (end === -1) return [];
  const product = manual.slice(end);
  const surfacesAt = product.search(/^## Surfaces$/m);
  if (surfacesAt === -1) return [];
  const rows = product.slice(surfacesAt).split('\n').filter((line) => line.startsWith('|')).slice(2);
  const securityRow = rows.find((row) => firstCell(row) === 'security review');
  const securityCell = securityRow?.split('|')[2] ?? '';
  return [...securityCell.matchAll(/\]\(([^)#\s]+)[^)]*\)/g)].map((match) => match[1]);
}

export function manualTailProblem(manual, exists) {
  const product = manual.slice(manual.indexOf(REGION_END));
  const shapeFault = productTailShapeProblem(product);
  if (shapeFault) return shapeFault;
  const surfaces = product.slice(product.search(/^## Surfaces$/m)).split('\n');
  if (!surfaces.find((line) => /^\d+\. /.test(line))?.startsWith('1. ')) return 'under Surfaces, the numbered guarantees must begin with an item 1.';
  const targets = manualSecurityLinkTargets(manual);
  if (targets.length === 0) return 'its security review row must link at least one document.';
  const absent = targets.find((target) => !exists(target));
  return absent === undefined ? undefined : `its security review row links ${absent}, which this repository does not hold and this install does not write.`;
}
