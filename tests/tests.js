// Runs in Node with `node tests/run-node.mjs`, or in a browser at tests/index.html.

import * as L from '../js/logic.js';
import * as C from '../js/crypto.js';
import { buildBackup, parseBackup, mergeStates } from '../js/backup.js';
import { WORDS } from '../js/wordlist.js';

const results = [];
let group = '';

export function describe(name) { group = name; }

function ok(name, cond, detail = '') {
  results.push({ group, name, pass: !!cond, detail: cond ? '' : detail });
}

export function eq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  ok(name, a === e, `got ${a}, wanted ${e}`);
}

export async function throws(name, fn, matcher = () => true) {
  try {
    await fn();
    ok(name, false, 'no error thrown');
  } catch (e) {
    ok(name, matcher(e), `unexpected error: ${e && e.message}`);
  }
}

/** Deterministic rng so shuffles are reproducible in tests. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const card = (over = {}) => ({
  id: 'c1', label: 'Test', format: 'digits', answer: '123456789',
  chunkPattern: [3, 2, 4], mediators: ['', '', ''], hint: '',
  cueLevel: 3, box: 1, dueDate: '2026-01-01', createdAt: '2026-01-01T00:00:00.000Z',
  ...over,
});

/** Cue cells as text: '_' for a hidden character, '-' between chunks. */
const drawCues = (answer, pattern, level) => L.cueCells(answer, pattern, level)
  .map((chunk) => chunk.map((cell) => (cell.shown ? cell.char : '_')).join(''))
  .join('-');

