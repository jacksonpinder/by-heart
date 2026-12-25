// Pure functions with no DOM or storage, so the tests run in Node as well as the browser.
// Anything random takes an rng argument.

export const SCHEMA_VERSION = 3;

// Dates

export function todayISO(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return todayISO(dt);
}

export function daysBetween(fromISO, toISO) {
  const a = new Date(fromISO + 'T00:00:00');
  const b = new Date(toISO + 'T00:00:00');
  return Math.round((b - a) / 86400000);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function validYMD(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  const p = (n) => String(n).padStart(2, '0');
  return `${y}-${p(m)}-${p(d)}`;
}

function expandYear(yy) {
  // In 2026, 26 means 2026 and 27 means 1927.
  const pivot = new Date().getFullYear() % 100;
  return yy <= pivot ? 2000 + yy : 1900 + yy;
}

/** Returns YYYY-MM-DD, or null if the input isn't a date it knows. */
function parseDate(input) {
  const s = String(input).trim().toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ');
  if (!s) return null;

  let m;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)))
    return validYMD(+m[1], +m[2], +m[3]);

  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/))) {
    const y = m[3].length === 2 ? expandYear(+m[3]) : +m[3];
    return validYMD(y, +m[1], +m[2]); // US order
  }

  if ((m = s.match(/^(\d{2})(\d{2})(\d{4})$/))) return validYMD(+m[3], +m[1], +m[2]);
  if ((m = s.match(/^(\d{4})(\d{2})(\d{2})$/))) return validYMD(+m[1], +m[2], +m[3]);

  // "jan 5 1990" / "january 5 1990"
  if ((m = s.match(/^([a-z]{3,9}) (\d{1,2}) (\d{2}|\d{4})$/))) {
    const mo = MONTHS.indexOf(m[1].slice(0, 3));
    if (mo < 0) return null;
    const y = m[3].length === 2 ? expandYear(+m[3]) : +m[3];
    return validYMD(y, mo + 1, +m[2]);
  }
  // "5 jan 1990"
  if ((m = s.match(/^(\d{1,2}) ([a-z]{3,9}) (\d{2}|\d{4})$/))) {
    const mo = MONTHS.indexOf(m[2].slice(0, 3));
    if (mo < 0) return null;
    const y = m[3].length === 2 ? expandYear(+m[3]) : +m[3];
    return validYMD(y, mo + 1, +m[1]);
  }
  return null;
}

// Normalizing and comparing

/** The form an answer is stored and compared in. Null means a date that can't be read. */
export function normalize(value, format) {
  const s = value == null ? '' : String(value);
  switch (format) {
    case 'digits':
      return s.replace(/[^0-9]/g, '');
    case 'alphanumeric':
      return s.replace(/[^0-9a-z]/gi, '').toUpperCase();
    case 'date':
      return parseDate(s);
    case 'text':
      return s.trim().replace(/\s+/g, ' ');
    default:
      throw new Error(`unknown format: ${format}`);
  }
}

/** Both values must already be normalized. */
export function equals(a, b, format) {
  if (a == null || b == null) return false;
  if (format === 'text') return a.toLowerCase() === b.toLowerCase();
  return a === b;
}

// Chunking

export const PRESETS = Object.freeze([
  { id: 'ssn', pattern: [3, 2, 4] },
  { id: 'phone', pattern: [3, 3, 4] },
  { id: 'card', pattern: [4, 4, 4, 4] },
  { id: 'none', pattern: null }, // one chunk, however long the answer is
]);

export function presetPattern(id, length) {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) return null;
  return p.pattern ? p.pattern.slice() : [length];
}

export function validatePattern(pattern, length) {
  if (!Array.isArray(pattern) || pattern.length === 0) return 'Enter the group sizes.';
  if (pattern.some((n) => !Number.isInteger(n) || n < 1)) return 'Every group needs at least one character.';
  const sum = pattern.reduce((a, b) => a + b, 0);
  if (sum !== length) return `Groups add up to ${sum}, but the answer is ${length} characters.`;
  return null;
}

