# The Queue companion

The companion lets a paired browser or phone read the Inbox of [the queue panel](../SKILL.md#3-install-the-queue-panel):
what waits for you, and its screenshots. It is read-only, so you answer and approve in Herdr. Its pages are plain links.

## Who must not use it

Run the companion only on a computer with one login account: it does not defend against other accounts on the same
computer, and one of them could receive the session of a paired browser or phone.

Do not use it on:

- a computer that is shared, or will be shared;
- a computer that Tailscale allows to use Funnel;
- a computer already using Tailscale Serve or Funnel for anything else;
- a tagged computer in Tailscale;
- anything but Linux.

## What it exposes

The companion listens on `127.0.0.1:27641`. At that address a paired browser on the computer reads the Inbox. Tailscale
Serve carries the same pages over HTTPS to your own Tailscale login, for your phone. Reading needs a paired session.

The companion checks Tailscale when it starts and every 30 seconds, and stops when a check finds anything exposed beyond
its own mapping, finds the Funnel permission or gets no readable answer. A check finds a mistake after it is made and
does not prevent it:

- If someone on this computer mistakenly points a raw Tailscale forward at the companion's port, the Tailscale login
  check does not hold until a later check finds the forward and stops the companion: another person on your Tailscale
  network could cancel a pairing code you just made or use up the pairing tries, but still needs a valid pairing code or
  a paired session to read anything.
- The companion refuses to start when its first check finds that Tailscale allows this computer to use Funnel, and
  stops when a later check finds it, but an undocumented Tailscale command can save a Funnel setting without that
  permission, and it is not known whether Tailscale's servers would then carry the traffic: if a raw Funnel reaches the
  companion's port between two checks, anyone on the internet could cancel a pairing code you just made or use up the
  pairing tries until a later check stops the companion, but still needs a valid pairing code or a paired session to
  read anything.

The companion cannot detect a tunnel made with anything but Tailscale, so never point one at its port.

## Before you start

You need:

- the queue panel installed on this computer, which puts `companion.mjs` in `<Herdr home>/mods/fabraik-queue/`;
- Node.js 26.15.1 or later;
- Tailscale installed and signed in here, and on your phone with the same login;
- systemd.

Run every command in this guide in a terminal outside Herdr. `serve` and `pair` refuse inside a job or a Herdr
terminal, so that an agent session cannot start the companion or read a pairing code by accident.

In each command, replace `<Herdr home>` with the full path, starting with `/`, of the folder Herdr uses:
`HERDR_APP_HOME` where that is set, and `.config/herdr-app` in your home folder otherwise.

## Start the service

Find the full paths of Node and `tailscale`:

```sh
command -v node
command -v tailscale
```

Save this user unit as `~/.config/systemd/user/fabraik-companion.service`. `<node>` is the first path, and
`<folder of tailscale>` is the second path without its final `/tailscale`.

```ini
[Unit]
Description=Fabraik Queue companion

[Service]
ExecStart="<node>" "<Herdr home>/mods/fabraik-queue/companion.mjs" serve --home "<Herdr home>"
Environment="PATH=<folder of tailscale>:/usr/bin:/bin"
Restart=on-failure
RestartSec=30

[Install]
WantedBy=default.target
```

A version manager can move Node when you upgrade it. Edit `ExecStart` when the path changes.

Load and start the unit:

```sh
systemctl --user daemon-reload
systemctl --user enable --now fabraik-companion.service
```

Check that it runs, and read its log:

```sh
systemctl --user status fabraik-companion.service
journalctl --user -u fabraik-companion.service -n 20
```

The status shows `active (running)`, and the log holds this line:

```text
Listening on http://127.0.0.1:27641
```

The service stops when your login session ends, unless lingering is on for your account. Whether to turn lingering on is
your choice, and this guide does not need it.

## Check the certificate setting

HTTPS certificates must already be on for your Tailscale network. Check that Tailscale lists this computer's full name:

```sh
tailscale status --json --peers=false
```

The output holds the name under `CertDomains`, like this:

```json
"CertDomains": ["computer.example.ts.net"],
```

If the name is not there, stop and change nothing. Turning certificates on changes your whole Tailscale network, which
is a separate decision from setting up the companion.

## Add the mapping

Ask what Tailscale exposes of this computer:

```sh
node "<Herdr home>/mods/fabraik-queue/companion.mjs" status --home "<Herdr home>"
```

Continue only when it prints this:

```text
empty
```

On any other answer, stop and change nothing.

**Before you add the mapping:** The first time a computer serves HTTPS through Tailscale, its full Tailscale name, which
is the computer name plus the network name, goes into a public, permanent certificate log. The page and what is on it
stay private. If the name itself is sensitive, stop here and rename the computer first.

```sh
tailscale serve --bg --https=443 --set-path=/ http://127.0.0.1:27641
```

If Tailscale answers `Access denied`, this account may not change Serve. Run the same command again with `sudo` in front.
The guide does not need the lasting operator setting that the message offers, which lets your account change all of
Tailscale's settings on this computer.

If the command asks you to turn a feature on, or shows a link to do so, cancel it and stop.

Run the same `status` command again. It must now print this:

```text
the companion's mapping
```

On any other answer, stop, and remove the mapping as step 2 of "Remove the companion" says.

Change nothing else in Tailscale Serve while the mapping is there, and never run `tailscale serve reset`.

## Pair a browser or a phone

Pair each browser and each phone on its own. Make a code at the computer, with a name of 1 to 40 letters, digits,
spaces, dots, underscores or hyphens:

```sh
node "<Herdr home>/mods/fabraik-queue/companion.mjs" pair "my phone" --home "<Herdr home>"
```

It prints the code in this form:

```text
Pairing code: <12 characters>
It works once, within 5 minutes.
```

Open the address for that device, type the code in capital letters and press **Pair**:

| Device | Address |
|---|---|
| A browser on this computer | `http://127.0.0.1:27641/` exactly, not `localhost` |
| Your phone | `https://<full name>/`, the name under `CertDomains`, such as `https://computer.example.ts.net/` |

- A code lasts 5 minutes, works once and is void after 5 wrong tries. A new `pair` replaces the code before it.
- All devices together get 10 tries a minute.
- A session lasts 30 days from its last use, and works only at the address where it was paired.
- Never put a code in a chat, a file or a screenshot.

## Read the Inbox and open a screenshot

Keep the Inbox open in Herdr, opened from its button beside Files, and best leave it showing. The companion asks it for
each page. While it is hidden, a session that has only changed state can be listed without its question or screenshot,
and the page then says that not everything was read. With Herdr closed, the page gives no list.

The page lists what waits, with a link for each screenshot. Open a screenshot by tapping its link. A screenshot address
that you type or bookmark is refused.

An item has no screenshot when the desktop Inbox draws none, as for a question from another computer. Where Herdr
has not yet confirmed a question, the page says `Herdr has not confirmed that this question still waits.` in place of
its screenshot.

## See and end sessions

List the paired devices:

```sh
node "<Herdr home>/mods/fabraik-queue/companion.mjs" devices --home "<Herdr home>"
```

Each line holds the device's id, name, channel (`desk` for this computer, `tailnet` for Tailscale), the time it was
paired and the time it was last used, with a tab between them. With no device, it prints `No device is paired.`

End one device's session by its id:

```sh
node "<Herdr home>/mods/fabraik-queue/companion.mjs" revoke <id> --home "<Herdr home>"
```

Or end every session and cancel any unused code:

```sh
node "<Herdr home>/mods/fabraik-queue/companion.mjs" revoke all --home "<Herdr home>"
```

## After a panel update

The running service keeps the old code. Restart it after the queue panel is installed again or refreshed:

```sh
systemctl --user restart fabraik-companion.service
```

## Refusals

A command prints `companion:` and the message, `status` prints `unsafe:` and the message, and the browser shows the
message alone. The service's log holds the message that stopped it, and one line for each request, with a short reason
on a refused one.

| Message | Cause | Fix |
|---|---|---|
| The Queue companion runs on Linux only. | The computer is not Linux. | Use a Linux computer. |
| This cannot run inside a job or a Herdr terminal. Use a terminal outside Herdr. | `serve` or `pair` found a job's settings in its environment. | Use a terminal outside Herdr. For the service, list the names it inherits with the command below the table. |
| The pairing code is shown only in a terminal, so that it cannot land in a log. Run this in one. | The output of `pair` is redirected or piped. | Run `pair` directly in a terminal. |
| The Herdr home folder was not found. Check --home or HERDR_APP_HOME. | The folder does not exist. | Give Herdr's folder to `--home`. |
| The fabraik-companion folder or its companion.db is a link. Put the real one in its place. | One of them is a symbolic link. | Replace the link with the real folder or file. |
| The fabraik-companion folder is not a folder, or its companion.db is not a regular file. | Something else has the name. | Move it aside and pair again. |
| The fabraik-companion folder or its companion.db belongs to another account. | Another account owns it, as after a command run with `sudo`. | Give it back to your account. |
| The fabraik-companion folder must have mode 0700 and its companion.db mode 0600. | A mode was changed, as by a restored backup. | `chmod 700 "<Herdr home>/fabraik-companion"` and `chmod 600 "<Herdr home>/fabraik-companion/companion.db"`. |
| The pairing store companion.db is damaged. | The file is not a sound database. | Run `systemctl --user stop fabraik-companion.service`, delete `<Herdr home>/fabraik-companion/companion.db`, run `systemctl --user start fabraik-companion.service` and pair again. |
| The pairing store is busy. Try again. | Another command or request is writing it. | Try again. |
| The pairing store could not be opened or changed. | The file system or the database refused, as on a full disk. | Check the disk and the folder, then try again. |
| No paired device has that id. | `revoke` was given an id that is not listed. | Take the id from `devices`. |
| The companion could not listen on port 27641 of 127.0.0.1. Another program, or another companion, may hold it. | The port is taken. | Stop what holds it. Do not run `serve` by hand while the service runs. |
| The companion answers a forwarded request only from its owner, over HTTPS through Tailscale Serve. | Another Tailscale login, plain HTTP, Funnel, or another forwarder or proxy. | Open the `https` address on a device signed in with your login. |
| This is not the companion's own address. | The address is written another way, such as `localhost`. | Use the exact address under "Pair a browser or a phone". |
| The companion has no such page. | The address has a path the companion does not serve. | Open the address with no path. |
| The companion does not take that method here. | An address was opened that only takes the pairing form. | Open the address with no path. |
| This request did not come from the companion's own page. | A typed or bookmarked link, another site, or a browser that does not say where a request comes from. | Open the address with no path and follow its links. Use a current browser. |
| This browser is not paired, or its session has ended. | No session, an expired or revoked one, or one paired at the other address. | Pair this browser. |
| That pairing code was not accepted. | The code is wrong, used, expired or void, or the tries a minute are used up. | Wait a minute, make a new code and type it in capital letters. |
| No waiting question has that screenshot. | The question ended or changed, or the screenshot file is not the saved one. | Reload the list. |
| Herdr's Inbox did not answer. Open Herdr and show the Inbox. | Herdr is closed, or no Inbox is open. | Open Herdr and show the Inbox. |
| Herdr's Inbox gave an answer that could not be read. Try again. | The panel's answer was unfinished or not understood. | Try again. After a panel update, restart the service. |
| Two Inboxes are open in Herdr. Close one. | Two copies of the Inbox are open. | Close one. |
| The files that carry the Inbox's answer could not be read or changed. | The `fabraik-companion` folder refused a file operation. | Check the folder and the disk. |
| Tailscale allows this computer to use Funnel. Remove the funnel permission for it in your Tailscale access rules, then start the companion again. | Your Tailscale access rules give this computer Funnel. | See below. |
| Tailscale Serve or Funnel has a setting on this computer other than the companion's own. The companion cannot run beside it. | Another Serve or Funnel setting, a raw forward included. | Read it with `tailscale serve status --json`. Keep it and do without the companion here, or remove it yourself if it is a mistake. |
| Tailscale did not answer. Check that it is running on this computer. | Tailscale is stopped, or `tailscale` is not on the `PATH`. | Start Tailscale. For the service, check `PATH` in the unit. |
| Tailscale gave an answer that could not be read. | An answer was incomplete, as before Tailscale reaches its network. | Check that Tailscale is connected, then try again. |
| Tailscale gives no owner login or no name for this computer. A tagged computer cannot run the companion. | The computer is tagged, or not signed in. | Sign in, or use a computer that is not tagged. |
| The companion could not answer this request. | An error the companion does not know. | Restart the service. |

For the service, this prints only the names of a job's settings, never a value. No output means it inherits none:

```sh
systemctl --user show-environment | grep -oE '^(HC_(SESSION|TERMINAL_ID|TERMINAL_SOCKET|SCOPE)|FABRAIK_(COORDINATED_JOB|COORDINATED_COORDINATOR|WORKFLOW_ROOT)|CODEX_THREAD_ID|PRE_APPROVED_RUN_[A-Za-z0-9_]*)='
```

The service tries again every 30 seconds after a refusal, and refuses until the cause is fixed.

**The Funnel permission.** Whether to lift it is your choice. It is set in your Tailscale network's access rules, not on
this computer, and removing it there takes Funnel away from this computer. The rule that turns Funnel on by default
covers every member of the network, so turning Funnel on for another of your computers can stop the companion here until
you limit the permission to that other computer. If you want this computer to keep Funnel, do not use the companion on
it.

## Remove the companion

Take these steps in order. If one fails, note it and still do the rest.

1. End every session and cancel any unused code, which are held in `<Herdr home>/fabraik-companion/companion.db`:

   ```sh
   node "<Herdr home>/mods/fabraik-queue/companion.mjs" revoke all --home "<Herdr home>"
   ```

2. Remove the mapping from Tailscale Serve. Read it with Tailscale's own command, because the companion's `status` names
   a Funnel permission first and hides the mapping:

   ```sh
   tailscale serve status --json
   ```

   Remove it only when the output is exactly this, with your computer's full name:

   ```json
   {
     "TCP": { "443": { "HTTPS": true } },
     "Web": {
       "computer.example.ts.net:443": {
         "Handlers": { "/": { "Proxy": "http://127.0.0.1:27641" } }
       }
     }
   }
   ```

   ```sh
   tailscale serve --https=443 --set-path=/ off
   ```

   If Tailscale answers `Access denied`, run the same command again with `sudo` in front.

   Run `tailscale serve status --json` again. It must print `{}` or `null`. Where the first reading showed anything
   else, leave it as it is and report it. Change nothing else in Serve between the two readings. Removal needs no change
   to your access rules.

3. Stop the service, disable it and delete its unit file, `~/.config/systemd/user/fabraik-companion.service`:

   ```sh
   systemctl --user disable --now fabraik-companion.service
   rm ~/.config/systemd/user/fabraik-companion.service
   systemctl --user daemon-reload
   ```

4. Delete the companion's folder, `<Herdr home>/fabraik-companion`:

   ```sh
   rm -r "<Herdr home>/fabraik-companion"
   ```

The computer's name stays in the public certificate log.
