/* ============================================================
   STATUSLINE CONTRACT: the one copy of the widget-engine v2 rules.
   Pure functions only: no DOM, no file system, no Node built-ins.

   Loaded twice, written once:
     - the statusline engine: statusline.js require()s this file,
       which is deployed beside it (~/.claude/statusline-contract.js)
     - the webapp: webapp/index.html loads it with a <script> tag
   so the webapp's preview and the real statusline cannot drift.
   Tested against the shared example files in
   plugins/claude-tui-dashboard/contract/ by
   plugins/claude-tui-dashboard/tests/engine.tests.js.

   Spec: docs/superpowers/specs/2026-11-22-widget-engine-lean.md
     cellWidth / fitText ...... lean §5 and §5.1
     layoutRow / rowWidth ..... lean §4
     resolveWidget ............ lean §5 + August §5.3 templates
     validateManifest ......... manifest.vectors.json reasons
     toManifest / fromManifest  the editor's model <-> the file
     CATALOG / readingOf / formatValue / suggestedWidth / glyphSetOf
                               lean D14, D15, D18 (atoms)

   A classic script, not an ES module: module scripts refuse to
   load from file://, and the webapp can be opened from disk.
   ============================================================ */
"use strict";
/* Copied from contract/cell-width.vectors.json ("eastAsianWide").
   The engine test asserts this copy equals the file. */
const EAST_ASIAN_WIDE = [[4352,4447],[11904,12350],[12353,13311],[13312,19903],[19968,40959],[40960,42191],[44032,55203],[63744,64255],[65072,65103],[65280,65376],[65504,65510],[131072,196605],[196608,262141]];

/* ---------- the catalog (lean D14, D15, D18) ----------
   What the manifest's atoms may name, kept in this one file:
     glyphSets   id -> { on: "<sensor>.<reading>", stops: [...] }; the old
                 ramps (August §5.4 matchers), now shared and read by full name.
                 `heat` and `on` and `open` meant different sets in different
                 widgets, so they are split: context-heat / burn-heat,
                 thinking-on / fast-on, transcript-open / workspace-open.
     ornaments   "<sensor>.<reading>" -> { before?, after? }: the mark a value
                 atom prints around its reading (never on text that has it).
     widths      "<sensor>.<reading>" -> suggested cells, ornament included,
                 only where the sample's own width would be too narrow.
     actions     the click templates, named for the webapp's button.
     separators  the row separator types. */