export function parsePatternText(text, length) {
  const parts = String(text).trim().split(/[^0-9]+/).filter(Boolean).map(Number);
  const err = validatePattern(parts, length);
  return err ? { error: err } : { pattern: parts };
}

export function chunksOf(answer, pattern) {
  const out = [];
  let i = 0;
  for (const n of pattern) {
    out.push(answer.slice(i, i + n));
    i += n;
  }
  return out;
}

function chunkSpans(pattern) {
  const out = [];
  let i = 0;
  for (const n of pattern) {
    out.push([i, i + n]);
    i += n;
  }
  return out;
}

/** Where the groups split: [3, 2, 4] breaks at [3, 5]. */
export function breaksFromPattern(pattern) {
  const b = [];
  let i = 0;
  for (let k = 0; k < pattern.length - 1; k++) {
    i += pattern[k];
    b.push(i);
  }
  return b;
}

export function patternFromBreaks(length, breaks) {
  const cuts = [...new Set(breaks)].filter((b) => b > 0 && b < length).sort((a, b) => a - b);
  const pattern = [];
  let prev = 0;
  for (const c of cuts) {
    pattern.push(c - prev);
    prev = c;
  }
  pattern.push(length - prev);
  return pattern;
}

/** An answer with one group gets no cues, so it's always tested blank. */
export function maxCueLevel(pattern) {
  return pattern.length > 1 ? pattern.length : 0;
}

/** At level n, the first n chunks show their first character. */
export function cueCells(answer, pattern, level) {
  return chunksOf(answer, pattern).map((c, i) =>
    [...c].map((ch, j) => ({ char: ch, shown: i < level && j === 0 }))
  );
}

export function formatAnswer(answer, pattern, sep = '-') {
  return chunksOf(answer, pattern).join(sep);
}

/** Keeps the memory aid of every chunk whose start and end didn't move. */
export function remapMediators(oldPattern, newPattern, oldMediators = []) {
  const oldSpans = chunkSpans(oldPattern);
  const newSpans = chunkSpans(newPattern);
  return newSpans.map(([s, e]) => {
    const k = oldSpans.findIndex(([os, oe]) => os === s && oe === e);
    return k >= 0 ? oldMediators[k] || '' : '';
  });
}

// Diff

export function editDistance(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/** Finds wrong and swapped characters when the lengths match. Positions start at 1. */
export function diff(expected, actual, format) {
  if (format === 'text') { // equals() ignores capitals in text, so this has to as well
    expected = expected.toLowerCase();
    actual = actual.toLowerCase();
  }
  const correct = expected === actual;
  const base = {
    correct,
    editDistance: editDistance(expected, actual),
    expectedLength: expected.length,
    actualLength: actual.length,
    lengthMismatch: expected.length !== actual.length,
    substitutions: [],
    transpositions: [],
  };
  if (correct || base.lengthMismatch) return base;

  const bad = [];
  for (let i = 0; i < expected.length; i++) if (expected[i] !== actual[i]) bad.push(i);

  const used = new Set();
  for (const i of bad) {
    if (used.has(i)) continue;
    const j = bad.find(
      (k) => k > i && !used.has(k) && expected[i] === actual[k] && expected[k] === actual[i]
    );
    if (j !== undefined) {
      used.add(i);
      used.add(j);
      base.transpositions.push([i + 1, j + 1]);
    }
  }
  base.substitutions = bad.filter((i) => !used.has(i)).map((i) => i + 1);
  return base;
}

export function describeDiff(d) {
  if (d.correct) return [];
  const lines = [];
  if (d.lengthMismatch) {
    lines.push(`You entered ${d.actualLength} characters; the answer has ${d.expectedLength}.`);
    return lines;
  }
  for (const [i, j] of d.transpositions) {
    lines.push(j === i + 1
      ? `You swapped positions ${i} and ${j}.`
      : `You swapped positions ${i} and ${j}. They aren't next to each other, so check the groups.`);
  }
  if (d.substitutions.length === 1) lines.push(`Position ${d.substitutions[0]} is wrong.`);
  else if (d.substitutions.length > 1)
    lines.push(`Positions ${d.substitutions.join(', ')} are wrong.`);
  return lines;
}

// Fading cues

/** One cue fewer after a correct answer, one more after a miss or a hint. */
export function applyFade(cueLevel, pattern, correct, hintUsed) {
  const cap = maxCueLevel(pattern);
  if (correct && !hintUsed) return Math.max(0, cueLevel - 1);
  return Math.min(cap, cueLevel + 1);
}

// Scheduling

export const BOX_INTERVALS = Object.freeze({ 1: 1, 2: 2, 3: 4, 4: 7, 5: 14, 6: 30 });
export const MAX_BOX = 6;

/**
 * A card moves up a box only when it's answered with no cues and no hint.
 * With help it stays in its box, and a miss sends it back to box 1.
 */
export function nextSchedule({ box }, correct, attemptCueLevel, today, hintUsed = false) {
  if (!correct) {
    return { box: 1, dueDate: addDays(today, BOX_INTERVALS[1]), advanced: false };
  }
  if (attemptCueLevel === 0 && !hintUsed) {
    const nb = Math.min(MAX_BOX, box + 1);
    return { box: nb, dueDate: addDays(today, BOX_INTERVALS[nb]), advanced: nb > box };
  }
  return { box, dueDate: addDays(today, BOX_INTERVALS[box]), advanced: false };
}

// Building a session

function defaultRng() {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0] / 2 ** 32;
  }
  return Math.random();
}

