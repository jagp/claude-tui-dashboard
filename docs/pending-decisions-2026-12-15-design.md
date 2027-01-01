# Pending claude-tui-dashboard decisions (2026-12-15/16)

The widget engine (atoms manifest, `dashboard.json` v2) is merged into `develop`
(e9e5617). This grill closed every decision still open before a release. In
short: the release is **2.0.0**. The shared contract `statusline-contract.js`
gets an **allowlist of link schemes and `claudectl://` verbs**. A new
**`claudectl://vsexplorer/<path>`** handler verb opens paths in the current VS
Code window. **Spawn** shows its full prompt and refuses shell-significant
characters. Tip links may open **https** without a confirm. A **⚠ mark** shows
when your manifest is being ignored. Activate stops backing up its own
statusline. The **webapp** is hosted as one always-latest page on a subdomain of
your own domain, deployed by this repo's CI on a release tag, in step with the
plugin. No visual was drawn.

## Terms

- **manifest**: the user's `~/.claude/dashboard.json` (version 2), describing
  rows, widgets and atoms. The plugin ships `dashboard.default.json` as the
  fallback. *Avoid:* config, layout file.
- **action**: what clicking a widget does. It is a URI that the bar prints as
  an OSC 8 link (`claudectl://open|copy|spawn`, `file://`, or `https://`).
  *Avoid:* command, click target.
- **tip link**: `claudectl://tip/<prose>/do/<action>`. The link carries a
  hover tooltip. When clicked, it asks before it runs its action through the
  handler. *Avoid:* tooltip link.
- **handler**: `claudectl-handler.ps1`, the Windows protocol handler. It
  receives `claudectl://` clicks and enforces the allowlist. *Avoid:* protocol
  script.
- **vsexplorer**: a new handler verb. It opens a path in VS Code by running the
  VS Code command-line launcher. The path is checked in the same way as for
  `open`. It replaces printing `vscode://` links. *Avoid:* vscode link, vscode
  scheme.

## Why

> "Settle the remaining or pending questions and decisions now that the widget
> engine is merged into develop, so a release can follow."

Before this grill, the open items were spread across the Todoist
"Waiting on Jared" project, the spec header and review notes. Two were
flagged p2 security items, and those must be settled before a release.

## Locked decisions

### Q1 — Which link schemes may a manifest action print?

Today an action **without** a tooltip prints as a plain OSC 8 link with
whatever scheme the manifest names. That bypasses the handler and its
allowlist. Actions **with** a tooltip go through the handler, which accepts
only `claudectl://(open|copy|spawn)/`. The realistic attack path is a manifest
imported from someone else (the webapp has an import box).

**Decision: B.** The contract allowlists only these schemes:
`claudectl://` (Windows), `file://` (other OSes) and `https://`. Any other
scheme makes that atom's action invalid. The atom still prints, but not as a
link. The webapp also warns at import time and names each dropped action.

| Option | User experience | Correctness | Risk | Cost |
|---|---|---|---|---|
| A — allowlist in contract only | good | good | good | good |
| **B — allowlist + webapp import warning** | **good** | **good** | **good** | **good** |
| C — leave open, document trust | mixed | mixed | poor | good |

- **A lost** to B only on feedback. With A, a dropped action makes a click go
  dead silently, and the import warning tells the person why. B is best on
  every axis. The only thing it gives up is exotic schemes such as
  `vscode://`, and nothing in the catalog uses one (Q4 replaces it with a
  verb).
- **C lost**: it leaves a hole that a shared manifest can reach with no
  warning.

The user also asked for a review of the old action-tier docs, with additions
to the allowlist proposed. The result became Q4 (see Verified facts).

### Q2 — Spawn confirmation shows only the directory

`claudectl://spawn/<dir>/prompt/<text>` asks before it starts a new Claude
session, but the confirm dialog shows only the directory. The prompt text
passes `;`, `&` and `|` through to the terminal launch.

**Decision: B.** The dialog shows the full prompt. The handler refuses any
prompt that contains `;`, `&`, `|`, a backtick or a newline. The refusal fails
closed: nothing runs, and the handler says why.