const CATALOG = {
  glyphSets: {
    medal: { on: "identity.model.tier", stops: [
      { is: "haiku", glyph: "🥉" }, { is: "sonnet", glyph: "🥈" }, { is: "opus", glyph: "🥇" },
      { is: "fable", glyph: "🏆" }, { glyph: "🎖️" } ] },
    effort: { on: "identity.effort.level", stops: [
      { is: "low", glyph: "○" }, { is: "medium", glyph: "◐" }, { is: "high", glyph: "●" },
      { is: "xhigh", glyph: "◉" }, { is: "max", glyph: "★", color: "yellow" }, { glyph: "·" } ] },
    gauge: { on: "context.used", stops: [
      { atLeast: 80, glyph: "█" }, { atLeast: 60, glyph: "▇" }, { atLeast: 40, glyph: "▅" },
      { atLeast: 20, glyph: "▃" }, { glyph: "▁" } ] },
    "context-heat": { on: "context.usable", stops: [
      { atLeast: 90, color: "red" }, { atLeast: 70, color: "yellow" }, { color: "green" } ] },
    "burn-heat": { on: "burn.rate", stops: [
      { on: "burn.dryBeforeReset", is: true, color: "red" }, { atLeast: 15, color: "yellow" }, { color: "green" } ] },
    warn: { on: "context.trap", stops: [ { is: true, glyph: "⚠", color: "yellow" } ] },
    na: { on: "windows.count", stops: [ { is: 0, label: "usage n/a" } ] },
    fuel: { on: "windows.remaining", stops: [
      { atMost: 20, color: "red" }, { atMost: 45, color: "yellow" }, { color: "green" } ] },
    tank: { on: "burn.dryBeforeReset", stops: [
      { is: true, glyph: "🪫", say: ["RUNS-DRY-BEFORE-RESET", "{burn.resetAt}"] }, { glyph: "🔋" } ] },
    spend: { on: "cost.rate", stops: [
      { atLeast: 6, color: "red" }, { atLeast: 2.5, color: "yellow" }, { color: "green" } ] },
    clock: { on: "cost.wallMs", stops: [ { atLeast: 60000, label: "⏱ {cost.wall}" } ] },
    icon: { on: "cache.state", stops: [ { is: "warm", glyph: "🔥" }, { glyph: "🧊", color: "dim" } ] },
    hurry: { on: "cache.leftMs", stops: [ { below: 60000, color: "yellow" }, { color: "green" } ] },
    vimc: { on: "modes.vim", stops: [
      { is: "INSERT", color: "green" }, { is: "VISUAL", color: "magenta" }, { color: "dim" } ] },
    "thinking-on": { on: "modes.thinking", stops: [ { is: true, glyph: "💭" } ] },
    "fast-on": { on: "modes.fast", stops: [ { is: true, glyph: "⚡" } ] },
    stage: { on: "pet.level", stops: [
      { is: 1, glyph: "🥚" }, { is: 2, glyph: "🐣" }, { is: 3, glyph: "🐥" }, { is: 4, glyph: "🦕" }, { glyph: "🐉" } ] },
    face: { on: "pet.mood", stops: [
      { is: "frazzled", label: "(x_x)" }, { is: "worried", label: "(o_o;)" }, { is: "busy", label: "(>w<)" }, { label: "(^-^)" } ] },
    mark: { on: "stale.frozen", stops: [
      { is: true, label: "{stale.stamp}*", color: "yellow" }, { label: "{stale.stamp}", color: "dim" } ] },
    state: { on: "git.clean", stops: [ { is: true, glyph: "✔", color: "green", label: "clean" } ] },
    chip: { on: "workspace.wtChip", stops: [ { is: true, label: "📂 {workspace.wtName}" } ] },
    review: { on: "pr.reviewState", stops: [
      { is: "approved", color: "green" }, { is: "changes_requested", color: "red" },
      { is: "draft", color: "dim" }, { is: "pending", color: "yellow" } ] },
    ci: { on: "ci.fail", stops: [
      { above: 0, color: "red" }, { on: "ci.pending", above: 0, color: "yellow" }, { color: "green" } ] },
    has: { on: "workspace.repoUrl", stops: [ { present: true, label: "🐛 issues" } ] },
    here: { on: "workspace.path", stops: [ { present: true, label: "📁 cwd" } ] },
    "transcript-open": { on: "transcript.logsUrl", stops: [ { present: true, glyph: "📒" } ] },
    "workspace-open": { on: "workspace.baseTarget", stops: [ { present: true, glyph: "🌳" } ] }
  },
  ornaments: {
    "context.percent": { after: "%" },
    "context.used": { after: "%" },
    "context.remaining": { after: "%" },
    "windows.remaining": { after: "%" },
    "windows.used": { after: "%" },
    "burn.rateText": { after: "%/h" },
    "burn.sevenDayUsed": { after: "%" },
    "cost.apiShare": { after: "%" }
  },
  widths: {
    "context.percent": 4,        /* 100% */
    "context.used": 4,
    "context.remaining": 4,
    "windows.used": 4,
    "burn.sevenDayUsed": 4,
    "cost.apiShare": 4,
    "windows.remaining": 4,      /* 100% */
    "burn.rateText": 7,          /* 10.0%/h or 9999%/h */
    "cost.usd": 8,               /* $9999.99 */
    "cost.wall": 6,              /* 99h59m */
    "tokens.total": 9,           /* under a billion */
    "session.name": 21,
    "windows.resetStamp": 11     /* 12/31 23:59 */
  },
  actions: [
    { id: "copy-session-id", name: "Copy session id", template: "claudectl://copy/{session.id}" },
    { id: "open-path", name: "Open folder", template: "{workspace.pathUrl}" },
    { id: "open-pr", name: "Open pull request", template: "{pr.url}" },
    { id: "open-checks", name: "Open CI checks", template: "{ci.checksUrl}" },
    { id: "open-repo", name: "Open repository", template: "{workspace.repoUrl}" },
    { id: "open-issues", name: "Open issues", template: "{workspace.repoUrl}/issues" },
    { id: "open-logs", name: "Open logs folder", template: "{transcript.logsUrl}" },
    { id: "open-base", name: "Open base branch", template: "{workspace.baseTarget}" }
  ],
  separators: { space: { text: " ", width: 1 }, pipe: { text: " │ ", width: 3 } }
};
const DEFAULT_SEPARATORS = CATALOG.separators;  /* alias until the atoms plan's Task 2 removes it */
const DEFAULT_PLACEHOLDER = { frames: ["◐", "◓", "◑", "◒"], color: "dim" };
const DEFAULT_BUDGET = 78;
const FALLBACK_SEPARATOR = { text: " ", width: 1 }; /* row names a type that doesn't exist */
const TOOLTIP_MAX = 1000;
const SEGMENTER = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const deepCopy = value => JSON.parse(JSON.stringify(value));
const isPositiveInteger = value => Number.isInteger(value) && value > 0;
/* own key only: a manifest name like "constructor" must not find Object.prototype */
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/* ---------- cell width (lean §5.1) ----------
   1. strip escape sequences: OSC (ends in BEL or ESC \), then CSI
   2. split into graphemes (what the eye sees as one character)
   3. add up each grapheme's cells: 2, 1 or 0 */
