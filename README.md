# claude-tui-dashboard

Statusline and session tooling for [Claude Code](https://code.claude.com).
This repo is a **Claude Code plugin marketplace**; its first plugin,
**claude-tui-dashboard**, turns the status bar into a two-row dashboard where
every destination is a clickable link. You build the bar from atoms (text,
sensor readings and glyphs) in a manifest, or in the included webapp.

```
🏆● ▅ 42%  ⚠ │ 5h 77% 14:40 7d 77%  │ 🔋 4.2%/h → 18:40  │ Σ 96310     $3.42    $2.28/h   ⏱ 1h30m   🔥 4:12  │ dashboard-possibility  🐣 +120  -30
NORMAL 💭 ⚡ 🤖 reviewer     🎨 explanatory │ ⑂ f/dashboard-possibility-space   ↑2  ●3  ✚1     │ 🔗 PR #12     🚦 5/5    │ 📁 [📒] [📜] 12:05
```

- **Medal model badge** (🥉 haiku → 🏆 fable) and **effort dial** (○–★) — the
  ordering reads straight off the glyphs, no legend needed
- **Rate-limit windows** as remaining % with their reset stamps
- **Exact session token count** — raw digits, never abbreviated
- **Clickable everything** (OSC 8, Ctrl/Alt+click): branch folder, PR,
  CI checks, current folder, logs folder, transcript
- **Windows `claudectl://` protocol** so folder links open in Explorer even
  from VS Code's integrated terminal (which hijacks `file://` links);
  macOS/Linux use plain `file://` links

## Install

```
/plugin marketplace add jagp/interface-layer
/plugin install claude-tui-dashboard@interface-layer
/claude-tui-dashboard:activate-dashboard
```

Requirements: Node.js, a hyperlink-aware terminal (Windows Terminal, VS Code,
iTerm2, WezTerm). The Explorer integration is Windows-only; everything else is
cross-platform.

Full details — what each glyph means, how the protocol handler stays
non-destructive, manual install steps — in
[`plugins/claude-tui-dashboard/README.md`](plugins/claude-tui-dashboard/README.md).

## Uninstall

`/claude-tui-dashboard:deactivate-dashboard` restores whatever statusline was live before
install. On Windows, **Settings > Apps > "Claude Control Protocol (claudectl)"**
does the same via the OS-standard flow.

## Customizing

The bar is a manifest: `~/.claude/dashboard.json` when it is valid, else the
shipped `dashboard.default.json`. Build one in the [webapp](webapp/README.md)
or write it by hand; the plugin README explains the format. The badge scales
are glyph sets you can swap. A catalog of ready-made alternative scales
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
webapp/                             the manifest builder page
docs/superpowers/                   design specs and implementation plans
```

## Roadmap

The statusline is display-plus-links by design — Tier 0 of a larger idea: an
interactive, self-designable session dashboard (new-session launcher,
config-driven buttons, Mission Control). The design spec and v1 plan live in
[`docs/superpowers/`](docs/superpowers/).

## License

[MIT](LICENSE)
