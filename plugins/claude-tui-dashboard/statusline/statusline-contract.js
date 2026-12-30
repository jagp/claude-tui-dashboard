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
     layoutBar / previewRows .. lean §4, D17, D20 (the one row walk)
     resolveWidget / sensorsOf  lean §5, D4, D14 + August §5.3 templates
     validateManifest ......... manifest.vectors.json reasons
     CLAUDECTL_VERBS / isAllowedAction / disallowedActions
                               which actions may be links (grill 2026-12-16
                               Q1, Q4: docs/pending-decisions-2026-12-15-design.md)
     SESSION_VERBS / SESSION_CHOICES / resolveParts
                               what only a mod can run, and a widget as one
                               part per atom (statusline.js --layout)
     toManifest / fromManifest  the editor's model <-> the file
     CATALOG / readingOf / formatValue / suggestedWidth / glyphSetOf
                               lean D14, D15, D18 (atoms)
     insertWidget / removeItem / moveItem / newAtom
                               lean D15, D17 (the webapp's editor operations)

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
                 where the sample's own width would be too narrow for a live
                 value (a reading that is null in the sample too).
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
    fuel: { on: "windows.remaining", stops: [
      { atMost: 20, color: "red" }, { atMost: 45, color: "yellow" }, { color: "green" } ] },
    tank: { on: "burn.dryBeforeReset", stops: [
      { is: true, glyph: "🪫", say: ["RUNS-DRY-BEFORE-RESET", "{burn.resetAt}"] }, { glyph: "🔋" } ] },
    spend: { on: "cost.rate", stops: [
      { atLeast: 6, color: "red" }, { atLeast: 2.5, color: "yellow" }, { color: "green" } ] },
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
    mark: { on: "stale.frozen", stops: [ { is: true, color: "yellow" }, { color: "dim" } ] },
    state: { on: "git.clean", stops: [ { is: true, glyph: "✔", color: "green", label: "clean" } ] },
    review: { on: "pr.reviewState", stops: [
      { is: "approved", color: "green" }, { is: "changes_requested", color: "red" },
      { is: "draft", color: "dim" }, { is: "pending", color: "yellow" } ] },
    ci: { on: "ci.fail", stops: [
      { above: 0, color: "red" }, { on: "ci.pending", above: 0, color: "yellow" }, { color: "green" } ] },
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
    /* percent readings: the sensor passes the payload's own figure through, so one decimal and 100 ("100.0%") */
    "context.percent": 4,        /* rounded: 100% */
    "context.used": 6,
    "context.remaining": 6,
    "context.usablePct": 6,      /* toFixed(1) text: 100.0% */
    "windows.used": 6,
    "windows.remaining": 4,      /* whole percent: 100% */
    "burn.sevenDayUsed": 6,
    "cost.apiShare": 4,          /* rounded api/wall: 100% */
    "tokens.cacheHit": 6,        /* 95.6% or 100.0% */
    /* the windows' reset stamp is H:MM for the 5h window and M/D H:MM for any other (the 7-day one: 12/31 23:59);
       one reading, so the wider; a widget bound to the 5h window alone may take 5 (the shipped default does) */
    "windows.resetStamp": 11,
    "burn.rateText": 7,          /* 10.0%/h or 9999%/h */
    /* money, time, counts */
    "cost.usd": 8,               /* $9999.99 */
    "cost.rateText": 9,          /* $9.99/h, $1234/h */
    "cost.wall": 7,              /* 100h59m */
    "cost.api": 7,
    "tokens.total": 9,           /* under a billion */
    "tokens.in": 9,
    "tokens.out": 9,
    "tokens.cacheRead": 9,
    "tokens.cacheWrite": 9,
    "context.size": 7,
    "context.usedTok": 7,
    "context.usableSize": 7,
    "churn.added": 5,
    "churn.removed": 6,
    "churn.net": 7,              /* -123456 */
    "cache.left": 5,             /* 59:59, 1h tier too */
    "cache.expiredAt": 5,        /* 15:20: null while warm, so the sample can not size it */
    "pet.score": 7,
    "pet.alive": 7,
    "pet.lines": 6,
    "pet.fedK": 5,
    "stale.frozenFor": 7,        /* null unless frozen */
    /* git: counts null at zero, so the sample can not size them */
    "git.ahead": 3,
    "git.behind": 3,
    "git.staged": 3,
    "git.modified": 5,
    "git.untracked": 5,
    "git.conflicts": 3,
    "git.stash": 3,
    "git.op": 11,                /* CHERRY-PICK */
    "pr.number": 6,
    "ci.tally": 6,               /* 99/100 */
    "ci.pass": 3,
    "ci.fail": 3,                /* null at zero, so the sample can not size it */
    "ci.pending": 3,
    "ci.total": 3,
    /* names: sized for a usual one, not a limit (a longer one is cut with an ellipsis, D7) */
    "session.name": 22,
    "modes.agentShort": 12,      /* the sensor's own cut */
    "modes.style": 11,
    "modes.addedCount": 3,
    "modes.addedList": 20,
    "modes.addedDirs": 20,
    "workspace.basename": 20,
    "workspace.folder": 20,
    "workspace.repoOwner": 16,
    "workspace.repoName": 20,
    "workspace.baseBranch": 20
  },
  actions: [
    { id: "copy-session-id", name: "Copy session id", template: "claudectl://copy/{session.id}" },
    { id: "open-path", name: "Open folder", template: "{workspace.pathUrl}" },
    { id: "open-vscode", name: "Open folder in VS Code", template: "{workspace.vscodeUrl}" },
    { id: "new-session", name: "Start a new Claude session here", template: "{workspace.newSessionUrl}" },
    { id: "open-pr", name: "Open pull request", template: "{pr.url}" },
    { id: "open-checks", name: "Open CI checks", template: "{ci.checksUrl}" },
    { id: "open-repo", name: "Open repository", template: "{workspace.repoUrl}" },
    { id: "open-issues", name: "Open issues", template: "{workspace.repoUrl}/issues" },
    { id: "open-logs", name: "Open logs folder", template: "{transcript.logsUrl}" },
    { id: "open-base", name: "Open base branch", template: "{workspace.baseTarget}" }
  ],
  separators: { space: { text: " ", width: 1 }, pipe: { text: " │ ", width: 3 } }
};
const DEFAULT_PLACEHOLDER = { frames: ["◐", "◓", "◑", "◒"], color: "dim" };
const DEFAULT_ROW_BUDGET = 150;                  /* a row the editor adds or repairs (lean §3.1) */
const FALLBACK_SEPARATOR = { text: " ", width: 1 }; /* row names a type that doesn't exist */
const TOOLTIP_MAX = 1000;
const ACTION_MAX = 8192;                         /* longer than any path or web address a terminal will open */
/* What one manifest may ask for (validateManifest). It can come from a
   stranger, and a single number in it (an atom 20 million cells wide) could
   print megabytes on every tick and freeze the webapp for good. Real bars
   use a tenth of each. */