function stripAnsi(text) {
  return String(text)
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")  /* OSC 8 links and friends */
    .replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "");       /* CSI: colors, cursor moves */
}

function isEastAsianWide(codePoint) {
  return EAST_ASIAN_WIDE.some(([start, end]) => codePoint >= start && codePoint <= end);
}

/* One grapheme's cells:
   - emoji presentation, a flag letter, or a VS16 (U+FE0F) anywhere -> 2
   - first code point East Asian Wide/Fullwidth                    -> 2
   - only zero-width code points (marks, ZW space/joiners, VS)     -> 0
   - anything else                                                 -> 1 */
function graphemeWidth(grapheme) {
  if (/\p{Emoji_Presentation}|\p{Regional_Indicator}|️/u.test(grapheme)) return 2;
  if (isEastAsianWide(grapheme.codePointAt(0))) return 2;
  if (/^[\p{M}​-‍︀-️]+$/u.test(grapheme)) return 0;
  return 1;
}

function graphemes(text) {
  return Array.from(SEGMENTER.segment(String(text)), part => part.segment);
}

function cellWidth(text) {
  return graphemes(stripAnsi(text)).reduce((total, grapheme) => total + graphemeWidth(grapheme), 0);
}

/* ---------- exact width (lean §5, D7) ----------
   fits:     pad on the right with spaces up to `width`
   too wide: keep whole graphemes while they fit in width - 1 cells,
             add "…", then pad (a space fills the gap left by a cut
             through a 2-cell grapheme) */
function fitText(text, width) {
  const fitted = fitParts(text, width);
  return fitted.content + " ".repeat(fitted.padding);
}

/* The same fit, with the content and the padding kept apart: the engine
   colors and links the content only, then appends the padding bare. (The
   padding can't be found by trimming: a label may end in a real space.)
   Returns { content, padding, cut }: cut = the text was too wide, and
   content is then `kept` (a prefix of text) + "…". */
function fitParts(text, width) {
  const plain = String(text);
  const total = cellWidth(plain);
  if (total <= width) return { content: plain, padding: width - total, cut: false };
  let kept = "", used = 0;
  for (const grapheme of graphemes(plain)) {
    const cells = graphemeWidth(grapheme);
    if (used + cells > width - 1) break;
    kept += grapheme;
    used += cells;
  }
  return { content: kept + "…", padding: width - used - 1, cut: true };
}

/* ---------- layout (lean §4) ----------
   Widgets on a row go in slot order; ties keep file order.
   Between neighbours print the right-hand widget's `sep` if that type
   exists, else the row's `separator`. Nothing before the first widget
   or after the last. */
function sortRowWidgets(defs) {
  return defs
    .map((def, index) => ({ def, index }))
    .sort((left, right) => left.def.slot - right.def.slot || left.index - right.index)
    .map(entry => entry.def);
}

function separatorBefore(def, rowDef, separators) {
  const types = separators || DEFAULT_SEPARATORS;
  if (def.sep && hasOwn(types, def.sep)) return types[def.sep];
  return hasOwn(types, rowDef.separator) ? types[rowDef.separator] : FALLBACK_SEPARATOR;
}

/* items: [{ def, text }] already sorted, text already exactly def.width cells */
function layoutRow(rowDef, items, separators) {
  return items
    .map((item, index) => (index === 0 ? "" : separatorBefore(item.def, rowDef, separators).text) + item.text)
    .join("");
}

/* Row width from declared widths alone (layout never depends on content):
   Σ widget widths + Σ widths of the separators actually printed. */
function rowWidth(rowDef, defs, separators) {
  return sortRowWidgets(defs).reduce((total, def, index) =>
    total + def.width + (index === 0 ? 0 : separatorBefore(def, rowDef, separators).width), 0);
}

