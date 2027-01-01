# Statusline glyph scales

How a glyph atom picks what it prints, and a palette of ordered scales for the
statusline badges. The design rule for every scale: **the ordering must read
straight off the differences between the glyphs**, no legend required (the
"1-2-3-4" test).

## Glyph sets

A glyph atom shows one glyph chosen by a reading. The list it chooses from is
a **glyph set**: a reading to watch (`on`) and an ordered list of `stops`.
There are two ways to name a set.

### A catalog set, by id

The plugin ships sets such as `medal`, `effort`, `gauge`, `tank`, `icon` and
`stage`. Name one and the atom uses it as is. The model badge in the shipped
bar is two catalog atoms:

```json
{ "id": "badge",
  "atoms": [ { "glyph": "medal", "width": 2 },
             { "glyph": "effort", "color": "effort", "width": 1 } ] }
```

`medal` watches `identity.model.tier` and prints 🥉 🥈 🥇 🏆 (🎖️ for a model it
does not know). `effort` watches `identity.effort.level` and prints ○ ◐ ● ◉ ★.
The second atom's `color` names the same set: a set's stops can carry colors,
and `effort` colors its max stop yellow. The catalog lives in
`statusline/statusline-contract.js`; the webapp's glyph palette lists every
set with its glyphs.

### An inline set, written in the manifest

When no catalog set does what you want, write the set in the atom. The shipped
bar uses this for a mark that should disappear along with its reading. The 🤖
before the agent name shows only while an agent is active:

```json
{ "glyph": { "on": "modes.agentShort",
             "stops": [ { "present": true, "glyph": "🤖" },
                        { "glyph": "" } ] },
  "width": 3 }
```

The engine reads `modes.agentShort` and walks the stops in order. The first
stop whose matcher fits wins. `present: true` fits when the reading has any
value. The last stop has no matcher, so it catches everything else and prints
nothing. The atom still reserves its 3 cells, so the row does not shift when
the agent appears.

The matchers are `is` (equals), `atLeast`, `atMost`, `above`, `below`,
`present`, and a nested `on` that checks a different reading. A stop with no
matcher is the fallback; put it last. A stop can carry a `glyph`, a `color`,
or both.

Because a set is just a reading and its stops, an inline set is also how you
swap a scale. This replaces the effort glyphs with the psychology scale from
the catalog below:

```json
{ "glyph": { "on": "identity.effort.level",
             "stops": [ { "is": "low", "glyph": "😴" }, { "is": "medium", "glyph": "🙂" },
                        { "is": "high", "glyph": "🤔" }, { "is": "xhigh", "glyph": "🧐" },
                        { "is": "max", "glyph": "🤯" }, { "glyph": "·" } ] },
  "width": 2 }
```

An emoji is 2 cells wide, so the atom's `width` is 2, not the 1 that the
circle scale needs. If the width is too small the glyph is cut to `…`.

To use any of this, copy `statusline/dashboard.default.json` to
`~/.claude/dashboard.json` and edit the copy, or build the bar in the webapp
and export it. The bar re-renders on the next tick; nothing needs redeploying.

---

Two badges use these scales:

- **Model**: 4 tiers, `haiku · sonnet · opus · fable` (least to most capable).
- **Effort**: 5 stops, `low · medium · high · xhigh · max`
  (`xhigh` = ultracode). A scale needs **five** glyphs, monotonic.

Keep the two badges in **different visual families** so they never blur (they
sit side by side at the start of row 1).

## In use / history

| Badge  | Status   | low / haiku | medium / sonnet | high / opus | xhigh / fable | max | fallback |
| ------ | -------- | :---------: | :-------------: | :---------: | :-----------: | :-: | :------: |
| Effort | **live** |      ○      |        ◐        |      ●      |       ◉       |  ★  |    ·     |
| Model  | **live** |     🥉      |       🥈        |     🥇      |      🏆       |  —  |    🎖️    |
| Model  | retired  |      ▂      |        ▄        |      ▆      |       █       |  —  |    ▁     |

Effort is currently a **text-glyph circle scale** (empty → half → full → double →
star), mirroring the model-picker UI. Model moved from a block-height scale
(`▂▄▆█`) to the medal ladder (`🥉🥈🥇🏆`).

---

## Alternative effort scales (5 stops)

Ordered `low → medium → high → xhigh → max`.

