// logic.js — pure functions. No DOM, no storage, no crypto.
// Everything here is deterministic (except shuffle, which takes an injectable rng)
// so the test page and the node runner can both exercise it.

export const SCHEMA_VERSION = 3;

/* ------------------------------------------------------------------ dates */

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
  // Two-digit years: anything past the current two-digit year is last century.
  const pivot = new Date().getFullYear() % 100;
  return yy <= pivot ? 2000 + yy : 1900 + yy;
}

/** Parse the obvious human input forms into ISO 8601. Returns null if unparseable. */
export function parseDate(input) {
  const s = String(input).trim().toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ');
  if (!s) return null;

  let m;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)))
    return validYMD(+m[1], +m[2], +m[3]);

  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/))) {
    const y = m[3].length === 2 ? expandYear(+m[3]) : +m[3];
    return validYMD(y, +m[1], +m[2]); // US order, matching the keypad habit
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

/* ----------------------------------------------------- normalize & compare */

export const FORMATS = ['digits', 'alphanumeric', 'date', 'text'];

/**
 * Reduce input to its canonical stored form.
 * Returns null when a date can't be parsed; callers treat that as invalid input.
 */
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

/** Format-aware equality on already-normalized values. */
export function equals(a, b, format) {
  if (a == null || b == null) return false;
  if (format === 'text') return a.toLowerCase() === b.toLowerCase();
  return a === b;
}

/* -------------------------------------------------------------- chunking */

export const PRESETS = Object.freeze([
  { id: 'ssn', label: 'SSN', pattern: [3, 2, 4] },
  { id: 'phone', label: 'Phone', pattern: [3, 3, 4] },
  { id: 'card', label: 'Card', pattern: [4, 4, 4, 4] },
  { id: 'none', label: 'None', pattern: null }, // null => single chunk of full length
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

/** Split an answer into its chunk strings. */
export function chunksOf(answer, pattern) {
  const out = [];
  let i = 0;
  for (const n of pattern) {
    out.push(answer.slice(i, i + n));
    i += n;
  }
  return out;
}

/** Character offsets of each chunk, used to tell which boundaries moved. */
export function chunkSpans(pattern) {
  const out = [];
  let i = 0;
  for (const n of pattern) {
    out.push([i, i + n]);
    i += n;
  }
  return out;
}

/** Breaks are the gap indices that carry a separator: [3,5] === pattern [3,2,...]. */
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

/**
 * Cue policy: a lone chunk has no scaffold to fade, so it is always tested blank.
 * ("None: single chunk, cue level always 0.")
 */
export function maxCueLevel(pattern) {
  return pattern.length > 1 ? pattern.length : 0;
}

/**
 * Level n means "the first n chunks show their initial character".
 * Support drops from the end backward, so the last chunk is the first to go dark.
 */
export function cueMask(answer, pattern, level, { mask = '_', sep = '-' } = {}) {
  const chunks = chunksOf(answer, pattern);
  return chunks
    .map((c, i) => (i < level ? c[0] + mask.repeat(Math.max(0, c.length - 1)) : mask.repeat(c.length)))
    .join(sep);
}

/** Same thing as data, for the animated cell-by-cell renderer. */
export function cueCells(answer, pattern, level) {
  return chunksOf(answer, pattern).map((c, i) =>
    [...c].map((ch, j) => ({ char: ch, shown: i < level && j === 0 }))
  );
}

export function formatAnswer(answer, pattern, sep = '-') {
  return chunksOf(answer, pattern).join(sep);
}

/** Carry mediator text across a re-chunk for every chunk whose boundaries didn't move. */
export function remapMediators(oldPattern, newPattern, oldMediators = []) {
  const oldSpans = chunkSpans(oldPattern);
  const newSpans = chunkSpans(newPattern);
  return newSpans.map(([s, e]) => {
    const k = oldSpans.findIndex(([os, oe]) => os === s && oe === e);
    return k >= 0 ? oldMediators[k] || '' : '';
  });
}

/* ------------------------------------------------------------------- diff */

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

/**
 * Character-level comparison. When the lengths match we can say exactly which
 * positions are wrong, and pull out transpositions — the most common way to
 * miss a number you actually know.
 * Positions returned are 1-based, because that's how they get read aloud.
 */
export function diff(expected, actual) {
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

/** Plain-language version of a diff, for the feedback panel. */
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

/* -------------------------------------------------------------- fade rule */

/**
 * Cues fade down on a clean success and ratchet back up on a miss.
 * Asking for a hint counts as a miss for scaffolding purposes even when the
 * answer was right — that's the point of logging hint use.
 */
export function applyFade(cueLevel, pattern, correct, hintUsed) {
  const cap = maxCueLevel(pattern);
  if (correct && !hintUsed) return Math.max(0, cueLevel - 1);
  return Math.min(cap, cueLevel + 1);
}

/* -------------------------------------------------------------- scheduler */

export const BOX_INTERVALS = Object.freeze({ 1: 1, 2: 2, 3: 4, 4: 7, 5: 14, 6: 30 });
export const MAX_BOX = 6;

/**
 * A card only climbs the ladder when it was produced cold, at cue level 0.
 * Correct-with-cues holds position: the fade rule has already moved the
 * scaffold, and that's the progress being made.
 *
 * Asking for a hint counts as help even at cue level 0, so it blocks the
 * advance the same way a visible cue would. Otherwise the escape hatch is free
 * and the interval stretches on a recall that never actually happened cold.
 */
export function nextSchedule({ box }, correct, attemptCueLevel, today, hintUsed = false) {
  if (!correct) {
    return { box: 1, dueDate: addDays(today, BOX_INTERVALS[1]), advanced: false, demoted: box > 1 };
  }
  if (attemptCueLevel === 0 && !hintUsed) {
    const nb = Math.min(MAX_BOX, box + 1);
    return { box: nb, dueDate: addDays(today, BOX_INTERVALS[nb]), advanced: nb > box, demoted: false };
  }
  return { box, dueDate: addDays(today, BOX_INTERVALS[box]), advanced: false, demoted: false };
}

/* ------------------------------------------------------------ queue build */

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

/* -------------------------------------------------------------- priority */

export const PRIORITY = { LOW: 0, NORMAL: 1, HIGH: 2 };
export const PRIORITY_LABELS = { 0: 'Low', 1: 'Normal', 2: 'High' };

/**
 * What one priority tier is worth, in days of being overdue.
 *
 * Priority orders the queue, but it does not gate it forever: urgency is
 * `daysOverdue + priority * PRIORITY_DAYS`, so a neglected Low card climbs and
 * eventually outranks a High card that has only just come due. At 14 a Low card
 * overtakes a same-day Normal after two weeks and a same-day High after four.
 *
 * A hard gate would be simpler, but it lets a card go unseen indefinitely while
 * the app reports nothing wrong — the one failure a memory system must not have.
 */
export const PRIORITY_DAYS = 14;

/** Cards written before priority existed read as Normal. */
export function cardPriority(card) {
  const p = card && card.priority;
  return p === PRIORITY.LOW || p === PRIORITY.HIGH ? p : PRIORITY.NORMAL;
}

export function urgency(card, today) {
  return daysBetween(card.dueDate, today)
    + cardPriority(card) * PRIORITY_DAYS
    + (isLearning(card) ? LEARNING_URGENCY_BONUS : 0);
}

/* -------------------------------------------------------- learning phase */

/**
 * Retrieval practice only pays off when retrieval succeeds. On material you
 * cannot produce at all, a blank box teaches nothing and just costs morale —
 * and the cue ladder has no rung for that case: its *easiest* setting, every
 * chunk showing its initial, is still a recall test. A card you have never seen
 * has nowhere to start.
 *
 * These steps sit below that rung. They are encoding work rather than testing,
 * and they hand off to cue level max on graduation, so difficulty increases
 * monotonically across the join.
 *
 * Deliberately *not* an expanding-interval schedule. Landauer & Bjork argued
 * expanding retrieval was superior; Karpicke & Roediger later found equal
 * intervals better for long-term retention. That question is unsettled, so
 * scheduling stays with the box system and this ladder only decides how much of
 * the answer is on screen.
 */
export const LEARN_STEPS = 4;

/**
 * Half a priority tier. A card you cannot produce at all outranks an
 * equal-priority card you can, but a High review card still beats a Low
 * learning card — learning does not get to swallow the whole session.
 */
export const LEARNING_URGENCY_BONUS = 7;

export const CONFIDENCE = { NEW: 'new', FAMILIAR: 'familiar', KNOWN: 'known' };

/** `learnStep == null` means the card is out of learning and on the cue ladder. */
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

/** Which chunks are blanked for a gap check. Step 3 blanks half, rounded up. */
export function gapPlan(pattern, step, rng = defaultRng) {
  const n = pattern.length;
  if (n <= 1) return [0];
  const count = step >= 3 ? Math.max(1, Math.ceil(n / 2)) : 1;
  return shuffle([...Array(n).keys()], rng).slice(0, count).sort((a, b) => a - b);
}

/** Same cell shape as cueCells, but whole chunks are hidden rather than tails. */
export function gapCells(answer, pattern, hidden = []) {
  const h = new Set(hidden);
  return chunksOf(answer, pattern).map((c, i) =>
    [...c].map((ch) => ({ char: ch, shown: !h.has(i) }))
  );
}

/**
 * Anchor first and always if the card has no mediator yet — the later
 * activities lean on it, and it is the field that does the actual work.
 * After that the choice is weighted by step but not fixed, so the session does
 * not become a script you can answer from position alone.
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

/**
 * Tiles for the assemble step: the real chunks plus near misses built by
 * changing one character. Distractors have to be plausible or the step becomes
 * a shape-matching puzzle rather than a memory one.
 */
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

/** A miss costs a step rather than resetting: losing all progress deters retrying. */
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
 * The session is everything due, ranked by urgency, capped, then shuffled —
 * never grouped by type and never presented in rank order, since a predictable
 * slot becomes a cue of its own.
 *
 * Overflow past the cap is *not* rewritten to tomorrow's date. Those cards stay
 * where they are, which keeps their real overdue age intact and puts them at
 * the front of tomorrow's selection automatically.
 */
export function buildQueue(cards, today, cap = 15, rng = defaultRng) {
  const due = cards.filter((c) => c.dueDate <= today);
  const ranked = due
    .slice()
    .sort((a, b) => urgency(b, today) - urgency(a, today) || (a.createdAt < b.createdAt ? -1 : 1));
  const taken = ranked.slice(0, cap);
  const rolled = ranked.slice(cap);
  return { queue: shuffle(taken, rng), dueCount: due.length, rolled, cap };
}

/**
 * The next capped batch after `done` cards have been handled, for "keep going".
 * Recomputed from live cards so anything just reviewed has already moved out.
 */
export function nextBatch(cards, today, cap = 15, excludeIds = [], rng = defaultRng) {
  const skip = new Set(excludeIds);
  return buildQueue(cards.filter((c) => !skip.has(c.id)), today, cap, rng);
}

export function nextDueDate(cards, today) {
  const future = cards.filter((c) => c.dueDate > today).map((c) => c.dueDate).sort();
  return future[0] || null;
}

/** For "practice anyway": the cards closest to being due. Never mutates anything. */
export function practiceSet(cards, today, n = 5, rng = defaultRng) {
  const sorted = cards
    .slice()
    .sort((a, b) => Math.abs(daysBetween(today, a.dueDate)) - Math.abs(daysBetween(today, b.dueDate)));
  return shuffle(sorted.slice(0, n), rng);
}

/* ------------------------------------------------- hint & mediator checks */

/**
 * A hint containing the answer isn't a hint. Warn, never block — sometimes a
 * digit genuinely belongs in the mnemonic and only the author can judge.
 */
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

/** One review in four tests the mediator instead of going straight to feedback. */
export const MEDIATOR_TEST_RATE = 0.25;

export function shouldTestMediator(card, rng = defaultRng) {
  const withText = (card.mediators || []).map((m, i) => (m && m.trim() ? i : -1)).filter((i) => i >= 0);
  if (!withText.length) return null;
  if (rng() >= MEDIATOR_TEST_RATE) return null;
  return withText[Math.floor(rng() * withText.length)];
}

/* ----------------------------------------------------------- card factory */

export function newCard({ label, format, answer, chunkPattern, mediators, hint, priority, confidence }, today = todayISO()) {
  const pattern = chunkPattern && chunkPattern.length ? chunkPattern.slice() : [answer.length];
  const perr = validatePattern(pattern, answer.length);
  if (perr) throw new Error(`newCard: ${perr}`);
  return {
    id: cardId(),
    label,
    format,
    answer,
    chunkPattern: pattern,
    mediators: mediators && mediators.length ? mediators : pattern.map(() => ''),
    hint: hint || '',
    priority: cardPriority({ priority }),
    // A brand-new card is by definition not known yet, so learning is the honest
    // default; the editor is where you say otherwise.
    learnStep: learnStepFor(confidence || CONFIDENCE.NEW),
    cueLevel: maxCueLevel(pattern),
    box: 1,
    dueDate: today,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Re-chunking changes what a cue level means, so the level resets to the new
 * maximum. Mediator text survives for any chunk whose boundaries didn't move.
 */
export function rechunkCard(card, newPattern) {
  return {
    ...card,
    chunkPattern: newPattern.slice(),
    mediators: remapMediators(card.chunkPattern, newPattern, card.mediators),
    cueLevel: maxCueLevel(newPattern),
  };
}

/**
 * The single place a review turn turns into state. Returns the updated card and
 * the attempt to log; an optional-practice turn logs the attempt and changes
 * nothing else — it's a freebie, not a review.
 */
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

  /**
   * Learning cards do not ride the box ladder. They stay in box 1 so they come
   * back tomorrow regardless of outcome — the point of this phase is frequent
   * contact, and an interval earned before the card can be produced at all
   * would be an interval earned on nothing.
   */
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

export function cardId() {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function emptyState() {
  return { schemaVersion: SCHEMA_VERSION, cards: [], attempts: [], lastExportAt: null, sessionCap: 15 };
}

/**
 * Forward-only, idempotent, and total: every read path already defaults, so this
 * exists to make the stored shape self-describing rather than to make it work.
 * Runs on unlock and on import, including on a backup written by an older build.
 */
export function migrateState(state) {
  if (!state) return state;
  if (state.sessionCap == null) state.sessionCap = 15;
  state.cards = (state.cards || []).map((c) => ({
    ...c,
    priority: cardPriority(c),
    // An existing card is already on the cue ladder. Sending it back to learning
    // would be a judgement about the user's memory that the data cannot support,
    // so only cards created from here on start in the learning phase.
    learnStep: c.learnStep === undefined ? null : c.learnStep,
  }));
  state.schemaVersion = SCHEMA_VERSION;
  return state;
}