/* ---------- templates (August §5.3) ----------
   A template is a string with {placeholders}:
     {glyph}            the widget's resolved glyph
     {@ramp} {@ramp.x}  a field of a ramp's needle: the first stop whose
                        matcher holds (August §5.4; see `needle` below).
                        Engine and webapp preview both match for real.
     {alias.reading}    a reading of a bound sensor (lean §3)
     {reading}          with exactly one bound sensor, reads that sensor
                        (the shorthand the August §9 examples use)
   If any placeholder in a unit resolves to null/undefined/"", the whole
   unit is dropped; fillTemplate signals that by returning null. */
function boundSensors(def) {
  if (def.sensors && typeof def.sensors === "object") return def.sensors;  /* alias -> sensor id */
  if (typeof def.sensor === "string") return { [def.sensor]: def.sensor };  /* shorthand */
  return {};
}

function readPath(root, path) {
  return path.reduce((node, key) => (node === null || node === undefined ? undefined : node[key]), root);
}

/* A reading by name: "alias.path" reads that bound sensor; with exactly
   one bound sensor a bare "path" reads it. Templates and ramps share this. */
function readReading(name, scope) {
  const path = String(name).split(".");
  if (hasOwn(scope.data, path[0])) return readPath(scope.data[path[0]], path.slice(1));
  if (scope.single !== undefined) return readPath(scope.single, path);
  return undefined;
}

function lookup(name, scope) {
  if (name === "glyph") return scope.glyph;
  if (name.charAt(0) === "@") {
    const [rampId, field] = name.slice(1).split(".");
    return needleField(rampId, field || "glyph", scope);
  }
  return readReading(name, scope);
}

/* ---------- ramps (August §5.4) ----------
   A ramp reads one reading (`on`) and walks its stops in order; the first
   stop whose matcher holds is the needle. A stop may name its own `on`
   (burn's heat ramp reads two readings). A stop with no matcher is the
   catch-all. No match -> every reference to the ramp resolves empty. */
const MATCHERS = {
  is:      (value, want) => value === want,
  isNot:   (value, want) => value !== want,
  present: (value, want) => (value !== undefined && value !== null && value !== "") === want,
  below:   (value, want) => typeof value === "number" && value < want,
  atMost:  (value, want) => typeof value === "number" && value <= want,
  atLeast: (value, want) => typeof value === "number" && value >= want,
  above:   (value, want) => typeof value === "number" && value > want
};

function stopMatches(stop, ramp, scope) {
  const matcher = Object.keys(MATCHERS).find(name => hasOwn(stop, name));
  if (!matcher) return true;                                      /* catch-all */
  return MATCHERS[matcher](readReading(stop.on || ramp.on, scope), stop[matcher]);
}

/* the matched stop, worked out once per widget per tick (scope.needles) */
function needle(rampId, scope) {
  if (!hasOwn(scope.needles, rampId)) {
    const ramp = scope.ramps[rampId];
    const stops = ramp && Array.isArray(ramp.stops) ? ramp.stops : [];
    scope.needles[rampId] = stops.find(stop => stop && stopMatches(stop, ramp, scope)) || null;
  }
  return scope.needles[rampId];
}

/* A stop's field is itself a template over the same readings. It may not
   point at another ramp (no ramps in its scope), so references can't loop.
   `say` is a word list, not a string: tooltipWords expands "{@id.say}";
   anywhere else it drops. */
function needleField(rampId, field, scope) {
  const stop = needle(rampId, scope);
  if (!stop || typeof stop[field] !== "string") return undefined;
  const filled = fillTemplate(stop[field], Object.assign({}, scope, { ramps: {}, needles: {} }));
  return filled === null ? undefined : filled;
}

/* Readings are plain text. A name taken from a repo or a session can carry
   escape sequences or newlines, which would reach the terminal and break
   exact width, so they are removed here, before anything measures them. */
function plainReading(value) {
  return stripAnsi(String(value)).replace(/[\x00-\x1f\x7f-\x9f]/g, "");
}

function fillTemplate(template, scope) {
  let dropped = false;
  const out = String(template).replace(/\{([^{}]+)\}/g, (whole, name) => {
    const value = lookup(name.trim(), scope);
    const text = value === undefined || value === null ? "" : plainReading(value);
    if (text === "") { dropped = true; return ""; }
    return text;
  });
  return dropped ? null : out;
}

/* ---------- catalog readers (lean D14, D15, D18) ---------- */

/* readingOf("cost.usd", readings) -> readings.cost.usd
   walk the dotted name one step at a time; any missing step -> undefined */