| Option | User experience | Correctness | Risk | Cost |
|---|---|---|---|---|
| A — show prompt, pass as one argument, test every launcher | good | good | mixed | good |
| **B — show prompt, refuse ; & \| ` newline** | **mixed** | **good** | **good** | **good** |
| C — drop the prompt form | poor | good | good | good |

- B's weakest axis is user experience: a prompt that genuinely needs one of
  those characters (for example "fix a | b parsing") is refused.
- **A lost**: it depends on correct escaping for every launcher. Windows
  Terminal treats `;` as its own subcommand separator (see Verified facts), so
  A means escaping `;` for `wt` and testing each launcher. A future launcher
  change could silently reopen the hole, and a missed case fails open.
- **C lost**: it throws away a working feature, including the skill-launch
  buttons the August docs wanted (for example, spawn with `/security-review`).

Implementation notes: the dialog never truncates. A prompt over 500
characters is refused instead, so the person always sees the whole prompt.

**Built 2026-12-16 (feature/security-allowlist), with three refusals added
beyond the decision. Each can be overridden:** a prompt over 500 characters,
a prompt starting with `-` once quotes and control characters are cleaned
away (`claude` would read it as a flag, for example
`--dangerously-skip-permissions`), and a folder containing `;` (Windows
Terminal splits there too). The review also found and fixed two quoting
holes in the launch itself:
- a drive-root folder (`"C:\"`) or a prompt ending in `\` escaped its own
  closing quote under the Windows argv rules;
- the PowerShell fallback treated curly single quotes as quotes, so
  `x’ $(calc) ‘` could close the string.

Tests split the exact command line the way `wt` (CommandLineToArgvW) and
PowerShell (PSParser) do. The two rules (what the
dialog shows and what the filter refuses) live in the handler and must stay
in step.

**Added 2026-12-28, after a security review; can be overridden:** a prompt that
is one plain word is refused (`prompt-is-command`), on Windows too. `claude`
runs a lone word such as `purge` or `update` as a subcommand, so the dialog's
"it will start with this prompt" was not true. `--` in front does not help
(tried). A prompt starting with `/` stays allowed, for the `/security-review`
buttons above: it runs as soon as the person confirms, and the dialog shows it.

### Q4 — What else joins the allowlist?

Q1 settled the scheme allowlist. The question was which additions to make,
drawn from the August docs.

**Decision: B + D.**
- **B:** the contract also checks `claudectl://` verbs and accepts only the
  verbs the handler implements: `open`, `copy`, `spawn`, `tip`, and now
  `vsexplorer`. The contract and the handler read one shared list, so the two
  cannot drift.
- **D:** a new handler verb, `claudectl://vsexplorer/<path>`. It opens the path
  in VS Code through its launcher. **No `vscode://` links at all.** The user
  proposed this ("a modified vscode so it doesn't collide").

| Option | User experience | Correctness | Risk | Cost |
|---|---|---|---|---|
| A — `vscode://file/` prefix only | good | good | mixed | good |
| **B — check claudectl verbs against the handler's list** | **good** | **good** | **good** | **good** |
| C — `http://localhost` / `127.0.0.1` | good | mixed | mixed | good |
| **D — new `claudectl://vsexplorer/<path>` verb** | **good** | **good** | **good** | **mixed** |

- Without B, a manifest can still print `claudectl://anything`, and the
  handler refuses it only after the click.
- D's weakest axis is cost. Each click spawns the VS Code CLI, about a second
  slower than a link VS Code handles itself. It also depends on `code` being
  on PATH, and the handler must say so when it is not. Like every
  `claudectl://` verb, it is Windows-only.
- **A lost** to D: any VS Code extension can register `vscode://<id>/…`, so
  the prefix check is all that stands between a manifest and an extension's
  handler. VS Code also shows its own "allow this link?" prompt. A
  `vscode://` link reaches only VS Code stable, not Insiders or Cursor.
- **C lost**: nothing in the catalog needs it yet (YAGNI). A local server that
  acts on GET requests could also be poked by a click.
