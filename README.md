# claude-tui-dashboard

Statusline and session tooling for [Claude Code](https://code.claude.com).
This repo is a **Claude Code plugin marketplace**; its first plugin,
**claude-tui-dashboard**, turns the status bar into a two-row dashboard where
every destination is a clickable link. You build the bar from atoms (text,
sensor readings and glyphs) in the webapp, a public web page that works in any
current browser, or in a manifest you write by hand.

```
🏆● ▅ 42%  ⚠ │ 5h 77% 14:40 7d 39%  │ 🔋 4.2%/h → 18:40  │ Σ 96310     $3.42    $2.28/h   ⏱ 1h30m   🔥 4:12  │ dashboard-possibility  🐉 +120  -30
NORMAL 💭 ⚡ 🤖 reviewer     🎨 explanatory │ ⑂ f/dashboard-possibility-space   ↑2  ●3  ✚1     │ 🔗 PR #12     🚦 5/5    │ 📁 [📒] [📜] 12:05
```

- **Medal model badge** (🥉 haiku → 🏆 fable) and **effort dial** (○–★) — the
  ordering reads straight off the glyphs, no legend needed
- **Rate-limit windows** as remaining % with their reset stamps
- **Exact session token count** — raw digits, never abbreviated
- **Clickable everything** (OSC 8, Ctrl/Alt+click): branch folder, PR,
  CI checks, current folder, logs folder, transcript
- **A `claudectl://` click handler on Windows, macOS and Linux**: open a folder,
  copy the session id, start a new session, or open a path in VS Code. It also
  works from VS Code's integrated terminal, which hijacks `file://` links

## Install

```
/plugin marketplace add jagp/interface-layer
/plugin install claude-tui-dashboard@interface-layer
/claude-tui-dashboard:activate-dashboard
```

Requirements: Node.js, a hyperlink-aware terminal (Windows Terminal, VS Code,
iTerm2, WezTerm). Every click works on Windows, macOS and Linux. On Linux,
copying needs `xclip`, `xsel` or `wl-copy`, and clicks that ask first need
`zenity` or `kdialog`; the installer lists what is missing. In WSL, or on a
machine with no desktop, folder links are plain `file://` links.

Full details — what each glyph means, how the protocol handler stays
non-destructive, manual install steps — in
[`plugins/claude-tui-dashboard/README.md`](plugins/claude-tui-dashboard/README.md).

## Uninstall

`/claude-tui-dashboard:deactivate-dashboard` restores whatever statusline was live before
install. On Windows, **Settings > Apps > "Claude Control Protocol (claudectl)"**
does the same via the OS-standard flow. On macOS and Linux the skill also
removes the click handler.

## Customizing

The bar is a manifest: `~/.claude/dashboard.json` when it is valid, else the
shipped `dashboard.default.json`. Build one in the
**webapp** at <https://claude-tui-dashboard.jagp.me/>, a public web page with
nothing to install: start from the default bar, change it, and save the
exported file as `~/.claude/dashboard.json`. It needs plugin version 2.0.0 or
later. You can also write the file by hand; the plugin README explains the format. The badge scales are
glyph sets you can swap. A catalog of ready-made alternative scales
(psychology 😴🙂🤔🧐🤯, caffeine, creature-size,
gemstones, …) plus terminal-rendering caveats:
[`plugins/claude-tui-dashboard/docs/customizing-glyphs.md`](plugins/claude-tui-dashboard/docs/customizing-glyphs.md).

## Repo layout

```
plugins/claude-tui-dashboard/    the installable plugin (single source of truth)
  statusline/                       statusline.js, the shared contract, the default bar, claudectl protocol scripts
  skills/activate-dashboard, skills/deactivate-dashboard  the /claude-tui-dashboard:* skills
  docs/customizing-glyphs.md        glyph sets and alternative scales
  CHANGELOG.md · LICENSE · README.md
webapp/                             source of the public builder page (users open the site, not this folder)
docs/superpowers/                   design specs and implementation plans
```

## Roadmap

The statusline is display-plus-links by design — Tier 0 of a larger idea: an
interactive, self-designable session dashboard (new-session launcher,
config-driven buttons, Mission Control). The design spec and v1 plan live in
[`docs/superpowers/`](docs/superpowers/).

## License

[MIT](LICENSE)