function readingOf(ref, readings) {
  return readPath(readings, String(ref).split("."));
}

/* formatValue("context.percent", readings) -> "42%"
   1. read the reading; null, undefined or "" -> "" (ornament dropped too)
   2. clean it (plainReading), then wrap it in its catalog ornament */
function formatValue(ref, readings) {
  const reading = readingOf(ref, readings);
  if (reading === undefined || reading === null || reading === "") return "";
  const ornament = hasOwn(CATALOG.ornaments, ref) ? CATALOG.ornaments[ref] : {};
  return (ornament.before || "") + plainReading(reading) + (ornament.after || "");
}

/* glyphSetOf(spec) -> a glyph set or null
   a string names a catalog set; an object with stops is an inline set */
function glyphSetOf(spec) {
  if (typeof spec === "string") return hasOwn(CATALOG.glyphSets, spec) ? CATALOG.glyphSets[spec] : null;
  if (spec && typeof spec === "object" && Array.isArray(spec.stops)) return spec;
  return null;
}

/* suggestedWidth(atom, sample) -> cells, never below 1
   label -> its own width
   glyph -> the widest glyph any stop of its set can show
   value -> the catalog's listed width, else the sample's formatted width */
function suggestedWidth(atom, sample) {
  let cells = 0;
  if (typeof atom.label === "string") {
    cells = cellWidth(atom.label);
  } else if (atom.glyph !== undefined) {
    const set = glyphSetOf(atom.glyph);
    cells = set
      ? Math.max(0, ...set.stops.map(stop => (typeof stop.glyph === "string" ? cellWidth(stop.glyph) : 0)))
      : cellWidth(atom.glyph);                                       /* a literal glyph */
  } else if (typeof atom.value === "string") {
    cells = hasOwn(CATALOG.widths, atom.value) ? CATALOG.widths[atom.value] : cellWidth(formatValue(atom.value, sample));
  }
  return Math.max(1, cells);
}

/* scope = everything a template can see for one widget */
function makeScope(def, data, aliases) {
  const scope = {
    glyph: "",
    ramps: (def && def.ramps) || {},
    needles: {},                                                    /* ramp id -> matched stop, filled by needle() */
    data,
    single: aliases.length === 1 ? data[aliases[0]] : undefined
  };
  if (def && typeof def.glyph === "string") {
    const glyph = /^@[\w-]+$/.test(def.glyph) ? fillTemplate("{" + def.glyph + "}", scope) : fillTemplate(def.glyph, scope);
    scope.glyph = glyph === null ? "" : glyph;
  }
  return scope;
}

/* A color field (August §5.5): a color name, "256:{reading}", or a bare
   "@ramp", which means {@ramp.color}. Empty or unresolved -> "" (none). */
function resolveColor(color, scope) {
  if (typeof color !== "string" || !color) return "";
  const template = /^@[\w-]+$/.test(color) ? "{" + color + ".color}" : color;
  return fillTemplate(template, scope) || "";
}

/* label: a template, a part[] array, or { parts, join }.
   Each part is one unit: dropped parts vanish, survivors are joined.
   Returns segments [{ text, color }] in print order; the joiners between
   parts are segments too, in the widget's own color. A part's own color
   wins over the widget's. */
function resolveLabelSegments(label, scope, widgetColor) {
  if (typeof label === "string") return [{ text: fillTemplate(label, scope) || "", color: widgetColor }];
  const parts = Array.isArray(label) ? label : (label && Array.isArray(label.parts) ? label.parts : []);
  const join = label && !Array.isArray(label) && typeof label.join === "string" ? label.join : "";
  const segments = [];
  parts.forEach(part => {
    const text = fillTemplate(typeof part === "string" ? part : (part && part.text) || "", scope);
    if (text === null) return;                                        /* dropped unit */
    if (segments.length && join) segments.push({ text: join, color: widgetColor });
    segments.push({ text, color: resolveColor(part && part.color, scope) || widgetColor });
  });
  return segments;
}

/* Cut the segments to fit `width` cells, keeping each piece's color:
     1. fit the joined plain text (fitParts)
     2. not cut -> segments unchanged
     3. cut     -> hand the kept prefix back out, segment by segment, in
                   order; "…" takes the color of the last piece kept
     4. drop empty pieces; merge neighbours of the same color, so one color
        is wrapped once */