- The T1 verbs from the August docs (`focus`, `resume`, `toast`/`speak`,
  `copy?text=`, `apply-config`, `noop`) are features, not allowlist entries.
  Each joins the shared list in the commit that builds it.
- Shared-list mechanics: the handler is PowerShell. The list must either be a
  plain file that both the contract and the handler can read, or be
  duplicated with a test that compares the two copies.

### Q8 — Release version

`plugin.json` says 1.1.0, and the changelog's Unreleased section is all widget
engine. A v1 `dashboard.json` is no longer read, so the bar falls back to the
default.

**Decision: A — 2.0.0.**

| Option | User experience | Correctness | Risk | Cost |
|---|---|---|---|---|
| **A — 2.0.0** | **good** | **good** | **good** | **good** |
| B — 1.2.0 | mixed | poor | mixed | good |

- **B lost**: a customised bar turns back into the default on upgrade, and the
  activate skill has offered v1 `dashboard.json` since 1.0. Because the
  marketplace pins installs to release tags, the version number is the only
  signal people get before an upgrade.

### Q9 — How someone who installed the plugin opens the webapp

`webapp/index.html` lives at the repo root, outside the plugin folder. It
loads the contract by a relative path
(`../plugins/claude-tui-dashboard/statusline/statusline-contract.js`). A
marketplace install copies only the plugin folder, so installers today have
no webapp.

