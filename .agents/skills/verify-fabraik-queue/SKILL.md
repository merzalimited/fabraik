---
name: verify-fabraik-queue
description: "Drive the Fabraik Queue panel (its Inbox and the Decisions, Floor, Board and Settings views) in a private, headless Herdr window, through the panel's own controls, and capture proof. Use when a change affects the queue panel, its views or their reads, or when the visual verification row sends you here."
---

# Verify the Fabraik Queue panel

The Queue panel is a Herdr mod, so its views are native Herdr views, not a browser page. This skill runs a second,
private Herdr: its own headless compositor, its own herdr-core and its own Herdr home. It installs the panel there and
drives it with pointer and key events on that private display only. The owner's own Herdr window and core are never
sent input, switched, captured or stopped; `herdr-app --skill` forbids pointer and key automation on the person's
real display. The feature map is [features/README.md](features/README.md).

Throughout, `R` is the job's verify folder, `.claude/worklog/<branch>-verify/` in the job worktree. `<run>` is a short
run name of letters, digits, `-`, `_` and `.` only, such as `job52v` for the branch `job/52`: `hc` refuses a session
name holding `/`, and a long name pushes the socket path past the limit Launch step 3 gives. `P` is the private
runtime folder `/run/user/$UID/<run>`. Every command below runs with the private environment unless it says it reads
the owner's. Every pid the run records is written under `$P/pids/`, so no later run reads it, and is stopped
only once its `/proc/<pid>/environ` holds `XDG_RUNTIME_DIR=$P`.

## Launch

1. Read `herdr-app --skill` and `hc --skill` from the installed build. Stop if either no longer says that
   `HERDR_APP_HOME` selects the window and its socket, or that a test core needs its own `HC_SESSION` and XDG paths.
2. Record the owner's state with the owner's environment: `herdr-app status > $R/owner-status-before.json`.
3. Make `P` with mode 700, and stop if it already exists: a folder an earlier run left belongs to that run's Cleanup.
   Then make `P/home`, `P/state` and `P/pids` inside it. The Herdr home must sit at a short path: the window serves its
   control socket at `$HERDR_APP_HOME/herdr-app.sock`, and Linux refuses a socket path over about 108 bytes, so a home
   under the job worktree leaves the window with no socket and `status` fails with "path must be shorter than
   SUN_LEN".
4. Write the private environment to a throwaway `$R/env.sh` and source it in bash for every later command, since
   `compgen` below is a bash builtin:
   - `unset HC_TERMINAL_ID HC_TERMINAL_SOCKET HC_SCOPE DISPLAY WAYLAND_DISPLAY SWAYSOCK`;
   - `unset FABRAIK_COORDINATED_JOB FABRAIK_COORDINATED_COORDINATOR FABRAIK_WORKFLOW_ROOT $(compgen -e PRE_APPROVED_RUN_)`,
     so a drive started from a coordinated job or a pre-approved run reaches the panel as the owner's panel, which
     would otherwise refuse every approval press as the job's own pick;
   - `HC_SESSION=<run>`, `XDG_RUNTIME_DIR=$P`, `XDG_STATE_HOME=$P/state`, where the core keeps its state, and
     `HERDR_APP_HOME=$P/home`;
   - once the compositor is up, `WAYLAND_DISPLAY=$P/wayland-1` and `SWAYSOCK=$P/sway-ipc.<uid>.<pid>.sock`, both
     absolute.
5. Start the compositor: `WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 setsid sway -c $R/sway.conf`, with a
   `sway.conf` holding `output HEADLESS-1 resolution 1600x1000 scale 1`. Record its pid.
6. Build and start the input probe the Drive section describes. `swaymsg -t get_seats` must then show `seat0` with
   `capabilities: 3`, a `wlr_virtual_pointer_v1` and a `wlr_virtual_keyboard_v1`.
7. Start the window with `setsid herdr-app` and record its pid. Ready means `herdr-app status` answers with layout
   `main`. Then `$P/home/layouts/main.json` and the stock `mods/agents`, `mods/tabs` and `mods/spaces` exist, which
   the installer reads. A fresh home opens the Welcome dialog; close it with its own × control.
8. Run the doctor, then install the panel:
   `node scripts/fabraik.mjs herdr <tag> --repository <worktree root>`, with `<tag>` the latest release that
   `gh release list --limit 1` names. It prints `herdr: installed the queue panel from release <tag> ...` and exits 0.
   Its layout switch reaches only the private window. Require private `status` layout `fabraik` with no errors.
   - A job that changes the panel copies the worktree's `src/.agents/herdr/fabraik-queue/` files over
     `$P/home/mods/fabraik-queue/`. It then expects exactly the machine problem "files differ from release <tag>",
     which is not a tracker read failure.

## Doctor

Run it before the install and before every capture; any failure stops the run before it acts and sends it to
Cleanup.

- The driving tools are present: `herdr-app --version`, `hc --version`, `sway --version`, `swaymsg`, `wtype`, `gcc`
  and `wayland-scanner` resolve on the path. A missing one fails the doctor; install it with the system package
  manager, for example `sudo pacman -S sway wtype wayland`.