function fitSegments(segments, width) {
  const fitted = fitParts(segments.map(segment => segment.text).join(""), width);
  let pieces = segments;
  if (fitted.cut) {
    let left = fitted.content.length - 1;                             /* chars kept before "…" */
    pieces = segments.map(segment => {
      const text = segment.text.slice(0, Math.max(0, left));
      left -= text.length;
      return { text, color: segment.color };
    }).filter(piece => piece.text);
    if (pieces.length) pieces[pieces.length - 1].text += "…";
    else pieces = [{ text: "…", color: segments.length ? segments[0].color : "" }];
  }
  const merged = [];
  pieces.filter(piece => piece.text).forEach(piece => {
    const last = merged[merged.length - 1];
    if (last && last.color === piece.color) last.text += piece.text;
    else merged.push({ text: piece.text, color: piece.color });
  });
  return { segments: merged, padding: fitted.padding };
}

/* ---------- tooltips (August §5.3) ----------
   word[]: each word is a unit; a nested array is an optional group that
   drops whole if any of its words drops. A string is split on "+".
   Then sanitise: % -> %25, whitespace -> +, bytes outside ASCII 32-126
   dropped, clipped to 1000 chars. Authors write a plain %. */
function tooltipWords(tooltip, scope) {
  const words = typeof tooltip === "string" ? tooltip.split("+").filter(Boolean) : (Array.isArray(tooltip) ? tooltip : []);
  const out = [];
  for (const word of words) {
    /* "{@ramp.say}" as a whole word: the needle's own word list, expanded
       like a nested group (all of it or none of it); its words see the
       readings but no ramps, as needleField's do. No say -> nothing. */
    const say = typeof word === "string" && /^\{@([\w-]+)\.say\}$/.exec(word);
    if (say) {
      const stop = needle(say[1], scope);
      if (!stop || !Array.isArray(stop.say)) continue;
      const group = tooltipWords(stop.say, Object.assign({}, scope, { ramps: {}, needles: {} }));
      if (group.length === stop.say.length) out.push(...group);
      continue;
    }
    if (Array.isArray(word)) {
      const group = tooltipWords(word, scope);
      if (group.length === word.length) out.push(...group);   /* every word of the group survived */
    } else {
      const text = fillTemplate(word, scope);
      if (text !== null && text !== "") out.push(text);
    }
  }
  return out;
}

/* one word: % -> %25, whitespace -> +, anything outside ASCII 32-126 dropped */
function sanitizeWord(text) {
  let out = "";
  for (const character of text.replace(/%/g, "%25").replace(/\s+/g, "+")) {
    const code = character.codePointAt(0);
    if (code >= 32 && code <= 126) out += character;
  }
  return out;
}

/* data: alias -> readings object; aliases: bound aliases; def optional (glyph, ramps).
   Sanitised word by word, so a word made only of non-ASCII drops whole
   instead of leaving a stray "+"; then joined and clipped to 1000. */
function resolveTooltip(tooltip, data, aliases, def) {
  return tooltipWords(tooltip, makeScope(def || {}, data || {}, aliases || []))
    .map(sanitizeWord)
    .filter(Boolean)
    .join("+")
    .slice(0, TOOLTIP_MAX);
}

/* URI composition rule (August §5.6): statusline and handler MUST agree. */
function composeUri(tooltip, action) {
  const tip = tooltip || "", act = action || "";
  if (!act) return "claudectl://tip/" + tip;                                /* action empty  */
  if (!tip) return act;                                                     /* tooltip empty */
  return "claudectl://tip/" + tip + "/do/" + encodeURIComponent(act);       /* both present  */
}

/* ---------- one widget (lean §5) ----------
   1. look up each bound sensor's readings
   2. every bound sensor absent -> placeholder frame, or blank when hidden
      (hidden = manifest hideAbsent OR widget hideAbsent; D5)
   3. else fill the label; it may come out empty (all parts dropped),
      which renders as blank cells, not the placeholder
   4. fit to exactly `width` cells. A throw counts as absent. */
function placeholderFrame(manifest, now) {
  const configured = manifest.placeholder && manifest.placeholder.frames;
  const frames = Array.isArray(configured) && configured.length ? configured : DEFAULT_PLACEHOLDER.frames;
  return String(frames[Math.floor(now / 1000) % frames.length]);
}

/* Every resolved widget carries both forms:
     text      the plain visible text, exactly def.width cells (the preview)
     segments  [{ text, color }] the content to color, then `padding` spaces
     dress     "plain" | "link" | "button", already settled: link or button
               only when there is a URI; button only when width leaves room
               for its two bracket cells
     uri       the link envelope's target, "" for none (August §5.6)
   The engine (statusline.js renderWidget) turns these into escape codes. */
