// queue.mjs — the queue panel's machine aggregator. It reads every repository the machine record lists, and each project
// a listed Home's roster enrolls through that Home's own reader, never a script in the product, and writes the one
// ranked list the panel draws. Node built-ins only: the file is copied to the Herdr home, outside any repository.
//
//   node queue.mjs notify [--initialize] --home <dir>
//                                                initialize notification state or run one scheduled tick
//   node queue.mjs refresh [<terminals>] --home <dir>
//                                                rebuild the cache from each repository's collector; without
//                                                `<terminals>`, asks Herdr for the list where asks are stored
//   node queue.mjs menus [<terminals>] --home <dir>
//                                                print the waiting menus as JSON `{ items, problems }` and, as `stopped`
//                                                `{ items, problems }`, the stopped or parked jobs, writing nothing;
//                                                `workers` names the lead file's worker machines, null where that file
//                                                cannot be read, and is absent where it names none; without
//                                                `<terminals>`, asks Herdr for the list
//   node queue.mjs clear-digest --home <dir>     mark each repository's newest merge as read and drop the digest
//   node queue.mjs act <key> <action> <version> [<reply>|<proposal>] --home <dir>
//                                                hand a panel answer on the cached item `key` to its repository
//   node queue.mjs undo <key> <action> <record> --home <dir>
//                                                take back a panel answer on the cached item `key` with its record
//   node queue.mjs move <key> <move> <version> [<place>] --home <dir>
//                                                hand a Board move on the cached item `key` to its repository
//   node queue.mjs report <key> --home <dir>     print the report of the merge `key`, `<repository>@<sha>`
//   node queue.mjs proof <key> <head> <identity> --home <dir>
//                                                print the test receipts and diff of the job of the card `key` at one version
//   node queue.mjs waiting-menu <terminal> --home <dir>
//                                                print the one waiting menu ask of `terminal` that `answer-menu` would accept
//   node queue.mjs answer-menu <terminal> <askId> --answer <json> [--covers=<line> [--shown=<question>]] --home <dir>
//                                                write the answer record `<json>` into the waiting menu ask `askId` of `terminal`,
//                                                after recording the owner's approval where it picks an approving option
//   node queue.mjs show-first <key> on --home <dir>
//   node queue.mjs show-first <key> off <terminals> [<head> <identity> [<terminal> <askId>]] --home <dir>
//                                                hand a card's Show me first state on the cached item `key` to its repository;
//                                                `off` then answers its job's marker question and prints one `wake:` line;
//                                                with a version, only where the job is still at it
//
//   node queue.mjs open-coordinator <repository> [<claude|codex|antigravity>] --home <dir>
//                                                ask a registered project to open its Coordinator for this session;
//                                                refused where a registered Home now runs the project
//   node queue.mjs delegate on <terminal> <until> --home <dir>
//                                                open a Chief delegation window bound to the Chief process running in
//                                                `<terminal>` until `<until>`, ISO 8601 with an offset, at most 24 hours ahead
//   node queue.mjs delegate <off|status> --home <dir>
//                                                close the Chief delegation window, or print whether one is open
//   node queue.mjs delegate check <terminal> --home <dir>
//                                                print the open window and the Class-B ask waiting in `<terminal>` for the
//                                                Coordinator to forward to Chief, once the window's Chief is proved and
//                                                where, under the write lock, the audit holds the window's opening, its job
//                                                has an extra-pass answer and a trim left for one the ask would spend, and
//                                                its job's decisions stay within the window's cap
//   node queue.mjs delegate digest [<window>] --home <dir>
//                                                print the morning ledger of the newest Chief delegation window, or `<window>`:
//                                                each Chief answer it audited and its project, what the runtime's own receipt
//                                                proves of its delivery and the pull requests GitHub holds for its card's job
//                                                branch; it still prints where GitHub cannot be read
//   node queue.mjs worker-menus <terminal>...    print this computer's asks of the named job terminals for another computer's
//                                                Inbox, as JSON `{ items, unread }`, `unread` naming each terminal whose asks
//                                                were not all read
//   node queue.mjs worker-answer <terminal> <askId> <digest> <generation> --answer <json>
//                                                write another computer's Inbox answer into the exact ask it showed and print
//                                                `{ result }`, one word; a refusal is a result and exits 0
//   node queue.mjs remote-wait <seen> --home <dir>
//                                                wait at most 540 seconds until a worker machine's asks may have changed and
//                                                print `{ changed }`, the machines to read again; `<seen>` is a JSON object
//                                                of the doorbell version last read from each machine
//   node queue.mjs remote-menus [<machine>...] --home <dir>
//                                                print the asks on the named worker machines, or on all, as `{ machines }`,
//                                                each saying whether it was reached and what on it is unread
//   node queue.mjs remote-answer <machine> <machineId> <terminal> <askId> <digest> <generation> --answer <json> --home <dir>
//                                                relay an Inbox answer to the exact ask of that worker machine and print
//                                                `{ result }`, one word; a refusal is a result and exits 0
//
// The two `worker-` commands take no `--home`: they read `HERDR_APP_HOME` or `~/.config/herdr-app`, as the job's hook does.
//
// Exit 0: done. 1: it could not (the reason is one line on stderr). 2: any other argument shape, refused before any
// read or write. 5: the project's Coordinator is already open. 6, 7 and 8 are ends of a `show-first` that names a version:
// 6 the marker is off but the job was not told, 7 the job moved and the marker could not be put back, 8 whether the marker
// is off is not known. The panel's state is under <home>/fabraik-queue/:
// the cache `queue.json`, Clear marks
// `dismissed.json` and screenshot copies in `shots/`. This folder also holds `machine.json`, which notification
// commands read without changing. They read <configHome>/fabraik/notifications.json and use state only under
// <state>/notifications/. That state can include events saved by earlier installations.
// A refresh removes shot copies no item names once they are a day old. A `shots` that is a link or a file,
// not a real folder, fails the refresh, which writes nothing but its failure record.
//
// A refresh rebuilds the cache whole from the collectors, never from the previous cache, so a rebuild after a restart
// gives the same items once each; the cache is derived and deleting it loses nothing. A failed refresh records its cause
// as the cache's `failedRead` where it can take the write lock at once, and the next successful refresh drops it. Each
// refresh saves a new `readId` and prints it. The Clear marks are the one
// thing a refresh keeps, read from disk each time: a repository's digest shows only the merges newer than its mark.
//
// The cache's `fetchedAt` is the oldest time the repositories' own remotes were last fetched, among those whose queue
// document was read and accepted, so a reader of the cache can tell how stale its merges may be; null where any of them reports
// none or none was read. `digestUnread` lists, in record order, the repositories whose digest was not read (their
// collector failed or gave no digest), so the panel never reads a missing digest as a quiet day. `clear-digest` keeps both.
//
// Whatever a refresh cannot read is a line in the cache's `problems`, never an empty or silently partial queue: the
// machine lines first (record, release, panel files, Clear marks), then each repository's lines in record order, each
// `<folder name>: <text>`. A failing repository adds no items and never stops the others; an absent or unreadable
// machine record reads no repository; a cache over the panel's 1 MiB read limit keeps only its problems,
// `digestUnread`, `machineProblems`, `boards` and `unboarded`. `machineProblems` holds the lines that belong to no one repository, the
// machine record's and the waiting menus', unprefixed, so a project's Board can draw them beside its own.
//
// The cache's `boards` has one entry per repository the record lists, in record order, except one with no queue reader:
// `{ repository, folder, merged, problems, cards, moves?, places?, orderUnread?, waitsOnUnread?, pullsFrom?, pullsUnread?,
// pullsAt?, pullsAtUnread?, home? }` from the collector document's
// `board`, or `{ repository, folder, merged, problems, unreadable }` with the cause where the repository failed (its problem line's text), the
// document's board source failed or its `board` is null, absent (a reader that predates it) or not a board document, so the
// panel never reads a board it could not read as an empty one. The queue items of such a repository still show. `folder`
// is the repository's real path, null where it cannot be resolved; `problems` is its own lines of the cache's `problems`
// without their folder prefix; `merged` is the collector's digest whole, whatever the
// Clear marks hide from the queue's digest, null where it was not read; and each card that has a `worktree` carries it as
// a real path, null where it does not resolve. Each card may carry its `version`, 64 lowercase hex, the digest the panel
// draws a Board move against, and a board its `moves` and `places`, true only on a GitHub board, the one that takes moves.
// `repository` and `folder` are the registered project's, whatever the collector names. A card's `pulls` are its open pull
// requests as `number` and `draft`; where any card has one, `pullsAt` is `https://github.com/<owner>/<name>` from the
// registered clone's own origin, only where that is the repository `pullsFrom` names, and `pullsAtUnread` says why there
// is no address. `home` is the Home an enrolled clone was read through, whose Coordinator takes the project's answers,
// whatever the collector names. A malformed pull request field or entry is dropped alone. A cache
// over the limit first makes every board `unreadable: 'too large to show'`, keeping its `problems` and dropping those fields,
// then drops the items as above.
//
// The cache's `unboarded` has `{ repository, problems }` for each repository with no board entry, in record order, its own
// lines of the cache's `problems` without their folder prefix, so the panel finds them by the full path.
//
// `act` writes nothing local and takes no write lock. Its action is `park`, `answer`, `keep`, `drop` or `pick` and its
// version 64 lowercase hex; a `pick` takes the number of the weekly retro proposal to make a card, in place of a reply.
// It finds the cached item whose `key` is the one given; its repository must be one the machine record lists or a listed
// Home enrolls. It runs `node <repository>/scripts/owner-queue.mjs act --card=<n> --action=<action> --version=<version>
// [--reply=<reply>] [--proposal=<k>]` there, an answer to a merge going to `relay --card=<n> --version=<version>
// --reply=<reply>` instead, or for an enrolled clone the same verb in the Home, `node <home>/scripts/owner-queue.mjs ...
// --project=<name> --clone=<repository>`, with no shell and the collector's timeout; that command reads the queue again
// and writes to the card only for the item the panel drew. No such item, an item without a version (from an older
// collector), an item whose card is not a GitHub issue number or a refusal there exits 1 with the reason. Where the reader's last line is `owner-queue: undo record
// <record>`, `act` prints the record and a newline on stdout for the panel to hold; otherwise it prints nothing.
//
// Each write, `act`, `undo`, `move` and `show-first`, finds where it runs as a refresh selects its sources, except that
// it never runs the written repository's own reader, not even for its roster. Before any reader runs but the other Homes'
// roster reads, it exits 1 with the cause for a repository the machine record neither lists nor reaches through a Home,
// one a refresh withholds, one in the `projects/` folder of a Home whose roster could not be read, listed or enrolled
// elsewhere or not, with that Home's cause, and one without a queue reader.
//
// `undo <key> <action> <record>` takes back a `park`, `keep` or `drop` as the record the reader gave says, and writes
// nothing local. It runs `node <repository>/scripts/owner-queue.mjs undo --card=<n> --action=<action> --record=<record>`
// there, or for an enrolled clone in the Home with `--project=<name> --clone=<repository>`, with no shell and the
// collector's timeout, and prints nothing. A refusal there exits 1 with the reason.
//
// `move <key> <move> <version> [<place>]` hands a Board move, `ready`, `backlog`, `up` or `place`, on the card in `key` at
// the version the panel drew, and writes nothing local; `place` takes the 1-based place in the build order and no other
// move does. It runs `node <repository>/scripts/owner-queue.mjs move --card=<n> --move=<move> --version=<version>`, with
// `--to=<place>` for `place`, there, or for an enrolled clone in the Home with `--project=<name> --clone=<repository>`,
// with no shell and the collector's timeout, and prints nothing. A refusal there exits 1 with the reason.
//
// `show-first <key> on` and `show-first <key> off <terminals>` hand the Show me first state of the card in `key` to its
// repository. Each runs `node <repository>/scripts/owner-queue.mjs show-first --card=<n> --state=<on|off>` there, or for an
// enrolled clone in the Home with `--project=<name> --clone=<repository>`, with no shell and the collector's timeout,
// never handing it the terminal list. A refusal there exits 1 with the reason, answering nothing. `on` prints nothing.
// Only once `off` is written, it reads the waiting menus against `<terminals>` as `menus` does and answers, by panel, the
// one answerable question of a job (no Coordinator's), held or not, of that repository and card offering
// `I removed the marker`; it writes nothing else local and prints one last line, then exits 0: `wake: answered
// <terminal>/<askId>`, `wake: none waiting`, or `wake: not answered: <cause>` where several such questions wait, the one
// that waits is asked with other choices or as a multi-select, the only one was set aside undelivered, the terminal list
// or an ask of the store cannot be read, or the answer is refused.
//
// `show-first <key> off <terminals> <head> <identity> [<terminal> <askId>]` releases the card only at the version the panel
// drew, `head` and `identity` as `proof` takes them, handed on as `--head` and `--identity`, and answers only the question
// `<askId>` of `<terminal>` where named. It looks for the question first: any cause above for `not answered`, a named
// question that is not the one waiting, holds `versionUnread` or records another version, or, with none named, a waiting
// one that records no version or another, exits 1 with the cause before the reader runs. The reader then runs with no
// deadline, since stopping it could cut off its putting the marker back. Its exit 1, a refusal or the marker put back,
// exits 1 with the reason; its exit 7 exits 7 on `card <n>: show-me-first left off`; any other status, or none, exits 8 on
// `card <n>: show-me-first not confirmed`; none of them answers the job. After its exit 0 the question is looked for again:
// `wake: answered` and `wake: none waiting` exit 0, and `wake: not answered` exits 6.
//
// The settings commands, `settings-read`, `settings-cap`, `settings-save`, `settings-pull`, `settings-undo` and
// `settings-pulls`, run the settings reader of the repository, or of the registered Home that enrolls it with `--project`
// and `--clone`, never a script in an enrolled clone. For a clone governed by its Home, `settings-read` prints
// `governingHome` from the roster and empty seats and runtimes. For other projects it also prints `choices`, the
// values the panel offers with their tier and direction, and `values`, its ten panel settings, both only where its reader
// prints `choices`, and no other setting; such a reader must print all nine stored panel keys with values they can have and
// no choice twice, or its project is one problem line; `defaultJobRuntime` alone may be missing, and `values` then holds
// none. `settings-save` takes seat changes and project operands of the first five panel
// keys, `settings-pull` project operands of all ten, each `<key>=<value>` mapped by one table, anything else exiting 2
// before a reader runs. A save prints `"undo":true` only where its writer names the undo of that commit, and `"replaced"`,
// the values its seat changes replaced, only where they are known. `settings-pull`
// and `settings-undo` print `{"pull":<n>}`, `{"pull":<n>,"unconfirmed":true}`, `{"pull":null}` or `{"pull":null,"unsure":true}`
// where a push may have landed, with `warning` and `branchWork` as `settingsPull` says; `settings-pulls <repository> [<number>...]`
// prints the named pull requests, then the newest open ones, at most 12 in batches of four, each a checked
// `{number, url, state, hold, changes}`, its `url` under the repository address its list names, or `{number, problem}`, with
// `more` for those not read. A failed pull, undo or list shows its reader's `settings:` lines or a fixed sentence, never what
// the reader printed. Writes and pull request reads run with no deadline.
//
// `report <key>` prints the report of the merge in `key`, `<repository>@<sha>`, the sha 40 or 64 lowercase hex. The
// repository must be one the machine record lists or a listed Home enrolls. It runs `node <repository>/scripts/owner-queue.mjs
// report --sha=<sha>` there, or for an enrolled clone `node <home>/scripts/owner-queue.mjs report --sha=<sha>
// --project=<name> --clone=<repository>` in the Home, with no shell, the collector's timeout and a 64 MiB output limit, and checks the document it prints, the field
// types, the fields each outcome carries and `sha` being the key's, before it writes anything. Under the write lock it then
// stores each screenshot's bytes in `shots/`, named by their sha256 and the type, as an item's copies are, refreshing the
// time of a copy already there so the next refresh's prune keeps it a day, and prints the document with each
// `{ alt, type, data }` replaced by `{ alt, path }`, the copy's place relative to the Herdr home, and never the bytes. A
// screenshot the reader could not read, `{ alt, unread }`, and every other field pass through unchanged. An unlisted
// repository, a repository without a queue reader, a refusal there or a report that fails its check exits 1 with the
// reason, printing and storing nothing.
//
// Under the same lock `report` also keeps what it printed whole in `<home>/fabraik-queue/reports/<sha>-<digest>.json`,
// `<digest>` being eight lowercase hex characters of the repository, so the name stays short whatever its path and two
// repositories holding one merge commit keep apart, as
// `{ "format": 1, "key": "<repository>@<sha>", "report": <the printed document> }`, so a later view shows the merge at
// once. It keeps a `direct` report, and any other unless a part of it may read differently later: an `unread` outcome
// that does not carry `lasting: true`, or a screenshot `{ alt, unread }`. `changed` and `checks` may be unread, as the pull
// request body alone gives them. A refresh removes the regular files in `reports/` over a day old, and keeps every copy in
// `shots/` that a remaining one names, so a kept report never names a pruned copy; an entry that is not a regular file is
// left, and one that does not parse names nothing and goes at a day. A `reports` or `shots` that is a link or a file fails
// refresh and report.
//
// `proof <key> <head> <identity>` prints the test receipts and diff of the job of the card in `key`,
// `<repository>#<card>`, at the version its head, 40 lowercase hex, and its saved files' ids, each 40 lowercase hex,
// joined by commas, name. The repository must be one the machine record lists or a listed Home enrolls. It runs `node
// <repository>/scripts/owner-queue.mjs proof --card=<n> --head=<head> --identity=<identity>` there, or for an enrolled
// clone in the Home with `--project=<name> --clone=<repository>`, with no shell and the collector's timeout, and checks
// that the document is exactly `{ format: 1, receipts, diff }`, each part `{ text, lines, shown }` or `{ unread }`,
// before it prints it. It stores nothing. An unlisted repository, one without a queue reader, a refusal there or a
// document that fails its check exits 1 with the reason, printing nothing.
//
// One write lock, the directory `<home>/fabraik-queue/write.lock`, serialises the writes of refresh, clear-digest, report and
// delegate: a refresh holds it from the end of the collectors through writing the cache and pruning the shots and kept
// reports, `clear-digest` and `delegate on` and `off` for their whole run, `delegate check` while it reads the audit, and
// `answer-menu` while it audits and publishes a Chief answer. A job's owner-menu hook takes the same lock to take a Chief
// answer, so turning delegation off and that take are ordered.
// A lock held for under a minute is waited for up to 2 s, then the command fails writing nothing; an older one is left
// by a crashed command and is removed.
//
// The Chief delegation window is the record `<home>/fabraik-queue/delegation.json` and the append-only audit
// `delegation-audit.jsonl` beside it. A record that is linked, oversized or malformed reads as off,
// and the command fails naming its cause. `on` appends `opened` before it writes the record, and `off` writes the record
// off before it appends `closed`, so no window is ever on without its audit line. Linux only: the window binds to the
// Chief process through /proc, so elsewhere `on` refuses and delegation stays off. Every `delegate` command, and a Chief
// `answer-menu`, refuses a home inside a Git checkout, or without an installed queue panel, writing nothing, so a refused
// `off` leaves its window as it was. A `.git` folder with no `HEAD` is no checkout.
//
// `answer-menu` relays a Chief answer, `"by": "chief"` with the open window's id and Chief's rationale, only to a Class-B
// checkpoint (`checkpointQuestions`) and only from inside the window's own Chief process. Under the write lock it rechecks
// the window and Chief, refuses while the audit holds no `opened` line for the window, refuses a second attempt on an ask
// in the window, a job's third extra pass or second `B simplify` trim and an ask that would take its job past
// CHIEF_DECISION_CAP ordinary decisions in the window, refuses an answer line over 2 KiB or an ask it cannot confirm as
// still waiting, rechecks the window's end, appends the `answered` line holding every
// tab's decision, the rationale and the SHA-256 of the exact answer bytes, and only then
// links `answer.json`, appending `withdrawn` where that link fails. It never relays an owner or Coordinator answer from
// Chief's terminal. For Claude review approvals it resolves the writer before audit, then waits for the
// delivered answer before invoking that writer once and recording settlement for the hook.
//
// An owner answer that picks `Merge and defer these findings` or `Approve this settings change` first records the owner's approval
// through the checkout's own writer, `approve-deferral` or `approve-settings`, and only then answers the job; a failed write
// answers nothing. The question must hold one single-choice question whose last line is `Approval covers card <n>, <pull
// request URL>, commit <40 hex> and review|settings policy <64 hex>.` for the ask's card, and `--covers` must repeat that line
// as drawn. A pick of `Merge and accept these testing gaps` records through `approve-deferral --kind=testing-gaps` and must
// also carry `--shown`, the whole question as drawn, which must be the waiting question's text; a deferral or settings pick
// that carries `--shown` must match it too. The checkout is the one the ask's worktree belongs to, which the machine record
// lists and whose worktree list holds the ask's worktree on `job/<card>`. A deferral records from the panel or a Coordinator; a settings change only from the
// panel, and not for an enrolled project. A job (`FABRAIK_COORDINATED_JOB=1` or the asking terminal) and a panel answer from
// any Herdr terminal record nothing. Known limit: a process outside Herdr, or one that strips its terminal marks, can pose as
// the panel, which the owner accepted for a settings pick.
//
// Order: `problem` items (such as an unreadable machine record), then tier 1 (merge awaiting a
// yes, blocking question, usage-limit stop), then tier 2 (suggested card, unrecovered failure), then tier 3, the
// digest. Within a category the repositories keep the order the machine record lists them in, and a repository's cards
// run by card number, lowest first; its digest entries run newest first, and its problems keep the order the collector
// gave.

import { execFile, execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync, constants, existsSync, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, unlinkSync,
  utimesSync, writeFileSync, writeSync, readSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, normalize, posix, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { isDeepStrictEqual, promisify } from 'node:util';
import { setTimeout as wait } from 'node:timers/promises';

export const COLLECTOR_FORMAT = 1;

const CACHE_FORMAT = 2;
const MARKS_FORMAT = 1;
const STATE_FOLDER = 'fabraik-queue';
const COLLECTOR_TIMEOUT_MS = 120_000;
const COLLECTOR_MAX_BUFFER = 8 * 1024 * 1024;
const SHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const SHOT_MAX_BYTES = 8 * 1024 * 1024;
const LOCK_STALE_MS = 60_000;
const LOCK_WAIT_MS = 2_000;
const LOCK_RETRY_MS = 50;
const SHA256_HEX = /^[0-9a-f]{64}$/;
// The release receipt's patterns and keys restate the panel installer's `validateReceipt` check, because this file
// loads Node built-ins only.
const RELEASE_TAG = /^v?\d+\.\d+\.\d+(?:-[A-Za-z0-9][A-Za-z0-9.-]*)?$/;
const RELEASE_TAG_MAX = 64;
const RELEASE_DIGEST = /^sha256:[0-9a-f]{64}$/;
const RELEASE_KEYS = ['assetId', 'digest', 'id', 'tag'];
// Restates the release script's `compareReleaseTags`, because this file loads Node built-ins only: -1, 0 or 1
// for two tags that pass `RELEASE_TAG`; a leading `v` is ignored and a tag with no suffix is newer than one with a suffix.
function compareReleaseTags(a, b) {
  const [aCore, aSuffix] = a.replace(/^v/, '').split(/-(.*)/s);
  const [bCore, bSuffix] = b.replace(/^v/, '').split(/-(.*)/s);
  const aParts = aCore.split('.').map(BigInt);
  const bParts = bCore.split('.').map(BigInt);
  for (let index = 0; index < 3; index += 1) {
    if (aParts[index] !== bParts[index]) return aParts[index] < bParts[index] ? -1 : 1;
  }
  if (aSuffix === bSuffix) return 0;
  if (aSuffix === undefined) return 1;
  if (bSuffix === undefined) return -1;
  return aSuffix < bSuffix ? -1 : 1;
}
// The panel reads no larger cache.
const CACHE_MAX_BYTES = 1024 * 1024;
// The most characters of a failed refresh's cause the recorder keeps, and the most bytes that `failedRead` key adds to a
// saved queue as `jsonText` writes it: its line, key and quotes, and six bytes for each character JSON escapes worst.
const FAILED_READ_CHARS = 500;
const FAILED_READ_BYTES = Buffer.byteLength(',\n  "failedRead": ""') + FAILED_READ_CHARS * 6;
const CACHE_UNREADABLE = 'the saved queue is not one the panel can read';
const USAGE = 'usage: node queue.mjs refresh [<terminals>] --home <dir> | menus [<terminals>] --home <dir> | clear-digest --home <dir> | act <key> <action> <version> [<reply>|<proposal>] --home <dir> | undo <key> <action> <record> --home <dir> | move <key> <move> <version> [<place>] --home <dir> | report <key> --home <dir> | proof <key> <head> <identity> --home <dir> | show-first <key> on --home <dir> | show-first <key> off <terminals> [<head> <identity> [<terminal> <askId>]] --home <dir> | waiting-menu <terminal> --home <dir> | answer-menu <terminal> <askId> --answer <json> [--covers=<line> [--shown=<question>]] --home <dir> | notify [--initialize] --home <dir> | open-coordinator <repository> <claude|codex|antigravity> --home <dir> | delegate on <terminal> <until> --home <dir> | delegate <off|status> --home <dir> | delegate check <terminal> --home <dir> | delegate digest [<window>] --home <dir> | settings-read --home <dir> | settings-cap <off|n> --home <dir> | settings-save <repository> <change>... --home <dir> | settings-pull <repository> <change>... --home <dir> | settings-undo <repository> <commit> --home <dir> | settings-pulls <repository> [<number>...] --home <dir> | worker-menus <terminal>... | worker-answer <terminal> <askId> <digest> <generation> --answer <json> | remote-wait <seen> --home <dir> | remote-menus [<machine>...] --home <dir> | remote-answer <machine> <machineId> <terminal> <askId> <digest> <generation> --answer <json> --home <dir>';
// The project's coordinator setting names one of these runtimes (scripts/lib/runtimes.mjs).
const COORDINATOR_RUNTIMES = ['claude', 'codex', 'antigravity'];
// The panel's answers, as the repository's `owner-queue.mjs act` takes them, and those of them it can take back; an
// answer and a pick have no Undo.
const ACTIONS = ['park', 'answer', 'keep', 'drop', 'pick'];
const POSITIVE_WHOLE = /^[1-9]\d*$/;
const UNDOABLE = ['park', 'keep', 'drop'];
// The Board moves, as the repository's `owner-queue.mjs move` takes them.
const MOVES = ['ready', 'backlog', 'up', 'place'];
// The Show me first states, as the repository's `owner-queue.mjs show-first` takes them.
const SHOW_FIRST_STATES = ['on', 'off'];
const CARD_KEY = /^(.+)#([1-9]\d*)$/;
const REPORT_KEY = /^(.+)@([0-9a-f]{40}|[0-9a-f]{64})$/;
// The ids of a saved write-up's files, as the repository's `owner-queue.mjs proof` and `show-first` take them.
const PROOF_IDENTITY = /^[0-9a-f]{40}(?:,[0-9a-f]{40})*$/;
const REPORT_MAX_BUFFER = 64 * 1024 * 1024;
const UNDO_RECORD = 'owner-queue: undo record ';
const COVERS_FLAG = '--covers=';
const SHOWN_FLAG = '--shown=';

const NO_RECORD = 'No machine record: install the queue panel with node <fabraik distribution>/scripts/fabraik.mjs herdr <tag> --repository <dir>';
const NO_READER = 'no queue reader: the Herdr add-on is off there or its release predates the panel';
const TIMED_OUT = `the queue reader timed out after ${COLLECTOR_TIMEOUT_MS / 1000} s`;
const TOO_LARGE = 'The queue is too large to show: its cache would be over 1 MiB.';
const BOARD_TOO_LARGE = 'too large to show';
const BOARD_PREDATES = "its queue reader's release predates the board read";
const NOT_A_BOARD = 'its board is not a board document';
const TERMINALS_UNREAD = "Herdr's terminal list could not be read";
const RECEIPT_DAMAGED = 'Machine record damaged: its release receipt is incomplete, so the panel files cannot be checked';
const QUEUE_BUSY = `the queue is busy: another refresh or Clear held its write lock for ${LOCK_WAIT_MS / 1000} s`;
const SHOT_UNREADABLE = { fact: 'screenshot unreadable', next: "Reopen the job's session on this machine." };
const SHOT_CHANGED = { fact: 'a saved screenshot changed while it was read', next: 'Refresh the queue.' };

// The states of a herdr-core status report; `clear` removes a report, so a terminal list never holds it.
const REPORT_STATES = ['idle', 'working', 'blocked', 'done', 'error'];

const CATEGORY_ORDER = ['problem', 'merge', 'question', 'usage-limit', 'suggested', 'failure', 'digest'];

// The stable identity of an entry across refreshes: a card, a merge commit, or (a problem has neither) its text.
function keyOf(repository, entry) {
  if (entry.category === 'digest') return `${repository}@${entry.sha}`;
  if (entry.category === 'problem') return `${repository}!${entry.problem}`;
  return `${repository}#${entry.card}`;
}

// Mirrors `compareCardIds` in scripts/lib/tracker.mjs: cards by number, so 3 comes before 12.
const compareCards = (a, b) => a - b;

function withinRepository(a, b) {
  if (a.category === 'digest') return Date.parse(b.at) - Date.parse(a.at);
  return a.category === 'problem' ? 0 : compareCards(a.card, b.card);
}

/**
 * The ranked list for `repositories`, in machine-record order: each entry is `{ repository, items, digest }` with
 * the collector document's `items` and `digest` (null where the digest could not be read). Every returned entry is
 * its item or digest entry plus `repository`, `category` ('digest' for a digest entry) and `key`.
 */
export function rank(repositories) {
  const entries = repositories.flatMap(({ repository, items, digest }, index) => [
    ...items,
    ...(digest ?? []).map((merge) => ({ ...merge, category: 'digest' })),
  ].map((entry) => ({ ...entry, repository, key: keyOf(repository, entry), index })));
  return entries
    .sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category)
      || a.index - b.index
      || withinRepository(a, b))
    .map(({ index, ...entry }) => entry);
}

function statePaths(home) {
  const folder = join(home, STATE_FOLDER);
  return {
    record: join(folder, 'machine.json'),
    cache: join(folder, 'queue.json'),
    marks: join(folder, 'dismissed.json'),
    shots: join(folder, 'shots'),
    reports: join(folder, 'reports'),
    lock: join(folder, 'write.lock'),
    folder,
    delegation: join(folder, 'delegation.json'),
    audit: join(folder, 'delegation-audit.jsonl'),
  };
}

// Refuses a `shots` or `reports` that is a link or a file: a prune through a link would remove files outside the Herdr home.
function requireRealFolder(folder) {
  let stats;
  try {
    stats = lstatSync(folder);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return;
    throw error;
  }
  if (!stats.isDirectory()) throw new Error(`${folder} is not a real folder; move it aside, then refresh`);
}

// Runs `write` holding the write lock; `mkdirSync` fails with EEXIST while another command holds it.
function withWriteLock(lock, write) {
  const giveUp = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error;
    }
    let held;
    try {
      held = Date.now() - statSync(lock).mtimeMs;
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') continue;
      throw error;
    }
    if (held > LOCK_STALE_MS) rmSync(lock, { recursive: true, force: true });
    else if (Date.now() >= giveUp) throw new Error(QUEUE_BUSY);
    else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, LOCK_RETRY_MS);
  }
  try {
    return write();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

// A reader never sees a half-written file: the bytes go to a uniquely named sibling, which is renamed over the target.
function writeAtomically(path, data) {
  const staging = `${path}.${randomUUID()}.tmp`;
  writeFileSync(staging, data, { flag: 'wx' });
  renameSync(staging, path);
}

const jsonText = (value) => `${JSON.stringify(value, null, 2)}\n`;
const writeJson = (path, value) => writeAtomically(path, jsonText(value));

// A thrown message as one problem or stderr line: its line breaks become single spaces.
const oneLine = (text) => text.replace(/\s*[\r\n]+\s*/g, ' ').trim();

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

const NOTIFICATION_MAX_BYTES = 1024 * 1024;
const NOTIFICATION_RETENTION_MS = 72 * 60 * 60 * 1000;
const NOTIFICATION_PAIRS = {
  prepare: ['prepared', 'parked'], build: ['built', 'parked'],
  deliver: ['awaiting-push', 'merged', 'parked'], continue: ['awaiting-push', 'merged', 'parked'],
};
const notificationTime = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value.replace(/(?<!\.\d{3})Z$/, '.000Z');
export const notificationLogin = (value) => typeof value === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(value);
const notificationKeys = (value, keys) => isObject(value) && Object.keys(value).sort().join() === [...keys].sort().join();
const notificationPath = (value) => typeof value === 'string' && isAbsolute(value) && normalize(value) === value;
export const notificationPair = (phase, disposition) => Object.hasOwn(NOTIFICATION_PAIRS, phase) && NOTIFICATION_PAIRS[phase].includes(disposition);

function notificationDirectory(path, privateMode = false) {
  const info = lstatSync(path);
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, self-check that the notification folder is its own physical path
  if (!info.isDirectory() || info.uid !== /** @type {() => number} */ (process.getuid)() || realpathSync(path) !== path
    || (privateMode && (info.mode & 0o777) !== 0o700)) throw new Error('notification directory unavailable');
  return info;
}

function notificationFile(fd, path) {
  const info = fstatSync(fd);
  const named = lstatSync(path);
  if (!info.isFile() || info.uid !== /** @type {() => number} */ (process.getuid)() || info.nlink !== 1 || (info.mode & 0o777) !== 0o600
    || !named.isFile() || named.dev !== info.dev || named.ino !== info.ino || named.nlink !== 1
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, self-check that the notification file is its own physical path
    || realpathSync(path) !== path) throw new Error('notification file unavailable');
  return info;
}

function readNotificationJson(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (notificationFile(fd, path).size > NOTIFICATION_MAX_BYTES) throw new Error('notification state oversized');
    const bytes = Buffer.alloc(NOTIFICATION_MAX_BYTES + 1);
    let used = 0;
    let size;
    while ((size = readSync(fd, bytes, used, bytes.length - used, null)) > 0) {
      used += size;
      if (used > NOTIFICATION_MAX_BYTES) throw new Error('notification state oversized');
    }
    notificationFile(fd, path);
    return JSON.parse(bytes.subarray(0, used).toString('utf8'));
  } finally { closeSync(fd); }
}

function notificationMorning(value) {
  if (!notificationKeys(value, ['time', 'timeZone'])
    || typeof value.time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value.time)
    || typeof value.timeZone !== 'string' || /^[+-]/.test(value.timeZone)) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: value.timeZone }).format(); return true; }
  catch { return false; }
}

export function notificationConfiguration(configHome) {
  const path = join(configHome, 'fabraik', 'notifications.json');
  let config;
  try { config = readNotificationJson(path); }
  catch (error) { if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return null; throw error; }
  if (!notificationKeys(config, ['format', 'login', 'claudeConfigDir', 'trustedDirectory', 'morning']) || config.format !== 1
    || !notificationLogin(config.login) || !notificationMorning(config.morning)
    || !notificationPath(config.claudeConfigDir) || !notificationPath(config.trustedDirectory)) throw new Error('notification configuration unavailable');
  notificationDirectory(config.claudeConfigDir);
  notificationDirectory(config.trustedDirectory);
  if (readdirSync(config.trustedDirectory).length !== 0) throw new Error('notification configuration unavailable');
  for (let parent = config.trustedDirectory;; parent = dirname(parent)) {
    const marker = join(parent, '.git');
    if ((existsSync(marker) && (!lstatSync(marker).isDirectory() || existsSync(join(marker, 'HEAD'))))
      || (existsSync(join(parent, 'HEAD')) && existsSync(join(parent, 'objects')) && existsSync(join(parent, 'refs')))) {
      throw new Error('notification configuration unavailable');
    }
    if (dirname(parent) === parent) break;
  }
  return config;
}