- The window answering is this run's: private `herdr-app status` answers, and its space and tab differ from the
  owner's recorded ones. The pid recorded at launch has `HERDR_APP_HOME=$P/home` in `/proc/<pid>/environ`.
- The core answering is this run's: private `hc server status` prints a `pid`, and that process's environment holds
  `HC_SESSION=<run>` and `XDG_RUNTIME_DIR=$P`. The command prints no socket path, so the pid stands for it.

## Drive

The headless seat has no input devices, so `swaymsg seat - cursor` and `wtype` reach nothing until a client gives
the seat a pointer and a keyboard. Each run therefore builds a throwaway input probe in `$R/probe/`, never committed:

- a small Wayland client in C that binds `zwlr_virtual_pointer_manager_v1` and `zwp_virtual_keyboard_manager_v1`,
  creates one virtual pointer and one virtual keyboard with an xkb keymap from `libxkbcommon`, and holds both open;
- its protocol files `wlr-virtual-pointer-unstable-v1.xml` and `virtual-keyboard-unstable-v1.xml`, written into
  `$R/probe/`, turned into code with `wayland-scanner client-header` and `private-code`, and built with `gcc ...
  -lwayland-client -lxkbcommon`;
- a refusal before it connects: it exits unless `WAYLAND_DISPLAY` is an absolute path under `$P`, so it can never
  reach the owner's display. Check that refusal once against the owner's `WAYLAND_DISPLAY`.

Never use `ydotool` or anything else that writes kernel input (uinput): it reaches the owner's real display.

- **Press a control:** read its position from the latest private `herdr-app shot`, then
  `swaymsg -s $SWAYSOCK seat - cursor set <x> <y>`, `swaymsg -s $SWAYSOCK seat - cursor press button1` and
  `swaymsg -s $SWAYSOCK seat - cursor release button1`. Press and release at one position; a move between them on a
  Board card starts a drag.
- **Esc:** `wtype -k Escape` with the private environment. It lands while the probe's keyboard is held.
- **Paste:** a paste check needs `wl-copy` on the path, which the doctor does not require. With the private
  environment, put text on the private display's clipboard with `wl-copy '<text>'`, two lines with
  `printf 'first\nsecond' | wl-copy`, or empty it with `wl-copy --clear`, then press an answer box. Send Ctrl+V with
  `wtype -M ctrl v -m ctrl`, Ctrl+Shift+V with `wtype -M ctrl -M shift v -m shift -m ctrl` and Shift+Insert with
  `wtype -M shift -k Insert -m shift`. Select a box's text with `wtype -M ctrl a -m ctrl` and delete it with
  `wtype -k BackSpace`.
- **Read state:** private `herdr-app status` lists open overlays: the Decisions, Floor, Board and Settings views are the
  overlay `fabraik-queue`.
- Wait for a view's read before judging it. An overlay draws its saved read at once and reads the board again as it
  opens. That read has finished when no "Reading" word stands before the header's read time and no
  "Refresh failed: ..." line shows. A capture with that word, or with that line, is no proof. The private install's
  expected "files differ from release <tag>" problem keeps every read from being clean, so each opening reads afresh
  there.

## Evidence

- At each page's proof point, run the doctor's identity checks, then
  `node scripts/run-log.mjs <slice>-<feature> -- herdr-app shot $R/<feature>/view.png` and
  `node scripts/run-log.mjs <slice>-<feature>-status -- herdr-app status`. Look at the picture against the page's
  frozen observation and record what it shows.
- Probe shots taken to read positions are named `$R/probe-*.png` and are not proof.
- Captures stay in `$R`; cleanup never removes them. The Floor and Board show live card titles, including drafts with
  no issue number. Before an image leaves the worklog, inspect it for titles that were never published, local paths
  and account details, and attach only a copy with those obscured.

## Cleanup

Cleanup runs after every run, a stopped or partial one included. Each step checks its own resource and moves on when
that resource was never started or is already gone, so one failed check never skips the others.

1. Close an open view with its own Close control. `herdr-app do overlay.close`, with or without
   `--id fabraik-queue`, answers ok but leaves the `fabraik-queue` overlay open, so it is no cleanup.
2. If private `herdr-app status` answers and the doctor's window check passes, run `herdr-app do app.quit`. It ends
   the private window on Linux, although `herdr-app commands` describes it as macOS-only. Whenever `app.quit` was
   not sent, or the window's pid stays up after it, stop that one recorded pid once its `/proc/<pid>/environ` holds
   `HERDR_APP_HOME=$P/home`.
3. Stop the probe by its recorded pid.
4. If private `hc server status` prints a pid, check that pid's environment, then run `hc server stop` with the
   private environment.
5. Stop the compositor's recorded pid and confirm it has exited, then remove `$P`, which holds the home, the core's
   state and the pid records. Never stop a process by name, and never stop the owner's core or window.
6. Confirm the captures remain under `$R`, and compare the owner's `herdr-app status` with the recorded one. The
   owner may move between tabs during the run; the run sent the owner's window nothing but `status` reads.