function blankWidget(state, width) {
  return { state, text: " ".repeat(width), segments: [], padding: width, dress: "plain", uri: "" };
}

function absentWidget(def, manifest, now) {
  if (manifest.hideAbsent === true || def.hideAbsent === true) return blankWidget("hidden", def.width);
  const color = (manifest.placeholder && typeof manifest.placeholder.color === "string") ? manifest.placeholder.color : DEFAULT_PLACEHOLDER.color;
  const fitted = fitSegments([{ text: placeholderFrame(manifest, now), color }], def.width);
  return Object.assign({ state: "placeholder", text: fitText(placeholderFrame(manifest, now), def.width), dress: "plain", uri: "" }, fitted);
}

function widgetData(def, readings) {
  const sensors = boundSensors(def);
  const aliases = Object.keys(sensors);
  const data = {};
  aliases.forEach(alias => {
    const found = readings ? readings[sensors[alias]] : undefined;
    if (found !== undefined && found !== null) data[alias] = found;
  });
  return { aliases, data };
}

function resolveWidget(def, manifest, readings, now) {
  try {
    const { aliases, data } = widgetData(def, readings);
    if (aliases.length > 0 && Object.keys(data).length === 0) return absentWidget(def, manifest, now);
    const scope = makeScope(def, data, aliases);
    const labelSegments = resolveLabelSegments(def.label === undefined ? "{glyph}" : def.label, scope, resolveColor(def.color, scope));
    const label = labelSegments.map(segment => segment.text).join("");
    const tooltip = resolveTooltip(def.tooltip, data, aliases, def);
    const action = typeof def.action === "string" ? (fillTemplate(def.action, scope) || "") : "";
    const facts = { measured: cellWidth(label), tooltip, action };          /* measured: the editor's "fit" hint */
    if (!label) return Object.assign(blankWidget("empty", def.width), facts);  /* all parts dropped: blank, no link */
    const uri = (tooltip || action) ? composeUri(tooltip, action) : "";
    let dress = uri && (def.dress === "link" || def.dress === "button") ? def.dress : "plain";
    if (dress === "button" && def.width < 3) dress = "link";               /* "[", one cell, "]" at the least */
    const brackets = dress === "button" ? 2 : 0;
    const fitted = fitSegments(labelSegments, def.width - brackets);
    const content = fitted.segments.map(segment => segment.text).join("");
    const shown = brackets ? "[" + content + "]" : content;
    return Object.assign({ state: "ok", text: shown + " ".repeat(fitted.padding), dress, uri }, fitted, facts);
  } catch (error) {
    return absentWidget(def, manifest, now);
  }
}

/* ---------- the whole bar ----------
   previewLayout: per declared row (in `rows` order), the sorted widgets,
   each resolved, with the separator printed before it and the row's
   used/budget figures. previewRows flattens that to plain text. */
function previewLayout(manifest, readings, now) {
  const separators = manifest.separators || DEFAULT_SEPARATORS;
  return manifest.rows.map(rowDef => {
    const defs = sortRowWidgets(manifest.widgets.filter(def => def.row === rowDef.row));
    const items = defs.map((def, index) => Object.assign(
      { def, separator: index === 0 ? null : separatorBefore(def, rowDef, separators) },
      resolveWidget(def, manifest, readings, now)));
    return { rowDef, items, used: rowWidth(rowDef, defs, separators), budget: rowDef.budget };
  });
}

function previewRows(manifest, readings, now) {
  return previewLayout(manifest, readings, now)
    .map(row => layoutRow(row.rowDef, row.items, manifest.separators));
}

/* ---------- validation ----------
   Order and wording are pinned by contract/manifest.vectors.json; the
   engine reports the same reasons. First failure wins. */