**Decision (user's own words): "just hosted on my own public domain as a web
app."** This is closest to option B, hosting rather than shipping the webapp
in the plugin.

| Option | User experience | Correctness | Risk | Cost |
|---|---|---|---|---|
| A — ship in plugin, activate prints file:// link | mixed | good | good | good |
| **B — hosted, one URL for everyone (chosen, on own domain)** | **good** | **mixed** | **mixed** | **good** |
| C — both | good | mixed | mixed | good |

- B's weakest axes are correctness and risk. The hosted page carries the
  contract it was deployed with, while each installed engine carries its own,
  so version skew is possible. Q11 and Q14 settle how they stay in step.
- **A lost** on user experience: a local file link instead of a friendly
  URL, and nothing to share.
- **C lost**: it doubles the places to keep honest.
- Build consequence: the hosted page must bundle the contract file itself.
  The `../plugins/...` relative path works only in the repo layout. The deploy
  copies the contract next to the page, or rewrites the path at deploy time.

### Q11 — Keeping the hosted webapp and an older installed engine in step

D20 holds only when the webapp and the engine use the same
`statusline-contract.js`.

**Decision: A.** One page, always the latest, showing which plugin version it
is built from. Q14 then removed the activate-time warning that A included, so
the decision is **one always-latest page that states its version**.

| Option | User experience | Correctness | Risk | Cost |
|---|---|---|---|---|
| **A — one always-latest page showing its version** | **good** | **mixed** | **mixed** | **good** |
| B — one page per release under /x.y.z/ plus /latest | mixed | good | good | good |
| C — one page; exported manifests carry a minimum engine version | good | good | mixed | good |

- A's weakest axes are correctness and risk. Someone whose install is a
  release behind can build a manifest their engine rejects. The engine then
  falls back to the default bar, and Q3's ⚠ shows with its reason.
- **B lost** (my recommendation, overridden): several URLs for the person to
  juggle. Because the plugin and the page always release together (Q14), one
  page is enough for anyone who has upgraded.
- **C lost** as a standalone fix: the person learns of the mismatch only after
  the bar falls back. It remains a possible later complement.

## Routine choices

- **Q3 — Showing an ignored manifest: A.** A one-cell mark (⚠) at the start of
  the first row. Its tooltip names the reason (old shape or invalid) and says
  to run the diagnose skill. This mark is engine-added text outside the
  manifest, a small, named exception to D20's no-layout-decisions rule, and
  the spec should say so. A stderr line alone was rejected because Claude Code
  does not show a statusline script's stderr. *Built 2026-12-17 (5b4708c):*
  the tooltip says "old shape" or "invalid", two fixed words, because the
  validator's own reason quotes text from the file. A missing file shows no
  mark.
- **Q5 — Tooltip on an https action: D.** From a tip link, the handler
  re-dispatches `https://` with no confirm. First it checks that the value is
  a well-formed https URL, and it hands that URL to the default browser as a
  URL, never as a bare string that `Start-Process` could treat as a program.
  Opening a browser tab is nothing a web page cannot already do. This keeps
  prose tooltips such as "PR #12: approved" on the PR, CI checks, repository
  and issues widgets. Windows-only. Elsewhere the action stays a plain https
  link.
- **Q6 — vsexplorer behaviour: A.** Reuse the current window (`code -r
  <path>`). A folder is added to the Explorer view. A file opens in a tab and
  is revealed in Explorer. A nonexistent path does nothing, as with `open`.
  *Built 2026-12-17 (8bd567c):* a folder uses `code -a` and a file uses
  `code -r`. `code --help` says `-a` adds a folder to the last active window
  (what option A describes), while `-r` on a folder opens it *as* that
  window's workspace, likely reloading the window and its terminals. Neither
  was run against a live window: whether `-a` also reloads a single-folder
  window is **not yet checked**. A path with `%` is refused, because `code` is `code.cmd` and
  cmd expands `%NAME%` even inside quotes. With no `code` on PATH the handler
  shows one OK dialog.
- **Q7 — Activating twice: A.** Activate recognises its own deployed
  statusline by a marker line in the file and never backs it up. When there is
  no backup, deactivate removes the `statusLine` setting instead of
  "restoring" the dashboard. This fixes installs that predate any marker as
  well. *Built 2026-12-17 (bd4db2f):* the marker is the line
  `// claude-tui-dashboard:deployed-statusline`; a copy from before it is
  recognised by its `claudectl://` text, which every release has and a
  hand-written statusline does not. Deactivate also discards a backup that is
  itself the dashboard.
- **Q10 — Spec calls: all three confirmed (A, B, C).**
  - D18: the catalog is the `CATALOG` constant in `statusline-contract.js`,
    not a separate `contract/catalog.json`.
  - §5: an empty reading blanks only its own atom (ornament included, width
    kept), and labels always print.
  - D20: one function in the contract walks the rows. The engine only adds
    colours and links, and a test checks that engine output equals the
    preview.
  - The spec header is updated.
- **Q12 — Domain and deploy: B.** A subdomain of its own on the user's
  domain, deployed by this repo's CI when a release tag is pushed. The page
  states the tag it was built from. The exact subdomain is not yet named, and
  the deploy itself still needs the user's explicit yes before it is wired or
  run.
  *Built 2026-12-28, the part that needs no address:* `node webapp/build.js`
  makes the folder to host, with the contract beside the page and the plugin
  version on it.
  *Online 2027-01-01, with the user's yes:* the address is
  `claude-tui-dashboard.jagp.me`. Cloudflare Pages is connected to this
  repository and publishes when `main` changes, in place of a CI job on the
  release tag: only a release moves `main`, and no deploy key is kept in the
  repository. Other branches are never published.
- **Q13 — Old Todoist items: close all three.**
  - Usage-window and burn spinners with no data: settled 12-10, when the
    showcase kept the placeholder and hiding became the per-widget
    `hideAbsent` setting.
  - Target pane width: the two-row showcase is 150 and 141 cells, by choice.
    A narrower pane cuts the end of each row, and anyone can narrow their own
    manifest.
  - `feature/add-widget-skill`: archived as the tag `archive/add-widget-skill`
    on 11-23, so the leftover `origin/feature/add-widget-skill` is deleted.
- **Q14 — How activate knows the page is newer:** user's words: "the plugin
  and webapp are always updated in unison, not incrementally." There is no
  `version.json` and no fetch, and activate makes no network request. One
  release ships the plugin and redeploys the page together. The only remaining
  gap is a person who has not upgraded their install yet, and the version the
  page shows is how they notice.

## Verified facts

- **Windows Terminal and `;`**: in `claudectl-handler.ps1`, the spawn branch
  builds `wt -w 0 nt -d "<dir>" claude "<prompt>"`, wrapping the prompt only in
  double quotes. `wt` splits its own command line on `;` into separate
  subcommands (a literal one needs a backslash before it). A prompt such as
  `x; nt cmd` would likely open a second tab running something else. Found by
  reading the code, **not run** to prove it. Q2's refusal of `;` closes it. The
  PowerShell fallback path already quotes safely (a single-quoted string with
  quotes doubled).
- **Handler verbs today**: `open`, `copy`, `spawn`, `tip`. A tip link
  re-dispatches only `^claudectl://(open|copy|spawn)/` after its confirm.
  `open` sends a folder to Explorer, sends a file to Explorer with
  `/select`, and does nothing for a nonexistent path.
- **Catalog actions** (`statusline-contract.js` `CATALOG.actions`):
  - `copy-session-id`: `claudectl://copy/{session.id}`
  - `open-path`: `{workspace.pathUrl}`
  - `open-pr`: `{pr.url}`
  - `open-checks`: `{ci.checksUrl}`
  - `open-repo`: `{workspace.repoUrl}`
  - `open-issues`: `{workspace.repoUrl}/issues`
  - `open-logs`: `{transcript.logsUrl}`
  - `open-base`: `{workspace.baseTarget}`

  The four https ones (PR, checks, repo, issues) are the ones Q5 affects.
- **August action tiers** (`docs/superpowers/specs/2026-08-01-dashboard-possibility-space.md`,
  §1 and §3). The tiers measure build cost, not trust:
  - T0: statusline-only.
  - T1: a new `claudectl://` verb. The verbs imagined were `focus`, `resume`,
    `toast`/`speak`, `copy?text=`, `apply-config` and `noop`.
  - T2: needs a hook.
  - T3: blocked.

  The only non-claudectl, non-https click in those docs is the branch
  control's "open folder in VS Code" (`dashboard-controls-catalog.md`), which
  Q4's `vsexplorer` now covers.
- **Webapp location**: `webapp/index.html` loads the contract by the path
  `../plugins/claude-tui-dashboard/statusline/statusline-contract.js`, which is
  outside the plugin folder.
- **Activate backup rule** (`skills/activate-dashboard/SKILL.md`): it backs up
  to `statusline.js.pre-claudectl.bak` and never overwrites an existing
  backup.
- **Version**: `plugin.json` is 1.1.0. The CHANGELOG Unreleased section is the
  widget engine v2.

## Risks

- **Spawn refusals annoy**: prompts that contain `|` or `;` are refused
  outright. If this bites, revisit Q2 option A (escape for `wt` with a test per
  launcher).
- **vsexplorer needs `code` on PATH**: the handler must report a missing
  launcher clearly rather than fail silently.
- **https from tip links**: Q5's no-confirm path is safe only if URL
  validation is strict and the value is passed as a URL. A sloppy
  `Start-Process <string>` would let a manifest run a program. This needs a
  handler test.
- **Shared verb list across JS and PowerShell**: unless one plain file is read
  by both, the two copies can drift. Guard it with a test that compares them.
- **Version skew for users who have not upgraded**: with one always-latest
  page, someone a release behind can build a manifest that their engine
  rejects. The mitigation is the ⚠ tooltip (Q3) and the version the page
  shows.
- **Deploy pipeline is outward-facing**: wiring CI to publish on a release tag
  must not deploy from ordinary pushes. Nothing deploys without the user's
  explicit yes.
- **Hosted page and contract path**: if the deploy does not bundle
  `statusline-contract.js` beside the page, the hosted page loads nothing.

## Deferred

None. Every question was answered.

## Open threads

- **Q11 option C** (a minimum engine version in exported manifests) was not
  chosen. It is the natural follow-up if version-skew reports appear.
- **The T1 verbs** from the August docs (`focus`, `resume`, `toast`/`speak`,
  `copy?text=`, `apply-config`, `noop`) remain unbuilt ideas. Each joins the
  verb allowlist only when it is built.
- **The ⚠ mark is a D20 exception.** The spec text should name it when Q3 is
  implemented.