function notificationJournal(value) {
  if (!notificationKeys(value, ['format', 'profile', 'morning', 'sourcesKey', 'recordingStartedAt', 'lastAttemptAt', 'morningKey', 'pending', 'events'])
    || value.format !== 1 || !notificationKeys(value.profile, ['login', 'account']) || !notificationLogin(value.profile.login)
    || !notificationPath(value.profile.account) || !notificationMorning(value.morning)
    || typeof value.sourcesKey !== 'string' || !SHA256_HEX.test(value.sourcesKey)
    || !notificationTime(value.recordingStartedAt) || (value.lastAttemptAt !== null && !notificationTime(value.lastAttemptAt))
    || (value.morningKey !== null && (typeof value.morningKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.morningKey)))
    || !Array.isArray(value.events)) throw new Error('notification journal unavailable');
  const pending = value.pending;
  if (pending !== null && (!notificationKeys(pending, ['name', 'cwd', 'id'])
    || typeof pending.name !== 'string' || !/^fabraik-notify-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(pending.name)
    || !notificationPath(pending.cwd) || (pending.id !== null && (typeof pending.id !== 'string' || !/^[0-9a-f]{8}$/.test(pending.id))))) {
    throw new Error('notification pending unavailable');
  }
  const ids = new Set();
  for (const event of value.events) {
    if (!notificationKeys(event, ['format', 'root', 'login', 'account', 'card', 'phase', 'disposition', 'at', 'id']) || event.format !== 1
      || !notificationPath(event.root) || event.login !== value.profile.login || event.account !== value.profile.account
      || !isPositiveId(event.card) || !notificationPair(event.phase, event.disposition) || !notificationTime(event.at)
      || typeof event.id !== 'string' || !SHA256_HEX.test(event.id) || ids.has(event.id)) throw new Error('notification event unavailable');
    ids.add(event.id);
  }
  return value;
}

// Every reader and writer shares the checked flock inode, never a replaceable lock directory.
function withNotificationJournal(state, work, initial) {
  const directory = join(state, 'notifications');
  if (initial !== undefined) {
    mkdirSync(state, { recursive: true, mode: 0o700 });
    notificationDirectory(state);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
  }
  notificationDirectory(directory, true);
  const path = join(directory, 'journal.json');
  const lock = join(directory, 'journal.lock');
  const fd = openSync(lock, constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK
    | (initial === undefined ? 0 : constants.O_CREAT), 0o600);
  try {
    notificationFile(fd, lock);
    execFileSync('/usr/bin/flock', ['-x', '-w', '5', '-E', '75', '3'], { stdio: ['ignore', 'ignore', 'ignore', fd], timeout: 6000 });
    notificationDirectory(directory, true);
    notificationFile(fd, lock);
    const absent = () => {
      try { lstatSync(path); } catch (error) { if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return; throw error; }
      throw new Error('notification state already exists');
    };
    if (initial !== undefined) absent();
    return work(notificationJournal(initial === undefined ? readNotificationJson(path) : initial), (journal) => {
      notificationJournal(journal);
      const bytes = jsonText(journal);
      if (Buffer.byteLength(bytes) > NOTIFICATION_MAX_BYTES) throw new Error('notification state oversized');
      const staging = join(directory, `.${randomUUID()}.tmp`);
      let target;
      try {
        target = openSync(staging, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
        writeFileSync(target, bytes);
        fsyncSync(target);
        notificationFile(target, staging);
        notificationDirectory(directory, true);
        // Recheck the established destination before replacing it; never repair linked or missing state.
        if (initial === undefined) readNotificationJson(path);
        else absent();
        notificationFile(fd, lock);
        renameSync(staging, path);
        const parent = openSync(directory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
        try { fsyncSync(parent); } finally { closeSync(parent); }
      } finally {
        if (target !== undefined) closeSync(target);
        if (existsSync(staging)) unlinkSync(staging);
      }
    });
  } finally { closeSync(fd); }
}

const notificationConfigHome = () => process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
const notificationStateHome = () => join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'fabraik-lead');
const NOTIFICATION_CAP_MS = 3600_000;
const NOTIFICATION_CODES = ['login-unavailable', 'source-unavailable', 'ownership-unavailable'];

// Private errors carry only a fixed code; the public boundary always creates an ordinary, cause-free Error.
class NotificationUnavailable extends Error {
  constructor(code) { super(code); }
}
const notificationFail = (code) => { throw new NotificationUnavailable(code); };
function notificationEffect(code, work) {
  try { return work(); }
  catch (error) {
    if (error instanceof NotificationUnavailable) throw error;
    return notificationFail(code);
  }
}

function notificationClock(now, journal) {
  let date;
  try { date = now(); } catch { return notificationFail('clock-unavailable'); }
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())
    || (journal && (date.getTime() < Date.parse(journal.recordingStartedAt)
      || (journal.lastAttemptAt !== null && date.getTime() < Date.parse(journal.lastAttemptAt))))) {
    return notificationFail('clock-unavailable');
  }
  return date;
}

function notificationProfile(config, journal) {
  if (journal.profile.login !== config.login || journal.profile.account !== config.claudeConfigDir) {
    notificationFail('ownership-unavailable');
  }
}

// The sources a refresh reads, as `selectSources` selects them, each a canonical folder; a Home whose roster could not be
// read makes them unavailable. The key covers each enrolled clone with its Home and name.
async function notificationSources(home, runRoster) {
  const canonical = (path) => {
    if (!notificationPath(path)) notificationFail('source-unavailable');
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: not-windows, notification sources are read on Linux only
    const folder = realpathSync(path);
    if (!statSync(folder).isDirectory()) notificationFail('source-unavailable');
    return folder;
  };
  const registered = notificationEffect('source-unavailable', () => {
    const record = readRecord(statePaths(home), home);
    if (record.problems.length !== 0 || record.repositories.length === 0) notificationFail('source-unavailable');
    return [...new Set(record.repositories.map(canonical))];
  });
  const selected = await selectSources(registered, runRoster);
  return notificationEffect('source-unavailable', () => {
    if (selected.some((source) => source.withheld !== undefined || source.rosterUnread !== undefined)) notificationFail('source-unavailable');
    const sources = selected.map(({ repository, via }) => ({ repository: canonical(repository), via }));
    const keyed = sources.map(({ repository, via }) => (via === undefined ? repository : JSON.stringify([repository, via.home, via.name])));
    return { sources, repositories: sources.map(({ repository }) => repository), key: sha256(JSON.stringify(keyed.sort())) };
  });
}

async function initializeNotifications({ home, configHome = notificationConfigHome(), state = notificationStateHome(),
  runRoster = runRosterProcess }) {
  try {
    if (process.platform !== 'linux') notificationFail('unsupported-platform');
    const config = notificationEffect('configuration-unavailable', () => notificationConfiguration(configHome));
    if (config === null) notificationFail('configuration-unavailable');
    const sources = await notificationSources(home, runRoster);
    const initial = { format: 1, profile: { login: config.login, account: config.claudeConfigDir },
      morning: config.morning, sourcesKey: sources.key, recordingStartedAt: new Date().toISOString(),
      lastAttemptAt: null, morningKey: null, pending: null, events: [] };
    notificationEffect('state-unavailable', () => withNotificationJournal(state, (journal, save) => save(journal), initial));
    console.log('notification: initialized');
  } catch (error) {
    throw new Error(`notification unavailable: ${error instanceof NotificationUnavailable ? error.message : 'state-unavailable'}`);
  }
}