export function shuffle(arr, rng = defaultRng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Priority

export const PRIORITY = { LOW: 0, NORMAL: 1, HIGH: 2 };
export const PRIORITY_LABELS = { 0: 'Low', 1: 'Normal', 2: 'High' };

/**
 * How many overdue days one priority level is worth. A Low card passes a Normal card
 * due today after two weeks, and a High one after four, so no card waits forever.
 */
export const PRIORITY_DAYS = 14;

/** Cards saved before priority existed count as Normal. */
export function cardPriority(card) {
  const p = card && card.priority;
  return p === PRIORITY.LOW || p === PRIORITY.HIGH ? p : PRIORITY.NORMAL;
}

export function urgency(card, today) {
  return daysBetween(card.dueDate, today)
    + cardPriority(card) * PRIORITY_DAYS
    + (isLearning(card) ? LEARNING_URGENCY_BONUS : 0);
}

// Learning steps

/**
 * Steps for a card you don't know yet. Even with every cue showing, a review expects you
 * to recall most of the answer, so a new card starts with all of it on screen and hides
 * more at each step. After the last step it moves to normal reviews with every cue on.
 * See docs/how-reviews-work.md.
 */
export const LEARN_STEPS = 4;

/** Half a priority level: learning cards come first among cards with the same priority and due date. */
const LEARNING_URGENCY_BONUS = 7;

export const CONFIDENCE = { NEW: 'new', FAMILIAR: 'familiar', KNOWN: 'known' };

/** learnStep is null once a card has moved to normal reviews. */
export function isLearning(card) {
  return !!card && card.learnStep != null;
}

export function learnStepFor(confidence) {
  if (confidence === CONFIDENCE.KNOWN) return null;
  if (confidence === CONFIDENCE.FAMILIAR) return LEARN_STEPS - 1;
  return 0;
}

export function confidenceOf(card) {
  if (!isLearning(card)) return CONFIDENCE.KNOWN;
  return card.learnStep >= LEARN_STEPS - 1 ? CONFIDENCE.FAMILIAR : CONFIDENCE.NEW;
}

/** Which chunks to hide. The last step hides half, rounded up. */
export function gapPlan(pattern, step, rng = defaultRng) {
  const n = pattern.length;
  if (n <= 1) return [0];
  const count = step >= 3 ? Math.max(1, Math.ceil(n / 2)) : 1;
  return shuffle([...Array(n).keys()], rng).slice(0, count).sort((a, b) => a - b);
}

/** Like cueCells, but hides whole chunks. */
export function gapCells(answer, pattern, hidden = []) {
  const h = new Set(hidden);
  return chunksOf(answer, pattern).map((c, i) =>
    [...c].map((ch) => ({ char: ch, shown: !h.has(i) }))
  );
}

/**
 * Writing memory aids ("anchor") comes first, and comes back until the card has one.
 * After that it's partly random, so you can't answer from the order of the session.
 */
export function pickActivity(card, rng = defaultRng) {
  const step = card.learnStep || 0;
  const noMediators = (card.mediators || []).every((m) => !m || !m.trim());
  if (step === 0 || noMediators) return 'anchor';
  if (card.chunkPattern.length <= 1) return 'gap'; // nothing to assemble
  if (step === 1) return rng() < 0.75 ? 'assemble' : 'gap';
  if (step === 2) return rng() < 0.5 ? 'assemble' : 'gap';
  return 'gap';
}

/** The real chunks plus wrong ones that differ by a single character. */
export function assembleTiles(answer, pattern, rng = defaultRng, extra = 2) {
  const chunks = chunksOf(answer, pattern);
  const alphabet = [...new Set(answer.split(''))];
  const pool = alphabet.length > 1 ? alphabet : [...'0123456789'];
  const distractors = [];
  for (let guard = 0; distractors.length < extra && guard < 200; guard++) {
    const base = chunks[Math.floor(rng() * chunks.length)];
    if (!base || !base.length) break;
    const pos = Math.floor(rng() * base.length);
    const ch = pool[Math.floor(rng() * pool.length)];
    const cand = base.slice(0, pos) + ch + base.slice(pos + 1);
    if (cand !== base && !chunks.includes(cand) && !distractors.includes(cand)) distractors.push(cand);
  }
  return { correct: chunks, tiles: shuffle([...chunks, ...distractors], rng) };
}

/** A miss costs one step, not all of them. */
export function advanceLearning(card, correct) {
  const step = card.learnStep || 0;
  if (!correct) return { learnStep: Math.max(0, step - 1), graduated: false };
  const next = step + 1;
  if (next >= LEARN_STEPS) {
    return { learnStep: null, graduated: true, cueLevel: maxCueLevel(card.chunkPattern) };
  }
  return { learnStep: next, graduated: false };
}

/**
 * The most urgent due cards, up to the cap, in random order. Cards over the cap keep
 * their due date, so they're more overdue tomorrow and rank higher.
 */
export function buildQueue(cards, today, cap = 15, rng = defaultRng) {
  const due = cards.filter((c) => c.dueDate <= today);
  const ranked = due
    .slice()
    .sort((a, b) => urgency(b, today) - urgency(a, today) || (a.createdAt < b.createdAt ? -1 : 1));
  const taken = ranked.slice(0, cap);
  const rolled = ranked.slice(cap);
  return { queue: shuffle(taken, rng), rolled };
}

/** For "Keep going": another session without the cards already seen. */
export function nextBatch(cards, today, cap = 15, excludeIds = [], rng = defaultRng) {
  const skip = new Set(excludeIds);
  return buildQueue(cards.filter((c) => !skip.has(c.id)), today, cap, rng);
}

export function nextDueDate(cards, today) {
  const future = cards.filter((c) => c.dueDate > today).map((c) => c.dueDate).sort();
  return future[0] || null;
}

/** For "Practice anyway": the cards closest to being due. */
export function practiceSet(cards, today, n = 5, rng = defaultRng) {
  const sorted = cards
    .slice()
    .sort((a, b) => Math.abs(daysBetween(today, a.dueDate)) - Math.abs(daysBetween(today, b.dueDate)));
  return shuffle(sorted.slice(0, n), rng);
}

// Hint and memory aid checks

/** Only warnings, because sometimes a digit belongs in the hint. */
export function hintWarnings(hint, answer, pattern) {
  const warnings = [];
  if (!hint) return warnings;
  const runs = hint.match(/\d+/g) || [];
  const leaked = [...new Set(runs.filter((r) => answer.includes(r)))];
  if (leaked.length) {
    warnings.push(
      `This hint contains part of the answer: ${leaked.join(', ')}.`
    );
  }
  const lower = hint.toLowerCase();
  const chunkLeak = chunksOf(answer, pattern).filter((c) => c.length > 1 && lower.includes(c.toLowerCase()));
  if (chunkLeak.length) warnings.push(`This hint spells out ${chunkLeak.length > 1 ? 'groups' : 'a group'} of the answer.`);
  return warnings;
}

/** How often a review also asks for a memory aid. */
const MEDIATOR_TEST_RATE = 0.25;

export function shouldTestMediator(card, rng = defaultRng) {
  const withText = (card.mediators || []).map((m, i) => (m && m.trim() ? i : -1)).filter((i) => i >= 0);
  if (!withText.length) return null;
  if (rng() >= MEDIATOR_TEST_RATE) return null;
  return withText[Math.floor(rng() * withText.length)];
}

// Cards and saved state

export function newCard({ label, format, answer, chunkPattern, mediators, hint, priority, confidence }, today = todayISO()) {
  const pattern = chunkPattern && chunkPattern.length ? chunkPattern.slice() : [answer.length];
  const patternError = validatePattern(pattern, answer.length);
  if (patternError) throw new Error(`newCard: ${patternError}`);
  return {
    id: cardId(),
    label,
    format,
    answer,
    chunkPattern: pattern,
    mediators: mediators && mediators.length ? mediators : pattern.map(() => ''),
    hint: hint || '',
    priority: cardPriority({ priority }),
    learnStep: learnStepFor(confidence || CONFIDENCE.NEW),
    cueLevel: maxCueLevel(pattern),
    box: 1,
    dueDate: today,
    createdAt: new Date().toISOString(),
  };
}

/** Returns the updated card and the attempt to log. Practice logs an attempt but leaves the card alone. */
export function applyAttempt(card, opts, today = todayISO(), ts = new Date().toISOString()) {
  const {
    correct,
    hintUsed = false,
    mediatorTested = false,
    mediatorRecalled = null,
    editDistance = 0,
    optional = false,
    activity = null,
  } = opts;

  const attempt = {
    cardId: card.id,
    ts,
    correct,
    cueLevel: card.cueLevel,
    hintUsed,
    mediatorTested,
    mediatorRecalled,
    editDistance,
    optional,
    activity,
    learnStep: isLearning(card) ? card.learnStep : null,
  };

  if (optional) {
    return { card, attempt, cueTo: card.cueLevel, advanced: false, graduated: false };
  }

  // Learning cards stay in box 1, so they come back tomorrow either way.
  if (isLearning(card)) {
    const adv = advanceLearning(card, correct);
    const next = {
      ...card,
      learnStep: adv.learnStep,
      box: 1,
      dueDate: addDays(today, BOX_INTERVALS[1]),
    };
    if (adv.graduated) next.cueLevel = adv.cueLevel;
    return { card: next, attempt, cueTo: next.cueLevel, advanced: adv.graduated, graduated: adv.graduated };
  }

  const cueTo = applyFade(card.cueLevel, card.chunkPattern, correct, hintUsed);
  const sched = nextSchedule(card, correct, card.cueLevel, today, hintUsed);
  return {
    card: { ...card, cueLevel: cueTo, box: sched.box, dueDate: sched.dueDate },
    attempt,
    cueTo,
    advanced: sched.advanced,
    graduated: false,
  };
}

function cardId() {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function emptyState() {
  return { schemaVersion: SCHEMA_VERSION, cards: [], attempts: [], lastExportAt: null, sessionCap: 15 };
}

/** Fills in fields that older vaults and backups don't have. Safe to run twice. */
export function migrateState(state) {
  if (!state) return state;
  if (state.sessionCap == null) state.sessionCap = 15;
  state.cards = (state.cards || []).map((c) => ({
    ...c,
    priority: cardPriority(c),
    // Cards from before learning steps existed are already in normal reviews.
    learnStep: c.learnStep === undefined ? null : c.learnStep,
  }));
  state.schemaVersion = SCHEMA_VERSION;
  return state;
}