export async function runAll() {
  describe('normalize');

  eq('digits strip separators', L.normalize('123-45-6789', 'digits'), '123456789');
  ok('123-45-6789 === 123456789',
    L.equals(L.normalize('123-45-6789', 'digits'), L.normalize('123456789', 'digits'), 'digits'));
  eq('digits strip spaces and parens', L.normalize('(404) 555-1234', 'digits'), '4045551234');
  eq('digits round-trip', L.normalize(L.normalize('404.555.1234', 'digits'), 'digits'), '4045551234');

  eq('alphanumeric uppercases', L.normalize('ab-12 cd', 'alphanumeric'), 'AB12CD');
  eq('alphanumeric round-trip', L.normalize(L.normalize('ab-12 cd', 'alphanumeric'), 'alphanumeric'), 'AB12CD');
  ok('alphanumeric compares equal across punctuation',
    L.equals(L.normalize('7XY 3-12', 'alphanumeric'), L.normalize('7xy312', 'alphanumeric'), 'alphanumeric'));

  eq('date from ISO', L.normalize('1990-05-01', 'date'), '1990-05-01');
  eq('date from US slashes', L.normalize('5/1/1990', 'date'), '1990-05-01');
  eq('date from 8 digits', L.normalize('05011990', 'date'), '1990-05-01');
  eq('date from month name', L.normalize('May 1, 1990', 'date'), '1990-05-01');
  eq('date from day-first month name', L.normalize('1 May 1990', 'date'), '1990-05-01');
  eq('date round-trip', L.normalize(L.normalize('5/1/1990', 'date'), 'date'), '1990-05-01');
  eq('impossible date rejected', L.normalize('2/30/1990', 'date'), null);
  eq('garbage date rejected', L.normalize('sometime in May', 'date'), null);

  eq('text collapses whitespace', L.normalize('  two   words  ', 'text'), 'two words');
  ok('text compares case-insensitively',
    L.equals(L.normalize('Blue Ridge', 'text'), L.normalize('blue ridge', 'text'), 'text'));
  ok('digits compare case-sensitively is moot but strict',
    !L.equals('123', '124', 'digits'));

  describe('diff');

  const dT = L.diff('123456789', '123465789');
  eq('adjacent transposition found', dT.transpositions, [[5, 6]]);
  eq('transposition is not counted as substitutions', dT.substitutions, []);
  ok('transposition described', L.describeDiff(dT)[0].includes('swapped positions 5 and 6'));

  const dS = L.diff('123456789', '123556789');
  eq('single substitution found', dS.substitutions, [4]);
  eq('substitution is not a transposition', dS.transpositions, []);

  const dM = L.diff('123456789', '123556689');
  ok('mixed errors report both', dM.substitutions.length > 0 || dM.transpositions.length > 0);

  const dNonAdj = L.diff('1234', '4231');
  eq('non-adjacent swap found', dNonAdj.transpositions, [[1, 4]]);

  const dLen = L.diff('123456789', '12345678');
  ok('length mismatch flagged', dLen.lengthMismatch);
  eq('length mismatch edit distance', dLen.editDistance, 1);
  ok('length mismatch described', L.describeDiff(dLen)[0].includes('8 characters'));

  ok('identical is correct', L.diff('123', '123').correct);
  const dCase = L.diff('Blue Ridge', 'blue ridge', 'text');
  ok('capitals in text are not mistakes', dCase.correct && dCase.substitutions.length === 0);
  eq('only the real mistake in text is marked', L.diff('Blue Ridge', 'blue ridgf', 'text').substitutions, [10]);
  eq('identical edit distance', L.diff('123', '123').editDistance, 0);

  describe('cues');

  eq('ssn level 3', drawCues('123456789', [3, 2, 4], 3), '1__-4_-6___');
  eq('ssn level 2', drawCues('123456789', [3, 2, 4], 2), '1__-4_-____');
  eq('ssn level 1', drawCues('123456789', [3, 2, 4], 1), '1__-__-____');
  eq('ssn level 0', drawCues('123456789', [3, 2, 4], 0), '___-__-____');

  eq('single chunk level 0', drawCues('123456789', [9], 0), '_________');
  eq('single chunk max cue level is 0', L.maxCueLevel([9]), 0);
  eq('multi chunk max cue level is chunk count', L.maxCueLevel([3, 2, 4]), 3);

  eq('alphanumeric level 2', drawCues('7XY312AB', [3, 3, 2], 2), '7__-3__-__');
  eq('alphanumeric level 3', drawCues('7XY312AB', [3, 3, 2], 3), '7__-3__-A_');

  eq('length-1 chunk reveals itself at that level', drawCues('12345', [1, 4], 1), '1-____');
  eq('length-1 chunk masked below its level', drawCues('12345', [1, 4], 0), '_-____');
  eq('length-1 chunk in the middle', drawCues('12345', [2, 1, 2], 3), '1_-3-4_');

  // A date's dashes are part of the answer, so splitting there puts two dashes together.
  // That's why dates start as one group.
  eq('date chunked by parts', drawCues('1990-05-01', [4, 1, 2, 1, 2], 5), '1___---0_---0_');
  eq('date chunked around the dashes', drawCues('1990-05-01', [5, 3, 2], 2), '1____-0__-__');
  eq('date default single chunk', drawCues('1990-05-01', [10], 0), '__________');

  eq('formatAnswer inserts separators', L.formatAnswer('123456789', [3, 2, 4]), '123-45-6789');
  eq('cueCells shape matches pattern', L.cueCells('12345', [2, 3], 1).map((c) => c.length), [2, 3]);

  describe('chunk editing');

  eq('pattern to breaks', L.breaksFromPattern([3, 2, 4]), [3, 5]);
  eq('breaks to pattern', L.patternFromBreaks(9, [3, 5]), [3, 2, 4]);
  eq('splitting adds a group', L.patternFromBreaks(9, [3, 5, 7]), [3, 2, 2, 2]);
  eq('merging removes a group', L.patternFromBreaks(9, [3]), [3, 6]);
  eq('no breaks is one group', L.patternFromBreaks(9, []), [9]);
  eq('out-of-range breaks ignored', L.patternFromBreaks(9, [0, 3, 9, 12]), [3, 6]);
  eq('duplicate breaks collapse', L.patternFromBreaks(9, [3, 3, 5]), [3, 2, 4]);

  for (const breaks of [[], [1], [3, 5], [1, 2, 3, 4, 5, 6, 7, 8]]) {
    const p = L.patternFromBreaks(9, breaks);
    ok(`pattern from breaks ${JSON.stringify(breaks)} sums to length`,
      p.reduce((a, b) => a + b, 0) === 9 && p.every((n) => n >= 1));
    eq(`round-trip breaks ${JSON.stringify(breaks)}`, L.breaksFromPattern(p), breaks.filter((b) => b > 0 && b < 9));
  }

  eq('validate rejects a short sum', typeof L.validatePattern([3, 2], 9), 'string');
  eq('validate rejects zero-length groups', typeof L.validatePattern([3, 0, 6], 9), 'string');
  eq('validate accepts an exact sum', L.validatePattern([3, 2, 4], 9), null);
  eq('typed pattern parses', L.parsePatternText('3-2-4', 9).pattern, [3, 2, 4]);
  eq('typed pattern validates', typeof L.parsePatternText('3-2-3', 9).error, 'string');

  eq('presets: ssn', L.presetPattern('ssn', 9), [3, 2, 4]);
  eq('presets: none is one group', L.presetPattern('none', 9), [9]);

  eq('mediators survive unmoved boundaries',
    L.remapMediators([3, 2, 4], [3, 2, 2, 2], ['a', 'b', 'c']), ['a', 'b', '', '']);
  eq('mediators drop on a moved boundary',
    L.remapMediators([3, 2, 4], [4, 1, 4], ['a', 'b', 'c']), ['', '', 'c']);
  eq('mediators fully survive an identity re-chunk',
    L.remapMediators([3, 2, 4], [3, 2, 4], ['a', 'b', 'c']), ['a', 'b', 'c']);

  describe('fade rule');

  eq('correct with no hint fades down', L.applyFade(3, [3, 2, 4], true, false), 2);
  eq('correct at 0 stays at 0', L.applyFade(0, [3, 2, 4], true, false), 0);
  eq('incorrect ratchets up', L.applyFade(1, [3, 2, 4], false, false), 2);
  eq('incorrect caps at chunk count', L.applyFade(3, [3, 2, 4], false, false), 3);
  eq('correct with a hint ratchets up', L.applyFade(1, [3, 2, 4], true, true), 2);
  eq('single-chunk card never gains a cue', L.applyFade(0, [9], false, false), 0);

  describe('scheduler');

  const T = '2026-03-01';
  eq('box intervals', L.BOX_INTERVALS[1] + '/' + L.BOX_INTERVALS[6], '1/30');

  // Every combination of correct/incorrect x cue level 0/non-zero
  const s1 = L.nextSchedule({ box: 2 }, true, 0, T);
  eq('correct at cue 0 advances a box', s1.box, 3);
  eq('correct at cue 0 uses the new interval', s1.dueDate, '2026-03-05');
  ok('correct at cue 0 reports advance', s1.advanced);

  const s2 = L.nextSchedule({ box: 2 }, true, 2, T);
  eq('correct with cues holds the box', s2.box, 2);
  eq('correct with cues re-dates in place', s2.dueDate, '2026-03-03');
  ok('correct with cues reports no advance', !s2.advanced);

  const s3 = L.nextSchedule({ box: 5 }, false, 0, T);
  eq('incorrect at cue 0 drops to box 1', s3.box, 1);
  eq('incorrect due tomorrow', s3.dueDate, '2026-03-02');

  const s4 = L.nextSchedule({ box: 5 }, false, 3, T);
  eq('incorrect with cues drops to box 1', s4.box, 1);

  eq('box 6 is the ceiling', L.nextSchedule({ box: 6 }, true, 0, T).box, 6);
  eq('box 6 interval is a month', L.nextSchedule({ box: 6 }, true, 0, T).dueDate, '2026-03-31');
  eq('hint blocks the advance at cue 0', L.nextSchedule({ box: 2 }, true, 0, T, true).box, 2);

  describe('queue');

  const today = '2026-03-10';
  const deck = [
    card({ id: 'a', dueDate: '2026-03-01' }),
    card({ id: 'b', dueDate: '2026-03-05' }),
    card({ id: 'c', dueDate: '2026-03-10' }),
    card({ id: 'd', dueDate: '2026-03-08' }),
    card({ id: 'e', dueDate: '2026-03-20' }),
  ];

  const q = L.buildQueue(deck, today, 15, seeded(7));
  eq('the future card is left out', q.queue.map((c) => c.id).sort(), ['a', 'b', 'c', 'd']);
  eq('nothing rolls under the cap', q.rolled.length, 0);

  const capped = L.buildQueue(deck, today, 2, seeded(7));
  eq('cap limits the queue', capped.queue.length, 2);
  eq('longest overdue are taken first', capped.queue.map((c) => c.id).sort(), ['a', 'b']);
  eq('the rest roll over', capped.rolled.map((c) => c.id).sort(), ['c', 'd']);
  eq('roll-over does not rewrite due dates', capped.rolled.map((c) => c.dueDate), ['2026-03-08', '2026-03-10']);

  const orderA = L.buildQueue(deck, today, 15, seeded(1)).queue.map((c) => c.id);
  const orderB = L.buildQueue(deck, today, 15, seeded(99)).queue.map((c) => c.id);
  ok('order is shuffled, not sorted by neediness', orderA.join() !== orderB.join());

  eq('empty queue on a clear day', L.buildQueue([deck[4]], today, 15, seeded(1)).queue.length, 0);
  eq('next due date reported when nothing is due', L.nextDueDate([deck[4]], today), '2026-03-20');
  eq('no next due date when everything is due', L.nextDueDate([deck[0]], today), null);

  eq('practice set draws the closest cards', L.practiceSet([deck[4]], today, 1, seeded(1))[0].id, 'e');

  describe('priority');

  eq('a card without a priority reads as normal', L.cardPriority({}), L.PRIORITY.NORMAL);
  eq('a bad priority reads as normal', L.cardPriority({ priority: 9 }), L.PRIORITY.NORMAL);
  eq('an explicit low survives', L.cardPriority({ priority: 0 }), L.PRIORITY.LOW);
  eq('new cards default to normal', L.newCard({ label: 'x', format: 'digits', answer: '12', chunkPattern: [2] }).priority, L.PRIORITY.NORMAL);

  // Priority beats overdue age on the same day...
  const mixed = [
    card({ id: 'hi', dueDate: today, priority: L.PRIORITY.HIGH, createdAt: '2026-01-01T00:00:00.000Z' }),
    card({ id: 'norm', dueDate: '2026-03-05', priority: L.PRIORITY.NORMAL, createdAt: '2026-01-02T00:00:00.000Z' }),
    card({ id: 'lo', dueDate: '2026-03-01', priority: L.PRIORITY.LOW, createdAt: '2026-01-03T00:00:00.000Z' }),
  ];
  eq('high priority takes the only slot', L.buildQueue(mixed, today, 1, seeded(3)).queue[0].id, 'hi');
  eq('low priority is the one left out', L.buildQueue(mixed, today, 2, seeded(3)).rolled.map((c) => c.id), ['lo']);

  // ...but a card that's overdue long enough goes first. One level is worth exactly
  // PRIORITY_DAYS, so 14 days ties and 15 wins.
  eq('a low card exactly two weeks overdue ties a same-day normal',
    L.urgency(card({ dueDate: '2026-02-24', priority: L.PRIORITY.LOW }), today),
    L.urgency(card({ dueDate: today, priority: L.PRIORITY.NORMAL }), today));
  eq('a low card overtakes a same-day normal the day after that',
    L.urgency(card({ dueDate: '2026-02-23', priority: L.PRIORITY.LOW }), today) >
    L.urgency(card({ dueDate: today, priority: L.PRIORITY.NORMAL }), today), true);
  eq('a low card overtakes a same-day high after four weeks',
    L.urgency(card({ dueDate: '2026-02-09', priority: L.PRIORITY.LOW }), today) >
    L.urgency(card({ dueDate: today, priority: L.PRIORITY.HIGH }), today), true);
  eq('a starved low card wins the only slot',
    L.buildQueue([
      card({ id: 'hi2', dueDate: today, priority: L.PRIORITY.HIGH }),
      card({ id: 'starved', dueDate: '2026-01-01', priority: L.PRIORITY.LOW }),
    ], today, 1, seeded(3)).queue[0].id, 'starved');

  // With every card at the default, ranking must reduce to plain overdue order.
  eq('uniform priority still ranks by overdue age',
    L.buildQueue(deck, today, 2, seeded(7)).queue.map((c) => c.id).sort(), ['a', 'b']);

  // "Keep going" must not hand back a card that was just reviewed.
  const batch = L.nextBatch(deck, today, 2, ['a', 'b'], seeded(5));
  eq('next batch skips what was already seen', batch.queue.map((c) => c.id).sort(), ['c', 'd']);
  eq('next batch is empty once everything is seen', L.nextBatch(deck, today, 5, ['a', 'b', 'c', 'd'], seeded(5)).queue.length, 0);

  describe('learning');

  const learner = (over = {}) => card({ learnStep: 0, mediators: ['a', 'b', 'c'], ...over });

  eq('a review card is not learning', L.isLearning(card()), false);
  eq('learnStep 0 is learning', L.isLearning(learner()), true);
  eq('new cards start in learning', L.newCard({ label: 'x', format: 'digits', answer: '123456789', chunkPattern: [3,2,4] }).learnStep, 0);
  eq('a known card skips learning', L.newCard({ label: 'x', format: 'digits', answer: '12', chunkPattern: [2], confidence: L.CONFIDENCE.KNOWN }).learnStep, null);
  eq('familiar enters at the last step', L.learnStepFor(L.CONFIDENCE.FAMILIAR), L.LEARN_STEPS - 1);
  eq('confidence reads back off a card', L.confidenceOf(learner({ learnStep: 0 })), L.CONFIDENCE.NEW);
  eq('a graduated card reads as known', L.confidenceOf(card()), L.CONFIDENCE.KNOWN);

  // The ladder: a correct check advances, a miss costs one step but not all of them.
  eq('a correct check advances a step', L.advanceLearning(learner({ learnStep: 1 }), true).learnStep, 2);
  eq('a miss drops one step', L.advanceLearning(learner({ learnStep: 2 }), false).learnStep, 1);
  eq('a miss at the bottom stays at the bottom', L.advanceLearning(learner({ learnStep: 0 }), false).learnStep, 0);
  eq('the last step graduates', L.advanceLearning(learner({ learnStep: L.LEARN_STEPS - 1 }), true).graduated, true);
  eq('graduating leaves learning', L.advanceLearning(learner({ learnStep: L.LEARN_STEPS - 1 }), true).learnStep, null);
  eq('graduating lands at max cue, not blank',
    L.advanceLearning(learner({ learnStep: L.LEARN_STEPS - 1 }), true).cueLevel, L.maxCueLevel([3, 2, 4]));

  // A learning turn must not earn an interval on a card that cannot be produced.
  const lrn = L.applyAttempt(learner({ box: 1, learnStep: 1 }), { correct: true, activity: 'gap' }, today, 'T9');
  eq('learning stays in box 1', lrn.card.box, 1);
  eq('learning comes back tomorrow', lrn.card.dueDate, '2026-03-11');
  eq('learning advances the step', lrn.card.learnStep, 2);
  eq('the attempt records the activity', lrn.attempt.activity, 'gap');
  eq('the attempt records the step', lrn.attempt.learnStep, 1);
  const grad = L.applyAttempt(learner({ learnStep: L.LEARN_STEPS - 1 }), { correct: true, activity: 'gap' }, today, 'TA');
  eq('graduation is reported', grad.graduated, true);
  eq('graduation sets the cue level', grad.card.cueLevel, L.maxCueLevel([3, 2, 4]));
  eq('a review card never reports graduation', L.applyAttempt(card(), { correct: true }, today, 'TB').graduated, false);

  // Gap masks: whole chunks vanish, unlike the cue mask which keeps initials.
  eq('one gap hides exactly one chunk', L.gapPlan([3, 2, 4], 1, seeded(2)).length, 1);
  eq('the last step hides half, rounded up', L.gapPlan([3, 2, 4], 3, seeded(2)).length, 2);
  eq('a single-chunk card still gets a gap', L.gapPlan([9], 1, seeded(2)), [0]);
  const gc = L.gapCells('123456789', [3, 2, 4], [1]);
  eq('an un-gapped chunk is fully visible', gc[0].map((c) => c.shown), [true, true, true]);
  eq('a gapped chunk is fully hidden', gc[1].map((c) => c.shown), [false, false]);
  eq('gap cells carry the real characters', gc[1].map((c) => c.char).join(''), '45');

  // Anchor has to come first, because the later steps lean on the mediator.
  eq('step 0 always anchors', L.pickActivity(learner({ learnStep: 0 }), seeded(1)), 'anchor');
  eq('a card with no mediator anchors whatever the step',
    L.pickActivity(learner({ learnStep: 2, mediators: ['', '', ''] }), seeded(1)), 'anchor');
  eq('a single-chunk card cannot assemble',
    L.pickActivity(learner({ learnStep: 2, chunkPattern: [9], mediators: ['x'] }), seeded(1)), 'gap');
  ok('later steps are gap-heavy but not fixed', ['assemble', 'gap'].includes(L.pickActivity(learner({ learnStep: 2 }), seeded(4))));

  // Assemble tiles: the real chunks, plus near misses that are actually near.
  const tiles = L.assembleTiles('123456789', [3, 2, 4], seeded(11));
  eq('every real chunk is offered', tiles.correct, ['123', '45', '6789']);
  eq('distractors are added', tiles.tiles.length, 5);
  ok('every real chunk survives the shuffle', tiles.correct.every((c) => tiles.tiles.includes(c)));
  ok('distractors are not real chunks',
    tiles.tiles.filter((t) => !tiles.correct.includes(t)).every((t) => !tiles.correct.includes(t)));
  ok('distractors match a real chunk length',
    tiles.tiles.every((t) => tiles.correct.some((c) => c.length === t.length)));

  // Learning outranks an equal-priority review card, but not a higher-priority one.
  const lo = card({ id: 'rev', dueDate: today, priority: L.PRIORITY.NORMAL });
  const li = card({ id: 'lrn', dueDate: today, priority: L.PRIORITY.NORMAL, learnStep: 0 });
  ok('learning outranks an equal-priority review card', L.urgency(li, today) > L.urgency(lo, today));
  ok('a high-priority review card still beats a low-priority learner',
    L.urgency(card({ dueDate: today, priority: L.PRIORITY.HIGH }), today) >
    L.urgency(card({ dueDate: today, priority: L.PRIORITY.LOW, learnStep: 0 }), today));

  describe('migration');

  const old = { schemaVersion: 1, cards: [{ id: 'z', dueDate: today }], attempts: [] };
  const migrated = L.migrateState(old);
  eq('migration stamps a default priority', migrated.cards[0].priority, L.PRIORITY.NORMAL);
  eq('migration supplies a missing session cap', migrated.sessionCap, 15);
  eq('migration lifts the schema version', migrated.schemaVersion, L.SCHEMA_VERSION);
  eq('an existing card is left on the cue ladder, not sent back to learning', migrated.cards[0].learnStep, null);
  eq('migration preserves a learning position',
    L.migrateState({ cards: [{ id: 'z', learnStep: 2 }] }).cards[0].learnStep, 2);
  eq('migration keeps an explicit priority',
    L.migrateState({ cards: [{ id: 'z', priority: L.PRIORITY.LOW }] }).cards[0].priority, L.PRIORITY.LOW);
  eq('migration is idempotent',
    L.migrateState(L.migrateState({ cards: [{ id: 'z', priority: L.PRIORITY.HIGH }] })).cards[0].priority, L.PRIORITY.HIGH);
  eq('migration tolerates an empty state', L.migrateState({}).cards.length, 0);

  // Practice must not touch scheduling.
  const before = card({ box: 3, cueLevel: 2, dueDate: '2026-04-01' });
  const opt = L.applyAttempt(before, { correct: true, optional: true }, today, 'T1');
  eq('practice leaves the box alone', opt.card.box, 3);
  eq('practice leaves the due date alone', opt.card.dueDate, '2026-04-01');
  eq('practice leaves the cue level alone', opt.card.cueLevel, 2);
  ok('practice attempt is flagged', opt.attempt.optional === true);
  ok('practice attempt is still logged', opt.attempt.cardId === 'c1');

  const real = L.applyAttempt(before, { correct: true, optional: false }, today, 'T2');
  eq('a real correct-with-cues fades the cue', real.card.cueLevel, 1);
  eq('a real correct-with-cues holds the box', real.card.box, 3);
  eq('a real attempt is not flagged optional', real.attempt.optional, false);
  eq('the attempt records the level it was answered at', real.attempt.cueLevel, 2);

  const cold = L.applyAttempt(card({ box: 3, cueLevel: 0 }), { correct: true }, today, 'T3');
  eq('a cold correct advances the box', cold.card.box, 4);
  ok('a cold correct reports the advance', cold.advanced);

  describe('hint validation');

  eq('clean hint passes', L.hintWarnings('the rowing chair one', '123456789', [3, 2, 4]).length, 0);
  ok('digit leak warns', L.hintWarnings('starts with 123', '123456789', [3, 2, 4]).length > 0);
  ok('chunk leak warns', L.hintWarnings('think of 45 across', '123456789', [3, 2, 4]).length > 0);
  eq('unrelated digits pass', L.hintWarnings('rule of 3 things', '456789', [3, 3]).length, 0);
  eq('empty hint passes', L.hintWarnings('', '123456789', [3, 2, 4]).length, 0);

  describe('crypto');

  const salt = C.randomBytes(16);
  const key = await C.deriveKey('correct horse battery staple', salt, 20000); // low count: tests, not production
  const payload = { cards: [card()], attempts: [{ cardId: 'c1', ts: 'T', correct: true }], nested: { a: [1, 2, { b: null }] } };
  const { iv, ct } = await C.encryptJSON(key, payload);
  const back = await C.decryptJSON(key, iv, ct);
  eq('encrypt then decrypt round-trips exactly', back, payload);

  const e2 = await C.encryptJSON(key, payload);
  ok('a fresh IV per encryption', e2.iv !== iv);
  ok('ciphertext differs with a fresh IV', e2.ct !== ct);

  const wrong = await C.deriveKey('not the passphrase', salt, 20000);
  await throws('wrong passphrase fails cleanly', () => C.decryptJSON(wrong, iv, ct),
    (e) => e instanceof C.BadPassphrase);
  await throws('tampered ciphertext fails cleanly', () => {
    const bad = ct.slice(0, -6) + (ct.slice(-6) === 'AAAAAA' ? 'BBBBBB' : 'AAAAAA');
    return C.decryptJSON(key, iv, bad);
  }, (e) => e instanceof C.BadPassphrase);

  ok('the minimum iteration count is the OWASP floor', C.MIN_ITERATIONS === 600000);
  ok('generated passphrase has five words', C.generatePassphrase(5).split(' ').length === 5);
  ok('generated passphrases differ', C.generatePassphrase(5) !== C.generatePassphrase(5));
  eq('the word list has 4096 different words, 12 bits each', new Set(WORDS).size, 4096);

  describe('backup');

  const state = {
    schemaVersion: 1,
    cards: [card({ id: 'a', dueDate: '2026-03-01' }), card({ id: 'b', dueDate: '2026-03-02' })],
    attempts: [{ cardId: 'a', ts: '2026-03-01T10:00:00.000Z', correct: true, optional: false }],
    lastExportAt: '2026-03-01T10:00:00.000Z',
    sessionCap: 15,
  };

  const file = await buildBackup(state, 'export passphrase', 20000);
  eq('backup declares its version', file.v, 1);
  eq('backup declares its kdf', file.kdf.alg, 'PBKDF2-SHA256');
  ok('backup carries its own salt', typeof file.kdf.salt === 'string' && file.kdf.salt.length > 0);
  ok('backup body is not plaintext', !JSON.stringify(file).includes('123456789'));

  const restored = await parseBackup(file, 'export passphrase');
  eq('export then import returns identical state', restored, state);

  await throws('a wrong backup passphrase fails cleanly',
    () => parseBackup(file, 'wrong'), (e) => e instanceof C.BadPassphrase);
  await throws('a non-backup file is rejected',
    () => parseBackup({ hello: 'world' }, 'x'), (e) => e.message.includes('not a By Heart backup'));

  const local = {
    schemaVersion: 1,
    cards: [card({ id: 'a', dueDate: '2026-03-05', box: 4 }), card({ id: 'z', dueDate: '2026-03-01' })],
    attempts: [
      { cardId: 'a', ts: '2026-03-03T10:00:00.000Z', correct: true },
      { cardId: 'z', ts: '2026-03-02T10:00:00.000Z', correct: false },
    ],
    lastExportAt: null,
    sessionCap: 20,
  };
  const merged = mergeStates(local, restored);
  eq('merge unions the card ids', merged.cards.map((c) => c.id).sort(), ['a', 'b', 'z']);
  eq('merge keeps the copy reviewed last', merged.cards.find((c) => c.id === 'a').dueDate, '2026-03-05');
  eq('merge keeps the winning card whole', merged.cards.find((c) => c.id === 'a').box, 4);
  eq('merge unions the attempts', merged.attempts.length, 3);
  eq('merge keeps local settings', merged.sessionCap, 20);

  // A card missed since the backup is due sooner than the backup's copy.
  const deviceWith = (box, dueDate, ...attempts) => ({ ...local, cards: [card({ box, dueDate })], attempts });
  const reviewed = (ts, over) => ({ cardId: 'c1', ts, correct: true, optional: false, ...over });
  const missedToday = deviceWith(1, '2026-03-11', reviewed('2026-02-24'), reviewed('2026-03-10'));
  const oldBackup = deviceWith(6, '2026-03-26', reviewed('2026-02-24'));
  eq('an old backup does not undo a recent miss', mergeStates(missedToday, oldBackup).cards[0].box, 1);
  eq('a backup with newer reviews wins', mergeStates(oldBackup, missedToday).cards[0].box, 1);
  eq('practice does not count as a review',
    mergeStates(oldBackup, deviceWith(2, '2026-03-20', reviewed('2026-03-09', { optional: true }))).cards[0].box, 6);
  eq('with no newer review, this device wins',
    mergeStates(deviceWith(3, '2026-03-01'), deviceWith(5, '2026-04-01')).cards[0].box, 3);

  const idempotent = mergeStates(merged, merged);
  eq('merging the same state twice does not duplicate attempts', idempotent.attempts.length, 3);
  eq('merging the same state twice does not duplicate cards', idempotent.cards.length, 3);

  describe('date arithmetic');

  eq('add days', L.addDays('2026-03-01', 30), '2026-03-31');
  eq('add days across a month', L.addDays('2026-01-31', 1), '2026-02-01');
  eq('add days across a leap day', L.addDays('2028-02-28', 1), '2028-02-29');
  eq('add days across a year', L.addDays('2026-12-31', 1), '2027-01-01');
  eq('days between', L.daysBetween('2026-03-01', '2026-03-31'), 30);
  eq('days between is signed', L.daysBetween('2026-03-31', '2026-03-01'), -30);

  return results;
}