// Resolve a local date once, choosing the first occurrence at a fold and first valid minute after a gap.
function notificationMorningWindow(morning, date) {
  const formatter = new Intl.DateTimeFormat('en-GB', { timeZone: morning.timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const local = (epoch) => {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(epoch)).map(({ type, value }) => [type, value]));
    return { key: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
  };
  const shift = (key, days) => new Date(Date.parse(`${key}T12:00:00Z`) + days * 86400_000).toISOString().slice(0, 10);
  const target = (key) => {
    const noon = Date.parse(`${key}T12:00:00Z`);
    // IANA offsets fit inside this UTC range, including a whole skipped local date.
    for (let minute = noon - 36 * 3600_000; minute <= noon + 36 * 3600_000; minute += 60_000) {
      const value = local(minute);
      if (value.key > key || (value.key === key && value.time >= morning.time)) return minute;
    }
    return notificationFail('clock-unavailable');
  };
  let key = local(date.getTime()).key;
  let end = target(key);
  if (end > date.getTime()) { key = shift(key, -1); end = target(key); }
  return { key, end, start: target(shift(key, -1)) };
}

async function notificationCounts(sources, config, runCollector) {
  const read = await Promise.all(sources.map(async ({ repository, via }) => {
    try {
      const document = await runCollector(repository, via);
      const value = document?.notifications;
      if (!isObject(document) || document.format !== COLLECTOR_FORMAT
        || !notificationKeys(value, ['login', 'waits', 'unavailable'])
        || !(notificationLogin(value.login) || value.login === null)
        || !Array.isArray(value.waits) || !value.waits.every((wait) => notificationKeys(wait, ['card', 'kind'])
          && isPositiveId(wait.card) && ['question', 'review'].includes(wait.kind))
        || !(value.unavailable === null || NOTIFICATION_CODES.includes(value.unavailable))) {
        return { code: 'source-unavailable' };
      }
      if (value.unavailable !== null) return { code: value.unavailable };
      if (value.login !== config.login) return { code: 'ownership-unavailable' };
      const questions = new Set(value.waits.filter(({ kind }) => kind === 'question').map(({ card }) => card));
      const reviews = new Set(value.waits.filter(({ kind }) => kind === 'review').map(({ card }) => card));
      return { questions: questions.size, reviews: reviews.size };
    } catch { return { code: 'source-unavailable' }; }
  }));
  const unavailable = NOTIFICATION_CODES.find((code) => read.some((value) => value.code === code));
  if (unavailable) notificationFail(unavailable);
  const counts = read.reduce((total, value) => ({ questions: total.questions + value.questions,
    reviews: total.reviews + value.reviews }), { questions: 0, reviews: 0 });
  if (!Object.values(counts).every(Number.isSafeInteger)) notificationFail('source-unavailable');
  return counts;
}

function notificationEnvironment(config) {
  const env = {};
  for (const name of ['HOME', 'USER', 'LOGNAME', 'PATH', 'LANG', 'LC_ALL', 'TMPDIR',
    'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS']) {
    if (process.env[name] !== undefined) env[name] = process.env[name];
  }
  return { ...env, CLAUDE_CONFIG_DIR: config.claudeConfigDir };
}

async function notificationNative({ config, pending, exec, now, update, recovery = false }) {
  const began = notificationClock(now).getTime();
  const wallBegan = performance.now();
  const elapsed = () => Math.max(notificationClock(now).getTime() - began, performance.now() - wallBegan);
  const env = notificationEnvironment(config);
  const run = async (argv, code) => {
    const remaining = 180_000 - elapsed();
    if (remaining <= 0) notificationFail('native-timeout');
    try {
      const result = await exec.run('claude', argv, { cwd: pending.cwd, env,
        timeout: Math.max(1, Math.floor(Math.min(30_000, remaining))), windowsHide: true });
      if (!isObject(result) || typeof result.stdout !== 'string' || typeof result.stderr !== 'string') {
        notificationFail('native-status-unavailable');
      }
      return result.stdout;
    } catch (error) {
      if (error instanceof NotificationUnavailable) throw error;
      return notificationFail(code);
    }
  };
  const identify = async () => {
    const stdout = await run(['agents', '--json', '--all', '--cwd', pending.cwd], 'native-status-unavailable');
    let sessions;
    try { sessions = JSON.parse(stdout); } catch { return notificationFail('native-status-unavailable'); }
    if (!Array.isArray(sessions)) notificationFail('native-status-unavailable');
    const states = ['working', 'blocked', 'done', 'failed', 'stopped'];
    const validBackground = (session) => typeof session.id === 'string' && /^[0-9a-f]{8}$/.test(session.id)
      && Number.isFinite(session.startedAt) && states.includes(session.state);
    if (recovery) {
      const named = sessions.filter((session) => isObject(session) && session.name === pending.name);
      if (named.length > 1 || named.some((session) => session.cwd !== pending.cwd || session.kind !== 'background')) {
        notificationFail('native-status-unavailable');
      }
      if (pending.id === null && named.length === 0) {
        const ids = new Set();
        for (const session of sessions) {
          if (!isObject(session) || !notificationPath(session.cwd) || !['interactive', 'background'].includes(session.kind)
            || !Number.isFinite(session.startedAt)
            || (Object.hasOwn(session, 'name') && typeof session.name !== 'string')) notificationFail('native-status-unavailable');
          if (session.kind === 'background') {
            if (!validBackground(session) || ids.has(session.id)) notificationFail('native-status-unavailable');
            ids.add(session.id);
          }
        }
        return null;
      }
    }
    const matches = sessions.filter((session) => isObject(session) && session.name === pending.name
      && session.cwd === pending.cwd && session.kind === 'background');
    const session = matches[0];
    if (matches.length !== 1 || !validBackground(session)
      || (pending.id !== null && session.id !== pending.id)
      || sessions.some((other) => other !== session && isObject(other) && other.id === session.id)) {
      notificationFail('native-status-unavailable');
    }
    if (pending.id === null) { pending.id = session.id; update({ ...pending }); }
    return session.state;
  };
  const cleanup = async (status) => {
    if (status !== 'stopped') await run(['stop', pending.id], 'cleanup-unavailable');
    update(null);
  };
  if (recovery) {
    const status = await identify();
    if (status === null) update(null);
    else await cleanup(status);
    return;
  }
  await run(['--bg', '--remote-control', pending.name, '--name', pending.name, '--disable-slash-commands',
    '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--tools', '', '--', pending.prompt], 'native-launch-unavailable');
  const pollBegan = elapsed();
  let status;
  try {
    for (;;) {
      status = await identify();
      if (['done', 'failed', 'stopped'].includes(status)) break;
      const remaining = Math.min(120_000 - (elapsed() - pollBegan), 180_000 - elapsed());
      if (remaining <= 0) notificationFail('native-timeout');
      try { await exec.wait(Math.max(1, Math.floor(Math.min(5000, remaining)))); }
      catch { notificationFail('native-timeout'); }
      if (elapsed() - pollBegan >= 120_000) notificationFail('native-timeout');
    }
  } catch (error) {
    // Failed identity reads authorize no stop, even when an earlier poll found the session.
    if (error instanceof NotificationUnavailable && error.message === 'native-timeout' && pending.id !== null) {
      await cleanup(status);
    }
    throw error;
  }
  await cleanup(status);
  if (status !== 'done') notificationFail('native-failed');
}

/** Runs one account-scoped notification tick; completion observes the native turn, never phone delivery. */
export async function notificationTick({ home, configHome = notificationConfigHome(), state = notificationStateHome(),
  now = () => new Date(), runCollector = runCollectorProcess, runRoster = runRosterProcess,
  exec = { run: (file, argv, options) => execFileAsync(file, argv, options), wait }, output = console }) {
  try {
    if (process.platform !== 'linux') notificationFail('unsupported-platform');
    const config = notificationEffect('configuration-unavailable', () => notificationConfiguration(configHome));
    if (config === null) { output.log('notification: off'); return; }
    const transaction = (work) => notificationEffect('state-unavailable', () => withNotificationJournal(state, (journal, save) => {
      notificationProfile(config, journal);
      notificationClock(now, journal);
      return work(journal, save);
    }));
    const capped = (journal, date) => journal.lastAttemptAt !== null
      && date.getTime() - Date.parse(journal.lastAttemptAt) < NOTIFICATION_CAP_MS;
    const initial = transaction((journal) => journal);
    if (capped(initial, notificationClock(now, initial))) { output.log('notification: capped'); return; }
    const sources = await notificationSources(home, runRoster);
    const counts = await notificationCounts(sources.sources, config, runCollector);
    let cleaned = false;
    const update = (name, pending) => transaction((journal, save) => {
      if (journal.pending?.name !== name) notificationFail('state-unavailable');
      journal.pending = pending;
      save(journal);
    });
    // A coverage reset preserves pending cleanup and the burned hourly reservation.
    const snapshot = transaction((journal, save) => {
      if (capped(journal, notificationClock(now, journal))) return null;
      if (journal.morning.time !== config.morning.time || journal.morning.timeZone !== config.morning.timeZone
        || journal.sourcesKey !== sources.key) {
        journal.morning = config.morning;
        journal.sourcesKey = sources.key;
        journal.recordingStartedAt = notificationClock(now, journal).toISOString();
        journal.morningKey = null;
        save(journal);
      }
      return journal;
    });
    if (snapshot === null) { output.log('notification: capped'); return; }
    if (snapshot.pending !== null) {
      notificationEffect('configuration-unavailable', () => notificationDirectory(snapshot.pending.cwd));
      const name = snapshot.pending.name;
      await notificationNative({ config, pending: snapshot.pending, exec, now, recovery: true,
        update: (pending) => update(name, pending) });
      cleaned = true;
    }
    const reserved = transaction((journal, save) => {
      const date = notificationClock(now, journal);
      if (capped(journal, date)) return { status: 'capped' };
      if (journal.pending !== null) notificationFail('state-unavailable');
      const target = notificationMorningWindow(config.morning, date);
      const due = target.end > Date.parse(journal.recordingStartedAt) && journal.morningKey !== target.key;
      if (!due && counts.questions + counts.reviews === 0) return { status: cleaned ? 'cleanup-completed' : 'empty' };
      const work = new Set(journal.events.filter((event) => sources.repositories.includes(event.root)
        && Date.parse(event.at) >= Math.max(target.start, Date.parse(journal.recordingStartedAt))
        && Date.parse(event.at) < target.end).map((event) => JSON.stringify([event.root, event.card]))).size;
      const sentence = `${due ? `Saved work records cover ${work} items. ` : ''}Waiting: ${counts.questions} questions and ${counts.reviews} reviews. Check Herdr for full status.`;
      const pending = { name: `fabraik-notify-${randomUUID()}`, cwd: config.trustedDirectory, id: null };
      journal.lastAttemptAt = date.toISOString();
      if (due) journal.morningKey = target.key;
      journal.pending = pending;
      journal.events = journal.events.filter((event) => date.getTime() - Date.parse(event.at) <= NOTIFICATION_RETENTION_MS);
      save(journal);
      return { pending, prompt: `Reply with exactly this sentence and nothing else: ${sentence}` };
    });
    if (reserved.status) { output.log(`notification: ${reserved.status}`); return; }
    await notificationNative({ config, pending: { ...reserved.pending, prompt: reserved.prompt }, exec, now,
      update: (pending) => update(reserved.pending.name, pending === null ? null
        : { name: pending.name, cwd: pending.cwd, id: pending.id }) });
    output.log('notification: completed');
  } catch (error) {
    throw new Error(`notification unavailable: ${error instanceof NotificationUnavailable ? error.message : 'state-unavailable'}`);
  }
}

// The sha256 of the file at `path`, or null where there is none.
function fileSha256(path) {
  try {
    return sha256(readFileSync(path));
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return null;
    throw error;
  }
}

// Each repository's Clear mark, the sha of the newest merge it had when the owner cleared it; none before any Clear.
// A file that is not JSON or holds no `marks` object throws.
function readMarks(path) {
  let marks;
  try {
    marks = JSON.parse(readFileSync(path, 'utf8'))?.marks;
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return {};
    throw error;
  }
  if (typeof marks !== 'object' || marks === null || Array.isArray(marks)) {
    throw new Error('dismissed.json holds no marks object');
  }
  return marks;
}

const isPositiveId = (value) => Number.isSafeInteger(value) && value > 0;

const isReleaseReceipt = (release) => isObject(release)
  && Object.keys(release).sort().join() === RELEASE_KEYS.join()
  && typeof release.tag === 'string' && RELEASE_TAG.test(release.tag)
  && isPositiveId(release.id) && isPositiveId(release.assetId)
  && typeof release.digest === 'string' && RELEASE_DIGEST.test(release.digest);

/**
 * The machine record's repositories, each once in the order first listed, its release tag (null where it was not
 * installed from a release or its receipt is incomplete) and its problem lines. An absent or unreadable record gives no
 * repositories and its one line; a release receipt that is not the installer's receipt (exactly a tag, id, asset id and
 * sha256 digest of the right shapes) of format 1 or 2 with a non-empty map of sha256 hashes, and a `derived` map of sha256
 * hashes where one is present, gives its one damaged line, and a
 * release whose panel files at `<home>/mods/fabraik-queue/` differ from the receipt gives its line; both still give the
 * repositories.
 */
function readRecord(paths, home) {
  let record;
  try {
    record = JSON.parse(readFileSync(paths.record, 'utf8'));
  } catch (error) {
    const problem = /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT' ? NO_RECORD : `Machine record unreadable: ${oneLine(/** @type {NodeJS.ErrnoException} */ (error).message)}`;
    return { repositories: [], tag: null, problems: [problem] };
  }
  const { repositories: listed, format, release, files, derived } = record ?? {};
  if (!Array.isArray(listed) || listed.length === 0
    || !listed.every((folder) => typeof folder === 'string' && folder !== '')) {
    return {
      repositories: [],
      tag: null,
      problems: ['Machine record unreadable: its repositories are not a non-empty list of folders'],
    };
  }
  const repositories = [...new Set(listed)];
  if (release === null || release === undefined) return { repositories, tag: null, problems: ['not installed from a release'] };
  const hashes = isObject(files) ? Object.entries(files) : [];
  const isHash = (hash) => typeof hash === 'string' && SHA256_HEX.test(hash);
  if (!isReleaseReceipt(release) || ![1, 2].includes(format) || hashes.length === 0 || !hashes.every(([, hash]) => isHash(hash))
    || (derived !== undefined && !(isObject(derived) && Object.values(derived).every(isHash)))) {
    return { repositories, tag: null, problems: [RECEIPT_DAMAGED] };
  }
  const panel = join(home, 'mods', 'fabraik-queue');
  const differ = hashes.some(([name, hash]) => fileSha256(join(panel, name)) !== hash);
  return { repositories, tag: release.tag, problems: differ ? [`files differ from release ${release.tag}`] : [] };
}

// The merges newer than `mark` (the digest runs newest first); all of them where the mark is not among them.
function unmarked(digest, mark) {
  const at = digest?.findIndex((merge) => merge.sha === mark) ?? -1;
  return at < 0 ? digest : digest.slice(0, at);
}

const execFileAsync = promisify(execFile);

// The default runner's refusal for a repository without the collector, told apart from a collector that failed.
class NoQueueReader extends Error {}

// The document `<folder>/scripts/owner-queue.mjs <args>` prints, run in `folder`.
async function readerDocument(folder, args, env = process.env) {
  const { stdout } = await execFileAsync(process.execPath, [join(folder, 'scripts', 'owner-queue.mjs'), ...args], {
    cwd: folder,
    env,
    timeout: COLLECTOR_TIMEOUT_MS,
    maxBuffer: COLLECTOR_MAX_BUFFER,
    windowsHide: true,
  });
  return JSON.parse(stdout);
}

// The repository's collector document; with `via`, the enrolled clone's, read through its Home's reader. A refresh asks
// the collector to omit its notification evidence (`notifications: false`); a notification tick always asks for it,
// whatever FABRAIK_QUEUE_NOTIFICATIONS the panel inherited.
async function runCollectorProcess(repository, via, { notifications = true } = {}) {
  const folder = via?.home ?? repository;
  if (!existsSync(join(folder, 'scripts', 'owner-queue.mjs'))) throw new NoQueueReader(NO_READER);
  const { FABRAIK_QUEUE_NOTIFICATIONS: _inherited, ...kept } = process.env;
  return readerDocument(folder, via === undefined ? [] : [`--project=${via.name}`, `--clone=${repository}`],
    notifications ? kept : { ...kept, FABRAIK_QUEUE_NOTIFICATIONS: 'omit' });
}

// The roster of the Home at `home`, its coordinated projects.
function runRosterProcess(home) {
  return readerDocument(home, ['--projects']);
}

// The long real path of `path`, as `longRealpath` in scripts/lib/factory-sync.mjs resolves it (repeated, as this file
// loads Node built-ins only), or the path resolved where it does not exist.
function pathIdentity(path) {
  try {
    if (process.platform === 'win32') return realpathSync.native(path);
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: not-windows, the off-Windows branch of the long real path
    return realpathSync(path);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EISDIR') return resolve(path);
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: fallback, the EISDIR fallback of the long real path
    return realpathSync(path);
  }
}

const HOME_PROJECTS = join('.agents', 'home-projects.json');
const ROSTER_UNREAD = 'its project roster could not be read';
const NOT_A_ROSTER = 'its output is not a project roster';

/**
 * The projects of a Home's `roster`, each a name and an absolute clone path, or null where it is not a roster.
 * @returns {{ name: string, path: string }[] | null}
 */
function rosterProjects(roster) {
  return isObject(roster) && roster.format === COLLECTOR_FORMAT
    && listOf(roster.projects, (project) => isObject(project) && isString(project.name) && project.name !== ''
      && isString(project.path) && isAbsolute(project.path)) ? roster.projects : null;
}

/**
 * Each of `repositories`' rosters, in record order: null for a folder that is no Home, its `{ projects }`, or `{ unread }`
 * with the cause where its roster cannot be read or whether it holds one cannot be told.
 * @param {string[]} repositories
 * @param {(home: string) => unknown} runRoster
 * @returns {Promise<({ projects: { name: string, path: string }[], unread?: undefined } | { unread: string, projects?: undefined } | null)[]>}
 */
function readRosters(repositories, runRoster) {
  return Promise.all(repositories.map(async (repository) => {
    try {
      if (lstatSync(join(repository, HOME_PROJECTS), { throwIfNoEntry: false }) === undefined) return null;
    } catch (error) {
      return /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOTDIR' ? null : { unread: readerFailure(error) };
    }
    try {
      const projects = rosterProjects(await runRoster(repository));
      return projects === null ? { unread: NOT_A_ROSTER } : { projects };
    } catch (error) {
      return { unread: readerFailure(error) };
    }
  }));
}

/**
 * The sources a read covers, in record order: each registered repository `{ repository }`, a registered Home holding
 * `.agents/home-projects.json` followed by each project its roster enrolls, `{ repository: <clone>, via: { home, name } }`,
 * read through that Home's reader and never through a script in the product. A registered folder a Home enrolls is read
 * once, through the Home, under its registered spelling, the key its cards carry. A clone more than one Home enrolls is
 * read through none of them: it is `{ repository, withheld }` naming those Homes in record order. Where a Home's roster
 * cannot be read, or whether the folder holds one cannot be told, the Home carries the cause as `rosterUnread` and each
 * registered folder under its `projects/` is `{ repository, withheld }` with that cause, read through nothing; a path
 * that cannot hold a roster, as a file or a folder whose `.agents` is a file, is no Home.
 * @typedef {{ repository: string, via?: { home: string, name: string }, withheld?: string, rosterUnread?: string }} Source
 * @param {string[]} repositories
 * @param {(home: string) => unknown} runRoster
 * @param {ReturnType<typeof readRosters>} [read] the rosters `readRosters` reads with `runRoster`, where the caller needs them too
 * @returns {Promise<Source[]>}
 */
async function selectSources(repositories, runRoster, read = readRosters(repositories, runRoster)) {
  const rosters = await read;
  const registered = new Map();
  for (const repository of repositories) if (!registered.has(pathIdentity(repository))) registered.set(pathIdentity(repository), repository);
  /** @type {Map<string, Set<string>>} */
  const enrollers = new Map();
  repositories.forEach((repository, index) => {
    for (const { path } of rosters[index]?.projects ?? []) {
      const identity = pathIdentity(path);
      enrollers.set(identity, (enrollers.get(identity) ?? new Set()).add(repository));
    }
  });
  const enrolled = new Set(enrollers.keys());
  const unreadHomes = repositories.flatMap((repository, index) => (rosters[index]?.unread === undefined ? []
    : [{ projects: `${pathIdentity(join(repository, 'projects'))}${sep}`, unread: rosters[index].unread }]));
  const seen = new Set();
  const fresh = ({ repository }) => !seen.has(pathIdentity(repository)) && Boolean(seen.add(pathIdentity(repository)));
  return repositories.flatMap((repository, index) => {
    const identity = pathIdentity(repository);
    if (enrolled.has(identity)) return [];
    const roster = rosters[index];
    const withheldBy = unreadHomes.find(({ projects }) => identity.startsWith(projects));
    /** @type {Source} */
    let own = { repository };
    if (withheldBy !== undefined) own = { repository, withheld: `not read, as its Home's project roster could not be read: ${withheldBy.unread}` };
    else if (roster?.unread !== undefined) own = { repository, rosterUnread: `${ROSTER_UNREAD}: ${roster.unread}` };
    const clones = (roster?.projects ?? []).map(({ name, path }) => {
      const identity = pathIdentity(path);
      const clone = registered.get(identity) ?? path;
      const homes = /** @type {Set<string>} */ (enrollers.get(identity));
      return homes.size > 1 ? { repository: clone, withheld: `not read, as more than one Home enrolls it: ${[...homes].join(', ')}` }
        : { repository: clone, via: { home: repository, name } };
    });
    return [own, ...clones].filter(fresh);
  });
}

const isString = (value) => typeof value === 'string';
const listOf = (value, valid) => Array.isArray(value) && value.every(valid);
const isTime = (value) => isString(value) && !Number.isNaN(Date.parse(value));

// What a merge item carries besides its card: the proof it is missing, or a decision card with its screenshots (a
// non-empty list) or the statement that it has no visual change. It may also carry `recommendation`, `lookAt`, `pairs`,
// `changed`, `rest` and `elsewhere`, which this does not require.
function hasMergeProof(item) {
  if (item.missing !== undefined) return isObject(item.missing) && isString(item.missing.fact) && isString(item.missing.next);
  return isString(item.decisionCard)
    && (item.visual === 'none' || (listOf(item.screenshots, isString) && item.screenshots.length > 0));
}

// The field each category needs beyond its card and title (a problem has neither, only its text).
const CATEGORY_FIELDS = {
  merge: hasMergeProof,
  question: (item) => isString(item.question),
  'usage-limit': (item) => isString(item.reason),
  failure: (item) => isString(item.reason),
};

const isCount = (value) => Number.isSafeInteger(value) && value > 0;

// A weekly retro's card draft as the panel draws it: its number, project, title and three sections, a label or a type,
// and, where present, its routing value and the card it was made.
function isProposal(draft) {
  return isObject(draft) && isCount(draft.n) && [draft.repository, draft.title, draft.problem, draft.build].every(isString)
    && listOf(draft.criteria, isString) && (draft.label === undefined) !== (draft.type === undefined)
    && isString(draft.label ?? draft.type) && (draft.workstream === undefined || isString(draft.workstream))
    && (draft.card === undefined || (isObject(draft.card) && isString(draft.card.repository) && isCount(draft.card.number)));
}

// Whether `item` is a collector item of the shape its category is drawn from; the collector's categories are the ranked
// ones but the digest. Whatever the category, its screenshots, where present, are a list of strings, its version 64
// lowercase hex, its `answerable` true, its scope a string, its `heldOn` and `elsewhere` one unbroken word each, its write-up a string or
// `{ plain }` and its proposals a list of card drafts.
function isItem(item) {
  if (!isObject(item) || item.category === 'digest' || !CATEGORY_ORDER.includes(item.category)) return false;
  if (item.screenshots !== undefined && !listOf(item.screenshots, isString)) return false;
  if (item.version !== undefined && !(isString(item.version) && SHA256_HEX.test(item.version))) return false;
  if ((item.answerable !== undefined && item.answerable !== true) || (item.scope !== undefined && !isString(item.scope))) return false;
  if ([item.heldOn, item.elsewhere].some((name) => name !== undefined && !(isString(name) && /^\S+$/.test(name)))) return false;
  if (item.writeUp !== undefined && !isString(item.writeUp) && !isPlain(item.writeUp)) return false;
  if (item.proposals !== undefined && !listOf(item.proposals, isProposal)) return false;
  if (item.category === 'problem') return isString(item.problem);
  return isPositiveId(item.card) && isString(item.title) && (CATEGORY_FIELDS[item.category]?.(item) ?? true);
}

// Whether the document's sources, items, digest and fetch time have the shapes the aggregator reads and the panel draws:
// a source is a name and whether it was read (with the error text where it was not), each item has the fields of its
// category (and a list of strings as its screenshots, where it has them), each digest entry a sha, a subject and a time
// `Date.parse` reads, and the fetch time is absent, null or such a time.
function isQueueDocument({ sources, items, digest, fetchedAt }) {
  return listOf(sources, (source) => isObject(source) && isString(source.name) && typeof source.ok === 'boolean'
      && (source.ok || isString(source.error)) && (source.details === undefined || isString(source.details)))
    && listOf(items, isItem)
    && (digest === null || listOf(digest, (merge) => isObject(merge) && isString(merge.sha) && isString(merge.subject)
      && isTime(merge.at)))
    && (fetchedAt === undefined || fetchedAt === null || isTime(fetchedAt));
}

// A card of the board section: its number, title and column (a Status or null), then its place, open blockers,
// claim and what it waits on (a ranked category or null), and why its details were not read where they were not; the last three
// are absent from a card whose details were not read. An `answered` key, which older readers still send, is ignored
// unvalidated. Its outcome is absent, null, `{ unread }` or `{ text, more }`;
// its version is absent or 64 lowercase hex; its job worktree is absent, null or a path; its Show me first marker is absent,
// a boolean or `{ unread }`.
const isBoardCard = (card) => isObject(card) && isPositiveId(card.card) && isString(card.title)
  && (card.column === null || isString(card.column))
  && (card.order === undefined || isPositiveId(card.order))
  && listOf(card.blockers, isPositiveId)
  && (card.claim === undefined || card.claim === null || (isObject(card.claim) && isString(card.claim.machine)
    && (card.claim.runtime === undefined || isString(card.claim.runtime))))
  && (card.waitsOn === undefined || card.waitsOn === null
    || (CATEGORY_ORDER.includes(card.waitsOn) && card.waitsOn !== 'problem' && card.waitsOn !== 'digest'))
  && (card.unread === undefined || isString(card.unread))
  && (card.version === undefined || (isString(card.version) && SHA256_HEX.test(card.version)))
  && (card.outcome === undefined || card.outcome === null
    || (isObject(card.outcome) && isString(card.outcome.unread))
    || (isObject(card.outcome) && isString(card.outcome.text) && typeof card.outcome.more === 'boolean'))
  && (card.worktree === undefined || card.worktree === null || isString(card.worktree))
  && (card.showFirst === undefined || typeof card.showFirst === 'boolean' || isUnread(card.showFirst));

// Whether `board` is the document's board section: its cards, where present that the panel may move them (a board that
// takes no moves is not one) and whether it may place them, and where present why their order or what they wait on was not read.
const isBoard = (board) => isObject(board) && listOf(board.cards, isBoardCard)
  && (board.moves === undefined || board.moves === true)
  && (board.places === undefined || typeof board.places === 'boolean')
  && (board.orderUnread === undefined || isString(board.orderUnread))
  && (board.waitsOnUnread === undefined || listOf(board.waitsOnUnread, isString));

const isPull = (pull) => isObject(pull) && isCount(pull.number) && typeof pull.draft === 'boolean';

// `board` with each malformed pull request field or entry dropped alone, never its card or the board, and each kept entry
// holding its `number` and `draft` alone.
function withPullFields(board) {
  const { pullsFrom, pullsUnread, cards, ...rest } = board;
  return {
    ...rest,
    ...(isString(pullsFrom) && /^[\w.-]+\/[\w.-]+$/.test(pullsFrom) && { pullsFrom }),
    ...(isString(pullsUnread) && /^.+$/.test(pullsUnread) && { pullsUnread }),
    cards: cards.map(({ pulls, ...card }) => {
      const good = Array.isArray(pulls) ? pulls.filter(isPull).map(({ number, draft }) => ({ number, draft })) : [];
      return good.length > 0 ? { ...card, pulls: good } : card;
    }),
  };
}

// The document's board as its cache entry less the repository: the cards, or why they cannot be shown.
function boardOf({ board, sources }) {
  if (board === undefined) return { unreadable: BOARD_PREDATES };
  if (board === null) return { unreadable: sources.find((source) => source.name === 'board' && !source.ok)?.error ?? NOT_A_BOARD };
  if (!isBoard(board)) return { unreadable: NOT_A_BOARD };
  const shown = withPullFields(board);
  const { coordinator } = shown;
  if (coordinator === undefined) return shown;
  if (isUnread(coordinator) && firstLine(coordinator.unread)) {
    return { ...shown, coordinator: { unread: firstLine(coordinator.unread).slice(0, 500) } };
  }
  // The saved runtime may be uninstalled; Antigravity is installed exactly when it is the runtime. The mod repeats this check because it reads the cache without loading this file.
  const valid = isObject(coordinator) && Object.keys(coordinator).length === 2 && COORDINATOR_RUNTIMES.includes(coordinator.runtime)
    && listOf(coordinator.installed, (runtime) => COORDINATOR_RUNTIMES.includes(runtime)) && coordinator.installed.length > 0
    && new Set(coordinator.installed).size === coordinator.installed.length
    && coordinator.installed.includes('antigravity') === (coordinator.runtime === 'antigravity');
  return valid ? shown : { ...shown, coordinator: { unread: 'the queue reader returned invalid coordinator settings' } };
}

const firstLine = (text) => text.trim().split(/\r?\n/)[0];

// Whether `entry` is a terminal of the panel's list as far as the panel reads it: an address and an own status report
// (null where the terminal has none).
const isTerminal = (entry) => isObject(entry) && isString(entry.address)
  && (entry.report === null || (isObject(entry.report) && REPORT_STATES.includes(entry.report.state)));

// The real path of an absolute `folder`, or null where it is not one or cannot be resolved.
function realFolder(folder) {
  if (!isString(folder) || !isAbsolute(folder)) return null;
  try {
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: herdr-folder, the folder is matched against the folders Herdr reports
    return realpathSync(folder);
  } catch {
    return null;
  }
}

// A github.com origin in its `https`, `ssh` or `git@` form, holding no user name but `git` over SSH and no password, once
// its scheme and host are in lower case.
const GITHUB_ORIGIN = /^(?:(?:https:\/\/|ssh:\/\/git@)github\.com\/|git@github\.com:)([\w.-]+\/[\w.-]+?)(?:\.git)?$/;

// The `<owner>/<name>` of the registered clone's own github.com origin, or undefined where it cannot be read or is not
// one. The origin's text is never repeated, as it can hold a token. Git is given the clone's Git folder and `home` to run
// in: a program in the clone must not run, and Git must not search upward.
function githubOrigin(home, repository) {
  let origin = '';
  try {
    origin = execFileSync('git', [`--git-dir=${join(repository, '.git')}`, 'remote', 'get-url', 'origin'], { cwd: home, encoding: 'utf8', timeout: COLLECTOR_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'ignore'], env: childEnvironment(), windowsHide: true }).trim();
  } catch {
    // A clone whose origin cannot be read has no name.
  }
  const lowered = origin.replace(/^[a-z]+:\/\//i, (scheme) => scheme.toLowerCase()).replace(/github\.com/i, 'github.com');
  const named = GITHUB_ORIGIN.exec(lowered)?.[1];
  // A `.` or `..` segment would lead an address built from the name to another page.
  return named === undefined || named.split('/').some((part) => part === '.' || part === '..') ? undefined : named;
}

// Where a board's pull request links go, never an address the reader gives: the registered clone's own origin, only where
// it is the repository the reader says it read.
function pullsAddress(home, repository, { cards, pullsFrom }) {
  if (!cards?.some((card) => card.pulls !== undefined)) return {};
  if (pullsFrom === undefined) return { pullsAtUnread: 'the queue reader did not name its repository' };
  const named = githubOrigin(home, repository);
  if (named === undefined) return { pullsAtUnread: 'its clone\'s origin is not a github.com repository' };
  if (named.toLowerCase() !== pullsFrom.toLowerCase()) return { pullsAtUnread: 'its clone\'s origin is another repository' };
  return { pullsAt: `https://github.com/${named}` };
}

// Every repository's board entry that has one, in record order, each with its own problem lines. The fields the panel
// routes or links by are written after the reader's, each even where undefined, so a reader sets none of them.
function boardsOf(home, sources, read) {
  const withRealWorktree = (card) => (card.worktree === undefined ? card : { ...card, worktree: realFolder(card.worktree) });
  return sources.flatMap(({ repository, via, withheld }, index) => {
    const { board, digest, problems } = read[index];
    if (board === null) return [];
    const { pullsAt, pullsAtUnread } = pullsAddress(home, repository, board);
    return [{
      ...board,
      repository,
      folder: realFolder(repository),
      pullsAt,
      pullsAtUnread,
      ...(board.cards && { cards: board.cards.map(withRealWorktree) }),
      merged: digest,
      problems,
      home: via?.home,
      homeUnread: withheld,
    }];
  });
}

/**
 * One repository's problem lines, items, digest and board from its collector document, with the document's `fetchedAt`
 * (null where it has none) only for a document that was read and accepted. Its `board` is the cache's board entry less
 * the repository (`boardOf`), the cause of its failure being its problem line, and null for a repository with no queue
 * reader, which has no entry. An unreadable folder, a missing, timed-out or
 * failed collector, output that is not a queue document (not an object, or a source, item, digest entry or fetch time
 * that breaks the shapes `isQueueDocument` checks), or a document of another format is one problem line with no items, a null digest and no `fetchedAt`;
 * each source the document could not read is a problem line beside its items.
 *
 * A source `selectSources` withheld is its one problem line, read through nothing, and a Home whose roster could not be
 * read has that cause as its first problem line.
 *
 * @param {Source} source
 * @returns {Promise<{ problems: unknown[], items: unknown[], digest: unknown, board: unknown, fetchedAt?: string | null }>}
 */
async function readRepository({ repository, via, withheld, rosterUnread }, runCollector, tag) {
  const failed = (problem, rawLine) => ({
    problems: rawLine === undefined ? [problem] : [problem, rawLine], items: [], digest: null, board: { unreadable: problem },
  });
  if (withheld !== undefined) return failed(withheld);
  const read = await readCollector(repository, via, runCollector, tag, failed);
  return rosterUnread === undefined ? read : { ...read, problems: [rosterUnread, ...read.problems] };
}

// Why a reader that threw `error` gave no document, in one line.
function readerFailure(error) {
  const failure = /** @type {{ killed?: boolean, message: string }} */ (error);
  if (failure.killed) return TIMED_OUT;
  const message = String(failure.message);
  if (!message.startsWith('Command failed: ')) return `the queue reader failed: ${oneLine(message)}`;
  return `the queue reader failed: ${oneLine(message.split('\n').slice(1).join('\n')) || 'it stopped without saying why'}`;
}

async function readCollector(repository, via, runCollector, tag, failed) {
  try {
    readdirSync(repository);
  } catch (error) {
    return failed(`folder unreadable: ${oneLine(/** @type {NodeJS.ErrnoException} */ (error).message)}`);
  }
  let document;
  try {
    document = await runCollector(repository, via, { notifications: false });
  } catch (error) {
    if (error instanceof NoQueueReader) return { ...failed(error.message), board: null };
    const failure = /** @type {{ killed?: boolean, message: string }} */ (error);
    const message = String(failure.message);
    const raw = !failure.killed && message.startsWith('Command failed: ') ? `queue reader raw failure: ${oneLine(message)}` : undefined;
    return failed(readerFailure(error), raw);
  }
  const notDocument = 'the queue reader failed: its output is not a queue document';
  if (!isObject(document)) return failed(notDocument);
  const readable = typeof document.release === 'string' && document.release.length <= RELEASE_TAG_MAX && RELEASE_TAG.test(document.release);
  const newer = typeof tag === 'string' && readable && compareReleaseTags(document.release, tag) > 0;
  const newerWarning = newer
    ? `reports release ${document.release}, newer than this panel's release ${tag}: confirm it with the Herdr add-on's check, then rerun the Herdr add-on's setup at ${via === undefined ? "this repository's" : "its Home's"} root checkout to refresh the panel; until then the panel refuses any approval option it does not know`
    : null;
  if (document.format !== COLLECTOR_FORMAT) {
    return failed(newerWarning
      ? `${newerWarning}; its items are not shown`
      : `on release ${readable ? document.release : 'an unreadable release'}, panel on release ${tag ?? 'no release'}: its items are not shown`);
  }
  if (!isQueueDocument(document)) return failed(notDocument);
  return {
    fetchedAt: document.fetchedAt ?? null,
    problems: [
      ...(newerWarning ? [newerWarning] : []),
      ...(typeof tag === 'string' && !readable ? [`its release is missing or is not a release tag, so the panel cannot tell whether it is newer than its own ${tag}`] : []),
      ...document.sources.filter((source) => !source.ok).flatMap((source) => [
        `${source.name} could not be read: ${source.error}`,
        ...(source.details === undefined ? [] : [`${source.name} raw failure: ${source.details}`]),
      ]),
    ],
    // No reader takes a failure item's `log`, so it is dropped before the cache's size limit can count it.
    items: document.items.map(({ log, ...item }) => item),
    digest: document.digest,
    board: boardOf(document),
  };
}

// The screenshot's bytes, or undefined where it cannot be read or is not a regular file of at most 8 MiB; a link is
// refused, never followed.
function readShot(source) {
  try {
    const stats = lstatSync(source);
    return stats.isFile() && stats.size <= SHOT_MAX_BYTES ? readFileSync(source) : undefined;
  } catch {
    return undefined;
  }
}

// Herdr's image() draws nothing outside the Herdr home, so each screenshot is copied into `shots/`, named by the
// sha256 of its bytes, and the item names the copy relative to the Herdr home with `/` separators. An item with an
// unreadable screenshot, or one that is not the file its `identity` names, becomes missing proof saying so, keeping its
// column, and none of its screenshots is copied.
function withShotCopies(item, shots) {
  if (item.screenshots === undefined) return item;
  const unproven = (missing) => ({ card: item.card, title: item.title, category: 'merge', ...(item.column !== undefined && { column: item.column }), missing });
  const shotBytes = item.screenshots.map(readShot);
  if (shotBytes.includes(undefined)) return unproven(SHOT_UNREADABLE);
  if (typeof item.identity === 'string' && PROOF_IDENTITY.test(item.identity) && !areNamedShots(shotBytes, item.identity)) return unproven(SHOT_CHANGED);
  mkdirSync(shots, { recursive: true });
  return {
    ...item,
    screenshots: item.screenshots.map((source, index) => storeShot(shots, shotBytes[index], extname(source).toLowerCase())),
  };
}

// Whether `shotBytes` are the screenshots `identity` names: after body.md's id, the git blob id of each in their order.
function areNamedShots(shotBytes, identity) {
  const [, ...ids] = identity.split(',');
  return ids.length === shotBytes.length
    && shotBytes.every((bytes, index) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex') === ids[index]);
}

// Keeps `bytes` in `shots/` as `<sha256><extension>` and returns the copy's place relative to the Herdr home. A copy
// already there is not rewritten but gets a fresh time, so `pruneShots` keeps it a day from now.
function storeShot(shots, bytes, extension) {
  const name = `${sha256(bytes)}${extension}`;
  const copy = join(shots, name);
  if (existsSync(copy)) utimesSync(copy, new Date(), new Date());
  else writeAtomically(copy, bytes);
  return `${STATE_FOLDER}/shots/${name}`;
}

// Removes the kept reports in `reports/` that are more than a day old, and returns the names of the copies in `shots/`
// the others name. An entry that is not a regular file is left and names nothing, and a file that does not parse names
// nothing; an absent folder has nothing to remove.
function keptShots(reports, now) {
  let names;
  try {
    names = readdirSync(reports);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return [];
    throw error;
  }
  const named = [];
  for (const name of names) {
    const file = join(reports, name);
    const stats = lstatSync(file);
    if (!stats.isFile()) continue;
    if (now - stats.mtimeMs > SHOT_MAX_AGE_MS) {
      unlinkSync(file);
      continue;
    }
    try {
      named.push(...JSON.parse(readFileSync(file, 'utf8')).report.screenshots.map((shot) => basename(shot.path)));
    } catch {
      // Names nothing; it goes when it is a day old.
    }
  }
  return named;
}

// Removes the copies in `shots/` that `referenced` does not name and that are more than a day old; an absent folder has
// nothing to remove.
function pruneShots(shots, referenced, now) {
  let names;
  try {
    names = readdirSync(shots);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return;
    throw error;
  }
  for (const name of names) {
    const copy = join(shots, name);
    if (!referenced.has(name) && now - statSync(copy).mtimeMs > SHOT_MAX_AGE_MS) unlinkSync(copy);
  }
}

// The oldest of the fetch times, as the collector wrote it; null where there is none or any of them is null.
function oldestFetch(times) {
  if (times.length === 0 || times.includes(null)) return null;
  return times.reduce((oldest, time) => (Date.parse(time) < Date.parse(oldest) ? time : oldest));
}

// Writes the cache, or where it would leave no room within the panel's read limit for the largest `failedRead` the
// recorder can add, first with every board unreadable, keeping its problem lines and its Home or why that was not read, then with only its problems and the too-large line (it keeps `digestUnread`, `machineProblems` and `unboarded` either way), then prunes the kept reports over a day old and the
// shots neither it nor a remaining kept report names.
function writeCache(paths, readStartedAt, readId, problems, machineProblems, items, digestUnread, fetchedAt, boards, unboarded) {
  const now = new Date();
  const cache = (shown) => jsonText({
    format: CACHE_FORMAT, readStartedAt, readId, refreshedAt: now.toISOString(), fetchedAt, digestUnread, machineProblems, ...shown,
  });
  const tooLarge = (shown) => Buffer.byteLength(cache(shown)) > CACHE_MAX_BYTES - FAILED_READ_BYTES;
  const current = items.filter((item) => item.category !== 'menu' || item.handledAt === undefined || isToday(item.handledAt));
  let shown = { problems, items: current, boards, unboarded };
  if (tooLarge(shown)) {
    shown = {
      ...shown,
      boards: boards.map(({ repository, problems: own, home, homeUnread }) => ({ repository, unreadable: BOARD_TOO_LARGE, problems: own, home, homeUnread })),
    };
  }
  if (tooLarge(shown)) shown = { ...shown, problems: [...problems, TOO_LARGE], items: [] };
  writeAtomically(paths.cache, cache(shown));
  const referenced = new Set([
    ...shown.items.flatMap((item) => item.screenshots ?? []).map((name) => basename(name)),
    ...keptShots(paths.reports, now.getTime()),
  ]);
  pruneShots(paths.shots, referenced, now.getTime());
}

// Records a failed refresh's cause `line` as the saved queue's `failedRead`, so a view opened later shows it, and returns
// null; or returns why it recorded nothing. It takes the write lock only where it is free at once, never waiting for it
// or removing one it did not make, and it rewrites only a regular file it read whole, within the panel's read limit, as
// a format 2 queue, never through a link. Where the platform has no O_NOFOLLOW, it refuses a link it finds before opening.
function recordFailedRead(paths, line) {
  try {
    mkdirSync(paths.lock);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'EEXIST') return 'another write held the queue';
    throw error;
  }
  try {
    if (constants.O_NOFOLLOW === undefined && lstatSync(paths.cache, { throwIfNoEntry: false })?.isSymbolicLink()) return CACHE_UNREADABLE;
    let fd;
    try {
      fd = openSync(paths.cache, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | constants.O_NONBLOCK);
    } catch (error) {
      return /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT' ? 'there is no saved queue to carry it' : CACHE_UNREADABLE;
    }
    let text;
    try {
      const info = fstatSync(fd);
      if (!info.isFile() || info.size > CACHE_MAX_BYTES) return CACHE_UNREADABLE;
      const bytes = Buffer.alloc(CACHE_MAX_BYTES + 1);
      let used = 0;
      let size;
      while ((size = readSync(fd, bytes, used, bytes.length - used, null)) > 0) {
        used += size;
        if (used > CACHE_MAX_BYTES) return CACHE_UNREADABLE;
      }
      text = bytes.subarray(0, used).toString('utf8');
    } finally {
      closeSync(fd);
    }
    let cache;
    try {
      cache = JSON.parse(text);
    } catch {
      return CACHE_UNREADABLE;
    }
    if (!isObject(cache) || cache.format !== CACHE_FORMAT) return CACHE_UNREADABLE;
    const recorded = jsonText({ ...cache, failedRead: line.slice(0, FAILED_READ_CHARS) });
    if (Buffer.byteLength(recorded) > CACHE_MAX_BYTES) return 'the saved queue is at its size limit';
    writeAtomically(paths.cache, recorded);
    return null;
  } finally {
    rmdirSync(paths.lock);
  }
}

/**
 * Rebuilds `<home>/fabraik-queue/queue.json` from the collector of every source `selectSources` selects from the
 * repositories the machine record lists. `runRoster(home)` returns, or resolves to, a Home's roster; by default it runs
 * `node <home>/scripts/owner-queue.mjs --projects` there. `runCollector(repository, via, { notifications: false })` returns, or resolves to, that
 * repository's collector document, asking the collector to omit its notification evidence, which an older collector
 * may still include; by default it runs `node <repository>/scripts/owner-queue.mjs` there or, for a clone
 * enrolled `via` `{ home, name }`, `node <home>/scripts/owner-queue.mjs --project=<name> --clone=<repository>` in the Home,
 * all sources at once once the rosters are read. It throws where `shots` or `reports` is not a real folder, writing
 * nothing but the cache's `failedRead`. `terminals` is the herdr-core terminal list text the panel read as the refresh began;
 * where it is undefined and the ask store holds something, the refresh asks Herdr for the list itself, whose stopped jobs
 * name no project. It reads the waiting menus against the list once the collectors have finished, before it takes the write
 * lock, so neither that request nor the approval git reads hold it; it holds the lock through its writes. The cache records when its read began,
 * so a reader can tell a read begun after it asked from one begun before.
 * @param {{ home: string, runCollector?: (repository: string, via?: { home: string, name: string }, read?: { notifications?: boolean }) => unknown,
 *   runRoster?: (home: string) => unknown, terminals?: string }} options
 */
export async function refresh({ home, runCollector = runCollectorProcess, runRoster = runRosterProcess, terminals }) {
  const readStartedAt = new Date().toISOString();
  const readId = randomUUID();
  const paths = statePaths(home);
  try {
    requireRealFolder(paths.shots);
    requireRealFolder(paths.reports);
    const record = readRecord(paths, home);
    if (record.repositories.length === 0) {
      withWriteLock(paths.lock, () => writeCache(paths, readStartedAt, readId, record.problems, record.problems, [], [], null, [], []));
      return readId;
    }
    const sources = await selectSources(record.repositories, runRoster);
    const repositories = sources.map(({ repository }) => repository);
    const read = await Promise.all(sources.map((source) => readRepository(source, runCollector, record.tag)));
    const boards = boardsOf(home, sources, read);
    const unboarded = repositories.flatMap((repository, index) => (read[index].board === null
      ? [{ repository, problems: read[index].problems }] : []));
    const list = terminals ?? (menuNames(menuFolder(home)).length > 0 ? await herdrTerminals() : undefined);
    const menus = readMenus(home, list);
    withWriteLock(paths.lock, () => {
      const collected = repositories.map((repository, index) => ({
        repository,
        items: read[index].items.map((item) => withShotCopies(item, paths.shots)),
        digest: read[index].digest,
      }));
      const problems = [...record.problems];
      // Read under the lock and written before it is released, so a Clear made while the collectors ran still holds.
      let marks = {};
      try {
        marks = readMarks(paths.marks);
      } catch (error) {
        problems.push(`Clear marks unreadable: ${oneLine(/** @type {NodeJS.ErrnoException} */ (error).message)}; the digest is shown whole`);
      }
      problems.push(...repositories.flatMap((repository, index) => read[index].problems
        .map((problem) => `${basename(repository)}: ${problem}`)));
      const ranked = rank(collected.map((entry) => ({ ...entry, digest: unmarked(entry.digest, marks[entry.repository]) })));
      problems.push(...menus.problems);
      const machineProblems = [...record.problems, ...menus.problems];
      const after = ranked.findIndex((item) => ['suggested', 'failure', 'digest'].includes(item.category));
      const items = after === -1 ? [...ranked, ...menus.items] : [...ranked.slice(0, after), ...menus.items, ...ranked.slice(after)];
      const digestUnread = repositories.filter((repository, index) => read[index].digest === null);
      const accepted = read.filter((entry) => entry.fetchedAt !== undefined);
      writeCache(paths, readStartedAt, readId, problems, machineProblems, items, digestUnread, oldestFetch(accepted.map((entry) => entry.fetchedAt)), boards, unboarded);
    });
    return readId;
  } catch (error) {
    const failure = /** @type {Error} */ (error);
    let reason;
    try {
      reason = recordFailedRead(paths, oneLine(failure.message));
    } catch (cause) {
      reason = `the record failed: ${oneLine(/** @type {Error} */ (cause).message).slice(0, 200)}`;
    }
    if (reason !== null) failure.message = `${failure.message}; other views were not told: ${reason}`;
    throw failure;
  }
}

/**
 * Marks each repository's newest merge in the cache as read, then rewrites the cache without the digest, keeping its
 * other fields. It holds the write lock for its whole run.
 */
export function clearDigest({ home }) {
  const paths = statePaths(home);
  withWriteLock(paths.lock, () => {
    const cache = JSON.parse(readFileSync(paths.cache, 'utf8'));
    const newest = {};
    // The cache lists a repository's digest newest first, so its first entry is the newest.
    for (const item of cache.items) if (item.category === 'digest') newest[item.repository] ??= item.sha;
    writeJson(paths.marks, { format: MARKS_FORMAT, marks: { ...readMarks(paths.marks), ...newest } });
    writeJson(paths.cache, { ...cache, items: cache.items.filter((item) => item.category !== 'digest') });
  });
}

// `env` without the variables that would steer a child git or writer at another repository, account or job: every `GIT_`,
// `GH_`, `PRE_APPROVED_RUN_` and `FABRAIK_` variable, `HC_TERMINAL_ID`, and `GITHUB_TOKEN` and `GITHUB_ENTERPRISE_TOKEN`, which
// the GitHub command-line tool reads as token aliases once `GH_TOKEN` is gone. Windows names compare in upper case.
export function childEnvironment(env = process.env, platform = process.platform) {
  const scrubbed = /^(GIT_|GH_|PRE_APPROVED_RUN_|FABRAIK_)/;
  const dropped = ['HC_TERMINAL_ID', 'GITHUB_TOKEN', 'GITHUB_ENTERPRISE_TOKEN'];
  return Object.fromEntries(Object.entries(env).filter(([name]) => {
    const key = platform === 'win32' ? name.toUpperCase() : name;
    return !scrubbed.test(key) && !dropped.includes(key);
  }));
}

/**
 * Runs `args` through `repository`'s `scripts/owner-queue.mjs` with no shell, under `env` (the scrubbed environment unless
 * a read-only call passes its own), and returns its stdout, of at most `maxBuffer` bytes. It is stopped after `timeout`
 * milliseconds; with 0, it runs to its own end. It throws, running nothing, where the repository has no queue reader, and
 * throws the reader's reason, named by `key`, where it refuses or fails; that error's `status` is the reader's own exit
 * status, or null where it was stopped or did not end by itself.
 */
async function runReader(key, repository, args, { maxBuffer = COLLECTOR_MAX_BUFFER, env = childEnvironment(), timeout = COLLECTOR_TIMEOUT_MS } = {}) {
  const reader = join(repository, 'scripts', 'owner-queue.mjs');
  if (!existsSync(reader)) throw new Error(`${key}: ${NO_READER}`);
  try {
    const { stdout } = await execFileAsync(process.execPath, [reader, ...args], {
      cwd: repository,
      timeout,
      maxBuffer,
      env,
      windowsHide: true,
    });
    return stdout;
  } catch (error) {
    const failure = /** @type {{ killed?: boolean, code?: unknown, stderr?: string, message: string }} */ (error);
    throw Object.assign(new Error(failure.killed ? TIMED_OUT : `${key}: ${oneLine(failure.stderr || failure.message)}`),
      { status: !failure.killed && typeof failure.code === 'number' ? failure.code : null });
  }
}

/**
 * Hands `action` on the cached item whose `key` is `key`, with `version` and any `reply`, to its repository's
 * `scripts/owner-queue.mjs act`; a `pick`'s reply is its proposal number, handed on as `--proposal`, and an answer to a
 * merge goes to `scripts/owner-queue.mjs relay`, which sends it to the coordinator. An older reader refuses `relay`
 * before any read, so it never writes a merge answer to the card. A clone a registered Home enrolls runs it in that Home
 * with `--project` and `--clone`, as `readerSource` says. It returns the undo record the reader's last line gives, or null
 * where it gives none. It throws, running no reader but the registered Homes' roster reads, as `readerSource` says, where
 * there is no such item, the item has no version, its card is not a GitHub issue number, the machine record does not list its repository, the source is
 * withheld, the repository lies in the `projects/` folder of a Home whose roster could not be read (with that Home's
 * cause) or the reader has no queue reader, and throws the reader's reason where it refuses or fails.
 */
async function act({ home, key, action, version, reply }) {
  const { items } = JSON.parse(readFileSync(statePaths(home).cache, 'utf8'));
  const item = items.find((entry) => entry.key === key);
  if (item === undefined) throw new Error(`${key}: no cached item`);
  if (item.version === undefined) throw new Error(`${key}: the cached item has no version, so its queue reader cannot take an answer`);
  if (!isPositiveId(item.card)) throw new Error(`${key}: the cached item's card is not a GitHub issue number`);
  const { folder, pair } = await readerSource(home, key, item.repository, { write: true });
  const args = item.category === 'merge' && action === 'answer'
    ? ['relay', `--card=${item.card}`, `--version=${version}`, `--reply=${reply ?? ''}`]
    : ['act', `--card=${item.card}`, `--action=${action}`, `--version=${version}`,
      ...(reply === undefined ? [] : [`--${action === 'pick' ? 'proposal' : 'reply'}=${reply}`])];
  const last = (await runReader(key, folder, [...args, ...pair])).split('\n').findLast((line) => line.trim() !== '');
  return last?.startsWith(UNDO_RECORD) ? last.slice(UNDO_RECORD.length) : null;
}

// The folder whose `scripts/owner-queue.mjs` serves `repository` and the arguments naming it there: the repository with
// none where a refresh reads it itself, or the registered Home that enrolls it with `--project=<name> --clone=<repository>`.
// The sources are those a refresh selects, reading every registered Home's roster but `repository`'s own: its reader
// never runs, not even for its roster, which counts as enrolling nothing. It throws, running no reader but the registered
// Homes' roster reads, where the source is withheld, with that cause; for a `write`, where `repository`, or any path a
// roster lists it under, lies in the `projects/` folder of a registered Home whose roster could not be read, with that
// Home's cause, whether the machine record lists it, another Home enrolls it or a Home enrolls that Home; and where the
// machine record does not list `repository`, the one `key` names. A `report` or `proof` is not a write and is read as a
// refresh reads it, so that refusal never applies to it.
async function readerSource(home, key, repository, { write }) {
  const target = pathIdentity(repository);
  const runRoster = (folder) => (pathIdentity(folder) === target ? { format: COLLECTOR_FORMAT, projects: [] } : runRosterProcess(folder));
  const { repositories } = readRecord(statePaths(home), home);
  const read = readRosters(repositories, runRoster);
  const sources = await selectSources(repositories, runRoster, read);
  const source = sources.find((entry) => pathIdentity(entry.repository) === target);
  if (source?.withheld !== undefined) throw new Error(`${key}: ${source.withheld}`);
  if (write) {
    const rosters = await read;
    const listedAs = rosters.flatMap((roster) => roster?.projects ?? []).filter(({ path }) => pathIdentity(path) === target);
    // A listed path whose last part is a link elsewhere still lies where it is listed.
    const spellings = [repository, ...listedAs.map(({ path }) => path)]
      .flatMap((path) => [pathIdentity(path), join(pathIdentity(dirname(path)), basename(path))]);
    const index = repositories.findIndex((folder, at) => rosters[at]?.unread !== undefined
      && spellings.some((spelling) => spelling.startsWith(`${pathIdentity(join(folder, 'projects'))}${sep}`)));
    // The same text selectSources gives a registered folder there, so a write and a refresh name one cause.
    if (index !== -1) throw new Error(`${key}: not read, as its Home's project roster could not be read: ${rosters[index]?.unread}`);
  }
  if (source === undefined) throw new Error(`${key}: the machine record does not list ${repository}`);
  return sourceTarget(source);
}

// The folder whose scripts serve `source` and the arguments naming it there, as `readerSource` returns them.
/** @param {Source} source */
function sourceTarget({ repository, via }) {
  return { folder: via?.home ?? repository, pair: via === undefined ? [] : [`--project=${via.name}`, `--clone=${repository}`] };
}

const SETTINGS_OLDER_RELEASE = 'its Fabraik release has no settings reader; update it to read its settings here';
const SETTINGS_NO_DOCUMENT = 'its settings reader printed no settings document';
const NAME = /^[a-z][a-z0-9-]*$/;
const SETTING_NAME = /^[A-Za-z]\w*$/;
const VALUE = /^[A-Za-z0-9][\w.-]*$/;
const CAP_OPERAND = /^(off|[1-9]\d*)$/;
const CHANGE = /^seat\.([a-z][a-z0-9-]*)\.([a-z][a-z0-9-]*)\.([A-Za-z]\w*)=([A-Za-z0-9][\w.-]*)$/;
const SAVED = /^Saved to main as ([0-9a-f]{40}|[0-9a-f]{64})$/;
const UNDO_HINT = 'Undo the tightening with: node scripts/settings.mjs undo ';
const COMMIT_OPERAND = /^[0-9a-f]{40}$/;
const MODEL_OPERAND = /^[A-Za-z][A-Za-z0-9.-]*$/;
// The ten settings the panel reads and offers, `defaultJobRuntime` only where the reader gives it, and the five of them a `main` save takes; the settings reader's `status`
// prints a pull request's change in the same keys, and the panel draws no other.
const PANEL_KEYS = ['waitForOwner', 'planApproval', 'claudeReviewFallback', 'supplementalReviewer', 'defaultJobRuntime', 'greptile',
  'herdr', 'docsSite', 'crossFamilyReview', 'runtimes'];
const SAVE_KEYS = PANEL_KEYS.slice(0, 5);
const CHOICE_DIRECTIONS = ['tighten', 'loosen', 'change', null];
// The line `settings.mjs pull` prints when the pull request's branch needs the update guide, restated because this file loads
// Node built-ins only.
const STRUCTURAL_POINTER = 'This draft holds only the settings change. Before CI can pass, follow \'Settings chosen at install\' in Fabraik\'s Update an install guide on this branch, then approve the head that results.';
// The line `settings.mjs pull` prints when its push failed, restated because this file loads Node built-ins only. A push that
// failed this way, or a run that ended with no word, may still have reached GitHub, so it must not read as a refusal.
const NOT_PUSHED = /^settings: \S+ could not be pushed to \S+, so no pull request was opened; check for that branch before running pull again\.$/;
const PULL_STATES = ['pending', 'applied', 'merged-not-read-back', 'closed'];
const PENDING_HOLDS = ['owed', 'approved', 'none', 'unknown'];
// The repository address a list of pull requests names, which every link of its rows must lie under.
const REPOSITORY_ADDRESS = /^https:\/\/[A-Za-z0-9][A-Za-z0-9.-]*(?::\d+)?\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const OWNER_WAIT_LEVELS = ['always', 'on-screen', 'when-needed'];
const DOCS_LEVELS = ['off', 'local', 'online'];
const PULLS_MOST = 12;
const PULLS_BATCH = 4;
const isName = (value) => isString(value) && NAME.test(value);
const isSettingName = (value) => isString(value) && SETTING_NAME.test(value);
const isValueText = (value) => isString(value) && VALUE.test(value);
const isTurns = (value) => value === null || isCount(value);
const isSetting = (name, value) => (name === 'maxTurns' ? isTurns(value) : isValueText(value));
const isFlag = (value) => typeof value === 'boolean';
// A reviewer the reader supports, which runs on Antigravity alone, or null for none.
const isReviewer = (value) => value === null || (isObject(value) && value.runtime === 'antigravity' && isValueText(value.model));
const isSettingMap = (value) => isObject(value) && Object.entries(value).every(([name, entry]) => isSettingName(name) && isSetting(name, entry));

// The one seat of a reader's document `seat`, less its `path` and any other field, or undefined where it breaks the format.
function settingsSeat(seat) {
  if (!isObject(seat) || !isName(seat.runtime) || !isName(seat.seat) || !isSettingMap(seat.shipped) || !isSettingMap(seat.override)
    || !listOf(seat.changed, isSettingName) || (Object.hasOwn(seat, 'turnCap') && !isTurns(seat.turnCap))) return undefined;
  const { runtime, seat: name, shipped, override, changed } = seat;
  return { runtime, seat: name, shipped, override, changed, ...(Object.hasOwn(seat, 'turnCap') ? { turnCap: seat.turnCap } : {}) };
}

// The schema of a reader's document `schema`, or undefined where it breaks the format.
function settingsSchema(schema) {
  if (!isObject(schema) || !isObject(schema.seats) || !listOf(schema.efforts, isValueText) || !listOf(schema.waitLevels, isValueText)
    || !listOf(schema.claudeFallbackModels, isValueText)) return undefined;
  const runtimes = Object.entries(schema.seats);
  const caps = ({ turnCaps }) => turnCaps === undefined || (isObject(turnCaps) && Object.entries(turnCaps).every(([seat, cap]) => isName(seat) && isCount(cap)));
  if (!runtimes.every(([runtime, entry]) => isName(runtime) && isObject(entry) && listOf(entry.models, isValueText)
    && listOf(entry.settings, isSettingName) && caps(entry))) return undefined;
  const { efforts, waitLevels, claudeFallbackModels, seats } = schema;
  return { efforts, waitLevels, claudeFallbackModels, seats };
}

// The cap a reader printed, as `settings-read` prints it: `{ value }` for `off` or a whole number from 1, `{ problem }` for
// the reader's own cap problem, or undefined where it breaks the format.
function printedCap(cap) {
  if (cap === 'off' || isCount(cap)) return { value: cap };
  return isObject(cap) && isString(cap.problem) && Object.keys(cap).length === 1 ? { problem: oneLine(cap.problem) } : undefined;
}

// The parsed JSON object of `text`, or undefined where it is none.
function jsonObject(text) {
  try {
    const parsed = JSON.parse(text);
    return isObject(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

// Whether `seat`'s shipped values satisfy its runtime's `entry` in `schema`: a model and an effort the schema offers where
// given, and a positive maxTurns where the runtime has turns.
function shippedFits({ shipped }, entry, schema) {
  const effort = entry.settings.includes('effort') ? 'effort' : 'model_reasoning_effort';
  return (shipped.model === undefined || entry.models.includes(shipped.model))
    && (shipped[effort] === undefined || schema.efforts.includes(shipped[effort]))
    && (!entry.settings.includes('maxTurns') || isCount(shipped.maxTurns));
}

// Whether a panel key's value, as a reader prints it (the effective value), is one the key can have.
const PANEL_VALUE = {
  waitForOwner: (value) => OWNER_WAIT_LEVELS.includes(value),
  planApproval: isFlag,
  claudeReviewFallback: isReviewer,
  supplementalReviewer: isReviewer,
  defaultJobRuntime: (value) => value === null || ['claude', 'codex'].includes(value),
  greptile: isFlag,
  herdr: isFlag,
  docsSite: (value) => DOCS_LEVELS.includes(value),
  crossFamilyReview: isFlag,
  runtimes: (value) => listOf(value, (runtime) => ['claude', 'codex'].includes(runtime)) && value.length > 0 && new Set(value).size === value.length,
};
const STORED_KEYS = PANEL_KEYS.filter((key) => key !== 'runtimes');

// Whether `value` is one a reader can offer for `key`: the fallback by a model name, which `settingsDocument` checks against
// the document's own list, the supplemental reviewer by its runtime, and either by null for none.
const choiceValue = (key, value) => (key === 'claudeReviewFallback' ? value === null || isValueText(value)
  : key === 'supplementalReviewer' ? value === null || value === 'antigravity' : PANEL_VALUE[key](value));

// The one choice of a reader's document `choice`, less any other field, or undefined where it breaks the format.
function settingsChoice(choice) {
  if (!isObject(choice) || !SAVE_KEYS.includes(choice.key) || !choiceValue(choice.key, choice.value)
    || !isCount(choice.tier) || !CHOICE_DIRECTIONS.includes(choice.direction)) return undefined;
  const { key, value, tier, direction } = choice;
  return { key, value, tier, direction };
}

// The checked fields of the document `text` a reader's `state` printed, or undefined where it breaks the format or its parts
// do not agree: a runtime, the project's or a seat's, with no own entry in the schema, a project runtime listed twice or
// none, a seat outside the project's runtimes or whose shipped values its runtime's schema refuses, or one seat twice, or
// `settings` or `choices` of the wrong shape. A reader that prints `choices` must also print each of the nine stored panel
// keys in `settings` with a value it can have, though `defaultJobRuntime` may be missing, no key and value twice in
// `choices`, no fallback model, held or offered, its schema does not list, and no default job runtime, held or offered,
// the project does not run; the `values` are the stored keys it printed and the runtimes, no other setting passed on. A reader
// that prints no `choices` has neither `choices` nor `values` here. Only a Home reading its enrolled clone may
// report that it governs the clone in place of reporting local settings.
/** @param {string} text @param {Source['via']} [via] */
function settingsDocument(text, via) {
  const document = jsonObject(text);
  const cap = printedCap(document?.cap);
  if (document === undefined || cap === undefined || !isObject(document.project)) return undefined;
  if (Object.hasOwn(document.project, 'homeGoverned')) {
    return via !== undefined && isDeepStrictEqual(document.project, { homeGoverned: true })
      ? { cap, governingHome: via.home, runtimes: [], seats: [] } : undefined;
  }
  if (!listOf(document.project.runtimes, isName) || !Array.isArray(document.project.seats)) return undefined;
  const schema = settingsSchema(document.schema);
  const seats = document.project.seats.map(settingsSeat);
  if (schema === undefined || seats.includes(undefined)) return undefined;
  const { runtimes } = document.project;
  const known = (runtime) => Object.hasOwn(schema.seats, runtime);
  if (runtimes.length === 0 || !runtimes.every(known) || new Set(runtimes).size !== runtimes.length
    || !seats.every((seat) => runtimes.includes(seat.runtime) && shippedFits(seat, schema.seats[seat.runtime], schema))
    || new Set(seats.map(({ runtime, seat }) => `${runtime}.${seat}`)).size !== seats.length) return undefined;
  const { settings, choices } = document.project;
  if ((settings !== undefined && !isObject(settings)) || (choices !== undefined && !Array.isArray(choices))) return undefined;
  if (choices === undefined) return { cap, runtimes, schema, seats };
  const checked = choices.map(settingsChoice);
  if (checked.includes(undefined) || new Set(checked.map(({ key, value }) => JSON.stringify([key, value]))).size !== checked.length
    || !isObject(settings) || !STORED_KEYS.every((key) => (Object.hasOwn(settings, key) ? PANEL_VALUE[key](settings[key]) : key === 'defaultJobRuntime'))) return undefined;
  const fallbacks = [settings.claudeReviewFallback?.model ?? null, ...checked.filter(({ key }) => key === 'claudeReviewFallback').map(({ value }) => value)];
  if (!fallbacks.every((model) => model === null || schema.claudeFallbackModels.includes(model))) return undefined;
  const jobRuntimes = [settings.defaultJobRuntime ?? null, ...checked.filter(({ key }) => key === 'defaultJobRuntime').map(({ value }) => value)];
  if (!jobRuntimes.every((runtime) => runtime === null || runtimes.includes(runtime))) return undefined;
  const stored = STORED_KEYS.filter((key) => Object.hasOwn(settings, key));
  return { cap, runtimes, schema, seats, choices: checked, values: { ...Object.fromEntries(stored.map((key) => [key, settings[key]])), runtimes } };
}

// What `<folder>/scripts/settings.mjs <args>` ended with, run in `folder` with no shell: its `status` (null where it did not
// exit), `stdout` and `stderr`, or `missing` where the folder has no settings reader. With a `timeout` in milliseconds, it
// throws where the reader outran it; with 0, the reader runs to its own end. It runs under `env`, the scrubbed environment
// unless a read-only call passes its own.
async function runSettings(folder, args, { timeout, env = childEnvironment() }) {
  const script = join(folder, 'scripts', 'settings.mjs');
  if (!existsSync(script)) return { missing: true, status: null, stdout: '', stderr: '' };
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [script, ...args], {
      cwd: folder, timeout, maxBuffer: COLLECTOR_MAX_BUFFER, env, windowsHide: true,
    });
    return { missing: false, status: 0, stdout, stderr };
  } catch (error) {
    const failure = /** @type {{ killed?: boolean, code?: unknown, stdout?: string, stderr?: string, message: string }} */ (error);
    if (failure.killed) throw new Error(`the queue reader timed out after ${timeout / 1000} s`);
    return { missing: false, status: typeof failure.code === 'number' ? failure.code : null, stdout: failure.stdout ?? '', stderr: failure.stderr || failure.message };
  }
}

// One source's settings, named by its folder's last part or, for an enrolled clone, its roster name: its checked document
// with the cap it printed, or its problem line with the cap a failed reader still printed, if any. A Home whose roster
// cannot be read carries that cause as `rosterProblem` either way.
async function readSettings(source, settingsDeadlineMs) {
  const { repository, withheld, via, rosterUnread } = source;
  const folder = via?.name ?? basename(repository);
  const { folder: host, pair } = sourceTarget(source);
  const roster = rosterUnread === undefined ? {} : { rosterProblem: rosterUnread };
  const unread = (/** @type {string} */ problem, /** @type {{ value?: unknown, problem?: string } | undefined} */ cap = undefined) => (
    { project: { repository, folder, problem, ...roster }, cap: cap ?? { problem } });
  if (withheld !== undefined) return unread(withheld);
  try {
    const run = await runSettings(host, ['state', ...pair], { timeout: settingsDeadlineMs, env: process.env });
    if (run.missing || run.status === 2) return unread(SETTINGS_OLDER_RELEASE);
    if (run.status !== 0) return unread(oneLine(run.stderr), printedCap(jsonObject(run.stdout)?.cap));
    const document = settingsDocument(run.stdout, via);
    if (document === undefined) return unread(SETTINGS_NO_DOCUMENT);
    const { cap, ...settings } = document;
    return { project: { repository, folder, clone: via === undefined ? null : repository, ...settings, ...roster }, cap };
  } catch (error) {
    return unread(oneLine(/** @type {Error} */ (error).message));
  }
}

/**
 * Prints, as JSON, the time it read, the machine's cap as the first registered repository's reader gives it, whether or not
 * that reader read its project, and each source a refresh selects with its settings or governing Home. The readers run
 * in parallel (an enrolled clone's through its Home with `--project` and `--clone`, as `readerSource` says). A source
 * whose reader is older, fails or prints a document of the wrong shape or whose parts disagree is its one problem line, the
 * others still drawn, and a registered Home whose roster cannot be read carries that cause as `rosterProblem`. It throws
 * where no repository is registered.
 */
async function settingsRead({ home, settingsDeadlineMs }) {
  const { repositories, problems } = readRecord(statePaths(home), home);
  if (repositories.length === 0) throw new Error(problems[0]);
  const sources = await selectSources(repositories, runRosterProcess);
  const read = await Promise.all(sources.map((source) => readSettings(source, settingsDeadlineMs)));
  const lead = read.find(({ project }) => project.repository === repositories[0]);
  const cap = lead?.cap ?? { problem: 'the first registered repository is not read as a project of its own' };
  return JSON.stringify({ readAt: new Date().toISOString(), cap, projects: read.map(({ project }) => project) });
}

// The `settings:` lines a settings run printed on stderr.
const settingsLines = ({ stderr }) => stderr.split('\n').filter((line) => line.startsWith('settings:'));

// Why a pull, undo, list or single pull request read of `run` failed: the older-release sentence where it has no reader or
// exited 2 (its usage), else its own `settings:` lines, else the no-document sentence, never what it printed.
function readerProblem(run) {
  if (run.missing || run.status === 2) return SETTINGS_OLDER_RELEASE;
  const lines = settingsLines(run);
  return lines.length === 0 ? SETTINGS_NO_DOCUMENT : oneLine(lines.join(' '));
}

// The line `stderr` and `stdout` of a failed settings run give: its `settings:` lines on stderr, else what it printed.
function settingsFailure({ missing, stdout, stderr }) {
  if (missing) return SETTINGS_OLDER_RELEASE;
  const lines = stderr.split('\n').filter((line) => line.startsWith('settings:'));
  return oneLine(lines.length === 0 ? stderr || stdout : lines.join(' '));
}

/**
 * Saves the machine's Herdr job cap through the `scripts/settings.mjs machine` of the folder that serves the first
 * registered repository, as `readerSource` resolves it for a write: the repository's own, or the registered Home's that
 * enrolls it, never a script in the enrolled clone. It prints that reader's line. It throws `readerSource`'s refusal,
 * that reader's reason where it fails, and its refusal where the folder has no settings reader.
 */
async function settingsCap({ home, value, settingsDeadlineMs }) {
  const [repository] = readRecord(statePaths(home), home).repositories;
  if (repository === undefined) throw new Error('the machine record lists no repository');
  const { folder } = await readerSource(home, 'settings-cap', repository, { write: true });
  const run = await runSettings(folder, ['machine', `cap=${value}`], { timeout: settingsDeadlineMs });
  if (run.status !== 0) throw new Error(run.stdout.trim() === '' ? settingsFailure(run) : oneLine(run.stdout));
  return run.stdout.trim();
}

// The main that `state` reads, by its commit, and the seats it holds, or undefined where they cannot be read.
async function mainSeats(folder, pair, settingsDeadlineMs) {
  try {
    const { stdout } = await runSettings(folder, ['state', ...pair], { timeout: settingsDeadlineMs, env: process.env });
    const seats = settingsDocument(stdout)?.seats;
    return seats && { oid: jsonObject(stdout)?.project.oid, seats };
  } catch {
    return undefined;
  }
}

// The value each seat change of `changes` replaced in the save `commit`, by its `seat.<runtime>.<seat>.<setting>`, as
// `{ replaced }`; nothing where `before` is not the main that commit was made on, as another save landed in between. Git
// runs as `githubOrigin` says.
function replacedValues(home, repository, commit, changes, before) {
  if (before === undefined) return {};
  let parent = '';
  try {
    parent = execFileSync('git', [`--git-dir=${join(repository, '.git')}`, 'rev-parse', `${commit}^`], { cwd: home, encoding: 'utf8', timeout: COLLECTOR_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'ignore'], env: childEnvironment(), windowsHide: true }).trim();
  } catch {
    // A commit whose parent cannot be read leaves what it replaced unknown.
  }
  if (parent !== before.oid) return {};
  return { replaced: Object.fromEntries(changes.filter((change) => CHANGE.test(change)).map((change) => {
    const [, runtime, name, setting] = /** @type {RegExpExecArray} */ (CHANGE.exec(change));
    const seat = before.seats.find((entry) => entry.runtime === runtime && entry.seat === name);
    return [`seat.${runtime}.${name}.${setting}`, { ...seat?.shipped, ...seat?.override }[setting]];
  })) };
}

/**
 * Saves the seat and project `changes` to main through the `scripts/settings.mjs main` that serves `repository` (a clone a
 * registered Home enrolls through that Home with `--project` and `--clone`, as `readerSource` says), and prints
 * `{"saved":"<commit>"}`, or `{"saved":null}` where nothing changed, with `"undo":true` only where the writer named the
 * undo of that same commit on stderr. A save with a seat change first reads main through the same script's `state`, and
 * adds `"replaced"` as `replacedValues` says; a read that fails stops no save. A writer that printed its save
 * receipt and then failed, as a cleanup after the push, landed the save, so it adds `"warning":"<first line of its stderr>"`.
 * It throws, running no settings reader but the registered Homes' roster reads, where the machine record does not list the
 * repository, as `readerSource` says, and throws the reader's `settings:` lines where it refuses or fails otherwise.
 */
async function settingsSave({ home, repository, changes, settingsDeadlineMs }) {
  const { folder, pair } = await readerSource(home, 'settings-save', repository, { write: true });
  const before = changes.some((change) => CHANGE.test(change)) ? await mainSeats(folder, pair, settingsDeadlineMs) : undefined;
  // No deadline: the writer confirms its push and cleans up after itself, so cutting it off could leave a landed save
  // unconfirmed and its worktree behind.
  const run = await runSettings(folder, ['main', ...changes, ...pair], { timeout: 0 });
  const line = run.stdout.trim();
  const commit = SAVED.exec(line)?.[1];
  if (commit === undefined) {
    if (run.status !== 0) throw new Error(settingsFailure(run));
    if (line !== 'Nothing to save') throw new Error(`its settings reader printed no save receipt: ${oneLine(line)}`);
    return JSON.stringify({ saved: null });
  }
  // The undo line of exactly this commit: it ends there or goes on after a space, as the pair does.
  const undoable = run.stderr.split('\n').some((hint) => hint === `${UNDO_HINT}${commit}` || hint.startsWith(`${UNDO_HINT}${commit} `));
  return JSON.stringify({ saved: commit, ...(undoable ? { undo: true } : {}), ...replacedValues(home, repository, commit, changes, before),
    ...(run.status === 0 ? {} : { warning: oneLine(run.stderr.trim().split('\n')[0]) }) });
}

// The outcome a `pull` or `undo` printed on one stdout line, or undefined where the line is none.
function pullOutcome(line) {
  const opened = /^Opened draft pull request #([1-9]\d*) at /.exec(line);
  if (opened !== null) return { pull: Number(opened[1]), opened: true };
  const unconfirmed = /^Opened #([1-9]\d*), but its head could not be confirmed: /.exec(line);
  if (unconfirmed !== null) return { pull: Number(unconfirmed[1]), unconfirmed: true };
  return /^Pushed \S+ to \S+, but no pull request was confirmed: /.test(line) ? { pull: null } : undefined;
}

/**
 * Opens a settings pull request through the `scripts/settings.mjs` command `args` of the reader that serves `repository`, as
 * `settingsSave` finds it, and prints its outcome, read from its last outcome line whatever the exit code: `{"pull":<n>}`,
 * `{"pull":<n>,"unconfirmed":true}` where the draft opened but its head was not confirmed, or `{"pull":null}` where the
 * branch was pushed and no pull request was seen, and `{"pull":null,"unsure":true}` where it printed no outcome and either its
 * push failed or it ended with no `settings:` line, as the push may have reached GitHub. An opened draft whose run then failed carries `warning`, the first
 * `settings:` line of its stderr, and one whose run printed the update-guide line `"branchWork":true`. It throws the
 * reader's `settings:` lines where it printed no outcome and refused, the older-release sentence where it has no reader or
 * exited 2, and `readerSource`'s refusal.
 */
async function settingsPull({ home, key, repository, args }) {
  const { folder, pair } = await readerSource(home, key, repository, { write: true });
  const run = await runSettings(folder, [...args, ...pair], { timeout: 0 });
  const lines = run.stdout.split('\n');
  const outcome = lines.map(pullOutcome).findLast((entry) => entry !== undefined);
  const [warning] = settingsLines(run);
  if (outcome === undefined) {
    if (run.missing || run.status === 2 || (warning !== undefined && !settingsLines(run).some((line) => NOT_PUSHED.test(line)))) throw new Error(readerProblem(run));
    return JSON.stringify({ pull: null, unsure: true });
  }
  const { opened, ...printed } = outcome;
  return JSON.stringify({
    ...printed,
    ...(opened && run.status !== 0 && warning !== undefined ? { warning: oneLine(warning) } : {}),
    ...(opened && lines.includes(STRUCTURAL_POINTER) ? { branchWork: true } : {}),
  });
}

// The checked pull request `number` that `run` printed, `undefined` for one with no settings change, or its problem. The run
// exits 1 for one with no settings change and 0 for any other. Its link must be `address`, the list's repository, and
// `/pull/<number>`; a pending one has a hold and any other none; one with no settings change names none, one merged but not
// read back may name none and any other names at least one; each change names a key once, and a panel key's values are ones
// it can have, a fallback's model being any name, since no list of models comes with this read.
function pullRead(number, run, address) {
  const document = jsonObject(run.stdout);
  const { url, state, hold, changes } = document ?? {};
  const unchanged = state === 'no-settings-change';
  if (run.status !== (unchanged ? 1 : 0)) return { number, problem: readerProblem(run) };
  const change = (entry) => isObject(entry) && isSettingName(entry.key) && Object.hasOwn(entry, 'from') && Object.hasOwn(entry, 'to')
    && (!PANEL_KEYS.includes(entry.key) || (PANEL_VALUE[entry.key](entry.from) && PANEL_VALUE[entry.key](entry.to)));
  if (document === undefined || document.number !== number || url !== `${address}/pull/${number}` || !(unchanged || PULL_STATES.includes(state))
    || (state === 'pending' ? !PENDING_HOLDS.includes(hold) : hold !== null)
    || !listOf(changes, change) || new Set(changes.map(({ key }) => key)).size !== changes.length
    || (state !== 'merged-not-read-back' && (changes.length === 0) !== unchanged)) {
    return { number, problem: unchanged ? readerProblem(run) : SETTINGS_NO_DOCUMENT };
  }
  if (unchanged) return undefined;
  const panel = changes.filter(({ key }) => PANEL_KEYS.includes(key)).map(({ key, from, to }) => ({ key, from, to }));
  return { number, url, state, hold, changes: panel, ...(panel.length === changes.length ? {} : { other: true }) };
}

/**
 * Prints `{"pulls":[...]}`, the settings pull requests of `repository` as `scripts/settings.mjs status --json --pull` reads
 * them, those `named` first and the newest of the open ones its `status --json` lists after them, each once, at most 12, in
 * batches of four read together, and `"more":<count>` where others were not read. A read that fails or prints a document the
 * checks refuse is `{number, problem}` alone; one with no settings change is left out. It throws where the open list cannot
 * be read or names no valid repository address, with the reader's `settings:` lines or the no-document sentence.
 */
async function settingsPulls({ home, repository, named }) {
  const { folder, pair } = await readerSource(home, 'settings-pulls', repository, { write: true });
  const run = await runSettings(folder, ['status', '--json', ...pair], { timeout: 0, env: process.env });
  if (run.status !== 0) throw new Error(readerProblem(run));
  const { repository: address, pulls } = jsonObject(run.stdout) ?? {};
  if (!isString(address) || !REPOSITORY_ADDRESS.test(address) || !listOf(pulls, isCount)) throw new Error(SETTINGS_NO_DOCUMENT);
  const wanted = [...new Set([...named, ...pulls])];
  const asked = wanted.slice(0, PULLS_MOST);
  const reads = [];
  for (let at = 0; at < asked.length; at += PULLS_BATCH) {
    reads.push(...await Promise.all(asked.slice(at, at + PULLS_BATCH).map(async (number) => pullRead(number,
      await runSettings(folder, ['status', '--json', `--pull=${number}`, ...pair], { timeout: 0, env: process.env }), address))));
  }
  const more = wanted.length - asked.length;
  return JSON.stringify({ pulls: reads.filter((read) => read !== undefined), ...(more > 0 ? { more } : {}) });
}

// How each project key's typed value is sent to the settings command, or undefined where the key takes no such value.
const oneOf = (...values) => (value) => (values.includes(value) ? value : undefined);
const mapped = (table) => (value) => (Object.hasOwn(table, value) ? table[value] : undefined);
const PROJECT_VALUES = {
  waitForOwner: oneOf(...OWNER_WAIT_LEVELS),
  planApproval: oneOf('true', 'false'),
  // The model's name is judged by the settings command; here it is only a plain name, built into JSON, never into an option.
  claudeReviewFallback: (value) => (value === 'off' ? 'default'
    : MODEL_OPERAND.test(value) ? JSON.stringify({ runtime: 'antigravity', model: value }) : undefined),
  supplementalReviewer: mapped({ default: 'default', antigravity: '{"runtime":"antigravity"}' }),
  defaultJobRuntime: oneOf('claude', 'codex', 'default'),
  runtimes: mapped({ claude: '["claude"]', codex: '["codex"]', 'claude,codex': '["claude","codex"]' }),
  herdr: oneOf('true', 'false'),
  greptile: oneOf('true', 'false'),
  docsSite: oneOf(...DOCS_LEVELS),
  crossFamilyReview: mapped({ true: 'true', false: 'default' }),
};

// One project operand `key=value` for the settings command, or undefined where `keys` does not name its key or its value is
// not one the key takes: the operand table of the contract, which this file alone writes.
function projectOperand(operand, keys) {
  const at = operand.indexOf('=');
  const key = operand.slice(0, at);
  const value = operand.slice(at + 1);
  const sent = at === -1 || !keys.includes(key) ? undefined : PROJECT_VALUES[key](value);
  return sent === undefined ? undefined : `${key}=${sent}`;
}

// Throws, running nothing, where the machine record does not list `repository`, the one `key` names.
function requireListed(home, key, repository) {
  if (!readRecord(statePaths(home), home).repositories.includes(repository)) {
    throw new Error(`${key}: the machine record does not list ${repository}`);
  }
}

// Check the registered root, that no Home runs the project now, and both parts of the opener path before running code from
// the project. With no runtime, the opener starts the default it reads itself.
async function openCoordinator({ home, repository, runtime }) {
  requireListed(home, 'open coordinator', repository);
  if (realFolder(repository) !== repository) throw new Error("Register the project's real root to open its Coordinator.");
  const { folder } = await readerSource(home, 'open coordinator', repository, { write: true });
  if (pathIdentity(folder) !== pathIdentity(repository)) {
    throw new Error("This project is now run from its Home. Refresh the queue, then open the Home's Coordinator.");
  }
  const scripts = realFolder(join(repository, 'scripts'));
  const opener = realFolder(join(repository, 'scripts', 'coordinator.mjs'));
  const inside = (path) => path?.startsWith(repository.endsWith(sep) ? repository : `${repository}${sep}`);
  if (!inside(scripts) || !inside(opener) || !statSync(/** @type {string} */ (opener), { throwIfNoEntry: false })?.isFile()) {
    throw new Error('scripts/coordinator.mjs must be a regular file inside the registered project.');
  }
  try {
    execFileSync(process.execPath, [opener, 'open', ...(runtime === undefined ? [] : ['--runtime', runtime])], {
      cwd: repository, encoding: 'utf8', timeout: COLLECTOR_TIMEOUT_MS, maxBuffer: COLLECTOR_MAX_BUFFER,
      stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    return 0;
  } catch (error) {
    const { status, stderr, stdout, code, message } = /** @type {{ status?: number, stderr?: string, stdout?: string, code?: string, message: string }} */ (error);
    const cause = firstLine(stderr || stdout || (code ? message : '')).slice(0, 500);
    if (status === 5) {
      console.log(cause || 'Coordinator is already open.');
      return 5;
    }
    throw new Error(cause || `the Coordinator opener exited with status ${status}`);
  }
}

// The `<repository>#<card>` key's card and the reader source of its repository, checked against the machine record.
async function listedCard(home, key) {
  const [, repository, card] = /** @type {RegExpExecArray} */ (CARD_KEY.exec(key));
  return { card, ...await readerSource(home, key, repository, { write: true }) };
}

/**
 * Hands the reader's undo `record` for `action` on the card in `key`, `<repository>#<card>`, to the repository's
 * `scripts/owner-queue.mjs undo`, run in the Home with `--project` and `--clone` for a clone a registered Home enrolls. It
 * throws, running no reader but the registered Homes' roster reads, as `readerSource` says, where the machine record does not list the repository, the source is withheld, the repository lies in the `projects/` folder of a Home whose roster could not be read (with that Home's cause) or it has no queue reader, and throws the reader's reason where it refuses or fails.
 */
async function undo({ home, key, action, record }) {
  const { folder, card, pair } = await listedCard(home, key);
  await runReader(key, folder, [...['undo', `--card=${card}`, `--action=${action}`, `--record=${record}`], ...pair]);
}

/**
 * Hands the Board `move` with `version` on the card in `key`, `<repository>#<card>`, to the repository's
 * `scripts/owner-queue.mjs move`, run in the Home with `--project` and `--clone` for a clone a registered Home enrolls. It
 * throws, running no reader but the registered Homes' roster reads, as `readerSource` says, where the machine record does not list the repository, the source is withheld, the repository lies in the `projects/` folder of a Home whose roster could not be read (with that Home's cause) or it has no queue reader, and throws the reader's reason where it refuses or fails.
 */
async function moveCard({ home, key, move, version, place }) {
  const { folder, card, pair } = await listedCard(home, key);
  await runReader(key, folder, [...['move', `--card=${card}`, `--move=${move}`, `--version=${version}`, ...(place === undefined ? [] : [`--to=${place}`])], ...pair]);
}

/** @typedef {{ version: { head: string, identity: string }, question?: { terminal: string, askId: string } }} Release the version the panel drew and the question it drew beside it */

/**
 * Hands the Show me first `state` of the card in `key`, `<repository>#<card>`, to the repository's
 * `scripts/owner-queue.mjs show-first`, run in the Home with `--project` and `--clone` for a clone a registered Home
 * enrolls. It throws, running no reader but the registered Homes' roster reads, as `readerSource` says, where the machine record does not list the repository, the source is withheld, the repository lies in the `projects/` folder of a Home whose roster could not be read (with that Home's cause) or it has no queue reader, and throws the reader's reason where it refuses or fails.
 * Only after an `off` is written, it returns the `wake:` line `wakeJob` gives for the waiting menus read against `terminals`.
 *
 * With `release`, the version `off` releases and any question the panel drew, it also throws, running no reader, where
 * `markerQuestion` gives a cause. The reader then runs with no deadline, and a marker it could not put back, a release it did
 * not confirm and a job that could not be told each print their line and return their own exit code, 7, 8 and 6.
 * @param {{ home: string, key: string, state: string, terminals: string, release?: Release }} request
 */
async function markCard({ home, key, state, terminals, release }) {
  const { folder, card, pair } = await listedCard(home, key);
  const args = ['show-first', `--card=${card}`, `--state=${state}`];
  if (release === undefined) {
    await runReader(key, folder, [...args, ...pair]);
    return state === 'off' ? `wake: ${await wakeJob(home, key, terminals)}` : undefined;
  }
  const { cause } = markerQuestion(home, key, terminals, release);
  if (cause !== undefined) throw new Error(cause);
  try {
    await runReader(key, folder, [...args, `--head=${release.version.head}`, `--identity=${release.version.identity}`, ...pair], { timeout: 0 });
  } catch (error) {
    const { status } = /** @type {{ status?: number | null }} */ (error);
    // Undefined where no reader ran. Neither that nor the reader's exit 1 leaves the marker off.
    if (status === undefined || status === 1) throw error;
    console.error(`queue: card ${card}: show-me-first ${status === 7 ? 'left off' : 'not confirmed'}`);
    return status === 7 ? 7 : 8;
  }
  const wake = await wakeJob(home, key, terminals, release);
  if (!wake.startsWith(NOT_ANSWERED)) return `wake: ${wake}`;
  console.log(`wake: ${wake}`);
  return 6;
}

// What turning Show me first off did to the job of the card in `key`: `answered <terminal>/<askId>` where it answered, by
// panel, the question `markerQuestion` found; `none waiting` where it found none; `not answered: <cause>` where it gave a
// cause or `answerMenu` refuses. It never throws.
/** @param {string} home @param {string} key @param {string} terminals @param {Release} [release] */
async function wakeJob(home, key, terminals, release) {
  const { item, cause } = markerQuestion(home, key, terminals, release);
  if (cause !== undefined) return `${NOT_ANSWERED}${cause}`;
  if (item === undefined) return 'none waiting';
  const { terminal, askId, questions: [question] } = item;
  try {
    const answers = { [menuQuestionKey(item, question)]: { choices: [MARKER_REMOVED] } };
    await answerMenu({ home, terminal, askId, payload: JSON.stringify({ format: 1, askId, by: 'panel', answers }), covers: undefined, shown: undefined });
    return `answered ${terminal}/${askId}`;
  } catch (error) {
    return `${NOT_ANSWERED}${oneLine(/** @type {NodeJS.ErrnoException} */ (error).message)}`;
  }
}

// The one answerable job question, held or not, of the repository and card in `key` offering MARKER_REMOVED alone, as
// `{ item }`; `{}` where none waits and every menu was read, no ask store included; `{ cause }` where more than one waits,
// the one that waits is asked with other choices or as a multi-select, the only one was set aside undelivered, or the menus
// or terminal list cannot be read. With `release`, also `{ cause }` where the question it names is not the one that waits,
// or the one that waits holds `versionUnread` or records another version, or, with none named, records none. It never throws.
/** @param {string} home @param {string} key @param {string} terminals @param {Release} [release] */
function markerQuestion(home, key, terminals, release) {
  const [, repository, card] = /** @type {RegExpExecArray} */ (CARD_KEY.exec(key));
  try {
    const { items, problems } = readMenus(home, terminals);
    if (problems.includes(MENUS_TERMINALS_UNREAD)) return { cause: TERMINALS_UNREAD };
    const offers = (question) => question.options.some((option) => option.label === MARKER_REMOVED);
    const markers = items.filter((item) => item.answerable === true && item.kind === 'question' && item.role !== 'coordinator'
      && item.card === card && isString(item.repository) && pathIdentity(item.repository) === pathIdentity(repository)
      && item.questions.some(offers));
    const waiting = markers.filter((item) => item.delivery === undefined);
    if (waiting.length > 1) return { cause: `${waiting.length} questions of ${key} offer ${MARKER_REMOVED}; answer in the job's tab` };
    if (waiting.length === 0) {
      if (markers.length > 0) return { cause: `the marker question of ${key} was set aside undelivered; answer in the job's tab` };
      if (problems.length > 0) return { cause: `the waiting menus were not all read: ${problems[0]}` };
      return release?.question === undefined ? {} : { cause: `the marker question of ${key} the panel drew no longer waits: refresh the queue` };
    }
    const [item] = waiting;
    const { questions: [question, ...others] } = item;
    if (others.length > 0 || question.multiSelect === true) return { cause: `the marker question of ${key} is asked with other choices; answer in the job's tab` };
    if (release !== undefined) {
      const { version, question: drawn } = release;
      if (drawn !== undefined && (item.terminal !== drawn.terminal || item.askId !== drawn.askId)) {
        return { cause: `the marker question of ${key} is not the one the panel drew: refresh the queue` };
      }
      if (item.versionUnread !== undefined) return { cause: `the version the marker question of ${key} asks about could not be read; answer in the job's tab` };
      // A drawn question that records no version passes: the panel drew it beside this one.
      if (item.version === undefined ? drawn === undefined : !isDeepStrictEqual(item.version, version)) {
        return { cause: `the marker question of ${key} does not ask about the version the panel drew: refresh the queue` };
      }
    }
    return { item };
  } catch (error) {
    return { cause: oneLine(/** @type {NodeJS.ErrnoException} */ (error).message) };
  }
}

const SHOT_TYPES = ['png', 'jpeg', 'gif', 'webp'];
const WAIT_LEVELS = ['when-needed', 'on-screen'];
const isUnread = (value) => isObject(value) && Object.keys(value).join() === 'unread' && isString(value.unread);
const readOrUnread = (valid) => (value) => valid(value) || isUnread(value);
const isPlain = (value) => isObject(value) && Object.keys(value).join() === 'plain' && isString(value.plain);
// The fields the report of a pull request's merge always carries, with their checks.
const REPORT_FIELDS = {
  pull: (value) => isObject(value) && Number.isInteger(value.number) && isString(value.title) && isString(value.url),
  card: readOrUnread((value) => isObject(value) && Number.isInteger(value.number) && isString(value.title)),
  changed: readOrUnread((value) => isString(value) || isPlain(value)),
  checks: readOrUnread((value) => listOf(value, isString)),
  noScreen: (value) => typeof value === 'boolean',
  outcome: (value) => Object.hasOwn(OUTCOME_FIELDS, value),
  screenshots: Array.isArray,
};
// The fields only an outcome carries, with their checks: each of `level`, `waiting`, `holds`, `cause` and `lasting`
// appears on the outcomes listed here and on no other. `lasting` is `true` where no later read changes an unread cause.
const OUTCOME_FIELDS = {
  nothing: { level: (value) => WAIT_LEVELS.includes(value) },
  waited: { waiting: isString },
  disagrees: { level: (value) => [...WAIT_LEVELS, 'always'].includes(value), holds: (value) => listOf(value, isString) },
  unread: { cause: isString, lasting: (value) => value === undefined || value === true },
};

// Whether `shot` is `{ alt, unread }` or `{ alt, type, data }` with data in base64 of at most 8 MiB once decoded.
function validShot(shot) {
  if (!isObject(shot) || !isString(shot.alt)) return false;
  if (Object.hasOwn(shot, 'unread')) return isString(shot.unread) && Object.keys(shot).length === 2;
  return Object.keys(shot).length === 3 && SHOT_TYPES.includes(shot.type) && isString(shot.data)
    && Buffer.byteLength(shot.data, 'base64') <= SHOT_MAX_BYTES;
}

// The name of the first part of the reader's `document` that breaks the report format for merge `sha`, or undefined
// where it keeps it.
function reportFault(document, sha) {
  if (!isObject(document)) return 'document';
  if (document.format !== 1) return 'format';
  if (document.sha !== sha) return 'sha';
  if (Object.hasOwn(document, 'direct')) return document.direct === true && Object.keys(document).length === 3 ? undefined : 'direct';
  const field = Object.keys(REPORT_FIELDS).find((name) => !REPORT_FIELDS[name](document[name]));
  if (field !== undefined) return field;
  const carried = OUTCOME_FIELDS[document.outcome];
  const extra = ['level', 'waiting', 'holds', 'cause', 'lasting']
    .find((name) => (carried[name] === undefined ? Object.hasOwn(document, name) : !carried[name](document[name])));
  if (extra !== undefined) return extra;
  const shot = document.screenshots.findIndex((entry) => !validShot(entry));
  return shot === -1 ? undefined : `screenshot ${shot + 1}`;
}

// A kept report's file name: the merge sha and the 32-bit FNV-1a hash of the repository in eight hex characters, so the
// name stays short whatever the repository's path. main.js computes the same name.
function keptReportName(repository, sha) {
  let hash = 0x811c9dc5;
  for (let at = 0; at < repository.length; at += 1) hash = Math.imul(hash ^ repository.charCodeAt(at), 0x01000193);
  return `${sha}-${(hash >>> 0).toString(16).padStart(8, '0')}.json`;
}

/**
 * Prints the report of the merge in `key`, `<repository>@<sha>`, from the repository's `scripts/owner-queue.mjs report`,
 * as JSON with each screenshot's bytes stored in `shots/` under the write lock and replaced by its `path`, and keeps a
 * report with no part that may read differently later in `reports/`. A clone a registered Home enrolls is read through
 * that Home's reader with `--project` and `--clone`, as a refresh reads it. It throws, running no reader but the
 * registered Homes' roster reads and storing nothing, where the repository is none of the sources a refresh reads or one it withholds, throws
 * the reader's reason where it refuses or fails, and throws naming the part where its document breaks the report format,
 * before it stores anything.
 */
async function report({ home, key }) {
  const [, repository, sha] = /** @type {RegExpExecArray} */ (REPORT_KEY.exec(key));
  const { folder, pair } = await readerSource(home, key, repository, { write: false });
  let document;
  try {
    document = JSON.parse(await runReader(key, folder, ['report', `--sha=${sha}`, ...pair], { maxBuffer: REPORT_MAX_BUFFER, env: process.env }));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  const fault = reportFault(document, sha);
  if (fault !== undefined) throw new Error(`${key}: the reader's report has a malformed ${fault}`);
  const stores = document.screenshots?.some((shot) => Object.hasOwn(shot, 'data'));
  const keeps = document.direct === true
    || ((document.outcome !== 'unread' || document.lasting === true) && !document.screenshots.some((shot) => Object.hasOwn(shot, 'unread')));
  if (!stores && !keeps) return JSON.stringify(document);
  const paths = statePaths(home);
  return JSON.stringify(withWriteLock(paths.lock, () => {
    requireRealFolder(paths.shots);
    requireRealFolder(paths.reports);
    let shown = document;
    if (stores) {
      mkdirSync(paths.shots, { recursive: true });
      shown = {
        ...document,
        screenshots: document.screenshots.map((shot) => (Object.hasOwn(shot, 'data')
          ? { alt: shot.alt, path: storeShot(paths.shots, Buffer.from(shot.data, 'base64'), `.${shot.type}`) }
          : shot)),
      };
    }
    if (keeps) {
      mkdirSync(paths.reports, { recursive: true });
      writeJson(join(paths.reports, keptReportName(repository, sha)), { format: 1, key, report: shown });
    }
    return shown;
  }));
}

const isProofPart = (value) => (isUnread(value) ? value.unread !== ''
  : notificationKeys(value, ['text', 'lines', 'shown']) && isString(value.text)
    && [value.lines, value.shown].every(Number.isSafeInteger) && value.shown >= 0 && value.shown <= value.lines);

// The name of the first part of the reader's `document` that breaks the proof format, or undefined where it keeps it.
function proofFault(document) {
  if (!notificationKeys(document, ['format', 'receipts', 'diff'])) return 'document';
  if (document.format !== 1) return 'format';
  return ['receipts', 'diff'].find((part) => !isProofPart(document[part]));
}

/**
 * Prints the test receipts and diff of the card in `key`, `<repository>#<card>`, at the version `head` and `identity`
 * name, from the repository's `scripts/owner-queue.mjs proof`, as JSON, storing nothing. A clone a registered Home
 * enrolls is read through that Home's reader with `--project` and `--clone`. It throws, running no reader but the
 * registered Homes' roster reads, where the repository is none of the sources a refresh reads or one it withholds,
 * throws the reader's reason where it refuses or fails, and throws naming the part where its document breaks the proof
 * format.
 */
async function proof({ home, key, head, identity }) {
  const [, repository, card] = /** @type {RegExpExecArray} */ (CARD_KEY.exec(key));
  const { folder, pair } = await readerSource(home, key, repository, { write: false });
  const document = jsonObject(await runReader(key, folder, ['proof', `--card=${card}`, `--head=${head}`, `--identity=${identity}`, ...pair]));
  const fault = proofFault(document);
  if (fault !== undefined) throw new Error(`${key}: the reader's proof has a malformed ${fault}`);
  return JSON.stringify(document);
}

// --- Waiting menus ---------------------------------------------------------------------------------------------------
//
// A coordinated job or Coordinator records its ask under `<home>/data/fabraik-asks/<terminal>/<askId>/` as
// `scripts/lib/owner-menu.mjs` writes it. A refresh keeps waiting and in-flight asks, failed answers with their cause
// and words, and only today's successful answers, without their words if superseded. Only successful answers carry
// `handledAt`, when `end.json` was written, in epoch milliseconds. Claude menus wait while blocked. Hook-held Codex and Antigravity questions wait
// while the verified generation reports working in their own app and their hook and deadline are active, with native IDs
// for each question. Coordinator questions have no card. Claude delivery questions and Claude or Codex job marker
// questions attach a decision version. A Claude handoff uses the hook's delivery receipt. A held question distinguishes
// the answer file from the hook's successful output write, `sent-to-<app>` in `end.json`.
// A corrupt, oversized or mismatched record gives a problem line without answer controls.
// `answer-menu` writes the one `answer.json` of the named ask by create-if-absent. Nothing here sends input to a terminal.
// `waiting-menu`'s refusal ends with a clause saying the relay allows typing into the job exactly where the terminal's ask
// store holds only readable asks and none is in flight.
//
// The limits, labels and answer checks below, the refusal of an allow on a call not shown whole included, repeat
// `scripts/lib/owner-menu.mjs` (its NOT_WHOLE among them) and `scripts/lib/owner-queue.mjs` (its REPLY_MAX, CREDENTIALS and
// `redact`), because this file runs outside any repository with Node built-ins only;
// `scripts/lib/herdr-queue-menus.test.mjs` pins the answer checks to the hook's.

const MENU_ASK_MAX = 1024 * 1024;
const MENU_ANSWER_MAX = 64 * 1024;
const MENU_TERMINAL_TIMEOUT_MS = 5_000;
const MENU_REPLY_MAX = 500;
// How long after a take with no proof Claude Code applied it the answer still counts as in flight: the owner decided such a take
// counts as applied 10 seconds after it was made.
const MENU_APPLIED_MS = 10_000;
const MENU_TYPING_CLAUSE = '; the relay allows typing into the job';
const MENU_CREDENTIAL = 'it looks like it holds a credential';
const MENU_NOT_WHOLE = 'the panel did not show this call whole, so it cannot allow it';
const MENU_TERMINAL = /^[A-Za-z0-9_-]+$/;
const MENU_ASK_ID = /^[0-9a-f]{32}$/;
const HELD_MENU_NEWER = 'a newer ask replaced the question';
const MENUS_TERMINALS_UNREAD = `Waiting menus: ${TERMINALS_UNREAD}, so pending questions cannot be answered`;
// The marker question's releasing choice, which Show me first off answers; OWNER_ONLY_LABELS mirrors owner-menu.mjs's list
// word for word, so it keeps its own copy.
const MARKER_REMOVED = 'I removed the marker';
// How `wakeJob` opens its line where a job that may wait was not told.
const NOT_ANSWERED = 'not answered: ';
const HELD_MENU_TIE = 'another ask has the same timestamp as the question; answer in the original tab';
const MENU_LABELS = { permission: ['Allow once', 'Deny'], plan: ['Approve plan', 'Keep planning'] };
// The URL pattern starts at the scheme's last letter, which matches the same addresses in linear time.
const CREDENTIALS = [
  [/\bgh[pousr]_[A-Za-z0-9]+/g, '[redacted]'],
  [/\bgithub_pat_\w+/g, '[redacted]'],
  [/\bsk-ant-[\w-]+/g, '[redacted]'],
  [/\b(bearer\s+)\S+/gi, '$1[redacted]'],
  [/([a-z][0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1[redacted]@'],
  [/(token|secret|password|key)=[^\s&]+/gi, '$1=[redacted]'],
];
const redact = (text) => CREDENTIALS.reduce((redacted, [pattern, replacement]) => redacted.replace(pattern, replacement), text);

const menuFolder = (home, ...names) => join(home, 'data', 'fabraik-asks', ...names);

// Read a regular file within `max` bytes. Only Claude's newest-ask scan supplies stats that follow links.
function readMenuFile(path, max, stats = lstatSync(path)) {
  if (!stats.isFile()) throw new Error(`${basename(path)} is not a regular file`);
  if (stats.size > max) throw new Error(`${basename(path)} is over ${max} bytes`);
  return readFileSync(path, 'utf8');
}

function singleLinkMenuStats(path, stats = lstatSync(path)) {
  if (stats.nlink !== 1) throw new Error(`${basename(path)} has another link`);
  return stats;
}

// Mirrors `wellFormed` in owner-menu.mjs: AskUserQuestion's list of distinct questions with labelled options.
const menuQuestions = (questions) => Array.isArray(questions) && questions.length > 0 && questions.every((q) => isObject(q)
  && isString(q.question) && isString(q.header) && typeof q.multiSelect === 'boolean' && Array.isArray(q.options) && q.options.length > 0
  && q.options.every((option) => isObject(option) && isString(option.label)))
  && new Set(questions.map((q) => q.question)).size === questions.length;

const isNonBlankString = (value) => isString(value) && value.trim() !== '';
const isMenuGeneration = (value) => Number.isSafeInteger(value) && value > 0;
// The hook-held native questions by tool, each with the Herdr app its terminal must report while it waits.
const HELD_QUESTIONS = { request_user_input: 'codex', ask_question: 'antigravity' };
const isHeldMenu = (ask) => typeof ask.toolName === 'string' && Object.hasOwn(HELD_QUESTIONS, ask.toolName);
const heldApp = (ask) => HELD_QUESTIONS[ask.toolName];
const heldName = (ask) => heldApp(ask)[0].toUpperCase() + heldApp(ask).slice(1);
const menuQuestionKey = (ask, question) => isHeldMenu(ask) ? question.id : question.question;
const menuSubject = (ask) => (ask.role === 'coordinator' ? { role: ask.role, repository: ask.repository }
  : { card: ask.card, ...(isHeldMenu(ask) && { role: ask.role }) });
const isCanonicalMenuPath = (path) => isString(path) && isAbsolute(path) && normalize(path) === path;

function checkHeldMenuFolder(folder) {
  const terminal = dirname(folder);
  const store = dirname(terminal);
  if (![folder, terminal, store, dirname(store)].every((path) => lstatSync(path).isDirectory())) {
    throw new Error('the held ask store contains a link or a non-directory entry');
  }
}

// The installed queue mirrors the owner-menu hook's question-only held envelopes because it runs outside the checkout: a Codex
// question from a job or Coordinator, or an Antigravity question from a Coordinator.
function checkHeldMenuAsk(ask) {
  const roles = ask.toolName === 'ask_question' ? ['coordinator'] : ['job', 'coordinator'];
  if (ask.kind !== 'question' || !isHeldMenu(ask) || !roles.includes(ask.role)) {
    throw new Error('the held ask must be a native Codex question from a job or Coordinator, or an Antigravity question from a Coordinator');
  }
  const name = heldName(ask);
  const codex = heldApp(ask) === 'codex';
  const job = ask.role === 'job';
  if ((job && (!isString(ask.card) || !/^[1-9]\d*$/.test(ask.card))) || !isCanonicalMenuPath(ask.repository)
      || !isCanonicalMenuPath(ask.worktree) || (!job && ask.worktree !== ask.repository)) {
    throw new Error(`the ${name} ask holds no verified checkout or job card`);
  }
  if (!isMenuGeneration(ask.terminalPid) || !isMenuGeneration(ask.terminalCreatedMs)
      || !isMenuGeneration(ask.deadline)) {
    throw new Error(`the ${name} ask holds no valid terminal generation or deadline`);
  }
  // Codex asks 1 to 3 single-select questions; Antigravity asks one or more of two or more options each, bounded by the file cap.
  const { questions } = ask;
  if (!Array.isArray(questions) || questions.length < 1 || (codex && questions.length > 3) || !questions.every((q) => isObject(q)
      && isNonBlankString(q.id) && isNonBlankString(q.question) && isNonBlankString(q.header)
      && (codex ? q.multiSelect === false : typeof q.multiSelect === 'boolean') && Array.isArray(q.options)
      && q.options.length > (codex ? 0 : 1)
      && q.options.every((option) => isObject(option) && isNonBlankString(option.label)
        && (option.description === undefined || isString(option.description)))
      && new Set(q.options.map((option) => option.label)).size === q.options.length)
      || new Set(questions.map((q) => q.id)).size !== questions.length) {
    throw new Error(`the ${name} ask holds no well formed native questions with distinct IDs and choices`);
  }
  for (const q of questions) {
    menuOnlyKeys(q, ['id', 'question', 'header', 'multiSelect', 'options'], `a ${name} question`);
    for (const option of q.options) menuOnlyKeys(option, ['label', 'description'], `a ${name} option`);
  }
  const fields = questions.flatMap((q) => [q.id, q.question, q.header, ...q.options.flatMap((option) => [option.label, option.description ?? ''])]);
  if (fields.some((value) => redact(value) !== value)) throw new Error(MENU_CREDENTIAL);
  const marker = job && questions.some((q) => q.options.some((option) => option.label === MARKER_REMOVED));
  menuOnlyKeys(ask, ['format', 'id', 'terminal', 'pid', 'worktree', 'kind', 'toolName', 'questions', 'repository', 'askedAt',
    'role', 'terminalPid', 'terminalCreatedMs', 'deadline', ...(job ? ['card', 'productRepository'] : []),
    ...(marker ? ['version', 'versionUnread'] : [])], `the ${name} ask`);
  if (ask.productRepository !== undefined) {
    const project = isCanonicalMenuPath(ask.productRepository) && basename(ask.productRepository);
    if (!project || ask.productRepository !== join(ask.repository, 'projects', project)
        || ask.worktree !== join(ask.repository, 'worktrees', project, `job-${ask.card}`)) {
      throw new Error('the Codex product repository does not match the Home and job worktree');
    }
  }
}

// The ask record in `folder`, which must be ask `id` of `terminal`, or throws why it is not one. `digests`, a map by ask id,
// takes the SHA-256 of the very text parsed.
function readMenuAsk(terminal, id, folder, digests = /** @type {Map<string, string> | undefined} */ (undefined)) {
  const file = join(folder, 'ask.json');
  const stats = lstatSync(file);
  const text = readMenuFile(file, MENU_ASK_MAX, stats);
  digests?.set(id, sha256(text));
  const ask = JSON.parse(text);
  if (!isObject(ask) || ask.format !== 1) throw new Error('ask.json is not a format 1 record');
  if (ask.id !== id) throw new Error('ask.json names another ask than its folder');
  if (ask.terminal !== terminal) throw new Error('ask.json names another terminal than its folder');
  if (!Number.isFinite(ask.askedAt) || !Number.isSafeInteger(ask.pid) || ask.pid <= 0) throw new Error('ask.json holds no time or hook process');
  if (isHeldMenu(ask) || ask.role === 'job' || ask.deadline !== undefined) {
    checkHeldMenuFolder(folder);
    singleLinkMenuStats(file, stats);
    checkHeldMenuAsk(ask);
    return ask;
  }
  if (ask.role === 'coordinator') {
    // A Coordinator question carries no card or permission scope the panel could act on.
    menuOnlyKeys(ask, ['format', 'id', 'terminal', 'pid', 'worktree', 'kind', 'toolName', 'questions', 'repository', 'askedAt',
      'role', 'terminalPid', 'terminalCreatedMs'], 'the Coordinator ask');
    if (ask.kind !== 'question' || ask.toolName !== 'AskUserQuestion') throw new Error('the Coordinator ask must be an AskUserQuestion');
    if (!isCanonicalMenuPath(ask.repository) || ask.worktree !== ask.repository) {
      throw new Error('the Coordinator ask must name its canonical checkout');
    }
    if (!isMenuGeneration(ask.terminalPid) || !isMenuGeneration(ask.terminalCreatedMs)) {
      throw new Error('the Coordinator ask holds no terminal generation');
    }
  } else if (!isString(ask.card) || !/^[1-9]\d*$/.test(ask.card)) {
    throw new Error('ask.json holds no card written as a positive whole number');
  }
  if (!['question', 'permission', 'plan'].includes(ask.kind)) throw new Error('ask.json is of no kind this panel answers');
  if (ask.kind === 'question' && !menuQuestions(ask.questions)) throw new Error('ask.json holds no well formed questions');
  if (ask.kind === 'plan' && !isString(ask.plan)) throw new Error('ask.json holds no plan');
  if (ask.kind === 'permission' && !(isNonBlankString(ask.toolName) && isNonBlankString(ask.input))) {
    throw new Error('ask.json holds no tool or input');
  }
  if (ask.repositoryUnread !== undefined && !isString(ask.repositoryUnread)) throw new Error('ask.json records why its repository was not read as no text');
  if (!isString(ask.repository) && !isString(ask.repositoryUnread)) throw new Error('ask.json records neither its repository nor why it was not read');
  return ask;
}

// Match each hook's candidate read, including records whose contents the menus cannot display.
function menuAskedAt(id, folder, held = false) {
  try {
    const file = join(folder, 'ask.json');
    if (held) {
      if (!MENU_ASK_ID.test(id)) return undefined;
      checkHeldMenuFolder(folder);
    }
    const stats = held ? singleLinkMenuStats(file) : statSync(file);
    const ask = JSON.parse(readMenuFile(file, MENU_ASK_MAX, stats));
    return isObject(ask) && ask.format === 1 && ask.id === id && Number.isFinite(ask.askedAt) ? ask.askedAt : undefined;
  } catch {
    return undefined;
  }
}

function heldMenuReplacement(ask, hookTimes) {
  let tied = false;
  for (const [id, askedAt] of hookTimes) {
    if (id === ask.id || askedAt === undefined) continue;
    if (askedAt > ask.askedAt) return HELD_MENU_NEWER;
    if (askedAt === ask.askedAt) tied = true;
  }
  return tied ? HELD_MENU_TIE : undefined;
}

// What a valid ask `ask` shows of its content: its questions, plan or input, and for a permission whether it was shown whole.
function menuContent(ask) {
  const content = ask.kind === 'question' ? { questions: ask.questions } : ask.kind === 'plan' ? { plan: ask.plan } : { input: ask.input };
  return ask.kind === 'permission' ? { ...content, whole: ask.whole === true } : content;
}

// For a held question a dangling link is a record entry too, so it cannot reopen a closed ask.
const menuEntryExists = (path, held) => held ? lstatSync(path, { throwIfNoEntry: false }) !== undefined : existsSync(path);
const menuClosed = (folder, held) => ['answer', 'taken', 'end'].some((name) => menuEntryExists(join(folder, `${name}.json`), held));

// The owner's words as one line, refused as the queue panel refuses a reply (owner-menu.mjs `replyWords`).
function menuWords(text) {
  const words = isString(text) ? text.replace(/\s+/g, ' ').trim() : '';
  if (words === '' || [...words].length > MENU_REPLY_MAX) throw new Error(`an answer's text needs 1 to ${MENU_REPLY_MAX} characters`);
  if (redact(words) !== words) throw new Error(MENU_CREDENTIAL);
  return words;
}

function menuOnlyKeys(record, allowed, what) {
  const extra = Object.keys(record).filter((key) => !allowed.includes(key));
  if (extra.length > 0) throw new Error(`${what} holds keys it may not: ${extra.join(', ')}`);
}

// What question `q`'s answer entry says: its chosen labels in option order, then its text (owner-menu.mjs `joinedAnswer`).
function menuJoined(q, entry) {
  if (!isObject(entry)) throw new Error(`the answer to "${q.header}" is not a record`);
  menuOnlyKeys(entry, ['choices', 'text'], `the answer to "${q.header}"`);
  const labels = q.options.map((option) => option.label);
  const choices = entry.choices ?? [];
  if (!Array.isArray(choices) || ('choices' in entry && choices.length === 0)) throw new Error(`the choices for "${q.header}" are not a list of labels`);
  if (choices.some((choice) => !labels.includes(choice)) || new Set(choices).size !== choices.length) {
    throw new Error(`the choices for "${q.header}" are not distinct labels it offers`);
  }
  const text = 'text' in entry ? [menuWords(entry.text)] : [];
  if (choices.length + text.length === 0) throw new Error(`"${q.header}" has no choice and no text`);
  if (!q.multiSelect && choices.length + text.length !== 1) throw new Error(`"${q.header}" takes one choice or a text`);
  return [...labels.filter((label) => choices.includes(label)), ...text].join(', ');
}

// The words answer `record` gives ask `ask`, or throws why the hook would refuse it (owner-menu.mjs `decide`).
function menuAnswerWords(ask, record) {
  if (!isObject(record) || record.format !== 1) throw new Error('the answer is not a format 1 record');
  if (record.askId !== ask.id) throw new Error('the answer names another ask');
  if (!['panel', 'coordinator', 'chief'].includes(record.by)) throw new Error('the answer names no panel, coordinator or Chief');
  if (record.by === 'chief' && !(isString(record.window) && MENU_ASK_ID.test(record.window))) throw new Error("Chief's answer names no delegation window");
  if (ask.kind === 'question') {
    menuOnlyKeys(record, ['format', 'askId', 'by', 'answers', ...(record.by === 'chief' ? ['window', 'rationale'] : [])], 'the answer');
    if (!isObject(record.answers)) throw new Error('the answer holds no answers record');
    const keys = ask.questions.map((q) => menuQuestionKey(ask, q));
    menuOnlyKeys(record.answers, keys, 'the answers record');
    const missing = keys.filter((key) => !Object.hasOwn(record.answers, key));
    if (missing.length > 0) throw new Error(`the answers record misses ${missing.length} question(s)`);
    const values = ask.questions.map((q, index) => menuJoined(q, record.answers[keys[index]]));
    return values.length === 1 ? values[0] : ask.questions.map((q, index) => `${q.header}: ${values[index]}`).join('; ');
  }
  menuOnlyKeys(record, ['format', 'askId', 'by', 'choice', 'text'], 'the answer');
  if (('choice' in record) === ('text' in record)) throw new Error('the answer needs exactly one of a choice and a text');
  if ('text' in record) return menuWords(record.text);
  if (!MENU_LABELS[ask.kind].includes(record.choice)) throw new Error("the answer's choice is not one this menu offers");
  if (record.choice === 'Allow once' && ask.whole !== true) throw new Error(MENU_NOT_WHOLE);
  return record.choice;
}

// Whether process `pid` is running; a process that exists but is another account's still is.
function menuAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM';
  }
}

// The names of the folders in `path` (none where it is missing); a link or a file is not one.
function menuNames(path) {
  try {
    return readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return [];
    throw error;
  }
}

// The names of every entry in `path` as the hook lists the candidates for a newer ask (none where it is missing), directory links
// included.
function menuEntries(path) {
  try {
    return readdirSync(path);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return [];
    throw error;
  }
}

// Whether ask `id`'s `ask.json` exists and is no regular file (a link to a pipe included), which may leave the hook stuck reading it.
function menuStuck(id, folder) {
  try {
    return !statSync(join(folder, id, 'ask.json')).isFile();
  } catch {
    return false;
  }
}

// The panel's local terminal records by address, or undefined where the list cannot be read.
function menuTerminals(text) {
  try {
    const list = JSON.parse(text);
    if (listOf(list, isTerminal)) return new Map(list.filter((entry) => !entry.address.includes('/')).map((entry) => [entry.address, entry]));
  } catch {
    // Not JSON: told apart from a list only by not being one.
  }
  return undefined;
}

function heldGenerationProblem(ask, terminal) {
  if (terminal === undefined) return `the ${heldName(ask)} session is gone or could not be read`;
  const pid = ask.role === 'coordinator' ? terminal.foreground?.pid : terminal.pid;
  if (terminal.address !== ask.terminal || pid !== ask.terminalPid || terminal.created_ms !== ask.terminalCreatedMs
      || (terminal.state !== undefined && terminal.state !== 'live')) return `the live terminal generation no longer matches the ${heldName(ask)} question`;
  return undefined;
}

function heldWaitProblem(ask, report) {
  const name = heldName(ask);
  if (report?.state !== 'working' || report.app !== heldApp(ask)) return `the session no longer reports a working ${name} agent`;
  if (Date.now() >= ask.deadline) return `the ${name} question has expired`;
  if (!menuAlive(ask.pid)) return `the ${name} question hook has ended`;
  return undefined;
}

// The delivery a held question's hook records once it has written its output: `sent-to-<app>`.
const heldSent = (ask) => `sent-to-${heldApp(ask)}`;
const heldSentReceipt = (ask, end, source) => isObject(end) && end.reason === heldSent(ask) && end.via === source && Object.keys(end).length === 2;

function heldMenuItem({ ask, terminal, replacement, stuck, words, source, taken, end, handledAt, rejected, item, given, undelivered, problems }) {
  const unread = (cause) => problems.push(`Waiting menu ${ask.terminal}/${ask.id}: ${cause}`);
  if (end !== undefined) {
    if (end.reason !== heldSent(ask)) return words === undefined ? undefined : undelivered(end.reason);
    if (words !== undefined && heldSentReceipt(ask, end, source)) return { ...given, delivery: heldSent(ask), handledAt };
    if (words !== undefined) return undelivered(`the ${heldName(ask)} handoff receipt is invalid`);
    unread(`the ${heldName(ask)} handoff receipt has no matching answer`);
    return undefined;
  }
  const generation = heldGenerationProblem(ask, terminal);
  if (replacement === HELD_MENU_TIE) unread(replacement);
  if (replacement === undefined && terminal?.report?.state === 'working' && generation !== undefined) unread(generation);
  const problem = replacement ?? (stuck ? 'an ask record is not a regular file' : generation ?? heldWaitProblem(ask, terminal?.report));
  // A set-aside answer on a question that still waits leaves it answerable by the owner, the reason shown.
  if (rejected !== undefined) return { ...undelivered(rejected.reason), answerable: !taken && problem === undefined };
  if (taken && words === undefined) return undelivered(`the ${heldName(ask)} hook recorded a take without an answer`);
  if (words !== undefined) return problem === undefined ? { ...given, delivery: 'queued' } : undelivered(problem);
  if (problem !== undefined) return undefined;
  return { ...item, answerable: true };
}

// Herdr's `hc get` record of the terminal `address`; throws the command's or the parse's error.
const hcTerminal = (address) => JSON.parse(execFileSync('hc', ['get', address, '--json'], {
  encoding: 'utf8', timeout: MENU_TERMINAL_TIMEOUT_MS, maxBuffer: MENU_ASK_MAX, stdio: ['ignore', 'pipe', 'pipe'],
}));

function checkCurrentHeldMenu(ask) {
  let terminal;
  try {
    terminal = hcTerminal(ask.terminal);
  } catch (error) {
    const { code, status } = /** @type {NodeJS.ErrnoException & { status?: number }} */ (error);
    throw new Error(`${ask.terminal}/${ask.id}: the live ${heldName(ask)} terminal could not be read (${code ?? (status ? `terminal read exit ${status}` : 'invalid JSON')})`);
  }
  if (!isObject(terminal) || terminal.state !== 'live') throw new Error(`${ask.terminal}/${ask.id}: Herdr did not report a live terminal`);
  return terminal;
}

function verifyHeldMenu(ask, terminal) {
  const problem = heldGenerationProblem(ask, terminal) ?? heldWaitProblem(ask, terminal.status);
  if (problem !== undefined) throw new Error(`${ask.terminal}/${ask.id}: ${problem}`);
}

// The record in `folder`'s file `name`: undefined where there is none, the parsed JSON, or throws why it is unreadable.
function menuRecord(folder, name, max, held = false, allowStagingLink = false) {
  const path = join(folder, name);
  if (!menuEntryExists(path, held)) return undefined;
  const stats = held && !allowStagingLink ? singleLinkMenuStats(path) : undefined;
  return JSON.parse(readMenuFile(path, max, stats));
}

// The state of one valid ask `ask` as a menu item, or undefined where it shows nothing. `superseded` is whether a newer ask of
// its terminal exists. A file that cannot be read is a problem line and the ask shows nothing. An item the owner can still answer
// whose question offers an approving choice carries `approvals`, each such label's `evaluateApproval` refusal or null, read under
// `home`; no other item runs the approval's git reads.
function menuItem(ask, folder, { home, superseded, replacement, stuck, terminal, problems }) {
  const item = menuState(ask, folder, { superseded, replacement, stuck, terminal, problems });
  if (item === undefined || item.answerable !== true || ask.kind !== 'question') return item;
  const offered = Object.keys(APPROVAL_LABELS).filter((label) => ask.questions.some((q) => q.options.some((option) => option.label === label)));
  if (offered.length === 0) return item;
  return { ...item, approvals: Object.fromEntries(offered.map((label) => {
    const verdict = evaluateApproval(ask, label, { home });
    return [label, 'refusal' in verdict ? verdict.refusal : null];
  })) };
}

// Whether `time` falls on this computer's current day.
const isToday = (time) => new Date(time).toDateString() === new Date().toDateString();

function menuState(ask, folder, { superseded, replacement, stuck, terminal, problems }) {
  const held = isHeldMenu(ask);
  let answer;
  let words;
  let taken;
  let end;
  let handledAt;
  let rejected;
  try {
    taken = held ? menuRecord(folder, 'taken.json', MENU_ASK_MAX, held) !== undefined : existsSync(join(folder, 'taken.json'));
    end = menuRecord(folder, 'end.json', MENU_ASK_MAX, held);
    if (end !== undefined) handledAt = Math.floor(lstatSync(join(folder, 'end.json')).mtimeMs);
    // The staged answer can have a second link before the hook takes it.
    answer = menuRecord(folder, 'answer.json', MENU_ANSWER_MAX, held, !taken && end === undefined);
    if (answer !== undefined) words = menuAnswerWords(ask, answer);
    rejected = menuRecord(folder, 'rejected.json', MENU_ASK_MAX, held);
    if ((end !== undefined && !isString(end?.reason)) || (rejected !== undefined && !isString(rejected?.reason))) throw new Error('end.json or rejected.json holds no reason');
  } catch (error) {
    problems.push(`Waiting menu ${ask.terminal}/${ask.id}: a file of the ask cannot be used: ${oneLine(/** @type {NodeJS.ErrnoException} */ (error).message)}`);
    return undefined;
  }
  // Match reviews and wake the product's job while the stored ask keeps the launch root for capacity counting.
  const repository = held ? ask.productRepository ?? ask.repository : ask.repository;
  const where = isString(repository) ? { repository }
    : { repositoryUnread: redact(ask.repositoryUnread) === ask.repositoryUnread ? ask.repositoryUnread : CAUSE_WITHHELD };
  // A present unread cause decides alone: where it is not text, a version beside it is not believed.
  const version = ask.versionUnread === undefined ? ask.version : null;
  const asked = isString(ask.versionUnread) ? { versionUnread: ask.versionUnread }
    : version === undefined ? {}
      : isObject(version) && isString(version.head) && isString(version.identity) ? { version: { head: version.head, identity: version.identity } }
        : { versionUnread: 'its recorded version is malformed' };
  const item = { category: 'menu', key: `menu:${ask.terminal}/${ask.id}`, terminal: ask.terminal, askId: ask.id, ...menuSubject(ask), ...where, ...asked,
    kind: ask.kind, toolName: ask.toolName, askedAt: ask.askedAt, ...menuContent(ask),
    ...(held && { terminalPid: ask.terminalPid, terminalCreatedMs: ask.terminalCreatedMs, deadline: ask.deadline }), answerable: false };
  const given = { ...item, ...(words !== undefined && { words }) };
  const undelivered = (cause) => ({ ...given, delivery: 'undelivered', cause });
  if (held) {
    return heldMenuItem({ ask, terminal, replacement, stuck, words, source: answer?.by, taken, end, handledAt, rejected, item, given, undelivered, problems });
  }
  const alive = menuAlive(ask.pid);
  const blocked = terminal?.report?.state === 'blocked';
  const session = ask.role === 'coordinator' ? 'Coordinator' : 'job';
  if (end !== undefined) {
    if (end.reason === 'delivered') return { ...given, delivery: 'delivered', handledAt };
    return words === undefined ? undefined : undelivered(`the ${session} did not take it: ${end.reason}`);
  }
  if (answer === undefined && !taken) {
    if (rejected !== undefined) return { ...undelivered(`the ${session}'s hook set it aside: ${rejected.reason}`), answerable: !superseded && !stuck && alive && blocked };
    return superseded || stuck || !alive || !blocked ? undefined : { ...item, answerable: true };
  }
  if (terminal === undefined) return undelivered(`the ${session}'s session is gone`);
  if (taken) {
    if (superseded) return undelivered(`a newer ask of the ${session} replaced it`);
    if (alive) return { ...given, delivery: 'sent' };
    return undelivered(`the ${session} did not report that it received it, so it may not have`);
  }
  if (superseded) return undelivered(`a newer ask of the ${session} replaced it before the ${session} took it`);
  if (!alive) return undelivered(`the ${session}'s hook ended before it took it`);
  return blocked ? { ...given, delivery: 'sent' } : undelivered(`the ${session} is no longer waiting at this menu`);
}

/**
 * The `menu` items and problem lines of the ask store under `home`, read against the terminal list `terminals`, in the
 * panel's shape; undefined is a list that could not be read. Each terminal shows its newest ask where it waits or holds an answer, and any older ask whose answer was not
 * delivered, with its words, or was handled today, without them. `only` reads one terminal's asks, and `digests` is
 * `readMenuAsk`'s.
 * @param {string} home @param {string | undefined} terminals @param {{ only?: string, digests?: Map<string, string> }} [options]
 */
function readMenus(home, terminals, { only, digests } = {}) {
  const problems = [];
  const items = [];
  const root = menuFolder(home);
  const names = menuNames(root);
  if (names.length === 0) return { items, problems };
  const live = menuTerminals(terminals);
  if (live === undefined) problems.push(MENUS_TERMINALS_UNREAD);
  for (const terminal of names.filter((name) => MENU_TERMINAL.test(name) && (only === undefined || name === only))) {
    const asks = [];
    const failed = new Map();
    for (const id of menuNames(join(root, terminal))) {
      try {
        if (!MENU_ASK_ID.test(id)) throw new Error('its folder is not named for an ask id');
        asks.push(readMenuAsk(terminal, id, join(root, terminal, id), digests));
      } catch (error) {
        failed.set(id, `Waiting menu ${terminal}/${id}: ${oneLine(/** @type {NodeJS.ErrnoException} */ (error).message)}`);
      }
    }
    asks.sort((a, b) => a.askedAt - b.askedAt);
    const read = new Map(asks.map((ask) => [ask.id, ask.askedAt]));
    const entries = menuEntries(join(root, terminal));
    const stuck = entries.filter((id) => menuStuck(id, join(root, terminal)));
    for (const [id, line] of failed) if (!stuck.includes(id)) problems.push(line);
    for (const id of stuck) problems.push(`Waiting menu ${terminal}/${id}: ask.json is no regular file, so the job's hook may be stuck`);
    const hookTimes = asks.some((ask) => !isHeldMenu(ask))
      ? entries.map((id) => read.get(id) ?? menuAskedAt(id, join(root, terminal, id)))
      : [];
    const heldHookTimes = asks.some(isHeldMenu)
      ? entries.map((id) => [id, menuAskedAt(id, join(root, terminal, id), true)])
      : [];
    const newest = asks.at(-1);
    if (newest !== undefined && !isHeldMenu(newest)
      && entries.some((id, index) => !read.has(id) && !failed.has(id) && hookTimes[index] > newest.askedAt)) {
      problems.push(`Waiting menu ${terminal}/${newest.id}: a newer ask record of the job replaced it`);
    }
    for (const [index, ask] of asks.entries()) {
      const held = isHeldMenu(ask);
      const replacement = held ? heldMenuReplacement(ask, heldHookTimes) : undefined;
      const superseded = held ? replacement === HELD_MENU_NEWER
        : index !== asks.length - 1 || hookTimes.some((askedAt) => askedAt > ask.askedAt);
      const item = menuItem(ask, join(root, terminal, ask.id), { home, superseded, replacement, stuck: stuck.length > 0, terminal: live?.get(terminal), problems });
      if (item === undefined) continue;
      const { delivery, handledAt } = /** @type {{ delivery?: string, handledAt?: number }} */ (item);
      if (!superseded || delivery === 'undelivered') items.push(item);
      else if (handledAt !== undefined && isToday(handledAt)) items.push({ ...item, words: undefined });
    }
  }
  return { items, problems };
}

// What each `fabraik.stopped` label that waits for the owner says of its job.
const STOPPED_SUMMARIES = new Map([
  ['unknown', 'The Coordinator could not tell why it stopped.'],
  ['report', 'It stopped at a failure the Coordinator cannot clear, such as a sign-in or a billing limit.'],
  ['parked', 'It parked its card in Backlog and ended without merging.'],
]);
const COORDINATOR_STOPPED = new Set(['limit', 'tracker', 'overload', 'question']);

// The stopped or parked job items and problem lines of the terminal list `terminals`, without a job whose terminal one of the
// menu `items` names with an active ask, one answerable or with an answer on its way. A problem never repeats a label's text.
export function stoppedJobs(terminals, items) {
  const problems = [];
  const stopped = [];
  const asking = new Set(items.filter(({ answerable, delivery }) => answerable === true || delivery === 'queued' || delivery === 'sent')
    .map(({ terminal }) => terminal));
  const live = menuTerminals(terminals);
  if (live === undefined) problems.push(`Stopped jobs: ${TERMINALS_UNREAD}, so a stopped or parked job may be missing`);
  for (const [address, { labels, state, report, project }] of live ?? []) {
    if (labels?.['fabraik.role'] !== 'job' || (state !== undefined && state !== 'live')) continue;
    const kind = labels['fabraik.stopped'];
    // A working job has resumed, whatever its label still says, and one with an active ask is already that question's card.
    if (kind === undefined || kind === '' || report?.state === 'working' || asking.has(address) || COORDINATOR_STOPPED.has(kind)) continue;
    const sentence = STOPPED_SUMMARIES.get(kind);
    const card = labels['fabraik.card'];
    if (sentence === undefined) problems.push(`Stopped job at ${address}: its stopped label cannot be read`);
    else if (!isCardNumber(card)) problems.push(`Stopped job at ${address}: its card label cannot be read`);
    else {
      const status = report === null ? 'Herdr reports no status for it.' : `Herdr shows it as ${report.state}.`;
      stopped.push({ key: `stopped:${address}`, terminal: address, project: isString(project) ? project : null, card, kind,
        summary: `${sentence} ${status}` });
    }
  }
  return { items: stopped, problems };
}

/**
 * The ask `askId` of `terminal` where it still waits: its file is valid, it holds no answer, take or end, its hook is alive and
 * no ask of its terminal replaces it or ties it for newest for a held question. It throws why not, naming the terminal and the ask.
 */
function waitingAsk(home, terminal, askId) {
  const folder = menuFolder(home, terminal, askId);
  const refuse = (why) => new Error(`${terminal}/${askId}: ${why}`);
  let ask;
  try {
    ask = readMenuAsk(terminal, askId, folder);
  } catch (error) {
    throw refuse(`no such waiting ask: ${/** @type {NodeJS.ErrnoException} */ (error).message}`);
  }
  const held = isHeldMenu(ask);
  if (menuClosed(folder, held)) throw refuse('it is already answered or ended');
  if (!menuAlive(ask.pid)) throw refuse('its hook has ended, so the job no longer waits for an answer');
  const store = dirname(folder);
  const others = menuEntries(store).filter((name) => name !== askId);
  if (held) {
    const replacement = heldMenuReplacement(ask, others.map((id) => [id, menuAskedAt(id, join(store, id), true)]));
    if (replacement !== undefined) throw refuse(replacement);
  }
  for (const other of others) {
    if (menuStuck(other, store)) throw refuse('no waiting ask: a record of the job is no regular file, so its hook may be stuck; he answers in the job\'s tab');
    if (!held && menuAskedAt(other, join(store, other)) > ask.askedAt) throw refuse('a newer ask of the job has replaced it');
  }
  return ask;
}

// Whether `ask` still waits exactly as it was read, a held one's terminal read live before its file is read again; false
// where either read fails. A held one is verified against that terminal last, so its deadline is checked after both reads,
// which can outlast it.
function stillWaits(home, ask) {
  try {
    const live = isHeldMenu(ask) ? checkCurrentHeldMenu(ask) : undefined;
    if (!isDeepStrictEqual(waitingAsk(home, ask.terminal, ask.id), ask)) return false;
    if (live !== undefined) verifyHeldMenu(ask, live);
    return true;
  } catch {
    return false;
  }
}

// Whether process `pid` is shown gone: looking it up failed with ESRCH. Any other outcome, a refused pid included, is not.
function menuGone(pid) {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return /** @type {NodeJS.ErrnoException} */ (error).code === 'ESRCH';
  }
}

// Whether `record` is an object holding exactly `expected`'s keys and values, in any order.
const sameEntries = (record, expected) => isObject(record)
  && JSON.stringify(Object.entries(record).sort()) === JSON.stringify(Object.entries(expected).sort());

// Whether the job recorded its answer as delivered or applied in its tab. A held question's receipt must match the validated answer.
function menuSettled(ask, folder) {
  if (ask.kind === 'permission') return false;
  try {
    const held = isHeldMenu(ask);
    const end = menuRecord(folder, 'end.json', MENU_ASK_MAX, held);
    if (held) {
      const answer = menuRecord(folder, 'answer.json', MENU_ANSWER_MAX, held);
      menuAnswerWords(ask, answer);
      return heldSentReceipt(ask, end, answer.by);
    }
    return sameEntries(end, end?.reason === 'delivered' ? { reason: 'delivered', via: 'panel' } : { reason: "answered in the job's tab" });
  } catch {
    return false;
  }
}

// Whether `ask`'s answer may still be on its way into the job: its hook is not shown gone, or its take is not settled and either
// was made less than `MENU_APPLIED_MS` before `now` or cannot be read as a regular file.
function menuInFlight(ask, folder, now) {
  if (!menuGone(ask.pid)) return true;
  let taken;
  try {
    taken = lstatSync(join(folder, 'taken.json'));
  } catch (error) {
    return /** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT' && !menuSettled(ask, folder);
  }
  return !menuSettled(ask, folder) && (!taken.isFile() || now() - taken.mtimeMs < MENU_APPLIED_MS);
}

// Whether every entry of `terminal`'s ask store is a real folder holding a readable ask and none is in flight; true for an empty store.
function menuClear(home, terminal, now) {
  const folder = menuFolder(home, terminal);
  return menuEntries(folder).every((id) => {
    try {
      if (!lstatSync(join(folder, id)).isDirectory()) return false;
      return !menuInFlight(readMenuAsk(terminal, id, join(folder, id)), join(folder, id), now);
    } catch {
      return false;
    }
  });
}

/**
 * The one ask of `terminal` that `answerMenu` would accept, as JSON: its newest readable ask, where that waits and no other
 * readable ask of the job waits too. It throws why none can be answered, writing nothing; where the terminal's ask store is
 * clear, as `menuClear` judges at the clock `now`, the message ends with the clause that the relay allows typing into the job.
 */
export function waitingMenu({ home, terminal, now = Date.now }) {
  try {
    return waitingMenuJson({ home, terminal });
  } catch (error) {
    if (menuClear(home, terminal, now)) /** @type {NodeJS.ErrnoException} */ (error).message += MENU_TYPING_CLAUSE;
    throw error;
  }
}

// `waitingMenu` without the clause: the ask of `terminal` that waits, or throws why none does.
function waitingMenuJson({ home, terminal }) {
  const refuse = (why) => new Error(`${terminal}: no waiting ask: ${why}`);
  const names = menuNames(menuFolder(home, terminal)).filter((name) => MENU_ASK_ID.test(name));
  if (names.length === 0) throw refuse('the job has asked nothing at its menus');
  const asks = [];
  let firstError;
  for (const name of names) {
    try {
      asks.push(readMenuAsk(terminal, name, menuFolder(home, terminal, name)));
    } catch (error) {
      firstError ??= /** @type {NodeJS.ErrnoException} */ (error).message;
    }
  }
  if (asks.length === 0) throw refuse(`no ask of the job can be read: ${firstError}`);
  const waits = (other) => menuAlive(other.pid) && !menuClosed(menuFolder(home, terminal, other.id), isHeldMenu(other));
  const newestAt = Math.max(...asks.map((other) => other.askedAt));
  const newest = asks.filter((other) => other.askedAt === newestAt);
  const ask = waitingAsk(home, terminal, (newest.find(waits) ?? newest[0]).id);
  const waiting = asks.filter(waits).length;
  if (waiting > 1) throw new Error(`${terminal}: ${waiting} asks of the job wait at once, so which one the owner answered is unclear; he answers in the job's tab`);
  if (isHeldMenu(ask)) verifyHeldMenu(ask, checkCurrentHeldMenu(ask));
  return JSON.stringify({ terminal, askId: ask.id, ...menuSubject(ask), kind: ask.kind, toolName: ask.toolName, askedAt: ask.askedAt, ...menuContent(ask) });
}

// The option that delivers a waiting job.
const DELIVER_LABEL = 'Yes, deliver';
// The approving option of each approval question and the approval it records.
const DEFER_LABEL = 'Merge and defer these findings';
const GAPS_LABEL = 'Merge and accept these testing gaps';
const APPROVAL_LABELS = { [DEFER_LABEL]: 'deferral', [GAPS_LABEL]: 'testing-gaps', 'Approve this settings change': 'settings' };
// The last line of an approval question: the card, pull request, commit and review or settings policy its pick covers.
const APPROVAL_LINE = /^Approval covers card ([1-9]\d*), (https:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/pull\/([1-9]\d*)), commit ([0-9a-f]{40}) and (review|settings policy) ([0-9a-f]{64})\.$/;
const APPROVAL_LINE_KINDS = { review: ['deferral', 'testing-gaps'], 'settings policy': ['settings'] };
// The declining options of an approval question, as the resume skill's owner-answer reference lists them.
const APPROVAL_DECLINES = ['Run one more pass', 'Park the card'];
const UNKNOWN_APPROVAL_OPTION = "this approval question offers an option this Queue panel does not know, so it cannot record or forward it: rerun the Herdr add-on's setup to refresh the panel, then answer again";
const APPROVAL_WRITERS = { deferral: runReader, settings: runSettings };
// What each approval kind approves, as its refusals name it.
const APPROVED = { deferral: 'deferred findings', 'testing-gaps': 'testing gaps', settings: 'a settings change' };
const DELIVERY_COLLISION = 'an approval is never picked from a question that also offers Yes, deliver, which the panel draws as a delivery: ask the approval alone';
const CAUSE_WITHHELD = 'its recorded cause looks like it holds a credential, so it is not shown';
const UNREAD_PREFIX = "the job's repository could not be read, so the approval has nowhere to be recorded";

// The registered checkout `ask`'s worktree belongs to, found from git's own record of the worktree; the checkout must list the
// worktree on `job/<card>`. It throws why not.
function approvalWorktree(home, ask, card) {
  const git = (...args) => {
    try {
      return execFileSync('git', args, { cwd: home, encoding: 'utf8', timeout: COLLECTOR_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'pipe'], env: { ...childEnvironment(), GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' }, windowsHide: true });
    } catch {
      throw new Error(`the job's worktree ${ask.worktree} is no git checkout`);
    }
  };
  const checkout = dirname(git('-C', ask.worktree, 'rev-parse', '--path-format=absolute', '--git-common-dir').trim());
  const where = pathIdentity(ask.worktree);
  const listed = git('-C', checkout, 'worktree', 'list', '--porcelain').split(/\r?\n\r?\n/).some((block) => {
    const lines = block.split(/\r?\n/);
    return lines.includes(`branch refs/heads/job/${card}`) && lines.some((entry) => entry.startsWith('worktree ') && pathIdentity(entry.slice('worktree '.length)) === where);
  });
  if (!listed) throw new Error(`${ask.worktree} is no worktree of ${checkout} on job/${card}`);
  return { checkout };
}

/**
 * Whether picking the approving option `label` on the question ask `ask` can be recorded under `home`: `{ kind, line, checkout }`,
 * the approval kind, the match of the question's last line and the registered checkout to record through, or `{ refusal }`, the
 * one text that says why not. The menu item shows this verdict and `answerMenu` enforces it. Its git reads are synchronous; the
 * machine record and the writer are checked only when recording, since they need roster processes.
 */
export function evaluateApproval(ask, label, { home }) {
  const kind = APPROVAL_LABELS[label];
  if (ask.questions.some((q) => q.options.some((option) => option.label === DELIVER_LABEL))) return { refusal: DELIVERY_COLLISION };
  if (ask.questions.length !== 1) return { refusal: `the approval is asked with ${ask.questions.length} questions; it must be asked alone` };
  const [{ question, multiSelect }] = ask.questions;
  if (multiSelect) return { refusal: 'the approval question allows more than one pick' };
  if (ask.repositoryUnread !== undefined) {
    return { refusal: redact(ask.repositoryUnread) === ask.repositoryUnread ? `${UNREAD_PREFIX}: ${ask.repositoryUnread}`
      : `${UNREAD_PREFIX}; ${CAUSE_WITHHELD}` };
  }
  if (question.endsWith('\r\n')) return { refusal: 'the approval line ends in a Windows line break (CRLF)' };
  if (question.endsWith('\n')) return { refusal: 'the question ends with a line break after its approval line' };
  // APPROVAL_LINE admits no `\r`, so a carriage return anywhere in the last line fails the match.
  const line = question.split('\n').at(-1).match(APPROVAL_LINE);
  if (line === null) return { refusal: 'the question\'s last line is not an "Approval covers card ..." line' };
  if (!APPROVAL_LINE_KINDS[line[5]].includes(kind)) return { refusal: `the approval line covers a ${line[5]}, which does not approve ${APPROVED[kind]}` };
  if (line[1] !== ask.card) return { refusal: `the approval line names card ${line[1]}, but this job is card ${ask.card}` };
  try {
    return { kind, line, ...approvalWorktree(home, ask, ask.card) };
  } catch (error) {
    const { message } = /** @type {Error} */ (error);
    return { refusal: redact(message) === message ? message : "the job's worktree could not be checked; its cause looks like it holds a credential, so it is not shown" };
  }
}

const deferralArgs = ([, card, pull, , commit, , digest]) =>
  ['approve-deferral', `--card=${card}`, `--pull=${pull}`, `--head=${commit}`, `--review=${digest}`];

// Records the owner's approval the last line `line` of `ask`'s question shows, through the writer of `checkout`, the registered
// checkout `approvalWorktree` found for the ask's worktree, matched to the machine record by folder. It throws why it could not
// record.
async function recordApproval({ home, kind, line, checkout, shown, writers }) {
  const [, , pull, number, commit, , digest] = line;
  const { folder, pair } = await readerSource(home, 'answer-menu', checkout, { write: true });
  if (kind !== 'settings') {
    // A testing-gaps approval carries the question the owner saw, so the writer compares the disclosed lines it lists.
    const gaps = kind === 'testing-gaps' ? ['--kind=testing-gaps', `--shown=${shown}`] : [];
    await writers.deferral('answer-menu', folder, [...deferralArgs(line), ...gaps, ...pair]);
    return;
  }
  const run = await writers.settings(folder, ['approve-settings', `--pull=${number}`, `--url=${pull}`, `--head=${commit}`, `--base=${digest}`, ...pair], { timeout: COLLECTOR_TIMEOUT_MS });
  // A checkout's older settings script exits 2 on the `--url` or enrolled-project operands it does not know.
  if (run.missing || run.status === 2) throw new Error(SETTINGS_OLDER_RELEASE);
  if (run.status !== 0) throw new Error(oneLine(run.stderr));
}

// Creates `answer.json` in `folder` with `record`, by a link from a staged file, so two answers cannot both land.
function publishAnswer(folder, record, refuse) {
  const staged = join(folder, `answer.json.${randomUUID()}.tmp`);
  writeFileSync(staged, `${JSON.stringify(record)}\n`, { flag: 'wx' });
  try {
    linkSync(staged, join(folder, 'answer.json'));
  } catch (error) {
    throw refuse(/** @type {NodeJS.ErrnoException} */ (error).code === 'EEXIST' ? 'it is already answered' : /** @type {NodeJS.ErrnoException} */ (error).message);
  } finally {
    unlinkSync(staged);
  }
}

// Throws where a question whose last line starts `Approval covers ` has a pick this panel neither records nor declines with.
function refuseUnknownApprovalOption(ask, record) {
  for (const q of ask.questions) {
    if (!q.question.split('\n').at(-1).startsWith('Approval covers ')) continue;
    const choices = record.answers[menuQuestionKey(ask, q)].choices ?? [];
    if (choices.some((choice) => !Object.hasOwn(APPROVAL_LABELS, choice) && !APPROVAL_DECLINES.includes(choice))) throw new Error(UNKNOWN_APPROVAL_OPTION);
  }
}

/**
 * Writes `payload`, the answer record as JSON, as the `answer.json` of the ask `askId` of `terminal`, only where that exact ask
 * still waits, as `waitingAsk` checks. The answer is checked as the hook checks it, then created where none is, by a link from
 * a staged file, so two answers cannot both land. It throws, writing nothing, where any of that fails. A Chief answer is
 * relayed by `relayChief`; `caller` is the terminal the relay runs in, and an owner or Coordinator answer from the delegation
 * record's Chief terminal is refused. The seams `readTerminal`, `readProcess`, `now` and `seams` serve `relayChief`.
 *
 * An owner answer picking an approving option (`APPROVAL_LABELS`) first records the owner's approval through `writers`, then answers.
 * Its checks, in order, all throw synchronously: a job (`coordinated`, or `caller` the asking terminal) is refused; then
 * `evaluateApproval` runs once, and its refusal for a question that also offers Yes, deliver throws at once; a Coordinator's
 * settings answer only wakes the job; a panel answer from a Herdr terminal (`caller` set) is refused; any other
 * `evaluateApproval` refusal throws with its text; `covers` must be the question's last line; `shown`, the whole question the
 * pick was made on, must be the question's text, and is required for testing gaps, whose writer compares the lines it lists.
 * A pick that records returns a promise. Chief approvals are recorded only after delivery, by settleChiefApproval.
 */
export function answerMenu({ home, terminal, askId, payload, covers, shown, caller = process.env.HC_TERMINAL_ID,
  coordinated = process.env.FABRAIK_COORDINATED_JOB === '1', writers = APPROVAL_WRITERS, readTerminal = hcTerminal,
  readProcess: processOf = readProcess, now = Date.now, seams = {} }) {
  const folder = menuFolder(home, terminal, askId);
  const refuse = (why) => new Error(`${terminal}/${askId}: ${why}`);
  const oversized = Buffer.byteLength(payload) > MENU_ANSWER_MAX;
  let record;
  let unparsed;
  if (!oversized) {
    try {
      record = JSON.parse(payload);
    } catch (error) {
      unparsed = error;
    }
  }
  // Before the ask lookup, so a Chief answer to a wrong folder is refused as that and not as a missing ask.
  if (record?.by === 'chief') {
    try {
      requireQueueHome(home);
    } catch (error) {
      throw refuse(/** @type {NodeJS.ErrnoException} */ (error).message);
    }
  }
  let ask = waitingAsk(home, terminal, askId);
  if (oversized) throw refuse(`the answer is over ${MENU_ANSWER_MAX} bytes`);
  if (unparsed) throw refuse(`the answer is not JSON: ${/** @type {NodeJS.ErrnoException} */ (unparsed).message}`);
  if (isHeldMenu(ask)) {
    const live = checkCurrentHeldMenu(ask);
    // The native read can overlap a new ask or a waiter ending, so admit only the still-current record.
    ask = waitingAsk(home, terminal, askId);
    if (!isHeldMenu(ask)) throw refuse('the held question changed during the terminal read');
    verifyHeldMenu(ask, live);
  }
  try {
    menuAnswerWords(ask, record);
    if (ask.kind === 'question') refuseUnknownApprovalOption(ask, record);
    if (record.by === 'chief') {
      const verdict = chiefCheckpoint(ask, record);
      const relay = () => relayChief({ home, folder, ask, record, verdict, caller, readTerminal, processOf, now, seams });
      const { choice } = verdict.decisions[0];
      if (![GAPS_LABEL, DEFER_LABEL].includes(choice)) return relay();
      if (coordinated || caller === terminal) throw new Error('a Herdr job never approves its own review');
      const approval = evaluateApproval(ask, choice, { home });
      if ('refusal' in approval) throw new Error(approval.refusal);
      if (covers !== approval.line[0] || shown !== ask.questions[0].question || approval.checkout !== ask.repository) {
        throw new Error('the approval question or its checkout changed');
      }
      return settleChiefApproval({ home, folder, ask, record, approval, shown, writers, relay });
    }
    // Refused so Chief cannot pass its own pick off as the owner's or the Coordinator's, open window or closed: the caller is
    // the recorded Chief terminal at its address and creation time. An unreadable record or terminal refuses too, while a
    // later terminal given Chief's old address answers.
    const chief = caller === undefined ? undefined : readDelegation(statePaths(home).delegation)?.chief;
    if (chief !== undefined && chief.address === caller && recordedChiefTerminal(chief, readTerminal)) {
      throw new Error(`the delegation window's Chief terminal cannot relay a ${record.by} answer as the owner's or the Coordinator's`);
    }
  } catch (error) {
    throw refuse(/** @type {NodeJS.ErrnoException} */ (error).message);
  }
  const picked = ask.kind === 'question' ? Object.values(record.answers).flatMap((entry) => entry.choices ?? []) : [];
  const label = Object.keys(APPROVAL_LABELS).find((name) => picked.includes(name));
  if (label === undefined) return publishAnswer(folder, record, refuse);
  const kind = APPROVAL_LABELS[label];
  if (coordinated || caller === ask.terminal) throw refuse(`a Herdr job never approves its own ${{ deferral: 'deferred findings', 'testing-gaps': 'testing gaps' }[kind] ?? 'settings change'}: the owner does`);
  const verdict = evaluateApproval(ask, label, { home });
  // The panel draws a question offering delivery as the delivery, never as the question, so the owner approves only the question he was shown.
  if ('refusal' in verdict && verdict.refusal === DELIVERY_COLLISION) throw refuse(verdict.refusal);
  if (kind === 'settings' && record.by === 'coordinator') return publishAnswer(folder, record, refuse);
  if (record.by === 'panel' && caller !== undefined) throw refuse("a Herdr terminal cannot record the owner's panel answer");
  if ('refusal' in verdict) throw refuse(verdict.refusal);
  const { line, checkout } = verdict;
  const unshown = shown === undefined ? kind === 'testing-gaps' : shown !== ask.questions[0].question;
  if (covers !== line[0] || unshown) throw refuse('the question changed since you answered it: read it again');
  return (async () => {
    try {
      await recordApproval({ home, kind, line, checkout, shown, writers });
    } catch (error) {
      throw refuse(`the approval was not recorded, so nothing was answered: ${oneLine(/** @type {Error} */ (error).message)}`);
    }
    if (!stillWaits(home, ask)) throw refuse('the approval was recorded, but the question no longer waits');
    publishAnswer(folder, record, refuse);
  })();
}

// --- A worker's asks, for the Inbox of the computer that launched its jobs ---
//
// Both functions run on the computer that holds the asks, on behalf of a caller whose shown ask may be out of date. What they
// return names no cause of a failed read, because a cause can quote the ask.

// The Herdr home the job's hook writes its asks under, as `terminalStore` in owner-menu.mjs finds it.
const workerHome = () => resolve(process.env.HERDR_APP_HOME || join(homedir(), '.config', 'herdr-app'));

// Herdr's record of `terminal`, or undefined where it cannot be read.
function workerTerminal(terminal, readTerminal) {
  try {
    const record = readTerminal(terminal);
    return isObject(record) ? record : undefined;
  } catch {
    return undefined;
  }
}

const WORKER_GENERATION = /^[1-9]\d*:[1-9]\d*$/;
const workerGeneration = (record) => `${record.pid}:${record.created_ms}`;
const isWorkerJob = (record) => record.labels?.['fabraik.role'] === 'job';

// Whether `ask`, an ask or its menu item, is answered only in its tab: a held or Coordinator question, or one offering a
// choice that delivers, releases a marker or records an approval.
const answeredInTab = (ask) => isHeldMenu(ask) || ask.role === 'coordinator'
  || (ask.kind === 'question' && ask.questions.some((q) => q.options.some((option) => OWNER_ONLY_LABELS.includes(option.label))));

// What `redact` does not know, so the relay also withholds: a credential's label followed by a colon, whatever comes next,
// so harmless text such as `password: required` or an `Authorization:` heading is withheld too and answered in the job's
// tab. Quotes and backslashes may stand after the label, since a permission's input is JSON text and may be nested. A
// credential without such a label is not recognised.
const RELAY_CREDENTIAL = /(?:authorization|token|secret|password|passwd|passphrase|(?:api|access|private|signing)[_-]?key)["'\\]*\s*:/i;

// Whether any string in `value`, a record's keys included, looks like it holds a credential.
const holdsCredential = (value) => (isString(value) ? redact(value) !== value || RELAY_CREDENTIAL.test(value)
  : typeof value === 'object' && value !== null && Object.entries(value).flat().some(holdsCredential));

// What an ask or its menu item shows of the tool call it stands for.
const workerContent = (ask) => ({ kind: ask.kind, toolName: ask.toolName, ...menuContent(ask) });

// `item` with only the fields that cross to another computer.
const relayedItem = (item) => ({ terminal: item.terminal, askId: item.askId, card: item.card, askedAt: item.askedAt, ...workerContent(item),
  answerable: item.answerable, delivery: item.delivery, handledAt: item.handledAt, digest: item.digest, generation: item.generation });

// Why `answer`, an answer record as JSON for the ask `askId`, is refused before any ask is looked for, or undefined: `caller`
// from a Herdr terminal or a coordinated job or by another answerer than the panel, `invalid` where it is oversized, malformed,
// for another ask or looks like it holds a credential.
function answerRefusal({ env, answer, askId }) {
  if (env.HC_TERMINAL_ID !== undefined || env.FABRAIK_COORDINATED_JOB === '1') return 'caller';
  if (Buffer.byteLength(answer) > MENU_ANSWER_MAX) return 'invalid';
  const sent = jsonObject(answer);
  if (sent === undefined) return 'invalid';
  if (sent.by !== 'panel') return 'caller';
  return sent.askId !== askId || holdsCredential(sent) ? 'invalid' : undefined;
}

/**
 * The asks of the job `terminals` that another computer's Inbox can draw, each with its file's digest and its terminal's
 * generation, and as `unread` the terminals that are not live or could not be read whole. An ask answered only in its tab is
 * left out; one that looks like it holds a credential is left out and makes its terminal unread.
 */
export function workerMenus({ home, terminals, readTerminal = hcTerminal }) {
  const items = [];
  const unread = new Set();
  for (const terminal of terminals) {
    const record = workerTerminal(terminal, readTerminal);
    if (record?.state !== 'live') {
      unread.add(terminal);
      continue;
    }
    if (!isWorkerJob(record)) continue;
    const digests = new Map();
    let menus;
    try {
      menus = readMenus(home, JSON.stringify([{ ...record, address: terminal, report: record.status ?? null }]), { only: terminal, digests });
    } catch {
      unread.add(terminal);
      continue;
    }
    if (menus.problems.length > 0) unread.add(terminal);
    for (const item of menus.items.filter((entry) => !answeredInTab(entry))) {
      const shown = relayedItem({ ...item, digest: digests.get(item.askId), generation: workerGeneration(record) });
      if (holdsCredential(shown)) unread.add(terminal);
      else items.push(shown);
    }
  }
  return { items, unread: [...unread] };
}

/**
 * Publishes `answer`, the answer record as JSON, for the ask `askId` of `terminal` only where that ask's file still has
 * `digest`, its terminal still has `generation` and no answer is saved, and returns one word: `saved`, or why nothing was
 * written. `caller`: the calling session or answer source may not answer here; `invalid`: the answer does not fit;
 * `changed`: this is no longer the ask that waits; `answered`: an answer is saved; `elsewhere`: it is answered in its tab.
 * The caller checks stop a job that runs the documented command; they do not prove that the owner answered.
 */
export function workerAnswer({ home, terminal, askId, digest, generation, answer, env = process.env, readTerminal = hcTerminal }) {
  const refusal = answerRefusal({ env, answer, askId });
  if (refusal !== undefined) return refusal;

  const record = workerTerminal(terminal, readTerminal);
  if (record === undefined) return 'elsewhere';
  if (record.state !== 'live' || workerGeneration(record) !== generation) return 'changed';

  // The ask is read after the terminal, and nothing is awaited from here to the publishing.
  const folder = menuFolder(home, terminal, askId);
  const digests = new Map();
  let ask;
  try {
    ask = readMenuAsk(terminal, askId, folder, digests);
  } catch {
    return 'changed';
  }
  if (digests.get(askId) !== digest) return 'changed';
  if (!isWorkerJob(record) || answeredInTab(ask) || holdsCredential(workerContent(ask))) return 'elsewhere';

  // A link that leads nowhere counts too, since it stops the publishing.
  const answered = () => lstatSync(join(folder, 'answer.json'), { throwIfNoEntry: false }) !== undefined;
  if (answered()) return 'answered';
  try {
    waitingAsk(home, terminal, askId);
  } catch {
    return 'changed';
  }
  try {
    answerMenu({ home, terminal, askId, payload: answer, covers: undefined, shown: undefined });
    return 'saved';
  } catch {
    return answered() ? 'answered' : 'invalid';
  }
}

// --- The relay to a worker's asks, for the Inbox of this computer ---
//
// `remoteWait`, `remoteMenus` and `remoteAnswer` reach the worker machines of this computer's lead file through Herdr's
// command alone, as argument lists and never a shell. Everything a worker sends is untrusted: only the fields `readWorkerItems`
// checks and the words of WORKER_WORDS are taken from it, and no error repeats what a worker or Herdr printed.

// The document a worker's job rings, as `ringInbox` in owner-menu.mjs sets it. Only the version Herdr gives it is read.
const DOORBELL = 'fabraik.inbox';
const REMOTE_WAIT_MS = 540_000;
const WORKER_COMMAND_SECONDS = 20;
// Longer than a worker command may take, so the worker's own timeout is told first.
const HERDR_RUN_MS = 30_000;
const WORKER_REPLY_MAX = 1024 * 1024;
const WORKER_ITEMS_MAX = 50;
// Mirrors PREPARATION_ENV in scripts/lib/coordinator.mjs; queue.mjs is standalone. It keeps inherited Node settings from acting.
const WORKER_ENV = ['NODE_NO_WARNINGS=1', 'NODE_OPTIONS=', 'NODE_PATH=', 'NODE_COMPILE_CACHE=', 'NODE_V8_COVERAGE=', 'NODE_REDIRECT_WARNINGS='];
// Every word `workerAnswer` gives.
const WORKER_WORDS = ['saved', 'changed', 'answered', 'elsewhere', 'invalid', 'caller'];
// Mirrors MACHINE in scripts/lib/settings-state.mjs.
const MACHINE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const WORKFLOW_ROOT = 'FABRAIK_WORKFLOW_ROOT=';

const isJobTerminal = (value) => isTerminalName(value) && !value.startsWith('-');
const isDocumentVersion = (value) => Number.isSafeInteger(value) && value >= 0;

// The worker machines of this computer's lead file, each with its Home path or undefined where it sets none; empty where there
// is no file. Mirrors settings-state.mjs: `readLeadFile` and the rules of `fleetOf`, but for its check of project names against
// the Home's list. No error repeats what the file holds.
/** @returns {Map<string, string | undefined>} */
export function readLeadWorkers(path = join(notificationConfigHome(), 'fabraik', 'lead.json')) {
  const refuse = (why) => new Error(`the lead file ${path} ${why}`);
  let text;
  try {
    lstatSync(path);
    if (statSync(path, { throwIfNoEntry: false })?.isFile()) text = readFileSync(path, 'utf8');
  } catch (error) {
    const { code } = /** @type {NodeJS.ErrnoException} */ (error);
    if (code === 'ENOENT') return new Map();
    throw refuse(`cannot be read (${code})`);
  }
  if (text === undefined) throw refuse('is not a regular file');
  const lead = jsonObject(text);
  if (lead === undefined) throw refuse('holds no JSON object');
  const { workers = {}, placement = {} } = lead;
  if (!isObject(workers) || !isObject(placement)) throw refuse('must set workers and placement to JSON objects');
  const homes = new Map();
  for (const [name, worker] of Object.entries(workers)) {
    if (!MACHINE.test(name) || name === 'local') throw refuse('names a worker that is not another machine');
    if (!isObject(worker)) throw refuse('must set each worker to a JSON object');
    const { cap = 'off', home } = worker;
    if (cap !== 'off' && !isCount(cap)) throw refuse('must set the cap of a worker to a whole number from 1, or "off"');
    if (home !== undefined && !(isString(home) && posix.isAbsolute(home) && posix.normalize(home) === home && !home.endsWith('/') && !/\p{Cc}/u.test(home))) {
      throw refuse('must set the home of a worker to a normalized absolute path below /');
    }
    homes.set(name, home);
  }
  if (!Object.values(placement).every((machine) => machine === 'local' || homes.has(machine))) {
    throw refuse('places a project on a machine that is neither local nor one of its workers');
  }
  return homes;
}

// Runs Herdr's command with `args` and resolves to the finished run, whatever its exit code; rejects where it could not start
// or was stopped. `started` takes the child, whose input is closed at once unless it says otherwise; a `timeout` of 0 is none.
/**
 * @param {string[]} args
 * @param {{ timeout?: number, signal?: AbortSignal, started?: (child: import('node:child_process').ChildProcess) => void }} [options]
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
function runHerdr(args, { timeout = HERDR_RUN_MS, signal, started = (child) => child.stdin?.end() } = {}) {
  return new Promise((settle, reject) => {
    const child = execFile('hc', args, {
      encoding: 'utf8', timeout, maxBuffer: COLLECTOR_MAX_BUFFER, signal, killSignal: 'SIGKILL', windowsHide: true,
    }, (error, stdout, stderr) => {
      const code = error === null ? 0 : error.code;
      if (typeof code === 'number') settle({ code, stdout, stderr });
      else reject(new Error(/** @type {unknown} */ (code) === 'ENOENT' ? "Herdr's hc command is not on the PATH" : "Herdr's hc command did not finish"));
    });
    // A command that ends before it reads its input fails its own run.
    child.stdin?.on('error', () => {});
    started(child);
  });
}

// Herdr's list of this computer's terminals in the panel's shape, for a read given none, or undefined where `hc` does not
// finish, fails, replies to another request or with no list of records, or lists one terminal twice. `menuTerminals` validates
// the records. Herdr names no project folder.
export async function herdrTerminals(hc = runHerdr) {
  const request = `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'terminal.list' })}\n`;
  try {
    const run = await hc(['connect'], { started: (child) => child.stdin?.end(request) });
    if (run.code !== 0) return undefined;
    const reply = JSON.parse(run.stdout);
    if (reply.jsonrpc !== '2.0' || reply.id !== 1) return undefined;
    const { terminals } = reply.result;
    if (new Set(terminals.map((record) => record.address)).size !== terminals.length) return undefined;
    return JSON.stringify(terminals.map(({ status, ...record }) => ({ ...record, report: status })));
  } catch {
    return undefined;
  }
}

// One held connection to Herdr: `send` writes a JSON-RPC request, `messages` yields each line it sends and ends with it, and
// `close` ends it, killing its child.
function holdHerdr() {
  const ended = new AbortController();
  /** @type {any} any because runHerdr hands the child over before it returns, which the type check cannot see */
  let child;
  const run = runHerdr(['connect'], { timeout: 0, signal: ended.signal, started: (made) => { child = made; } });
  const reader = createInterface({ input: child.stdout });
  // Taken at once, because a line that comes before the first read would otherwise be lost.
  const lines = reader[Symbol.asyncIterator]();
  // A child that never started gives its output no end.
  const finish = () => reader.close();
  run.then(finish, finish);
  async function* parsed() {
    for await (const line of lines) {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        throw new Error('Herdr sent a line that is not JSON');
      }
      yield message;
    }
  }
  return {
    send: (request) => { child.stdin.write(`${JSON.stringify(request)}\n`); },
    messages: parsed(),
    close: () => ended.abort(),
  };
}

const versionRequest = (id, machine) => ({ jsonrpc: '2.0', id, method: 'doc.get', params: { name: DOORBELL, on: machine } });

/**
 * Waits on one connection until a worker's asks may have changed and resolves to `{ changed }`, the workers to read again. It
 * subscribes before it compares, so no ring between the two is lost. It ends with the workers whose doorbell version differs
 * from the one in `seen` or cannot be read; with those found so far and then the worker of the first ring; with every worker
 * where Herdr missed events; and with none after 540 seconds. A version still not given by then counts as one that cannot be read. It rejects where its
 * connection ends first.
 */
export async function remoteWait({ seen, readWorkers = readLeadWorkers, connect = holdHerdr, timeout = (ms) => AbortSignal.timeout(ms) }) {
  const workers = readWorkers();
  const unread = new Map(Object.keys(seen).filter((name) => workers.has(name)).map((name, index) => [index + 2, name]));
  const changed = [];
  const limit = timeout(REMOTE_WAIT_MS);
  const line = connect();
  limit.addEventListener('abort', line.close, { once: true });
  try {
    line.send({ jsonrpc: '2.0', id: 1, method: 'events.subscribe', params: { docs: [DOORBELL] } });
    for await (const message of line.messages) {
      const { id, method, params, result } = message ?? {};
      if (id === 1) {
        if (!isObject(result)) throw new Error("Herdr refused to watch the workers' doorbells");
        for (const [request, name] of unread) line.send(versionRequest(request, name));
      } else if (unread.has(id)) {
        const name = String(unread.get(id));
        unread.delete(id);
        if (result?.version !== seen[name]) changed.push(name);
        if (unread.size === 0 && changed.length > 0) return { changed };
      } else if (method === 'missed') {
        return { changed: [...workers.keys()] };
      } else if (method === 'event' && params?.type === 'doc' && params.data?.name === DOORBELL && workers.has(params.machine)) {
        return { changed: [...new Set([...changed, params.machine])] };
      }
    }
  } finally {
    line.close();
  }
  if (!limit.aborted) throw new Error('the connection to Herdr ended');
  return { changed: [...changed, ...unread.values()] };
}

// The rows of Herdr's machine list; throws where it cannot be read.
async function machineRows(hc) {
  const run = await hc(['machine', 'ls', '--json']);
  const rows = run.code === 0 ? jsonObject(run.stdout)?.machines : undefined;
  if (!Array.isArray(rows)) throw new Error("Herdr's machine list could not be read");
  return rows;
}

// The permanent id of the one machine named `name` where it is connected, else undefined.
function connectedId(rows, name) {
  const [row, ...others] = rows.filter((each) => each?.name === name);
  return others.length === 0 && row?.state === 'connected' && isNonBlankString(row.id) ? row.id : undefined;
}

// The version of `machine`'s doorbell, or undefined where it cannot be read.
async function doorbellVersion(connect, machine) {
  const line = connect();
  AbortSignal.timeout(HERDR_RUN_MS).addEventListener('abort', line.close, { once: true });
  try {
    line.send(versionRequest(1, machine));
    for await (const message of line.messages) {
      if (message?.id === 1) return isDocumentVersion(message.result?.version) ? message.result.version : undefined;
    }
  } catch {
    // A line that is no message leaves the version unread, as an ended connection does.
  } finally {
    line.close();
  }
  return undefined;
}

// Runs `command` on `machine`, a name or a permanent id: the finished run, or undefined where it could not start or was stopped.
async function runOnWorker(hc, machine, command) {
  try {
    return await hc(['exec', '--on', machine, '--json', '--timeout', String(WORKER_COMMAND_SECONDS), ...WORKER_ENV.flatMap((word) => ['--env', word]), '--', ...command]);
  } catch {
    return undefined;
  }
}

// The JSON object a command printed on a worker, from its `runOnWorker`, or undefined where the reply is not proved whole. The
// checks mirror `workerOutput` in scripts/lib/coordinator.mjs, because queue.mjs runs outside any repository: encoding the
// decoded bytes and text again proves that decoding dropped or replaced nothing.
function workerReply(run) {
  const reply = run?.code === 0 ? jsonObject(run.stdout) : undefined;
  if (reply?.timed_out !== false || reply.signal !== null || reply.code !== 0 || reply.truncated !== false) return undefined;
  const bytes = Buffer.from(String(reply.stdout), 'base64');
  const text = bytes.toString('utf8');
  if (bytes.toString('base64') !== reply.stdout || !Buffer.from(text, 'utf8').equals(bytes) || bytes.length > WORKER_REPLY_MAX) return undefined;
  return jsonObject(text);
}

// The terminals of a worker's own jobs from its job list's run, those of its own machines left out, or undefined where the
// list cannot be read.
function workerJobs(run) {
  const listed = workerReply(run)?.terminals;
  if (!listOf(listed, (entry) => isString(entry?.address))) return undefined;
  const own = listed.map(({ address }) => address).filter((address) => !address.includes('/'));
  return own.every(isJobTerminal) ? own : undefined;
}

// Herdr's record of the live `terminal` on `machine`, a name or a permanent id: null where it has ended, undefined where it cannot be read.
async function remoteRecord(hc, machine, terminal) {
  let run;
  try {
    run = await hc(['get', `${machine}/${terminal}`, '--json']);
  } catch {
    return undefined;
  }
  if (run.code !== 0) return jsonObject(run.stderr)?.error?.kind === 'not_found' ? null : undefined;
  const record = jsonObject(run.stdout);
  if (!isString(record?.state)) return undefined;
  return record.state === 'live' ? record : null;
}

// The queue script of the workflow copy the live job `record` was launched from, or undefined unless its launch arguments name
// exactly the copy that `home`, the worker's Home path, holds of the commit in its label. That matches the job's path, label
// and launch argument and proves nothing about the copy's content: a job's copy is verified once, at preparation, and neither
// that nor whether the copy was ever prepared is checked here; the owner accepted that limit, recorded in L82.
function pinnedQueue(record, home) {
  const { labels, argv } = record;
  const commit = labels?.['fabraik.workflow'];
  if (!isWorkerJob(record) || !isString(commit) || !COMMIT_OPERAND.test(commit) || !Array.isArray(argv) || argv[0] !== '/usr/bin/env') return undefined;
  const program = argv.findIndex((word, index) => index > 0 && !(isString(word) && /^[A-Za-z_]\w*=/.test(word)));
  const named = argv.slice(1, Math.max(program, 1)).filter((word) => word.startsWith(WORKFLOW_ROOT));
  const root = `${home}/.git/fabraik-workflow/${commit}`;
  return named.length === 1 && named[0] === WORKFLOW_ROOT + root ? `${root}/.agents/herdr/fabraik-queue/queue.mjs` : undefined;
}

// Whether an item of each kind holds what the Inbox draws of it.
const RELAYED_CONTENT = {
  question: ({ questions }) => menuQuestions(questions)
    && questions.every((q) => q.options.every(({ description }) => description === undefined || isString(description))),
  permission: ({ input, whole }) => isNonBlankString(input) && typeof whole === 'boolean',
  plan: ({ plan }) => isString(plan),
};

// Whether `item` is one `workerMenus` could give for a terminal of `generations`.
const isRelayedItem = (item, generations) => isObject(item) && generations.has(item.terminal) && generations.get(item.terminal) === item.generation
  && isString(item.askId) && MENU_ASK_ID.test(item.askId) && isString(item.digest) && SHA256_HEX.test(item.digest) && isCardNumber(item.card)
  && isString(item.kind) && Object.hasOwn(RELAYED_CONTENT, item.kind) && RELAYED_CONTENT[item.kind](item) && isNonBlankString(item.toolName)
  && Number.isFinite(item.askedAt) && typeof item.answerable === 'boolean'
  && (item.delivery === undefined || ['sent', 'delivered', 'undelivered'].includes(item.delivery))
  && (item.handledAt === undefined || Number.isFinite(item.handledAt)) && !answeredInTab(item);

// A checked question with only the fields the Inbox draws.
const drawnQuestion = ({ question, header, multiSelect, options }) => ({ question, header, multiSelect,
  options: options.map(({ label, description }) => ({ label, description })) });

/**
 * The items and unread terminals of one `worker-menus` `run`, asked for the terminals of `generations`, a map from each to the
 * generation read here. A reply that is not whole, over a limit or malformed anywhere gives no item and leaves every terminal
 * unread; an item that looks like it holds a credential is dropped and leaves its own terminal unread.
 */
export function readWorkerItems({ run, generations }) {
  const { items, unread } = workerReply(run) ?? {};
  if (!listOf(items, (item) => isRelayedItem(item, generations)) || items.length > WORKER_ITEMS_MAX
    || !listOf(unread, (terminal) => generations.has(terminal))) return { items: [], unread: [...generations.keys()] };
  const shown = items.map((item) => relayedItem(item.kind === 'question' ? { ...item, questions: item.questions.map(drawnQuestion) } : item));
  const withheld = shown.filter((item) => holdsCredential(item));
  return { items: shown.filter((item) => !withheld.includes(item)), unread: [...new Set([...unread, ...withheld.map(({ terminal }) => terminal)])] };
}

// One worker's part of `remoteMenus`; `id` is undefined where it is not connected and `home` where the lead file sets none.
async function readWorker({ name, id, home, hc, connect }) {
  const unreached = { name, id: null, version: null, reached: false, unread: 'all', items: [] };
  if (id === undefined) return unreached;
  // Read before the asks, so an ask that comes during the read changes it again.
  const version = await doorbellVersion(connect, name);
  if (version === undefined) return unreached;
  const terminals = workerJobs(await runOnWorker(hc, name, ['hc', 'ls', '--label', 'fabraik.role=job', '--json']));
  if (terminals === undefined) return unreached;
  const reached = { name, id, version, reached: true };
  if (home === undefined) return { ...reached, unread: 'all', items: [] };

  const records = await Promise.all(terminals.map((terminal) => remoteRecord(hc, name, terminal)));
  const unread = [];
  /** @type {Map<string, Map<string, string>>} */
  const copies = new Map();
  for (const [index, terminal] of terminals.entries()) {
    const record = records[index];
    if (record === null) continue;
    const queue = record && pinnedQueue(record, home);
    const generation = record && workerGeneration(record);
    if (queue === undefined || !WORKER_GENERATION.test(generation)) {
      unread.push(terminal);
      continue;
    }
    copies.set(queue, (copies.get(queue) ?? new Map()).set(terminal, generation));
  }
  const replies = await Promise.all([...copies].map(async ([queue, generations]) => readWorkerItems({
    run: await runOnWorker(hc, name, ['node', queue, 'worker-menus', ...generations.keys()]), generations })));
  return { ...reached, unread: [...unread, ...replies.flatMap((reply) => reply.unread)], items: replies.flatMap((reply) => reply.items) };
}

/**
 * The asks on the workers `names`, or on every worker where it is empty, as `{ machines }`: for each its name, permanent id,
 * doorbell version, whether it was `reached`, its `items`, and as `unread` the terminals whose asks were not all read, or 'all'.
 * It rejects where Herdr's machine list cannot be read.
 */
export async function remoteMenus({ names, readWorkers = readLeadWorkers, hc = runHerdr, connect = holdHerdr }) {
  const workers = readWorkers();
  const rows = await machineRows(hc);
  const read = [...workers].filter(([name]) => names.length === 0 || names.includes(name));
  return { machines: await Promise.all(read.map(([name, home]) => readWorker({ name, id: connectedId(rows, name), home, hc, connect }))) };
}

/**
 * Relays `answer`, the answer record as JSON, to `workerAnswer` on `machine` in the workflow copy its job was launched from, and
 * resolves to that function's word, or to one of its own: `machine` where the machine of that name is not connected or has
 * another id than the one shown, and `unconfirmed` where no trustworthy reply came, so the answer may or may not be saved.
 * It rejects where the lead file or Herdr's machine list cannot be read, before anything is sent. Once the id is checked, the
 * terminal is read and answered by that id: nothing is addressed by a name, which could move to another machine.
 */
export async function remoteAnswer({ machine, machineId, terminal, askId, digest, generation, answer, env = process.env,
  readWorkers = readLeadWorkers, hc = runHerdr }) {
  const refusal = answerRefusal({ env, answer, askId });
  if (refusal !== undefined) return refusal;
  const home = readWorkers().get(machine);
  if (connectedId(await machineRows(hc), machine) !== machineId) return 'machine';
  const record = await remoteRecord(hc, machineId, terminal);
  if (record === undefined) return 'elsewhere';
  if (record === null || workerGeneration(record) !== generation) return 'changed';
  const queue = home && pinnedQueue(record, home);
  if (queue === undefined) return 'elsewhere';
  const reply = workerReply(await runOnWorker(hc, machineId, ['node', queue, 'worker-answer', terminal, askId, digest, generation, '--answer', answer]));
  return WORKER_WORDS.includes(reply?.result) ? reply.result : 'unconfirmed';
}

const DELEGATION_RECORD_MAX = MENU_ASK_MAX;
const DELEGATION_WINDOW_MAX_MS = 24 * 60 * 60 * 1000;
const AUDIT_LINE_MAX = 2 * 1024;
const AUDIT_MAX = 4 * 1024 * 1024;
const ANCESTRY_STEPS = 64;
const DELEGATION_KEYS = ['format', 'window', 'state', 'chief', 'openedAt', 'until'];
const CHIEF_KEYS = ['address', 'createdMs', 'pid', 'start'];
const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
const NEEDS_LINUX = 'Chief delegation needs Linux, where the Chief process can be proved; delegation stays off';
const NOT_A_QUEUE_HOME_ADVICE = 'Chief delegation takes the Herdr app config directory, ${HERDR_APP_HOME:-$HOME/.config/herdr-app}, with the queue panel installed and outside any Git checkout, never a Fabraik Home checkout. Nothing was written, and a window already open here was not closed';
// Mirrors INTERACTIVE_SHELLS in scripts/lib/herdr-roster.mjs; queue.mjs is standalone. A shell in the foreground means no
// runtime is running in the terminal.
const INTERACTIVE_SHELLS = new Set(['bash', 'dash', 'fish', 'ksh', 'sh', 'zsh']);

const CALLER_NOT_CHIEF = "only the delegation window's Chief terminal answers as chief";
const CHIEF_PROCESS_GONE = 'the Chief process that opened the window is no longer running in its terminal';
const CHIEF_TERMINAL_CHANGED = "Chief's terminal is not the one the window was opened with";
const EXTRA_PASS = 'B extra pass';
// The extra-pass answers Chief may give one job, its repository, worktree and card, in all windows together. Mirrored in
// scripts/lib/owner-menu.mjs.
const CHIEF_EXTRA_PASS_CAP = 2;
const EXTRA_PASS_SPENT = `the job's ${CHIEF_EXTRA_PASS_CAP} Chief extra-pass answers are spent: park the card or ask the owner`;
const TRIM = 'B simplify';
const TRIM_SPENT = "the job's one Chief trim is spent";
// The ordinary decisions Chief may make for one job, its main checkout and card, in one window; an extra pass is not one.
// Mirrored in scripts/lib/owner-menu.mjs.
const CHIEF_DECISION_CAP = 10;
const PAST_CAP = `it would take its job past ${CHIEF_DECISION_CAP} Chief decisions in this window`;
// The checkpoints of audit lines written before decision records, each a header and its exact choices, kept to read
// those lines.
const LEGACY_CHECKPOINTS = {
  [EXTRA_PASS]: ['Run one more pass', 'Park the card'],
  [TRIM]: ['Remove as proposed', 'Park the card'],
  'B trade-off': ['Option A', 'Option B'],
};
// The checkpoint kinds each tab of an ordinary Class-B checkpoint is headed with, and the options only the owner picks,
// except on the exact Claude approval questions. Mirror CHIEF_KINDS and OWNER_ONLY_LABELS in scripts/lib/owner-menu.mjs, which takes the
// answer by the same verdict; queue.mjs is standalone.
const CHIEF_KINDS = ['B plan', 'B repair', 'B test list', 'B doc align', 'B scope', 'B backlog'];
const OWNER_ONLY_LABELS = [DELIVER_LABEL, ...Object.keys(APPROVAL_LABELS), 'I removed the marker'];
const RATIONALE_MAX = 300;
const NO_RATIONALE = "Chief's answer gives no rationale";
const BAD_RATIONALE = `Chief's rationale must be 1 to ${RATIONALE_MAX} printable characters with no credential`;
// C0, DEL, C1 and the bidirectional controls, which could make a checkpoint read differently from its bytes.
// eslint-disable-next-line no-control-regex -- matching control characters is this pattern's purpose
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

const isoTime = (ms) => new Date(ms).toISOString();
const isProcessId = (value) => Number.isSafeInteger(value) && value > 0;
const delegationUnread = (cause) => `the Chief delegation record cannot be read: ${cause}; delegation is off`;
const isWindowId = (value) => isString(value) && MENU_ASK_ID.test(value);
const isTerminalName = (value) => isString(value) && MENU_TERMINAL.test(value);
const isCardNumber = (value) => isString(value) && POSITIVE_WHOLE.test(value);
// A repository or worktree path Chief's checkpoint may name: 1 to 200 printable ASCII characters holding no credential.
const isCheckpointPlace = (value) => isString(value) && /^[\x20-\x7e]{1,200}$/.test(value) && redact(value) === value;
// Chief's rationale: 1 to 300 printable characters, not all blank, holding no credential.
const isRationale = (value) => isString(value) && value.trim() !== '' && [...value].length <= RATIONALE_MAX
  && !CONTROL_CHARACTER.test(value) && redact(value) === value;
// A checkpoint's text as an audit line records it: free of control characters and credentials.
const isDecisionText = (value) => isString(value) && !CONTROL_CHARACTER.test(value) && redact(value) === value;
// One tab's decision an `answered` line records: its header, its options with any descriptions, and the label chosen.
const isDecision = (decision) => isObject(decision) && Object.keys(decision).every((key) => ['header', 'options', 'choice'].includes(key))
  && isDecisionText(decision.header) && Array.isArray(decision.options) && decision.options.every((option) => isObject(option)
    && Object.keys(option).every((key) => ['label', 'description'].includes(key)) && isDecisionText(option.label)
    && (option.description === undefined || isDecisionText(option.description)))
  && decision.options.some((option) => option.label === decision.choice);
const isDecisionRecord = (value) => Array.isArray(value) && value.length > 0 && value.every(isDecision);
const spendsExtraPass = (decisions) => decisions.some((decision) => decision.header === EXTRA_PASS);
const spendsTrim = (decisions) => decisions.some((decision) => decision.header === TRIM);
// How many of `decisions`, or of an ask's questions, are ordinary: every one but an extra pass.
const ordinaryDecisions = (decisions) => decisions.filter((decision) => decision.header !== EXTRA_PASS).length;
const CHIEF_FIELDS = {
  address: isTerminalName,
  createdMs: Number.isSafeInteger,
  pid: isProcessId,
  start: (value) => isString(value) && POSITIVE_WHOLE.test(value),
};
const isChief = (chief) => isObject(chief) && Object.keys(chief).every((key) => CHIEF_KEYS.includes(key))
  && CHIEF_KEYS.every((key) => CHIEF_FIELDS[key](chief[key]));

// The parent and start time of the process `pid`, or undefined where it is gone, is another user's or the platform has
// no /proc. Mirrors the stat parse of `codexProcess` in scripts/lib/process-inspection.mjs; queue.mjs is standalone.
function readProcess(pid) {
  const proc = `/proc/${pid}`;
  let stat;
  try {
    if (statSync(proc).uid !== process.getuid?.()) return undefined;
    stat = readFileSync(join(proc, 'stat'), 'utf8');
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return undefined;
    throw error;
  }
  const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  return { ppid: Number(fields[1]), start: fields[19] }; // Linux proc stat fields 4 and 22, counting from field 3.
}

// Whether `ancestor` is `pid` or one of its parents, followed at most 64 steps and never past pid 1, each read by `processOf`.
function descendsFrom(pid, ancestor, processOf = readProcess) {
  for (let step = 0, current = pid; step <= ANCESTRY_STEPS && current > 1; step += 1) {
    if (current === ancestor) return true;
    current = processOf(current)?.ppid ?? 0;
  }
  return false;
}

// The Chief process running in `address`: Herdr's live terminal record, its foreground not a shell and a descendant of the
// terminal's own process, with that foreground's start time, so a later runtime in the same terminal is told apart.
function provenChief(address) {
  let terminal;
  try {
    terminal = hcTerminal(address);
  } catch (error) {
    const { code, status } = /** @type {NodeJS.ErrnoException & { status?: number }} */ (error);
    throw new Error(`Chief's terminal ${address} could not be read (${code ?? (status ? `terminal read exit ${status}` : 'invalid JSON')})`);
  }
  if (!isObject(terminal) || terminal.state !== 'live') throw new Error(`Chief's terminal ${address} is not live`);
  const { created_ms: createdMs, pid, foreground } = terminal;
  if (!Number.isSafeInteger(createdMs) || !isProcessId(pid) || !isObject(foreground) || !isProcessId(foreground.pid) || !isString(foreground.name)) {
    throw new Error(`Herdr's record of Chief's terminal ${address} does not name its process and foreground`);
  }
  const name = foreground.name.replace(/^-/, '');
  if (INTERACTIVE_SHELLS.has(name)) throw new Error(`no runtime runs in Chief's terminal ${address}: its foreground is the shell ${name}`);
  const start = readProcess(foreground.pid)?.start;
  if (start === undefined || !descendsFrom(foreground.pid, pid)) {
    throw new Error(`the process running in Chief's terminal ${address} cannot be proved to be that terminal's own`);
  }
  return { address, createdMs, pid: foreground.pid, start };
}

// The first folder, from `path` up to the root, that holds a `.git` git would read, or undefined. Git reads a `.git`
// folder without `HEAD` as no repository; one that cannot be looked into throws, so it is refused rather than guessed.
function gitCheckoutAbove(path) {
  let folder = resolve(path);
  for (;;) {
    const marker = join(folder, '.git');
    const stats = lstatSync(marker, { throwIfNoEntry: false });
    if (stats !== undefined && (!stats.isDirectory() || lstatSync(join(marker, 'HEAD'), { throwIfNoEntry: false }) !== undefined)) return folder;
    if (dirname(folder) === folder) return undefined;
    folder = dirname(folder);
  }
}

// Refuses a `home` inside a Git checkout or without an installed queue panel: a window opened there is one no panel reads.
// A refusal quotes only paths, never a caught error or the machine record's problem, which may repeat a credential.
function requireQueueHome(home) {
  const refuse = (fault) => new Error(`${home} ${fault}. ${NOT_A_QUEUE_HOME_ADVICE}`);
  let checkout;
  try {
    // The supplied path and its real one, so a link into or out of a checkout is refused.
    checkout = gitCheckoutAbove(home) ?? gitCheckoutAbove(pathIdentity(home));
  } catch {
    throw refuse('is not a folder that can be checked for a Git checkout');
  }
  if (checkout !== undefined) throw refuse(`is inside a Git checkout: ${checkout} holds .git`);
  const paths = statePaths(home);
  try {
    requireRealFolder(paths.folder);
  } catch {
    throw refuse('has a fabraik-queue that is not a real folder');
  }
  let tag;
  try {
    if (statSync(join(home, 'mods', 'fabraik-queue'), { throwIfNoEntry: false })?.isDirectory()) ({ tag } = readRecord(paths, home));
  } catch {
    // A panel that cannot be read is not an installed one, and `tag` stays unset.
  }
  if (!tag) throw refuse('has no installed queue panel: its mods/fabraik-queue folder is missing, or its fabraik-queue/machine.json is missing or damaged');
}

// The paths of the delegation record and audit, refusing a home that `requireQueueHome` refuses.
function delegationPaths(home) {
  requireQueueHome(home);
  return statePaths(home);
}

// The delegation record: undefined where none was ever written, or throws why it cannot be read, which reads as off.
// A refusal names only a field this code defines, never a key or text of the record, which may hold a credential.
function readDelegation(path) {
  try {
    const stats = lstatSync(path, { throwIfNoEntry: false });
    if (stats === undefined) return undefined;
    const text = readMenuFile(path, DELEGATION_RECORD_MAX, singleLinkMenuStats(path, stats));
    let record;
    try {
      record = JSON.parse(text);
    } catch {
      throw new Error('it is not JSON');
    }
    if (!isObject(record)) throw new Error('it is not a JSON object');
    const keys = record.state === 'off' ? [...DELEGATION_KEYS, 'closedAt'] : DELEGATION_KEYS;
    if (Object.keys(record).some((key) => !keys.includes(key))) throw new Error('it holds a key it may not');
    const { chief } = record;
    if (!isObject(chief)) throw new Error('its chief is missing or invalid');
    if (Object.keys(chief).some((key) => !CHIEF_KEYS.includes(key))) throw new Error('its chief holds a key it may not');
    const valid = {
      format: record.format === 1,
      window: isWindowId(record.window),
      state: record.state === 'on' || record.state === 'off',
      ...Object.fromEntries(CHIEF_KEYS.map((key) => [`chief ${key}`, CHIEF_FIELDS[key](chief[key])])),
      openedAt: Number.isSafeInteger(record.openedAt),
      until: Number.isSafeInteger(record.until),
      closedAt: record.state === 'on' || Number.isSafeInteger(record.closedAt),
    };
    const wrong = Object.keys(valid).find((field) => !valid[field]);
    if (wrong !== undefined) throw new Error(`its ${wrong} is missing or invalid`);
    return record;
  } catch (error) {
    throw new Error(delegationUnread(/** @type {NodeJS.ErrnoException} */ (error).message));
  }
}

function delegationStatus(record) {
  if (record === undefined) return { on: false, why: 'never turned on' };
  if (record.state === 'off') return { on: false, why: `turned off at ${isoTime(record.closedAt)}` };
  if (Date.now() >= record.until) return { on: false, why: `expired at ${isoTime(record.until)}` };
  return { on: true, window: record.window, chief: record.chief.address, until: isoTime(record.until) };
}

// Appends one line to the audit through a descriptor proved to be the single-link regular file `lstat` saw, or a new
// empty one, so a link swapped in between never takes the line. Runs under the write lock in a folder proved real;
// `beforeOpen` runs between the check and the open.
function appendAudit(path, entry, beforeOpen = () => {}) {
  const line = auditLine(entry);
  const bytes = Buffer.byteLength(line);
  if (bytes > AUDIT_LINE_MAX) throw new Error(`the audit line is over ${AUDIT_LINE_MAX} bytes`);
  const seen = lstatSync(path, { throwIfNoEntry: false });
  if (seen !== undefined) {
    if (!seen.isFile()) throw new Error(`${basename(path)} is not a regular file`);
    singleLinkMenuStats(path, seen);
    if (seen.size + bytes > AUDIT_MAX) throw new Error(`${basename(path)} would be over ${AUDIT_MAX} bytes`);
  }
  beforeOpen();
  const fd = openSync(path, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1
        || (seen === undefined ? opened.size !== 0 : opened.dev !== seen.dev || opened.ino !== seen.ino)) {
      throw new Error(`${basename(path)} changed while it was opened`);
    }
    writeSync(fd, line);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

// The audit line `entry` makes, as appendAudit writes it.
const auditLine = (entry) => `${JSON.stringify({ format: 1, ...entry })}\n`;

// Each audit line's fields after `format` and `event`, by event, with their checks. An `answered` line holds its decision
// record; one written before decision records holds its legacy checkpoint and label instead (LEGACY_ANSWERED).
const ANSWERED_SUBJECT = {
  window: isWindowId, at: Number.isSafeInteger, askId: isWindowId, terminal: isTerminalName, repository: isCheckpointPlace,
  worktree: isCheckpointPlace, card: isCardNumber,
};
const isAnswerHash = (value) => isString(value) && SHA256_HEX.test(value);
const AUDIT_EVENTS = {
  opened: { window: isWindowId, chief: isChief, openedAt: Number.isSafeInteger, until: Number.isSafeInteger },
  closed: { window: isWindowId, at: Number.isSafeInteger },
  answered: { ...ANSWERED_SUBJECT, decisions: isDecisionRecord, rationale: isRationale, answer: isAnswerHash },
  withdrawn: { window: isWindowId, askId: isWindowId, at: Number.isSafeInteger },
};
const LEGACY_ANSWERED = {
  ...ANSWERED_SUBJECT, checkpoint: (value) => isString(value) && Object.hasOwn(LEGACY_CHECKPOINTS, value), label: isString, answer: isAnswerHash,
};

// The audit's lines, none where it was never written, or throws why it cannot be read: a link, oversize, an unfinished last
// line or a line that is not one of AUDIT_EVENTS whole; a refusal names the line's number and a field the code defines, never
// the line's own text, a key or a parser message. A legacy `answered` line reads as one decision, its checkpoint
// and label as the header and choice.
function readAudit(path) {
  const unread = (cause) => new Error(`the Chief delegation audit cannot be read: ${cause}`);
  const stats = lstatSync(path, { throwIfNoEntry: false });
  if (stats === undefined) return [];
  let text;
  try {
    text = readMenuFile(path, AUDIT_MAX, singleLinkMenuStats(path, stats));
  } catch (error) {
    throw unread(/** @type {NodeJS.ErrnoException} */ (error).message);
  }
  const lines = text.split('\n');
  if (lines.pop() !== '') throw unread(`line ${lines.length + 1}: it is unfinished`);
  return lines.map((entry, index) => {
    try {
      if (Buffer.byteLength(entry) + 1 > AUDIT_LINE_MAX) throw new Error(`it is over ${AUDIT_LINE_MAX} bytes`);
      let line;
      try {
        line = JSON.parse(entry);
      } catch {
        throw new Error('it is not JSON');
      }
      if (!isObject(line) || line.format !== 1 || !isString(line.event) || !Object.hasOwn(AUDIT_EVENTS, line.event)) throw new Error('it is no audit event');
      const legacy = line.event === 'answered' && !Object.hasOwn(line, 'decisions');
      const fields = legacy ? LEGACY_ANSWERED : AUDIT_EVENTS[line.event];
      if (Object.keys(line).some((key) => key !== 'format' && key !== 'event' && !Object.hasOwn(fields, key))) throw new Error('it holds a key it may not');
      const wrong = Object.keys(fields).find((field) => !fields[field](line[field]));
      if (wrong !== undefined) throw new Error(`its ${wrong} is missing or invalid`);
      if (!legacy) return line;
      if (!LEGACY_CHECKPOINTS[line.checkpoint].includes(line.label)) throw new Error('its label is not one of its checkpoint');
      const { checkpoint, label, ...subject } = line;
      return { ...subject, decisions: [{ header: checkpoint, choice: label }] };
    } catch (error) {
      throw unread(`line ${index + 1}: ${/** @type {NodeJS.ErrnoException} */ (error).message}`);
    }
  });
}

const classA = (why) => new Error(`Chief answers only a Class-B checkpoint, and ${why}`);
// A line of a question that ends on an approval line: APPROVAL_LINE after a space or as the whole line. Mirrored by
// ENDS_ON_APPROVAL_LINE in scripts/lib/owner-menu.mjs.
const ENDS_ON_APPROVAL_LINE = new RegExp(`(?:^| )${APPROVAL_LINE.source.slice(1)}`);
const NO_OPENING = 'the Chief delegation audit holds no opening line for this window';
// Throws NO_OPENING unless `lines`, as readAudit reads them, hold the `opened` line of `window`.
function requireOpening(lines, window) {
  if (!lines.some((line) => line.event === 'opened' && line.window === window)) throw new Error(NO_OPENING);
}

// The questions of `ask` where it is a Class-B checkpoint, or throws why the ask is Class A and stays the owner's: a job's
// question whose every tab is single-choice with distinct labels and string descriptions where it has them, its text free of
// credentials and of control characters but line feeds in the question, and every tab of 2 to 4 options, each headed with a
// CHIEF_KINDS kind or the ask one `B extra pass` or `B simplify` tab alone. Only the exact Claude deferral and testing-gaps
// questions can offer an approval and end on their review line; no line of any other question ends on an approval line. The
// ask carries no version, and its card and checkout are read and plain. Mirrored by `chiefCheckpoint` in
// scripts/lib/owner-menu.mjs, so forwarding, the relay and the job's hook give one verdict.
function checkpointQuestions(ask) {
  if (ask.kind !== 'question' || ask.role === 'coordinator') throw classA('this is no job question');
  const { questions } = ask;
  if (!Array.isArray(questions) || questions.length === 0 || questions.some((q) => q.multiSelect !== false)) {
    throw classA('a tab of this ask is not single-choice');
  }
  const labels = (q) => q.options.map((option) => option.label);
  if (questions.some((q) => q.options.some((option) => option.description !== undefined && !isString(option.description))
      || new Set(labels(q)).size !== q.options.length)) {
    throw classA("a tab's choices are not distinct labels with text descriptions");
  }
  const [first] = questions;
  const line = first.question.split('\n').at(-1).match(APPROVAL_LINE);
  const approval = ask.toolName === 'AskUserQuestion' && ask.role === undefined && questions.length === 1
    && ((first.header === 'Testing gaps' && isDeepStrictEqual(labels(first), [GAPS_LABEL, 'Park the card']))
      || (first.header === 'Deferral' && isDeepStrictEqual(labels(first), [DEFER_LABEL, 'Run one more pass', 'Park the card'])))
    && line?.[1] === ask.card && line?.[5] === 'review';
  const texts = questions.flatMap((q) => [q.header,
    ...q.options.flatMap((option) => [option.label, ...(option.description === undefined ? [] : [option.description])])]);
  if (questions.some(({ question }) => redact(question) !== question || CONTROL_CHARACTER.test(question.replaceAll('\n', '')))
      || texts.some((value) => !isString(value) || redact(value) !== value || CONTROL_CHARACTER.test(value))) {
    throw classA('its text holds a credential or a control character');
  }
  const alone = questions.length === 1 && [EXTRA_PASS, TRIM].includes(questions[0].header);
  if (!approval && !questions.every((q) => (alone || CHIEF_KINDS.includes(q.header)) && q.options.length >= 2 && q.options.length <= 4)) {
    throw classA('a tab is no listed checkpoint kind of 2 to 4 choices, nor the ask one B extra pass or B simplify tab alone');
  }
  if (!approval && questions.some((q) => labels(q).some((label) => OWNER_ONLY_LABELS.includes(label)))) throw classA('a tab offers a choice only the owner makes');
  if ((!approval && questions.some((q) => q.question.split('\n').some((line) => ENDS_ON_APPROVAL_LINE.test(line)))) || ask.version !== undefined || ask.versionUnread !== undefined) {
    throw classA('it carries an approval line or a version');
  }
  if (!isCardNumber(ask.card) || !isCheckpointPlace(ask.repository) || !isCheckpointPlace(ask.worktree) || ask.repositoryUnread !== undefined) {
    throw classA('its card or checkout is unread or not plain');
  }
  return questions;
}

// The decision record of Chief's answer `record` to `ask`, `{ decisions, rationale }`, or throws why not: each tab of the
// ask's checkpointQuestions answered by one of its choices and no text, as its header, its options with any descriptions
// and the choice, and the answer's rationale. Mirrors `chiefCheckpoint` in scripts/lib/owner-menu.mjs.
function chiefCheckpoint(ask, record) {
  const decisions = checkpointQuestions(ask).map((q) => {
    const entry = record.answers[menuQuestionKey(ask, q)];
    if (Object.keys(entry).join() !== 'choices' || entry.choices.length !== 1) throw classA('Chief may pick only one of its choices');
    if (['Testing gaps', 'Deferral'].includes(q.header) && entry.choices[0] !== q.options[0].label) {
      throw classA('Chief may pick only the approving choice');
    }
    const options = q.options.map(({ label, description }) => ({ label, ...(description !== undefined && { description }) }));
    return { header: q.header, options, choice: entry.choices[0] };
  });
  if (!Object.hasOwn(record, 'rationale')) throw new Error(NO_RATIONALE);
  if (!isRationale(record.rationale)) throw new Error(BAD_RATIONALE);
  return { decisions, rationale: record.rationale };
}

// The window `current` where it is on, unexpired at `now()` and the one `record` names, or throws why not.
function openWindow(current, record, now) {
  if (current === undefined || current.state === 'off') throw new Error('delegation is off');
  if (now() >= current.until) throw new Error(`the delegation window expired at ${isoTime(current.until)}`);
  if (current.window !== record.window) throw new Error('the answer names another delegation window than the open one');
  return current;
}

// Chief's terminal `chief.address` as `readTerminal` reads it, or throws unless it is still the live one the window was
// opened with.
function liveChiefTerminal(chief, readTerminal) {
  let terminal;
  try {
    terminal = readTerminal(chief.address);
  } catch (error) {
    const { code, status } = /** @type {NodeJS.ErrnoException & { status?: number }} */ (error);
    throw new Error(`Chief's terminal ${chief.address} could not be read (${code ?? (status ? `terminal read exit ${status}` : 'invalid JSON')})`);
  }
  if (!isObject(terminal) || terminal.state !== 'live' || terminal.created_ms !== chief.createdMs) throw new Error(CHIEF_TERMINAL_CHANGED);
  return terminal;
}

// Whether the terminal at `chief.address`, as `readTerminal` reads it, is the one the window recorded; an unreadable one
// counts as it.
function recordedChiefTerminal(chief, readTerminal) {
  try {
    return readTerminal(chief.address)?.created_ms === chief.createdMs;
  } catch {
    return true;
  }
}

// Throws unless this process runs in the window's Chief terminal `chief.address`, that terminal is still the live one the
// window was opened with, and this process descends from the Chief process, which still has its recorded start time.
function proveChiefCaller(chief, caller, readTerminal, processOf) {
  if (caller !== chief.address) throw new Error(CALLER_NOT_CHIEF);
  liveChiefTerminal(chief, readTerminal);
  if (processOf(chief.pid)?.start !== chief.start || !descendsFrom(process.pid, chief.pid, processOf)) throw new Error(CHIEF_PROCESS_GONE);
}

// Whether the `answered` line `line` of `lines`, as readAudit reads them, was withdrawn.
const withdrawnIn = (lines, line) => lines.some((other) => other.event === 'withdrawn' && other.window === line.window && other.askId === line.askId);

// Whether `lines`, as readAudit reads them, hold CHIEF_EXTRA_PASS_CAP extra passes for `ask`'s job, keyed by its
// repository, worktree and card, that were not withdrawn. No ask or window is left out: this ask's own earlier answer
// counts too.
function extraPassSpent(lines, ask) {
  return lines.filter((line) => line.event === 'answered' && spendsExtraPass(line.decisions) && line.repository === ask.repository
    && line.worktree === ask.worktree && line.card === ask.card && !withdrawnIn(lines, line)).length >= CHIEF_EXTRA_PASS_CAP;
}

// Whether `lines`, as readAudit reads them, hold a trim for `ask`'s job that was not withdrawn. The job is its repository and
// card alone, and no ask or window is left out: this ask's own earlier answer spends the trim too.
function trimSpent(lines, ask) {
  return lines.some((line) => line.event === 'answered' && spendsTrim(line.decisions) && line.repository === ask.repository
    && line.card === ask.card && !withdrawnIn(lines, line));
}

// Throws PAST_CAP where the `ordinary` decisions of an ask from `ask`'s job would take it past CHIEF_DECISION_CAP in
// `window`: its decisions there are counted per question on the unwithdrawn `answered` lines of `lines`, as readAudit reads
// them, for its repository, the main checkout every spelling of its worktree shares, and its card. A delivery that is not
// confirmed still counts.
function requireWithinCap(lines, window, ask, ordinary) {
  const spent = lines.filter((line) => line.event === 'answered' && line.window === window && line.repository === ask.repository
    && line.card === ask.card && !withdrawnIn(lines, line)).reduce((sum, line) => sum + ordinaryDecisions(line.decisions), 0);
  if (spent + ordinary > CHIEF_DECISION_CAP) throw new Error(PAST_CAP);
}

// Roster reads can outlast the question. relayChief rechecks the whole waiting ask under the lock before charging it.
// The hook writes its receipt first, then waits for this result. Neither wait holds the lock.
async function settleChiefApproval({ home, folder, ask, record, approval, shown, writers, relay }) {
  const source = await readerSource(home, 'answer-menu', approval.checkout, { write: true });
  relay();
  const answer = sha256(`${JSON.stringify(record)}\n`);
  const { window, askId } = record;
  let approved = false;
  try {
    const deadline = Date.now() + 30_000;
    while (!menuEntryExists(join(folder, 'end.json'), true) && Date.now() < deadline) await wait(100);
    if (chiefDelivery(home, { terminal: ask.terminal, askId, answer }, false) !== 'delivered') {
      throw new Error('the job did not confirm delivery of this approval answer');
    }
    await writers.deferral('answer-menu', source.folder, [...deferralArgs(approval.line), `--kind=${approval.kind}`, `--shown=${shown}`,
      `--terminal=${ask.terminal}`, `--ask-id=${askId}`, `--window=${window}`, ...source.pair],
    { env: { ...childEnvironment(), HERDR_APP_HOME: home, GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' } });
    approved = true;
  } finally {
    writeJson(join(folder, 'settlement.json'), { window, askId, answer, approved });
  }
}

// Relays Chief's answer `record` to the waiting `ask` in `folder`: outside the lock its class, rationale, window and caller
// are checked, then under the write lock the window and caller again, that the audit holds the window's `opened` line,
// that the ask has no `answered` line in the window, withdrawn or not, so a failed attempt leaves it the owner's, the
// caps of CHIEF_EXTRA_PASS_CAP extra passes, one trim and CHIEF_DECISION_CAP decisions, that its `answered` line is within
// AUDIT_LINE_MAX, that the ask still waits and then the window's end again; the line is appended and only then `answer.json` linked. A failed link appends `withdrawn`.
// The seams `beforeLock`, `beforeAppend` and `beforeLink` run at those steps.
function relayChief({ home, folder, ask, record, verdict, caller, readTerminal, processOf, now, seams }) {
  const { beforeLock = () => {}, beforeAppend = () => {}, beforeLink = () => {} } = seams;
  const paths = statePaths(home);
  proveChiefCaller(openWindow(readDelegation(paths.delegation), record, now).chief, caller, readTerminal, processOf);
  beforeLock();
  requireRealFolder(paths.folder);
  withWriteLock(paths.lock, () => {
    const current = openWindow(readDelegation(paths.delegation), record, now);
    proveChiefCaller(current.chief, caller, readTerminal, processOf);
    const lines = readAudit(paths.audit);
    requireOpening(lines, record.window);
    if (lines.some((line) => line.event === 'answered' && line.window === record.window && line.askId === ask.id)) {
      throw new Error("Chief has already attempted this ask in this window, so it stays the owner's");
    }
    if (spendsExtraPass(verdict.decisions) && extraPassSpent(lines, ask)) throw new Error(EXTRA_PASS_SPENT);
    if (spendsTrim(verdict.decisions) && trimSpent(lines, ask)) throw new Error(TRIM_SPENT);
    requireWithinCap(lines, record.window, ask, ordinaryDecisions(verdict.decisions));
    const bytes = `${JSON.stringify(record)}\n`;
    const answered = { event: 'answered', window: record.window, at: now(), askId: ask.id, terminal: ask.terminal,
      repository: ask.repository, worktree: ask.worktree, card: ask.card, ...verdict, answer: sha256(bytes) };
    if (Buffer.byteLength(auditLine(answered)) > AUDIT_LINE_MAX) throw new Error(`its decision record is over ${AUDIT_LINE_MAX} bytes`);
    if (!stillWaits(home, ask)) throw new Error('the question could not be confirmed as still waiting, so nothing was recorded');
    // The live read can outlast the window.
    openWindow(current, record, now);
    const staged = join(folder, `answer.json.${randomUUID()}.tmp`);
    writeFileSync(staged, bytes, { flag: 'wx' });
    try {
      appendAudit(paths.audit, answered, beforeAppend);
      beforeLink();
      try {
        linkSync(staged, join(folder, 'answer.json'));
      } catch (error) {
        const { code, message } = /** @type {NodeJS.ErrnoException} */ (error);
        let unwithdrawn = '';
        try {
          appendAudit(paths.audit, { event: 'withdrawn', window: record.window, askId: ask.id, at: now() });
        } catch (failure) {
          unwithdrawn = `, and its audited answer could not be withdrawn: ${/** @type {NodeJS.ErrnoException} */ (failure).message}`;
        }
        throw new Error(`${code === 'EEXIST' ? 'it is already answered' : message}${unwithdrawn}`);
      }
    } finally {
      unlinkSync(staged);
    }
  });
}

// Turns the open window `record` off, then audits the close; a close the audit refuses still leaves the window off.
function closeWindow(paths, record) {
  const closedAt = Date.now();
  writeJson(paths.delegation, { ...record, state: 'off', closedAt });
  try {
    appendAudit(paths.audit, { event: 'closed', window: record.window, at: closedAt });
  } catch (error) {
    throw new Error(`Chief delegation is off, but its close was not recorded in the audit: ${/** @type {NodeJS.ErrnoException} */ (error).message}`);
  }
  return closedAt;
}

// Opens a window for the Chief process in `terminal` until `end`; a window already open is closed first.
function delegateOn({ home, terminal, end }) {
  const paths = delegationPaths(home);
  if (process.platform !== 'linux') throw new Error(NEEDS_LINUX);
  const until = ISO_WITH_OFFSET.test(end) ? Date.parse(end) : NaN;
  if (Number.isNaN(until)) throw new Error(`the window's end ${end} is not an ISO 8601 time with an offset, such as 2026-12-15T07:00:00+00:00`);
  const now = Date.now();
  if (until <= now) throw new Error(`the window's end ${isoTime(until)} is not in the future`);
  if (until - now > DELEGATION_WINDOW_MAX_MS) throw new Error(`the window's end ${isoTime(until)} is more than 24 hours ahead`);
  const chief = provenChief(terminal);
  return withWriteLock(paths.lock, () => {
    const current = readDelegation(paths.delegation);
    if (current?.state === 'on') closeWindow(paths, current);
    const window = randomUUID().replaceAll('-', '');
    const openedAt = Date.now();
    try {
      appendAudit(paths.audit, { event: 'opened', window, chief, openedAt, until });
    } catch (error) {
      throw new Error(`the window was not opened, because its audit line could not be written: ${/** @type {NodeJS.ErrnoException} */ (error).message}`);
    }
    const record = { format: 1, window, state: 'on', chief, openedAt, until };
    writeJson(paths.delegation, record);
    return JSON.stringify(delegationStatus(record));
  });
}

/** Turns Chief's delegation window off under the write lock, printing the window and when it closed. */
export function delegateOff({ home }) {
  const paths = delegationPaths(home);
  return withWriteLock(paths.lock, () => {
    const record = readDelegation(paths.delegation);
    if (record === undefined) return JSON.stringify(delegationStatus(record));
    const closedAt = record.state === 'on' ? closeWindow(paths, record) : record.closedAt;
    return JSON.stringify({ on: false, window: record.window, closedAt: isoTime(closedAt) });
  });
}

// What the Coordinator forwards to Chief: the open window and the Class-B ask waiting in `terminal`, printed only where the
// window's Chief terminal is still the live one, its process still the recorded one and below that terminal's own, and,
// under the write lock, the audit holds the window's `opened` line, a `B extra pass` is one of its job's first
// CHIEF_EXTRA_PASS_CAP, a `B simplify` trim is its job's first and the ask's ordinary decisions stay within its job's cap
// in the window, as the audit reads, the window read again once the lock is held; it throws why not, so a Class-A ask, a
// closed window, a replaced Chief, a window the audit never opened, a job whose extra passes or trim are spent or that is
// at its cap, or a lock held past its wait forwards nothing.
function delegateCheck({ home, terminal }) {
  const paths = delegationPaths(home);
  if (process.platform !== 'linux') throw new Error(NEEDS_LINUX);
  const current = readDelegation(paths.delegation);
  const { window, chief } = openWindow(current, { window: current?.window }, Date.now);
  const chiefTerminal = liveChiefTerminal(chief, hcTerminal);
  if (readProcess(chief.pid)?.start !== chief.start || !descendsFrom(chief.pid, chiefTerminal.pid)) throw new Error(CHIEF_PROCESS_GONE);
  const ask = waitingAsk(home, terminal, JSON.parse(waitingMenuJson({ home, terminal })).askId);
  const questions = checkpointQuestions(ask);
  withWriteLock(paths.lock, () => {
    openWindow(readDelegation(paths.delegation), { window }, Date.now);
    const lines = readAudit(paths.audit);
    requireOpening(lines, window);
    if (spendsExtraPass(questions) && extraPassSpent(lines, ask)) throw new Error(EXTRA_PASS_SPENT);
    if (spendsTrim(questions) && trimSpent(lines, ask)) throw new Error(TRIM_SPENT);
    requireWithinCap(lines, window, ask, ordinaryDecisions(questions));
  });
  const checkpoint = questions.map((q) => q.header).join(', ');
  return JSON.stringify({ window, chief: chief.address, terminal, askId: ask.id, card: ask.card, checkpoint });
}

// What the runtime's own receipt proves about the Chief answer `line` audited: `delivered` only where the folder's answer
// still hashes to the audited one and `end.json` holds exactly the keys and values of the receipt of the ask's runtime,
// `taken, delivery unconfirmed` where it was taken without that receipt, `withdrawn` for an attempt whose link failed,
// `not delivered` where the folder does not show the audited answer taken, and `delivery unknown` where the ask's folder
// cannot be read as the Inbox reads it.
function chiefDelivery(home, line, withdrawn) {
  if (withdrawn) return 'withdrawn';
  const folder = menuFolder(home, line.terminal, line.askId);
  const bytes = (name, max) => {
    const path = join(folder, name);
    const stats = lstatSync(path, { throwIfNoEntry: false });
    return stats === undefined ? undefined : readMenuFile(path, max, singleLinkMenuStats(path, stats));
  };
  try {
    const ask = readMenuAsk(line.terminal, line.askId, folder);
    const answer = bytes('answer.json', MENU_ANSWER_MAX);
    if (answer === undefined || sha256(answer) !== line.answer || bytes('taken.json', MENU_ASK_MAX) === undefined) return 'not delivered';
    const end = bytes('end.json', MENU_ASK_MAX);
    const receipt = end === undefined ? undefined : JSON.parse(end);
    const delivered = isHeldMenu(ask) ? heldSentReceipt(ask, receipt, 'chief') : sameEntries(receipt, { reason: 'delivered', via: 'panel' });
    return delivered ? 'delivered' : 'taken, delivery unconfirmed';
  } catch {
    return 'delivery unknown';
  }
}

const CHANGES_MOST = 100;
const CHANGE_TIMEOUT_MS = 30_000;
const CHANGE_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/;
const MERGE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const CHANGE_STATES = {
  MERGED: ({ mergedAt, mergeCommit }) => `merged at ${mergedAt}, commit ${mergeCommit === null ? 'unavailable from GitHub' : mergeCommit.oid}`,
  OPEN: () => 'open, not merged',
  CLOSED: () => 'closed without merging',
};
// A credential form CREDENTIALS does not know, so an audit line may hold it.
const AUTHORIZATION_HEADER = /\bauthorization["']?\s*:/i;
const WITHHELD = 'withheld: it looks like it holds a credential';
const CHECKOUT_UNKNOWN = "unavailable: the job's saved question does not show which checkout it worked in";

// An audited text as one JSON string, its two line separators escaped too, as the audit refuses every other control.
const ledgerText = (text) => (AUTHORIZATION_HEADER.test(text) ? WITHHELD
  : JSON.stringify(text).replace(/[\u2028\u2029]/g, (separator) => `\\u${separator.charCodeAt(0).toString(16)}`));

// Whether `pull` holds every field the ledger reads from it, a merged one its time and its commit or null.
const isChange = (pull) => isObject(pull) && typeof pull.isCrossRepository === 'boolean' && isString(pull.url) && CHANGE_URL.test(pull.url)
  && isString(pull.state) && Object.hasOwn(CHANGE_STATES, pull.state)
  && (pull.state !== 'MERGED' || (isString(pull.mergedAt) && MERGE_TIME.test(pull.mergedAt)
    && (pull.mergeCommit === null || (isString(pull.mergeCommit?.oid) && COMMIT_OPERAND.test(pull.mergeCommit.oid)))));

// The lines of a ledger entry's `change` field: each pull request from the repository's own branch `job/<card>`, read now
// from the GitHub repository `repository`'s origin names, or why they cannot be read, never with `gh`'s own text.
async function cardChange(home, { repository, card }) {
  const unavailable = (why) => [`change: unavailable: ${why}`];
  const named = githubOrigin(home, repository);
  if (named === undefined) return unavailable("the repository folder's origin is not a github.com repository that could be read");
  const from = `change, read from ${named}, where the repository folder points now (the audit does not say which GitHub repository it was then):`;
  const under = (...lines) => [from, ...lines.map((line) => `  ${line}`)];
  let stdout;
  try {
    ({ stdout } = await execFileAsync('gh', ['pr', 'list', '--repo', `github.com/${named}`, '--head', `job/${card}`, '--state', 'all',
      '--limit', String(CHANGES_MOST), '--json', 'url,state,mergedAt,mergeCommit,isCrossRepository'],
    { cwd: home, env: childEnvironment(), timeout: CHANGE_TIMEOUT_MS, maxBuffer: COLLECTOR_MAX_BUFFER, windowsHide: true }));
  } catch (error) {
    const { code } = /** @type {{ code?: unknown }} */ (error);
    if (code === 'ENOENT') return under('unavailable: gh is not installed or not on the PATH');
    if (code === 4) return under('unavailable: gh is not signed in to github.com');
    return under(typeof code === 'number' ? `unavailable: gh failed with exit ${code}` : 'unavailable: gh stopped without an answer');
  }
  let pulls;
  try {
    pulls = JSON.parse(stdout);
    if (!Array.isArray(pulls) || pulls.length > CHANGES_MOST || !pulls.every(isChange)) throw new Error('a required field is broken');
  } catch {
    return under('unavailable: GitHub gave an answer that could not be read');
  }
  // `--head` matches the branch name alone, so a fork's branch of the same name is left out.
  const lines = pulls.filter((pull) => !pull.isCrossRepository).map((pull) => `pull request ${pull.url} ${CHANGE_STATES[pull.state](pull)}`);
  if (pulls.length === CHANGES_MOST) {
    lines.push(`only ${CHANGES_MOST} pull requests were read, so more may exist and whether any of those merged is unknown`);
  }
  return under(...(lines.length === 0 ? [`none found: no pull request from branch job/${card}`] : lines));
}

// The lines of one audited decision in a ledger entry; a legacy line kept no options.
const ledgerDecision = ({ header, options, choice }) => [
  `checkpoint: ${ledgerText(header)}`,
  ...(options === undefined ? ['options shown: unavailable: this answer was recorded before the audit kept options']
    : ['options shown:', ...options.map(({ label, description }) => `  ${ledgerText(label)}${description === undefined
      ? ' (no description)' : `: ${ledgerText(description)}`}`)]),
  `choice picked: ${ledgerText(choice)}`,
];

// The product checkout of the job whose answer `line` audited, or undefined where the records do not prove it. The audited
// repository of a Codex job a Home runs is the Home, and its worktree always has the layout below, so in that layout only a
// saved Codex question that names its product repository proves the project.
function jobCheckout(home, { repository, worktree, card, terminal, askId }) {
  if (worktree !== join(repository, 'worktrees', basename(dirname(worktree)), `job-${card}`)) return repository;
  try {
    const ask = readMenuAsk(terminal, askId, menuFolder(home, terminal, askId));
    return isHeldMenu(ask) && ask.worktree === worktree ? ask.productRepository : undefined;
  } catch {
    return undefined;
  }
}

// The morning ledger of the Chief delegation window `window`, or the newest one in the audit: its header counting the
// recorded answer attempts, then one numbered entry per attempt in audit order, holding the project and its checkout, each
// tab's checkpoint, options and choice, the rationale, the answer's delivery and the card's pull requests, asked once for
// each checkout and card. Where the checkout is unproved, the project, repository and change read unavailable. A `B backlog`
// answer adds a follow-up line pointing to the project's board, or saying it cannot be named. The audit is read whole
// first, so an invalid line prints nothing; an unreadable GitHub still prints every entry.
async function delegateDigest({ home, window }) {
  const paths = delegationPaths(home);
  const lines = readAudit(paths.audit);
  const opened = window === undefined ? lines.findLast((line) => line.event === 'opened')
    : lines.find((line) => line.event === 'opened' && line.window === window);
  if (opened === undefined) throw new Error(window === undefined ? 'no Chief delegation window was ever opened' : `the Chief delegation audit holds no window ${window}`);
  const own = lines.filter((line) => line.window === opened.window);
  const record = own.some((line) => line.event === 'closed') ? undefined : readDelegation(paths.delegation);
  const closedAt = own.find((line) => line.event === 'closed')?.at ?? (record?.window === opened.window && record.state === 'off' ? record.closedAt : undefined);
  const answers = own.filter((line) => line.event === 'answered');
  const count = answers.length === 0 ? 'no recorded answer attempts' : `${answers.length} recorded answer attempt${answers.length === 1 ? '' : 's'}`;
  const header = `Chief delegation window ${opened.window} from ${isoTime(opened.openedAt)} to ${isoTime(opened.until)}`
    + `${closedAt === undefined ? '' : `, closed at ${isoTime(closedAt)}`}: ${count}`;
  const reads = new Map();
  const checkouts = answers.map((line) => jobCheckout(home, line));
  const changes = await Promise.all(answers.map(({ card }, index) => {
    const checkout = checkouts[index];
    if (checkout === undefined) return [`change: ${CHECKOUT_UNKNOWN}`];
    const key = JSON.stringify([checkout, card]);
    if (!reads.has(key)) reads.set(key, cardChange(home, { repository: checkout, card }));
    return reads.get(key);
  }));
  return [header, ...answers.map((line, index) => {
    const withdrawn = own.some((other) => other.event === 'withdrawn' && other.askId === line.askId);
    const checkout = checkouts[index];
    let project = CHECKOUT_UNKNOWN;
    let repository = CHECKOUT_UNKNOWN;
    if (checkout !== undefined) {
      const withheld = AUTHORIZATION_HEADER.test(checkout);
      project = withheld ? WITHHELD : basename(checkout);
      repository = withheld ? WITHHELD : checkout;
    }
    return [
      `${index + 1}. card #${line.card}, answered at ${isoTime(line.at)}`,
      ...[
        `project: ${project}`,
        `repository: ${repository}`,
        ...line.decisions.flatMap(ledgerDecision),
        `rationale: ${line.rationale === undefined ? 'unavailable: this answer was recorded before the audit kept rationales' : ledgerText(line.rationale)}`,
        `answer delivery: ${chiefDelivery(home, line, withdrawn)}`,
        ...changes[index],
        ...(line.decisions.some(({ header }) => header === 'B backlog')
          ? [`follow-up: any card filed on this answer is not recorded here, ${checkout === undefined
            ? 'and its board cannot be named because the project is unavailable' : "so look on the project's board"}`] : []),
      ].map((field) => `   ${field}`),
    ].join('\n');
  })].join('\n\n');
}

const DELEGATE = {
  digest: ({ home, operands: [window] }) => delegateDigest({ home, window }),
  on: ({ home, operands: [terminal, end] }) => delegateOn({ home, terminal, end }),
  off: delegateOff,
  status: ({ home }) => JSON.stringify(delegationStatus(readDelegation(delegationPaths(home).delegation))),
  check: ({ home, operands: [terminal] }) => delegateCheck({ home, terminal }),
};

const COMMANDS = {
  notify: ({ home, operands }) => operands.length === 0 ? notificationTick({ home }) : initializeNotifications({ home }),
  refresh: ({ home, operands: [terminals] }) => refresh({ home, terminals }),
  menus: async ({ home, operands: [terminals] }) => {
    const list = terminals ?? await herdrTerminals();
    const menus = readMenus(home, list);
    let workers;
    try {
      const names = [...readLeadWorkers().keys()];
      if (names.length > 0) workers = names;
    } catch (error) {
      workers = null;
      menus.problems.push(`Worker machines: ${/** @type {Error} */ (error).message}, so their questions were not read`);
    }
    return JSON.stringify({ ...menus, stopped: stoppedJobs(list, menus.items), workers });
  },
  'clear-digest': ({ home }) => clearDigest({ home }),
  act: ({ home, operands: [key, action, version, reply] }) => act({ home, key, action, version, reply }),
  undo: ({ home, operands: [key, action, record] }) => undo({ home, key, action, record }),
  move: ({ home, operands: [key, move, version, place] }) => moveCard({ home, key, move, version, place }),
  report: ({ home, operands: [key] }) => report({ home, key }),
  proof: ({ home, operands: [key, head, identity] }) => proof({ home, key, head, identity }),
  'show-first': ({ home, operands: [key, state, terminals, head, identity, terminal, askId] }) => markCard({ home, key, state, terminals,
    ...(head !== undefined && { release: { version: { head, identity }, ...(terminal !== undefined && { question: { terminal, askId } }) } }) }),
  'waiting-menu': ({ home, operands: [terminal] }) => waitingMenu({ home, terminal }),
  'answer-menu': ({ home, operands: [terminal, askId, , payload, covers, shown] }) => answerMenu({
    home, terminal, askId, payload, covers: covers?.slice(COVERS_FLAG.length), shown: shown?.slice(SHOWN_FLAG.length) }),
  'open-coordinator': ({ home, operands: [repository, runtime] }) => openCoordinator({ home, repository, runtime }),
  delegate: ({ home, operands: [verb, ...rest] }) => DELEGATE[verb]({ home, operands: rest }),
  'settings-read': settingsRead,
  'settings-cap': ({ home, operands: [value], settingsDeadlineMs }) => settingsCap({ home, value, settingsDeadlineMs }),
  'settings-save': ({ home, operands: [repository, ...changes], settingsDeadlineMs }) => settingsSave({
    home, repository, changes: sentChanges(changes, SAVE_KEYS), settingsDeadlineMs }),
  'settings-pull': ({ home, operands: [repository, ...changes] }) => settingsPull({
    home, key: 'settings-pull', repository, args: ['pull', ...sentChanges(changes, PANEL_KEYS)] }),
  'settings-undo': ({ home, operands: [repository, commit] }) => settingsPull({ home, key: 'settings-undo', repository, args: ['undo', commit] }),
  'settings-pulls': ({ home, operands: [repository, ...numbers] }) => settingsPulls({ home, repository, named: numbers.map(Number) }),
  'worker-menus': ({ home, operands: terminals }) => JSON.stringify(workerMenus({ home, terminals })),
  'worker-answer': ({ home, operands: [terminal, askId, digest, generation, , answer] }) => JSON.stringify({
    result: workerAnswer({ home, terminal, askId, digest, generation, answer }) }),
  'remote-wait': async ({ operands: [seen] }) => JSON.stringify(await remoteWait({ seen: jsonObject(seen) })),
  'remote-menus': async ({ operands: names }) => JSON.stringify(await remoteMenus({ names })),
  'remote-answer': async ({ operands: [machine, machineId, terminal, askId, digest, generation, , answer] }) => JSON.stringify({
    result: await remoteAnswer({ machine, machineId, terminal, askId, digest, generation, answer }) }),
};
// The commands that take no `--home`.
const WORKER_COMMANDS = ['worker-menus', 'worker-answer'];

// Each of `changes` as the settings command takes it: a seat change as typed, a project operand as the table sends it.
const sentChanges = (changes, keys) => changes.map((change) => (CHANGE.test(change) ? change : projectOperand(change, keys)));

const isValue = (value) => Boolean(value) && !value.startsWith('--');

// Whether `operands` are what `show-first <key> off` takes: the terminal list, then a whole version or none, then a whole
// question, only after a version, or none.
/** @param {string[]} operands */
function isReleaseOperands([terminals, head, identity, terminal, askId, ...extra]) {
  if (terminals === undefined || terminals.startsWith('-') || extra.length > 0) return false;
  if (head === undefined) return true;
  if (!COMMIT_OPERAND.test(head) || !PROOF_IDENTITY.test(identity ?? '')) return false;
  return terminal === undefined || (MENU_TERMINAL.test(terminal) && !terminal.startsWith('-') && MENU_ASK_ID.test(askId ?? ''));
}

// What each command takes, before `--home <dir>` where it takes that: `refresh` and `menus` an optional terminal list; `act` a key, a
// panel action, a version of 64 lowercase hex and an optional reply, which for a `pick` is its proposal number and
// required; `undo` a `<repository>#<card>` key, an action
// that can be taken back and a non-empty record; `move` a `<repository>#<card>` key, a Board move, a version of
// 64 lowercase hex and, for `place` only, a place number; `report` a `<repository>@<sha>` key, the sha 40 or 64
// lowercase hex; `proof` a `<repository>#<card>` key, a head of 40 lowercase hex and one or more such ids joined by
// commas; `show-first` a `<repository>#<card>` key and `on`, or `off` and the terminal list, after it optionally a head and
// identity as `proof` takes them and after those optionally a terminal name and a 32-hex ask id; `clear-digest` nothing;
// `waiting-menu` a terminal name; `answer-menu` a terminal
// name, a 32-hex ask id, `--answer` with the answer record as JSON, optionally `--covers=<line>` and after it optionally one
// last `--shown=<question>`; `notify` only an optional `--initialize`;
// `open-coordinator` the registered project path and an optional runtime; `delegate` `on` with a terminal name and the window's
// end, `check` with a terminal name, `digest` with an optional 32-hex window id, or `off` or `status` alone;
// `settings-read` nothing; `settings-cap` `off` or a whole number from 1; `settings-save` the registered repository and one
// or more `seat.<runtime>.<seat>.<setting>=<value>` changes whose parts start with no `-`, or project operands of its first
// five keys; `settings-pull` the repository and one or more project operands of all ten keys, no seat; `settings-undo` the
// repository and one commit of 40 lowercase hex; `settings-pulls` the repository and any whole numbers from 1. A project
// operand is `<key>=<value>` with one of the values `PROJECT_VALUES` lists for its key, any other being refused. `worker-menus`
// takes one or more terminal names; `worker-answer` a terminal name, a 32-hex ask id, a digest of 64 lowercase hex, a
// `<pid>:<created_ms>` generation and `--answer` with the answer record as JSON; `remote-wait` a JSON object of machine names to
// whole numbers from 0; `remote-menus` any machine names; `remote-answer` a machine name, that machine's id and what
// `worker-answer` takes.
const OPERANDS = {
  notify: (operands) => operands.length === 0 || (operands.length === 1 && operands[0] === '--initialize'),
  refresh: ([terminals, ...extra]) => !terminals?.startsWith('-') && extra.length === 0,
  menus: ([terminals, ...extra]) => !terminals?.startsWith('-') && extra.length === 0,
  'clear-digest': (operands) => operands.length === 0,
  act: ([key, action, version, ...reply]) => isValue(key) && ACTIONS.includes(action) && SHA256_HEX.test(version ?? '')
    && (action === 'pick' ? reply.length === 1 && POSITIVE_WHOLE.test(reply[0]) : reply.length <= 1),
  undo: ([key, action, record, ...extra]) => CARD_KEY.test(key ?? '') && UNDOABLE.includes(action) && Boolean(record)
    && extra.length === 0,
  move: ([key, move, version, ...place]) => CARD_KEY.test(key ?? '') && MOVES.includes(move)
    && SHA256_HEX.test(version ?? '')
    && (move === 'place' ? place.length === 1 && POSITIVE_WHOLE.test(place[0]) : place.length === 0),
  report: ([key, ...extra]) => REPORT_KEY.test(key ?? '') && extra.length === 0,
  proof: ([key, head, identity, ...extra]) => CARD_KEY.test(key ?? '') && COMMIT_OPERAND.test(head ?? '')
    && PROOF_IDENTITY.test(identity ?? '') && extra.length === 0,
  'show-first': ([key, state, ...extra]) => CARD_KEY.test(key ?? '') && SHOW_FIRST_STATES.includes(state)
    && (state === 'off' ? isReleaseOperands(extra) : extra.length === 0),
  'waiting-menu': ([terminal, ...extra]) => MENU_TERMINAL.test(terminal ?? '') && !terminal.startsWith('-') && extra.length === 0,
  'answer-menu': ([terminal, askId, flag, payload, ...extra]) => MENU_TERMINAL.test(terminal ?? '') && MENU_ASK_ID.test(askId ?? '')
    && flag === '--answer' && isString(payload)
    && extra.length <= 2 && (extra.length === 0 || (extra[0].startsWith(COVERS_FLAG) && !/[\r\n]/.test(extra[0])))
    && (extra.length < 2 || extra[1].startsWith(SHOWN_FLAG)),
  'open-coordinator': ([repository, ...runtime]) => isValue(repository)
    && (runtime.length === 0 || (runtime.length === 1 && COORDINATOR_RUNTIMES.includes(runtime[0]))),
  delegate: ([verb, terminal, end, ...extra]) => {
    if (verb === 'on') return MENU_TERMINAL.test(terminal ?? '') && !terminal.startsWith('-') && isValue(end) && extra.length === 0;
    if (verb === 'check') return MENU_TERMINAL.test(terminal ?? '') && !terminal.startsWith('-') && end === undefined;
    if (verb === 'digest') return (terminal === undefined || MENU_ASK_ID.test(terminal)) && end === undefined;
    return (verb === 'off' || verb === 'status') && terminal === undefined;
  },
  'settings-read': (operands) => operands.length === 0,
  'settings-cap': ([value, ...extra]) => CAP_OPERAND.test(value ?? '') && extra.length === 0,
  'settings-save': ([repository, ...changes]) => isValue(repository) && changes.length > 0
    && changes.every((change) => CHANGE.test(change) || projectOperand(change, SAVE_KEYS) !== undefined),
  'settings-pull': ([repository, ...changes]) => isValue(repository) && changes.length > 0
    && changes.every((change) => projectOperand(change, PANEL_KEYS) !== undefined),
  'settings-undo': ([repository, commit, ...extra]) => isValue(repository) && COMMIT_OPERAND.test(commit ?? '') && extra.length === 0,
  'settings-pulls': ([repository, ...numbers]) => isValue(repository)
    && numbers.every((number) => POSITIVE_WHOLE.test(number) && Number.isSafeInteger(Number(number))),
  'worker-menus': (terminals) => terminals.length > 0 && terminals.every(isJobTerminal),
  'worker-answer': ([terminal, askId, digest, generation, flag, answer, ...extra]) => isJobTerminal(terminal)
    && MENU_ASK_ID.test(askId ?? '') && SHA256_HEX.test(digest ?? '')
    && WORKER_GENERATION.test(generation ?? '') && flag === '--answer' && isString(answer) && extra.length === 0,
  'remote-wait': ([seen, ...extra]) => extra.length === 0
    && Object.entries(jsonObject(seen) ?? { '': null }).every(([name, version]) => MACHINE.test(name) && isDocumentVersion(version)),
  'remote-menus': (names) => names.every((name) => MACHINE.test(name)),
  'remote-answer': ([machine, machineId, terminal, askId, digest, generation, flag, answer, ...extra]) => MACHINE.test(machine ?? '')
    && isValue(machineId) && OPERANDS['worker-answer']([terminal, askId, digest, generation, flag, answer, ...extra]),
};

/** @param {string[]} [argv] @param {{ settingsDeadlineMs?: number }} [options] */
export async function main(argv = process.argv.slice(2), { settingsDeadlineMs = COLLECTOR_TIMEOUT_MS } = {}) {
  const [command, ...rest] = argv;
  const onWorker = WORKER_COMMANDS.includes(command);
  const operands = onWorker ? rest : rest.slice(0, -2);
  const [flag, home] = onWorker ? ['--home', workerHome()] : rest.slice(-2);
  if (!Object.hasOwn(COMMANDS, command) || flag !== '--home' || !isValue(home) || !OPERANDS[command](operands)) {
    console.error(USAGE);
    return 2;
  }
  try {
    const result = await COMMANDS[command]({ home: resolve(home), operands, settingsDeadlineMs });
    if (typeof result === 'number') return result;
    if (typeof result === 'string') console.log(result);
    return 0;
  } catch (error) {
    console.error(`queue: ${oneLine(/** @type {NodeJS.ErrnoException} */ (error).message)}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await main();
}