function validateManifest(doc) {
  const fail = reason => ({ ok: false, reason });
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return fail("manifest must be a JSON object");
  if (doc.version !== 2) return fail("version must be 2");
  if (!Array.isArray(doc.rows)) return fail("rows must be an array");
  if (!Array.isArray(doc.widgets)) return fail("widgets must be an array");
  if (doc.separators !== undefined) {
    if (!doc.separators || typeof doc.separators !== "object" || Array.isArray(doc.separators)) return fail("separators must be an object");
    for (const name of Object.keys(doc.separators)) {
      const type = doc.separators[name];
      if (!type || typeof type.text !== "string" || !Number.isInteger(type.width)) return fail("separator \"" + name + "\" needs text and an integer width");
      const actual = cellWidth(type.text);
      if (type.width !== actual) return fail("separator \"" + name + "\" declares width " + type.width + " but its text is " + actual + " cells");
    }
  }
  for (let index = 0; index < doc.rows.length; index++) {
    const rowDef = doc.rows[index];
    if (!rowDef || !isPositiveInteger(rowDef.row)) return fail("rows[" + index + "] needs a positive integer row");
    if (doc.rows.slice(0, index).some(earlier => earlier.row === rowDef.row)) return fail("row " + rowDef.row + " is declared twice");
  }
  const declared = new Set(doc.rows.map(rowDef => rowDef.row));
  const seen = new Set();
  for (let index = 0; index < doc.widgets.length; index++) {
    const def = doc.widgets[index];
    if (!def || typeof def.id !== "string" || !def.id) return fail("widgets[" + index + "] needs a non-empty string id");
    for (const field of ["row", "slot", "width"]) {
      if (!isPositiveInteger(def[field])) return fail("widget \"" + def.id + "\" needs a positive integer " + field);
    }
    if (!declared.has(def.row)) return fail("widget \"" + def.id + "\" is on row " + def.row + ", which rows does not declare");
    if (seen.has(def.id)) return fail("duplicate widget id \"" + def.id + "\"");
    seen.add(def.id);
  }
  return { ok: true };
}

/* ---------- editor model <-> manifest ----------
   The editor keeps the manifest itself as its model (state.manifest), so
   unknown fields at every level survive untouched. fromManifest fills the
   defaults a hand-written file may leave out; toManifest makes sure every
   widget's row is declared, so nothing silently fails to print. */
function defaultManifest() {
  return {
    version: 2,
    hideAbsent: false,
    placeholder: deepCopy(DEFAULT_PLACEHOLDER),
    separators: deepCopy(DEFAULT_SEPARATORS),
    rows: [
      { row: 1, separator: "space", budget: DEFAULT_BUDGET },
      { row: 2, separator: "space", budget: DEFAULT_BUDGET }
    ],
    widgets: []
  };
}

/* Also repairs fields validateManifest leaves to the editor, so a pasted
   file can never break the page: placeholder frames must be a non-empty
   list of strings, every row needs a positive integer budget (a missing
   one would switch budget enforcement off) and a separator name. */
function fromManifest(doc) {
  const manifest = deepCopy(doc);
  const defaults = defaultManifest();
  if (typeof manifest.hideAbsent !== "boolean") manifest.hideAbsent = false;
  if (!manifest.placeholder || typeof manifest.placeholder !== "object") manifest.placeholder = defaults.placeholder;
  const frames = manifest.placeholder.frames;
  if (!Array.isArray(frames) || !frames.length || !frames.every(frame => typeof frame === "string" && frame)) manifest.placeholder.frames = defaults.placeholder.frames;
  if (typeof manifest.placeholder.color !== "string") manifest.placeholder.color = defaults.placeholder.color;
  if (!manifest.separators) manifest.separators = defaults.separators;
  if (!Array.isArray(manifest.rows)) manifest.rows = [];
  manifest.rows.forEach(rowDef => {
    if (!isPositiveInteger(rowDef.budget)) rowDef.budget = DEFAULT_BUDGET;
    if (typeof rowDef.separator !== "string") rowDef.separator = "space";
  });
  if (!Array.isArray(manifest.widgets)) manifest.widgets = [];
  return { manifest };
}

function toManifest(state) {
  const manifest = deepCopy(state.manifest);
  manifest.version = 2;
  const declared = new Set(manifest.rows.map(rowDef => rowDef.row));
  manifest.widgets.forEach(def => {
    if (!declared.has(def.row)) {
      manifest.rows.push({ row: def.row, separator: "space", budget: DEFAULT_BUDGET });
      declared.add(def.row);
    }
  });
  return manifest;
}

/* Node (the engine and its tests) gets the functions as a module; in the
   browser this guard is skipped and the declarations above are globals
   the webapp's own script uses directly. */
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    EAST_ASIAN_WIDE, CATALOG, DEFAULT_SEPARATORS, readingOf, formatValue, suggestedWidth, glyphSetOf,
    DEFAULT_PLACEHOLDER, DEFAULT_BUDGET,
    stripAnsi, cellWidth, fitText, layoutRow, rowWidth, validateManifest,
    resolveWidget, resolveTooltip, composeUri, previewLayout, previewRows,
    boundSensors, sortRowWidgets,
    defaultManifest, toManifest, fromManifest
  };
}