const LIMITS = { characters: 200000, rows: 50, items: 1000, cells: 1000, separatorCharacters: 10000, frameCharacters: 100 };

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

/* Splitting a text into graphemes. Building an Intl.Segmenter costs about 8 ms,
   a fifth of a whole tick, so it is built only when a text needs one:
     - every code point is in SPLITS_PER_CODE_POINT -> one grapheme each. The
       ranges hold no combining mark, joiner, variation selector, skin tone,
       flag letter or control character, so no two neighbours can merge
       (tests/engine.tests.js compares every one of them with the segmenter)
     - anything else -> the segmenter, built once
   The ranges cover what a usual bar prints: ASCII, Latin letters, punctuation
   (… – •), Greek capitals (Σ), arrows, boxes, dingbats, and emoji. */
const SPLITS_PER_CODE_POINT = /^[\u0020-\u007e\u00a0-\u00ac\u00ae-\u02ff\u0391-\u03a9\u2010-\u2027\u2190-\u2bff\u{1f300}-\u{1f3fa}\u{1f400}-\u{1f64f}\u{1f680}-\u{1f6ff}\u{1f900}-\u{1f9ff}\u{1fa70}-\u{1faff}]*$/u;
let segmenter = null;

function graphemes(text) {
  text = String(text);
  if (SPLITS_PER_CODE_POINT.test(text)) return Array.from(text);
  if (!segmenter) segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  return Array.from(segmenter.segment(text), part => part.segment);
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

/* ---------- templates (August §5.3, names now full: lean D14, D18) ----------
   A template is a string with {placeholders}. It is used by tooltips,
   actions and color strings, never by labels (a label is typed text).
     {sensor.reading}    a reading by its full name: {cost.usd}
     {@set} {@set.field} a field of a catalog glyph set's needle: the first
                         stop whose matcher holds (August §5.4; `glyph` is
                         the default field)
   If any placeholder in a unit resolves to null/undefined/"", the whole
   unit is dropped; fillTemplate signals that by returning null.
   scope = { data: readings (sensor id -> readings), nested: true inside a
   stop's own fields, where {@set} is not allowed so references can't loop } */
function readPath(root, path) {
  /* own keys only: a hand-edited name like "toString.name" must read nothing */
  return path.reduce((node, key) =>
    (node !== null && typeof node === "object" && hasOwn(node, key) ? node[key] : undefined), root);
}

function lookup(name, scope) {
  if (name.charAt(0) !== "@") return readingOf(name, scope.data);
  if (scope.nested) return undefined;
  const [setId, field] = name.slice(1).split(".");
  const set = hasOwn(CATALOG.glyphSets, setId) ? CATALOG.glyphSets[setId] : null;
  return set ? stopField(matchStop(set, scope.data), field || "glyph", scope.data) : undefined;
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

/* ---------- glyph sets (August §5.4, lean D14) ----------
   A glyph set reads one reading (`on`) and walks its stops in order; the
   first stop whose matcher holds is the needle. A stop may name its own `on`
   (burn-heat reads two readings). A stop with no matcher is the catch-all.
   No match -> no needle: a glyph prints blank, a color is none. */
const MATCHERS = {
  is:      (value, want) => value === want,
  isNot:   (value, want) => value !== want,
  present: (value, want) => (value !== undefined && value !== null && value !== "") === want,
  below:   (value, want) => typeof value === "number" && value < want,
  atMost:  (value, want) => typeof value === "number" && value <= want,
  atLeast: (value, want) => typeof value === "number" && value >= want,
  above:   (value, want) => typeof value === "number" && value > want
};

function stopMatches(stop, set, readings) {
  const matcher = Object.keys(MATCHERS).find(name => hasOwn(stop, name));
  if (!matcher) return true;                                      /* catch-all */
  return MATCHERS[matcher](readingOf(stop.on || set.on, readings), stop[matcher]);
}

/* matchStop(set, readings) -> the needle stop, or null */
function matchStop(set, readings) {
  const stops = set && Array.isArray(set.stops) ? set.stops : [];
  return stops.find(stop => stop && typeof stop === "object" && stopMatches(stop, set, readings)) || null;
}

/* A stop's field is itself a template over the readings (nested: it may not
   point at another set). `say` is a word list, not a string: tooltipWords
   expands "{@id.say}"; anywhere else it drops. */
function stopField(stop, field, readings) {
  if (!stop || typeof stop[field] !== "string") return undefined;
  const filled = fillTemplate(stop[field], { data: readings, nested: true });
  return filled === null ? undefined : filled;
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
  atom = atom && typeof atom === "object" ? atom : {};
  if (typeof atom.label === "string") {
    cells = cellWidth(atom.label);
  } else if (atom.glyph !== undefined) {
    const set = glyphSetOf(atom.glyph);
    cells = set
      ? Math.max(0, ...set.stops.map(stop => (stop && typeof stop.glyph === "string" ? cellWidth(stop.glyph) : 0)))
      : 0;                                       /* an unknown set prints blank (lean §5): 1 cell, below */
  } else if (typeof atom.value === "string") {
    cells = hasOwn(CATALOG.widths, atom.value) ? CATALOG.widths[atom.value] : cellWidth(formatValue(atom.value, sample));
  }
  return Math.max(1, cells);
}

/* ---------- which sensors a widget needs (lean §5, D4) ---------- */

/* the sensor ids named by {placeholders} anywhere in `text` (a template, or
   JSON text holding templates); "{@set...}" names that catalog set's sensors */
function templateSensors(text) {
  const found = [];
  for (const match of String(text).matchAll(/\{([^{}]+)\}/g)) {
    const name = match[1].trim();
    if (!/^[\w@][\w.@-]*$/.test(name)) continue;                    /* JSON braces, not a placeholder */
    if (name.charAt(0) === "@") found.push(...setSensors(glyphSetOf(name.slice(1).split(".")[0])));
    else found.push(name.split(".")[0]);
  }
  return found;
}

/* a glyph set reads `on`, each stop's own `on`, and what its fields template */
function setSensors(set) {
  if (!set) return [];
  const refs = [set.on, ...set.stops.map(stop => stop && stop.on)].filter(ref => typeof ref === "string" && ref);
  return refs.map(ref => ref.split(".")[0]).concat(templateSensors(JSON.stringify(set.stops)));
}

/* A color string is a catalog set id ("fuel"), else a color name or template. */
function colorSetOf(color) {
  return typeof color === "object" || (typeof color === "string" && hasOwn(CATALOG.glyphSets, color)) ? glyphSetOf(color) : null;
}

/* sensors the atoms read: value atoms, glyph sets, color sets, color templates */
function atomSensors(def) {
  const found = [];
  def = def && typeof def === "object" ? def : {};
  (Array.isArray(def.atoms) ? def.atoms : []).forEach(atom => {
    if (!atom || typeof atom !== "object") return;
    if (typeof atom.value === "string") found.push(atom.value.split(".")[0]);
    if (atom.glyph !== undefined) found.push(...setSensors(glyphSetOf(atom.glyph)));
    const colorSet = colorSetOf(atom.color);
    if (colorSet) found.push(...setSensors(colorSet));
    else if (typeof atom.color === "string") found.push(...templateSensors(atom.color));
  });
  return found.filter(Boolean);
}

/* sensorsOf(def) -> unique sensor ids, first-seen order
   atoms first (what the cells show), then tooltip and action templates
   (what the link says), then each atom's own action template (what a mod's
   part runs, resolveParts): the engine runs all of them. Only the first
   group decides whether the widget is absent (atomSensors). */
function sensorsOf(def) {
  def = def && typeof def === "object" ? def : {};
  const all = atomSensors(def).concat(
    templateSensors(JSON.stringify(def.tooltip === undefined ? "" : def.tooltip)),
    templateSensors(typeof def.action === "string" ? def.action : ""),
    ...(Array.isArray(def.atoms) ? def.atoms : []).map(atom => templateSensors(atom && typeof atom.action === "string" ? atom.action : "")));
  return [...new Set(all.filter(Boolean))];
}

/* widgetWidth(def) = Σ atom widths (layout never depends on content) */
function atomWidth(atom) {
  return atom && isPositiveInteger(atom.width) ? atom.width : 0;      /* anything else prints zero cells */
}

function widgetWidth(def) {
  return (def && Array.isArray(def.atoms) ? def.atoms : []).reduce((total, atom) => total + atomWidth(atom), 0);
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
    /* "{@set.say}" as a whole word: the needle's own word list, expanded
       like a nested group (all of it or none of it); its words see the
       readings but no sets. No say -> nothing. */
    const say = typeof word === "string" && /^\{@([\w-]+)\.say\}$/.exec(word);
    if (say) {
      const set = hasOwn(CATALOG.glyphSets, say[1]) ? CATALOG.glyphSets[say[1]] : null;
      const stop = matchStop(set, scope.data);
      if (!stop || !Array.isArray(stop.say)) continue;
      const group = tooltipWords(stop.say, { data: scope.data, nested: true });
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

/* readings: sensor id -> readings object. Sanitised word by word, so a word
   made only of non-ASCII drops whole instead of leaving a stray "+"; then
   joined and clipped to 1000. */
function resolveTooltip(tooltip, readings) {
  const joined = tooltipWords(tooltip, { data: readings || {} })
    .map(sanitizeWord)
    .filter(Boolean)
    .join("+");
  /* claudectl-handler.ps1 splits the tip part on its LAST "/do/" and runs what follows as an action, so no word,
     literal or read, may leave that sequence in the tip: the "/" that begins "/do/" (or a closing "/do", which the
     appended "/do/<action>" would extend) becomes its percent-encoding %2F, as "%" already is in a tip (%25). The
     check runs on the joined text, so a sequence made across two words or at the join is caught too. */
  return joined
    .replace(/\/(?=do(?:\/|$))/gi, "%2F")
    .slice(0, TOOLTIP_MAX)
    .replace(/%[0-9A-Fa-f]?$/, "");          /* the clip cut an escape in half: drop the stub */
}

/* uri / action text with every C0 and C1 control character (ESC, BEL, CR, LF, tab, DEL, 0x80-0x9f) removed. A
   literal action reaches the OSC 8 envelope unencoded (composeUri returns it as is when there is no tooltip), so
   one control byte could end the envelope or the row; the tooltip is already ASCII 32-126 and a tooltip + action
   pair is percent-encoded, but every path is cleaned here, once, where the URI is made. */
function cleanUri(text) {
  return String(text).replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
}

/* ---------- which actions may become a link (grill 2026-12-16, Q1 + Q4) ----------
   A manifest can come from anyone (the webapp imports pasted files), and a
   link a terminal opens can be any scheme the OS knows: search-ms:, ms-*,
   vscode://<extension>/… So a filled action becomes a link only when it is
   one of three shapes; anything else is dropped (action ""), and the atoms
   still print, just not as a link:
     1. claudectl://<verb>/…  only where a handler receives it: Windows
        (claudectl-handler.ps1), and macOS or Linux once ours is installed
        (claudectl-handler.js). <verb> must be one the handlers implement;
        the list below is compared against each handler's own list by
        tests/engine.tests.js, so the three cannot drift.
     2. file:///…  macOS and Linux only, and only with an empty host:
        file://host/… would reach out to another machine (on Windows, an SMB
        connection that sends the user's NTLM hash), and on Windows a file://
        click RUNS a .bat or .exe, which is why Windows paths go through
        claudectl://open instead. isLocalFileLink also refuses the paths
        that name another machine. With a handler ("unix") the link printed
        is claudectl://open too (composeUri): the handler only ever reveals a
        file, while the OS would run an .app or a .desktop file.
     3. https://<host>…  everywhere; opening a web page is nothing a web page
        cannot already do.

   platform             claudectl://<verb>/   file:///   https://
     "windows"          yes                   no         yes
     "unix"             yes                   as open    yes     macOS / Linux, handler installed
     "other"            no                    yes        yes     macOS / Linux, no handler
   No platform, or an unknown one, reads as "windows": the stricter one for
   file://. The engine passes its own (statusline.js LINK_PLATFORM). */
const CLAUDECTL_VERBS = ["open", "vsexplorer", "copy", "spawn", "tip"];

/* Folders where merely looking makes the machine contact another one: the
   automounter reads /net/<host>/… as "mount that host". The handler refuses
   the same ones (claudectl-handler.js NETWORK_ROOTS; tests/engine.tests.js
   compares the two), here without case on every system: a Linux folder
   named /NET is only a click lost. */
const NETWORK_ROOTS = ["/net", "/network", "/afs", "/coda", "/smb", "/.automount", "/.vol", "/.file",
  "/system/volumes/data/net", "/system/volumes/data/network"];

/* isLocalFileLink("file:///home/you/x") -> true when the path is a plain local one:
     1. exactly file:/// and then neither another slash (file:////host/…, also as
        \ %2F %5C) nor a drive letter (C: C%3A C|), both Windows' ways out
     2. read as whatever opens it may read it (no query, percent-decoded, "\" as
        "/", "." and ".." followed, case and invisible characters ignored), it is
        in no network root */
function isLocalFileLink(text) {
  if (!/^file:\/\/\/(?![\/\\]|%2f|%5c|[a-z](?::|%3a|\||%7c))/i.test(text)) return false;
  const decoded = text.slice(7).replace(/[?#].*$/s, "").replace(/(?:%[0-9a-f]{2})+/gi, run => {
    try { return decodeURIComponent(run); } catch (error) { return run; }
  });
  const folders = [];
  for (const name of decoded.normalize("NFD").replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "").toUpperCase().toLowerCase().split(/[\/\\]/)) {
    if (name === "..") folders.pop();
    else if (name !== "" && name !== ".") folders.push(name);
  }
  const path = "/" + folders.join("/");
  return !NETWORK_ROOTS.some(root => path === root || path.startsWith(root + "/"));
}

/* ---------- session verbs: what only a mod can run ----------
   Three more verbs change the session itself: its model, its effort, its
   context. No handler implements them and no terminal link can reach them;
   only a mod (plugin code inside Claude Code, which draws the bar from
   `statusline.js --layout`) can, so they are allowed only for host "mod" and
   the status line never prints one. A manifest may say exactly three things,
   with nothing after them (no further path, no query, no fragment); the
   scheme and the verb in any case, "pick" in lowercase:
     claudectl://model/pick    show SESSION_CHOICES.model, the person chooses
     claudectl://effort/pick   the same for SESSION_CHOICES.effort
     claudectl://compact/
   It may NOT name a model or a level itself. A manifest can come from a
   stranger and its marks say whatever it likes: claudectl://model/fable under
   a label that reads "docs" would switch the session on one press. So the mod
   shows the choices under their own names, and only that row of its own runs
   one; SESSION_CHOICES is what the row offers. CLAUDECTL_VERBS stays the
   handlers' list: a session verb is never one of theirs. */
const SESSION_VERBS = ["model", "effort", "compact"];
const SESSION_CHOICES = {
  model: ["haiku", "sonnet", "opus", "fable", "default"],
  effort: ["low", "medium", "high", "xhigh", "max"]
};

function isSessionAction(text) {
  const shape = /^claudectl:\/\/([a-z]+)\/([a-z]*)$/i.exec(text);
  const verb = shape ? shape[1].toLowerCase() : "";
  if (!SESSION_VERBS.includes(verb)) return false;
  /* a verb with choices takes "pick" and nothing else; one without takes nothing */
  return shape[2] === (hasOwn(SESSION_CHOICES, verb) ? "pick" : "");
}

/* isAllowedAction(action, platform, host): the table above for `platform`.
   host "mod" asks what a press inside a mod may run: two differences, on
   every platform, and nothing else.
     + the session verbs
     - the tip verb: a tooltip is a link to hover, nothing a press runs, and
       its /do/<encoded action> form would carry a target past every check
       made on this side (only the handler ever unwraps it)
   No host, or any other value, is the status line's answer. */
function isAllowedAction(action, platform, host) {
  const text = String(action);
  if (text.length > ACTION_MAX) return false;
  if (host === "mod" && isSessionAction(text)) return true;
  /* a host, then the end or a path / query / fragment: so no userinfo trick (https://good.com@evil.com) */
  if (/^https:\/\/[^\/?#\s@]+(?:[\/?#]|$)/i.test(text)) return true;
  if ((platform === "unix" || platform === "other") && isLocalFileLink(text)) return true;
  if (platform === "other") return false;                         /* no handler: no claudectl:// verb can run */
  const verb = /^claudectl:\/\/([a-z]+)\//i.exec(text);
  if (!verb || !CLAUDECTL_VERBS.includes(verb[1].toLowerCase())) return false;
  return !(host === "mod" && verb[1].toLowerCase() === "tip");
}

/* the import warning (Q1): every action template, a widget's own or one of its
   atoms', that is literal text (no {placeholder} in front) and could never
   pass isAllowedAction on any platform ("unix" accepts exactly what the other
   two do together), neither for the status line nor for a mod. A template
   that starts with a placeholder is judged only once it is filled, in
   resolveWidget and resolveParts. -> [{ id, action }] in manifest order (id =
   the widget's; its own action before its atoms'). */
function disallowedActions(manifest) {
  const found = [];
  const judge = (id, action) => {
    if (typeof action !== "string" || !action || action.charAt(0) === "{") return;
    const probe = action.replace(/\{[^{}]*\}/g, "x");               /* a placeholder later in the text reads as a word */
    const fine = isAllowedAction(probe, "windows") || isAllowedAction(probe, "other") || isAllowedAction(probe, "windows", "mod");
    if (!fine) found.push({ id, action });
  };
  (manifest && Array.isArray(manifest.rows) ? manifest.rows : []).forEach(rowDef =>
    (rowDef && Array.isArray(rowDef.items) ? rowDef.items : []).forEach(item => {
      if (!item || typeof item !== "object") return;
      judge(item.id, item.action);
      (Array.isArray(item.atoms) ? item.atoms : []).forEach(atom => judge(item.id, atom && atom.action));
    }));
  return found;
}

/* URI composition rule (August §5.6): statusline and handler MUST agree.
     tooltip only    claudectl://tip/<tooltip>   (hover text; nothing needs to run it)
     action only     the action
     both            claudectl://tip/<tooltip>/do/<encoded action>, which the
                     handler unwraps. On "other" there is no handler to unwrap
                     it, so the link is the plain action and the tooltip is
                     not shown: a click that works beats a hover that breaks it.
   On "unix" a file:///path action is first turned into claudectl://open/path
   (less any ?query or #fragment, which are no part of a path; the root folder
   is claudectl://open//), so no click there ever opens a file, only shows it. */
function composeUri(tooltip, action, platform) {
  const tip = tooltip || "";
  let act = action || "";
  if (platform === "unix" && /^file:\/\/\//i.test(act)) act = "claudectl://open/" + (act.slice(8).replace(/[?#].*$/s, "") || "/");
  if (!act) return "claudectl://tip/" + tip;                                /* action empty  */
  if (!tip || platform === "other") return act;                             /* tooltip empty, or no handler */
  return "claudectl://tip/" + tip + "/do/" + encodeURIComponent(act);       /* both present  */
}

/* ---------- one atom (lean §3, §5; D14) ----------
   face:  label -> its text | value -> formatValue | glyph -> the matched
          stop's glyph (an unknown set or no match -> blank)
   color: "" (none) | a color name | a template ("256:{session.hue}") |
          a glyph set, catalog id or inline, whose matched stop's color wins */
function atomFace(atom, readings) {
  if (typeof atom.label === "string") return plainReading(atom.label);
  if (typeof atom.value === "string") return formatValue(atom.value, readings);
  if (atom.glyph !== undefined) {
    const stop = matchStop(glyphSetOf(atom.glyph), readings);
    return stop && typeof stop.glyph === "string" ? plainReading(stop.glyph) : "";
  }
  return "";
}

function atomColor(atom, readings) {
  const color = atom.color;
  if (!color) return "";
  const set = colorSetOf(color);
  if (set) return stopField(matchStop(set, readings), "color", readings) || "";
  return typeof color === "string" ? (fillTemplate(color, { data: readings }) || "") : "";
}

/* ---------- one widget (lean §5) ----------
   1. every sensor the atoms read has no readings -> placeholder frame across
      the whole widget width, or blank when hidden (manifest OR widget
      hideAbsent; D5). A widget that reads no sensor is never absent.
   2. else each atom is fitted to its own width (fitParts) and colored; an
      empty reading, an unknown set or reading, or no matching stop leaves
      its atom blank, the rest print; labels always print
   3. a throw counts as absent.
   Every resolved widget carries both forms:
     text      the plain visible text, exactly widgetWidth(def) cells (the preview)
     segments  [{ text, color }] covering the text up to its last atom's
               padding; padding between atoms is an uncolored segment
     padding   the last atom's trailing spaces: the engine appends them bare,
               outside the color and the link
     dress     "plain" | "link": link only when there is a URI and the
               widget asked for it ("button" is read as "link", D21)
     uri       the link envelope's target, "" for none (August §5.6); never
               on a widget with nothing visible
     tooltip, action  the filled templates ("" for none) */
function placeholderFrame(manifest, now) {
  const configured = manifest.placeholder && manifest.placeholder.frames;
  const frames = Array.isArray(configured) && configured.length ? configured : DEFAULT_PLACEHOLDER.frames;
  const tick = Number.isFinite(now) && now >= 0 ? Math.floor(now / 1000) : 0;   /* a bad clock shows frame 0 */
  const frame = frames[tick % frames.length];
  return typeof frame === "string" ? plainReading(frame) : "";                /* cleaned like any reading */
}

function blankWidget(state, width) {
  return { state, text: " ".repeat(width), segments: [], padding: width, dress: "plain", uri: "", tooltip: "", action: "" };
}

/* the last resort when even the blank fallback can't be built (a width too
   big to print): nothing at all, hidden */
function nothingWidget() {
  return { state: "hidden", text: "", segments: [], padding: 0, dress: "plain", uri: "", tooltip: "", action: "" };
}

function absentWidget(def, manifest, now) {
  def = def && typeof def === "object" ? def : {};
  manifest = manifest && typeof manifest === "object" ? manifest : {};
  const width = widgetWidth(def);
  if (manifest.hideAbsent === true || def.hideAbsent === true) return blankWidget("hidden", width);
  const color = (manifest.placeholder && typeof manifest.placeholder.color === "string") ? manifest.placeholder.color : DEFAULT_PLACEHOLDER.color;
  const fitted = fitParts(placeholderFrame(manifest, now), width);
  return Object.assign(blankWidget("placeholder", width), {
    text: fitted.content + " ".repeat(fitted.padding),
    segments: fitted.content ? [{ text: fitted.content, color }] : [],
    padding: fitted.padding
  });
}

/* step 2's first half, one entry per atom in order: { content, padding, color } */
function atomPieces(def, readings) {
  return (Array.isArray(def.atoms) ? def.atoms : []).map(atom => {
    const width = atomWidth(atom);
    const fitted = width > 0 ? fitParts(atomFace(atom, readings), width) : { content: "", padding: 0 };
    return { content: fitted.content, padding: fitted.padding, color: atomColor(atom, readings) };
  });
}

/* host (optional): "mod" judges the action as a mod's press would run it
   (isAllowedAction: a session verb stays, a tip action goes); without it the
   result is the status line's. */
function resolveWidget(def, manifest, readings, now, platform, host) {
  def = def && typeof def === "object" ? def : {};
  manifest = manifest && typeof manifest === "object" ? manifest : {};
  try {
    const known = readings && typeof readings === "object" ? readings : {};
    const sensors = [...new Set(atomSensors(def))];
    if (sensors.length > 0 && sensors.every(id => !hasOwn(known, id) || known[id] === undefined || known[id] === null)) return absentWidget(def, manifest, now);
    /* 2. fit each atom, then string them: content colored, padding bare */
    const pieces = atomPieces(def, known);
    const segments = [];
    const add = (text, color) => {
      if (!text) return;
      const last = segments[segments.length - 1];
      if (last && last.color === color) last.text += text;           /* one color is wrapped once */
      else segments.push({ text, color });
    };
    pieces.forEach((piece, index) => {
      add(piece.content, piece.color);
      if (index < pieces.length - 1) add(" ".repeat(piece.padding), "");
    });
    const padding = pieces.length ? pieces[pieces.length - 1].padding : 0;
    const tooltip = resolveTooltip(def.tooltip, known);
    const filled = typeof def.action === "string" ? cleanUri(fillTemplate(def.action, { data: known }) || "") : "";
    const action = filled && isAllowedAction(filled, platform, host) ? filled : "";   /* a scheme outside the list: no link */
    const visible = pieces.some(piece => piece.content.trim() !== "");      /* a blank atom is not something to click */
    const uri = visible && (tooltip || action) ? cleanUri(composeUri(tooltip, action, platform)) : "";
    const dress = uri && (def.dress === "link" || def.dress === "button") ? "link" : "plain";
    return { state: "ok", text: segments.map(segment => segment.text).join("") + " ".repeat(padding), segments, padding, dress, uri, tooltip, action };
  } catch (error) {
    try { return absentWidget(def, manifest, now); } catch (again) { return nothingWidget(); }
  }
}

/* ---------- one widget as parts (for a mod) ----------
   A terminal link covers a whole widget; a mod can make each atom a control
   of its own. resolveParts(def, manifest, readings, now, platform) ->
   { widget, parts }:
     widget  resolveWidget's result for host "mod"
     parts   [{ text, color, action }]; their texts joined are widget.text
       state "ok": one part per atom, in order
         text    the atom's fitted content, then its own padding
         color   the atom's color ("" for none)
         action  the atom's own `action` template when it has one, else the
                 widget's: filled, cleaned and judged as resolveWidget does
                 (for host "mod"), then as composeUri gives it with no
                 tooltip, so on "unix" a file:/// path is the handler's open.
                 "" when there is none, when it is not allowed (the widget's
                 does not stand in for an atom's own), and on a part that
                 shows nothing (showsNothing): what can not be seen can not
                 be pressed
       placeholder / hidden: one part, the widget's whole text, no action
   The widget's own action is taken from `widget`, where it is already filled
   and judged: 1000 atoms that share it share one string, worked out once.
   The status line never reads an atom's action. A throw counts as absent. */
function partAction(atom, inherited, readings, platform) {
  if (typeof atom.action !== "string" || !atom.action) return inherited;
  const filled = cleanUri(fillTemplate(atom.action, { data: readings }) || "");
  return filled && isAllowedAction(filled, platform, "mod") ? cleanUri(composeUri("", filled, platform)) : "";
}

/* Does this content put anything on the screen? Not when it is blank, when it
   measures no cell (a combining mark alone), or when every character of it
   is one that draws nothing: a space of any kind, the blank braille cell, or
   a code point Unicode says to leave undrawn (Default_Ignorable_Code_Point:
   the zero-width space and joiners, direction marks such as U+200E, the soft
   hyphen, fillers, variation selectors, tags). cellWidth counts several of
   those as a cell, so it can not be the only question. */
function showsNothing(content) {
  return cellWidth(content) === 0 || content.replace(/[\s\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gu, "") === "";
}

/* a placeholder or hidden widget's one part: its text, and the frame's color if a frame shows */
function absentParts(widget) {
  return [{ text: widget.text, color: widget.segments.length ? widget.segments[0].color : "", action: "" }];
}

function resolveParts(def, manifest, readings, now, platform) {
  def = def && typeof def === "object" ? def : {};
  try {
    const widget = resolveWidget(def, manifest, readings, now, platform, "mod");
    if (widget.state !== "ok") return { widget, parts: absentParts(widget) };
    const known = readings && typeof readings === "object" ? readings : {};
    const inherited = widget.action ? cleanUri(composeUri("", widget.action, platform)) : "";
    const parts = atomPieces(def, known).map((piece, index) => ({
      text: piece.content + " ".repeat(piece.padding),
      color: piece.color,
      action: showsNothing(piece.content) ? "" : partAction(def.atoms[index], inherited, known, platform)
    }));
    return { widget, parts };
  } catch (error) {
    let widget;
    try { widget = absentWidget(def, manifest, now); } catch (again) { widget = nothingWidget(); }
    return { widget, parts: absentParts(widget) };
  }
}

/* ---------- the whole bar (lean §4, D17, D20) ----------
   layoutBar(manifest, readingsFor, now): the one row walk. For each row, in
   array order, each item in order:
     widget    resolved at its declared width (readingsFor(def) gives the
               readings it needs; a throw there leaves the widget absent)
     separator the type's text: manifest.separators, else the catalog's,
               else one space
   used = Σ widget widths + Σ separator widths, from declarations alone.
   The engine adds colors and links to this result; the webapp prints it as
   plain text (previewRows). Nothing is inserted, inferred or reflowed.
   host (optional) "mod": each widget is resolved for a mod and its item also
   carries `parts` (resolveParts); the walk and every width are the same. */
function separatorOf(type, manifest) {
  const usable = entry => entry && typeof entry === "object" && typeof entry.text === "string";
  const own = manifest.separators && typeof manifest.separators === "object" && hasOwn(manifest.separators, type) ? manifest.separators[type] : null;
  if (usable(own)) return own;                                         /* null or not an object: fall through */
  return hasOwn(CATALOG.separators, type) && usable(CATALOG.separators[type]) ? CATALOG.separators[type] : FALLBACK_SEPARATOR;
}

function layoutBar(manifest, readingsFor, now, platform, host) {
  if (!manifest || typeof manifest !== "object" || !Array.isArray(manifest.rows)) return [];
  return manifest.rows.map(rowDef => {
    const items = [];
    let used = 0;
    (rowDef && Array.isArray(rowDef.items) ? rowDef.items : []).forEach(item => {
      if (item && typeof item.sep === "string") {
        const text = plainReading(separatorOf(item.sep, manifest).text);   /* cleaned like any text */
        items.push({ kind: "sep", type: item.sep, text });
        used += cellWidth(text);
      } else if (item && typeof item === "object") {
        let readings = {};
        try { readings = readingsFor(item) || {}; } catch (error) { /* absent below */ }
        if (host === "mod") items.push(Object.assign({ kind: "widget", def: item }, resolveParts(item, manifest, readings, now, platform)));
        else items.push({ kind: "widget", def: item, widget: resolveWidget(item, manifest, readings, now, platform) });
        used += widgetWidth(item);
      }
    });
    return { budget: rowDef && typeof rowDef === "object" ? rowDef.budget : undefined, used, items };
  });
}

/* previewRows: the rows that have items, each joined as plain text */
function previewRows(manifest, readings, now, platform) {
  return layoutBar(manifest, () => readings, now, platform)
    .filter(row => row.items.length > 0)
    .map(row => row.items.map(item => (item.kind === "widget" ? item.widget.text : item.text)).join(""));
}

/* ---------- validation ----------
   Order and wording are pinned by contract/manifest.vectors.json; the
   engine reports the same reasons. First failure wins: the document, then
   the separators, then every row's shape, then each item in order. Every
   size is held to LIMITS, each checked where its part is. */
function validateManifest(doc) {
  const fail = reason => ({ ok: false, reason });
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return fail("manifest must be a JSON object");
  if (doc.version !== 2) return fail("version must be 2");
  let characters;
  try { characters = JSON.stringify(doc).length; } catch (error) { return fail("nested too deeply"); }
  if (characters > LIMITS.characters) return fail("larger than " + LIMITS.characters + " characters");
  /* the pre-atom shape: widgets[] that has widgets in it, or rows of the old
     kind (a `row` number, no items). An empty leftover widgets[] beside valid
     rows is just an unknown field. */
  const hasItems = Array.isArray(doc.rows) && doc.rows.some(rowDef => rowDef && Array.isArray(rowDef.items));
  const oldRows = Array.isArray(doc.rows) && doc.rows.some(rowDef => rowDef && typeof rowDef === "object" && (hasOwn(rowDef, "row") || !Array.isArray(rowDef.items)));
  if (Array.isArray(doc.widgets) && !hasItems && (doc.widgets.length > 0 || oldRows)) return fail("this manifest uses widgets[]; it predates atoms and must be rebuilt in the webapp");
  if (!Array.isArray(doc.rows)) return fail("rows must be an array");
  if (doc.rows.length > LIMITS.rows) return fail("more than " + LIMITS.rows + " rows");
  const frames = doc.placeholder && Array.isArray(doc.placeholder.frames) ? doc.placeholder.frames : [];
  const longFrame = frames.findIndex(frame => typeof frame === "string" && frame.length > LIMITS.frameCharacters);
  if (longFrame >= 0) return fail("placeholder frame " + longFrame + " is longer than " + LIMITS.frameCharacters + " characters");
  if (doc.separators !== undefined) {
    if (!doc.separators || typeof doc.separators !== "object" || Array.isArray(doc.separators)) return fail("separators must be an object");
    for (const name of Object.keys(doc.separators)) {
      const type = doc.separators[name];
      if (!type || typeof type.text !== "string" || !Number.isInteger(type.width)) return fail("separator \"" + name + "\" needs text and an integer width");
      const actual = cellWidth(type.text);
      if (type.width !== actual) return fail("separator \"" + name + "\" declares width " + type.width + " but its text is " + actual + " cells");
      if (actual > LIMITS.cells) return fail("separator \"" + name + "\" is wider than " + LIMITS.cells + " cells");
    }
  }
  for (let index = 0; index < doc.rows.length; index++) {
    const rowDef = doc.rows[index];
    if (!rowDef || !isPositiveInteger(rowDef.budget) || !Array.isArray(rowDef.items)) return fail("rows[" + index + "] needs a positive integer budget and an items array");
    if (rowDef.items.length > LIMITS.items) return fail("rows[" + index + "] has more than " + LIMITS.items + " items");
  }
  const seen = new Set();
  for (let rowIndex = 0; rowIndex < doc.rows.length; rowIndex++) {
    const items = doc.rows[rowIndex].items;
    let cells = 0, separatorCharacters = 0;                        /* what this row will print, as layoutBar counts it */
    for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
      const item = items[itemIndex];
      const isSeparator = item && typeof item.sep === "string";
      const isWidget = item && typeof item === "object" && !Array.isArray(item) && (hasOwn(item, "id") || hasOwn(item, "atoms"));
      if (!isSeparator && !isWidget) return fail("rows[" + rowIndex + "].items[" + itemIndex + "] must be a widget or a separator");
      if (isSeparator) {
        const type = separatorOf(item.sep, doc);
        cells += isPositiveInteger(type.width) ? type.width : 0;
        separatorCharacters += type.text.length;
        continue;
      }
      if (typeof item.id !== "string" || !item.id) return fail("widget at rows[" + rowIndex + "].items[" + itemIndex + "] needs a non-empty string id");
      if (seen.has(item.id)) return fail("duplicate widget id \"" + item.id + "\"");
      seen.add(item.id);
      if (!Array.isArray(item.atoms) || item.atoms.length === 0) return fail("widget \"" + item.id + "\" needs a non-empty atoms array");
      for (let atomIndex = 0; atomIndex < item.atoms.length; atomIndex++) {
        const atom = item.atoms[atomIndex];
        if (!isAtom(atom)) return fail("widget \"" + item.id + "\" atom " + atomIndex + " must be one label, value or glyph");
        if (!isPositiveInteger(atom.width)) return fail("widget \"" + item.id + "\" atom " + atomIndex + " needs a positive integer width");
        if (atom.width > LIMITS.cells) return fail("widget \"" + item.id + "\" atom " + atomIndex + " is wider than " + LIMITS.cells + " cells");
      }
      cells += widgetWidth(item);
    }
    if (cells > LIMITS.cells) return fail("rows[" + rowIndex + "] is wider than " + LIMITS.cells + " cells");
    if (separatorCharacters > LIMITS.separatorCharacters) return fail("rows[" + rowIndex + "] prints more than " + LIMITS.separatorCharacters + " characters of separators");
  }
  return { ok: true };
}

/* an atom is exactly one of { label: text }, { value: "sensor.reading" },
   { glyph: set id | inline set }. An unknown set id is allowed: it prints blank. */
function isAtom(atom) {
  if (!atom || typeof atom !== "object" || Array.isArray(atom)) return false;
  const kinds = ["label", "value", "glyph"].filter(kind => hasOwn(atom, kind));
  if (kinds.length !== 1) return false;
  if (kinds[0] === "glyph") return typeof atom.glyph === "string" || glyphSetOf(atom.glyph) !== null;
  return typeof atom[kinds[0]] === "string";
}

/* ---------- editor model <-> manifest ----------
   The editor keeps the manifest itself as its model (state.manifest), so
   unknown fields at every level survive untouched. fromManifest fills the
   defaults a hand-written file may leave out. */
function defaultManifest() {
  return {
    version: 2,
    hideAbsent: false,
    placeholder: deepCopy(DEFAULT_PLACEHOLDER),
    separator: "space",
    separators: deepCopy(CATALOG.separators),
    rows: [
      { budget: DEFAULT_ROW_BUDGET, items: [] },
      { budget: DEFAULT_ROW_BUDGET, items: [] }
    ]
  };
}

/* Also repairs fields validateManifest leaves to the editor, so a pasted
   file can never break the page: placeholder frames must be a non-empty
   list of strings, the default separator needs a name, every row needs a
   positive integer budget (a missing one would switch budget enforcement
   off) and an items array. */
function fromManifest(doc) {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return { manifest: defaultManifest() };
  const manifest = deepCopy(doc);
  const defaults = defaultManifest();
  if (typeof manifest.hideAbsent !== "boolean") manifest.hideAbsent = false;
  if (!manifest.placeholder || typeof manifest.placeholder !== "object") manifest.placeholder = defaults.placeholder;
  const frames = manifest.placeholder.frames;
  if (!Array.isArray(frames) || !frames.length || !frames.every(frame => typeof frame === "string" && frame)) manifest.placeholder.frames = defaults.placeholder.frames;
  if (typeof manifest.placeholder.color !== "string") manifest.placeholder.color = defaults.placeholder.color;
  if (typeof manifest.separator !== "string") manifest.separator = defaults.separator;
  if (!manifest.separators) manifest.separators = defaults.separators;
  if (!Array.isArray(manifest.rows)) manifest.rows = [];
  manifest.rows.forEach(rowDef => {
    if (!rowDef || typeof rowDef !== "object") return;
    if (!isPositiveInteger(rowDef.budget)) rowDef.budget = DEFAULT_ROW_BUDGET;
    if (!Array.isArray(rowDef.items)) rowDef.items = [];
  });
  return { manifest };
}

function toManifest(state) {
  const held = state && state.manifest && typeof state.manifest === "object" ? state.manifest : defaultManifest();
  const manifest = deepCopy(held);
  manifest.version = 2;
  return manifest;
}

/* ---------- editor operations (lean D15, D17) ----------
   What the webapp does to a row's items. Only the webapp calls these; they
   live here so they are pure and tested without a browser
   (tests/webapp/contract.tests.js). Each one:
     1. deep-copies the manifest (the caller's copy is never changed)
     2. finds rows[rowIndex].items; a row that doesn't exist (rowIndex must
        be an integer naming a row with an items list) returns the copy
        unchanged
     3. changes that one array and returns the copy
   None of them throws, whatever it is given:
     a manifest that is not a JSON object (undefined, a string, an array,
     something JSON can't copy)    -> defaultManifest(), as fromManifest and
                                      toManifest answer the same garbage
     a widget that is not an object -> the copy unchanged (nothing inserted)
   One rule for positions, used by all three:
     where an item is TAKEN from (removeItem, moveItem's fromPos), the position
       must be an integer inside the row; anything else (negative, past the
       end, 1.5, NaN, a string) takes nothing: the copy comes back unchanged
     where an item is PUT (insertWidget, moveItem's toPos), an integer is
       clamped into the row (negative = the start, past the end = the end);
       anything that is not an integer means the end */
const isSeparatorItem = item => !!item && typeof item.sep === "string";   /* the same test layoutBar uses */
const isWidgetItem = item => !!item && typeof item === "object" && !isSeparatorItem(item);
const isPlainObject = value => !!value && typeof value === "object" && !Array.isArray(value);

/* a deep copy of a plain object, or null when it is not one or can't be
   copied (a cycle, a BigInt): the editor operations' "never throws" */
function copyOrNull(value) {
  if (!isPlainObject(value)) return null;
  try { return deepCopy(value); } catch (error) { return null; }
}

/* the items array of one row of `manifest`, or null when there is no such row */
function rowItems(manifest, rowIndex) {
  const rowDef = manifest && Array.isArray(manifest.rows) && Number.isInteger(rowIndex) ? manifest.rows[rowIndex] : null;
  return rowDef && Array.isArray(rowDef.items) ? rowDef.items : null;
}

/* where an item is put in `items` (the position rule above) */
function putPosition(position, items) {
  return Math.min(Math.max(0, Number.isInteger(position) ? position : items.length), items.length);
}
/* whether an item can be taken from `items` at `position` (the position rule above) */
function canTake(position, items) {
  return Number.isInteger(position) && position >= 0 && position < items.length;
}

/* insertWidget(manifest, rowIndex, position, widget) -> new manifest
   1. put a copy of the widget at `position` (the position rule above)
   2. D17: where the item now on its right is a widget, put the manifest's
      default separator between them; then the same on its left. Right first,
      so the widget's own index doesn't move under us.
   Nothing is added at a row edge or beside an existing separator. This is
   the only place a separator is ever added for the user. */
function insertWidget(manifest, rowIndex, position, widget) {
  const next = copyOrNull(manifest);
  if (!next) return defaultManifest();
  const items = rowItems(next, rowIndex), placed = copyOrNull(widget);
  if (!items || !placed) return next;
  const at = putPosition(position, items);
  const separator = () => ({ sep: typeof next.separator === "string" && next.separator ? next.separator : "space" });
  items.splice(at, 0, placed);
  if (isWidgetItem(items[at + 1])) items.splice(at + 1, 0, separator());
  if (isWidgetItem(items[at - 1])) items.splice(at, 0, separator());
  return next;
}

/* removeItem(manifest, rowIndex, position) -> new manifest without that one
   item. Separators beside a removed widget stay (D17: only the user removes
   them); removing a separator lets its neighbours abut. */
function removeItem(manifest, rowIndex, position) {
  const next = copyOrNull(manifest);
  if (!next) return defaultManifest();
  const items = rowItems(next, rowIndex);
  if (items && canTake(position, items)) items.splice(position, 1);
  return next;
}

/* moveItem(manifest, fromRow, fromPos, toRow, toPos) -> new manifest
   1. take the item out of its row
   2. put it back at `toPos` of the target row: the index it has afterwards
      (the position rule above)
   Nothing else moves, appears or goes: no separator follows a widget. */
function moveItem(manifest, fromRow, fromPos, toRow, toPos) {
  const next = copyOrNull(manifest);
  if (!next) return defaultManifest();
  const source = rowItems(next, fromRow), target = rowItems(next, toRow);
  if (!source || !target || !canTake(fromPos, source)) return next;
  const [item] = source.splice(fromPos, 1);
  target.splice(putPosition(toPos, target), 0, item);
  return next;
}

/* newAtom(kind, ref, sample) -> an atom with the width the catalog suggests
   (D15: a proposal; the user may type any other width into the manifest)
     "label"  ref = the text            { label: ref, width }
     "value"  ref = "<sensor>.<reading>" { value: ref, width }
     "glyph"  ref = a catalog set id     { glyph: ref, width }; an id the
                    catalog doesn't have prints blank, so it proposes 1 cell
              ref = an inline set        { glyph: a copy of it, width }
   Returns null, and never throws, for anything that would not be a valid
   atom (isAtom): another kind, or a glyph ref that is an object but not a
   usable inline set (no stops list). */
function newAtom(kind, ref, sample) {
  try {
    if (kind !== "label" && kind !== "value" && kind !== "glyph") return null;
    const inline = kind === "glyph" && ref !== null && typeof ref === "object";
    if (inline && !glyphSetOf(ref)) return null;
    const atom = { [kind]: inline ? deepCopy(ref) : String(ref) };
    atom.width = kind === "glyph" && !glyphSetOf(atom.glyph) ? 1 : suggestedWidth(atom, sample);
    return atom;
  } catch (error) { return null; }
}

/* Node (the engine and its tests) gets the functions as a module; in the
   browser this guard is skipped and the declarations above are globals
   the webapp's own script uses directly. */
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    EAST_ASIAN_WIDE, CATALOG, readingOf, formatValue, suggestedWidth, glyphSetOf,
    stripAnsi, graphemes, cellWidth, fitText, validateManifest, sensorsOf, widgetWidth,
    resolveWidget, resolveParts, resolveTooltip, composeUri, layoutBar, previewRows,
    CLAUDECTL_VERBS, SESSION_VERBS, SESSION_CHOICES, isAllowedAction, disallowedActions,
    defaultManifest, toManifest, fromManifest,
    insertWidget, removeItem, moveItem, newAtom
  };
}
