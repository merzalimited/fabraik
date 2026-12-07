# Inbox

The Inbox is the Fabraik Queue panel's home view. It opens in the panel area of the `fabraik` layout and lists the
sessions that need the owner, then the ones running. Its header holds the Decisions and Floor controls that open the
other views.

## Sub-features

- `inbox.header`: the heading "Inbox", the count of sessions that need you, and the Decisions and Floor controls.
- `inbox.needs`: the "Needs you" list, or "Nobody needs you. N running." when no session waits.
- `inbox.problems`: a problem line for each read that failed, such as "Queue cache unreadable: ..." or "Waiting menus
  unread: ...".

## How to get to it (user POV)

- After the install's switch to the `fabraik` layout, press the Inbox button beside Files in the tab bar. The Inbox
  opens in the panel area at the window's right.
- Close on a Decisions, Floor or Board overlay returns to it.

## Driving it with the private sway seat

Preconditions: the private window from [SKILL.md](../SKILL.md) is launched and installed, the doctor passes, and its
`status` reads layout `fabraik`.

- Open the Inbox: take a fresh `shot`, find "Inbox" in the tab bar's right end, and press it with `swaymsg -s
  $SWAYSOCK seat - cursor set <x> <y>`, `cursor press button1` and `cursor release button1`.
- Read the view: run the identity read-back, then `herdr-app shot $R/inbox/view.png`, logged as `node scripts/run-log.mjs
  <slice>-inbox -- herdr-app shot $R/inbox/view.png`, and look at the picture.
- Frozen observation: the heading "Inbox", the "Decisions" and "Floor" controls, "Needs you" with "Nobody needs you.
  0 running.", since the private core runs no agent, and no problem line. This proves the entry point and the empty
  display only: the Inbox draws the same text before its waiting-menu read returns, so that read is unverified here.
- Failed read: a problem line such as "Queue cache unreadable: ..." or "Waiting menus unread: ..." in place of or above
  "Needs you". That fails the proof even with the header drawn.

## Gotchas

- The private core runs no agent, so "Needs you" is empty by construction. An answer through a waiting menu writes to
  a live session and is unverified here: the run cannot safely meet a waiting agent without starting one against the
  live board.
- "0 running." counts the private core's agents. A higher count means the window is reading another core, so stop.