| Theme                           | low | medium | high | xhigh | max | The idea                                                                                                                        |
| ------------------------------- | :-: | :----: | :--: | :---: | :-: | ------------------------------------------------------------------------------------------------------------------------------- |
| **Psychology** (cognitive load) | 😴  |   🙂   |  🤔  |  🧐   | 🤯  | asleep → relaxed → pondering → scrutinizing → mind‑blown. On‑the‑nose for "how hard is it thinking."                            |
| **Caffeine**                    | 🥛  |   🍵   |  ☕  |  🥤   | ⚡  | milk → tea → coffee → energy drink → jolt. Effort = stimulant dose.                                                             |
| **Spiciness / heat**            | 🧊  |   🌡️   |  🌶️  |  🔥   | 🌋  | ice → warm → chili → fire → volcano. Effort = temperature.                                                                      |
| **Age / wisdom**                | 👶  |   🧒   |  🧑  |  🧓   | 🧙  | baby → child → adult → elder → sage. Effort = accumulated mastery.                                                              |
| **Robotic escalation**          | 🔩  |   🤖   |  🦾  |  🧠   | 🛸  | bolt → robot → bionic → cognition → transcendent AI.                                                                            |
| **Love / warmth**               | 🤍  |   💛   |  🧡  |  ❤️   | 💖  | color‑temperature scale of hearts, ending sparkling. (`❤️‍🔥` burning‑heart is a punchier max but is a ZWJ sequence — see caveats.) |
| **Weather / storm energy**      | 🌤️  |   ⛅   |  🌧️  |  ⛈️   | 🌪️  | fair → cloudy → rain → thunderstorm → tornado. Effort = atmospheric energy.                                                     |
| **Velocity / propulsion**       | 🚶  |   🚲   |  🚗  |  ✈️   | 🚀  | walk → bike → car → plane → rocket. Effort = speed/power.                                                                       |
| **Moon (waxing)**               | 🌑  |   🌒   |  🌓  |  🌔   | 🌕  | clean 5‑step fill — but geometrically the _same family_ as the live circle scale, so low novelty. Listed for completeness.       |

### Text-glyph scales (width‑safe, no emoji rendering risk)

Same monospace family as the live effort scale — safest across terminals.

| Theme              | low | medium | high | xhigh | max | The idea                             |
| ------------------ | :-: | :----: | :--: | :---: | :-: | ------------------------------------ |
| **Circles** (live) |  ○  |   ◐    |  ●   |   ◉   |  ★  | empty → half → full → double → star. |
| **Bars / height**  |  ▁  |   ▃    |  ▅   |   ▇   |  █  | rising block — reads as a gauge.     |
| **Braille fill**   |  ⠁  |   ⠃    |  ⠇   |   ⠧   |  ⠿  | dots filling a cell, densest = max.  |
| **Shade blocks**   |  ░  |   ▒    |  ▓   |   █   | ⬛  | increasing ink density.              |

---

## Alternative model scales (4 tiers)

Ordered `haiku → sonnet → opus → fable`. (The live scale is medals.) To use one,
write an inline set on `identity.model.tier` with an `is` stop for each tier
and a fallback, the same way as the effort example above.

| Theme                                    | haiku | sonnet | opus | fable | The idea                                                                                                     |
| ---------------------------------------- | :---: | :----: | :--: | :---: | ------------------------------------------------------------------------------------------------------------ |
| **Medals** (live)                        |  🥉   |   🥈   |  🥇  |  🏆   | bronze → silver → gold → trophy; a self‑ordering ranking.                                                    |
| **Creature size**                        |  🐁   |   🐇   |  🦊  |  🐘   | bigger animal = more capable model.                                                                          |
| **Literary form** (plays on the _names_) |  🍃   |   📜   |  🎼  |  📖   | haiku (tiny poem) → sonnet (scroll) → opus (grand score) → fable (tale). Semantic to what each name _means_. |
| **Gemstones**                            |  🪨   |   🔶   |  🔷  |  💎   | rock → amber → sapphire → diamond; increasing value.                                                         |
| **Celestial**                            |  ✨   |   ⭐   |  🌟  |  ☀️   | spark → star → glowing star → sun; increasing luminosity.                                                    |
---

## Rendering caveats

- **Avoid ZWJ sequences** for badges: `❤️‍🔥` (burning heart), `🧑‍🦱`, `🏳️‍🌈`, etc.
  join multiple codepoints with a zero‑width joiner and can split into two
  glyphs or tofu under ConPTY / Windows Terminal. Prefer single‑codepoint
  emoji. (The live glyphs `🥇 📒 📜 🔗 🚦` are all confirmed working here.)
- **Variation‑selector emoji** (those needing `U+FE0F` to render in color —
  `🌡️ ⛅ 🌤️ ❤️`) usually work but occasionally render narrow/monochrome in
  older terminals. Test before shipping.
- **Width**: emoji are double‑width. The model badge is already emoji; if
  effort goes emoji too, row 1 opens with two emoji (e.g. `🥇🤯`), so give the
  effort atom a `width` of 2 instead of 1, or the glyph is cut to `…`.
  Text‑glyph effort keeps the badge to one emoji and one narrow glyph.
- **Keep the families distinct** — don't pair, say, medals (model) with moon
  circles (effort) that echo the medal shapes; the two badges should be
  instantly separable.

---

**Recommendation:** for the clearest "how hard is it working" read, the
**Psychology** scale (`😴🙂🤔🧐🤯`) is the most literal; **Caffeine** and
**Spiciness** are strong runners‑up. If width‑safety matters most, stay on a
text‑glyph scale (**Bars** `▁▃▅▇█` reads as a gauge and pairs cleanly with the
emoji model medals).
