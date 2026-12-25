// ui.js — screens and interaction. Everything that touches the DOM lives here.

import * as logic from './logic.js';
import * as store from './store.js';
import { generatePassphrase, strengthNote, benchmarkIterations, BadPassphrase } from './crypto.js';
import { buildBackup, parseBackup, mergeStates, backupFilename } from './backup.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

const SCREENS = ['setup', 'unlock', 'home', 'empty', 'review', 'summary', 'cards', 'edit', 'settings'];
let currentScreen = null;

function show(name) {
  for (const s of SCREENS) $('s-' + s).hidden = s !== name;
  currentScreen = name;
  window.scrollTo(0, 0);
  // Tell a screen reader where it landed, and start Tab from the top of the screen.
  const heading = $('s-' + name).querySelector('h1');
  if (heading) heading.focus({ preventScroll: true });
}

/** One place for inline errors: '' clears the message, text shows it. */
function setError(id, text = '') {
  $(id).textContent = text;
  $(id).hidden = !text;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Dec 20", with the year only when it isn't this one. */
function shortDate(iso) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const opts = { month: 'short', day: 'numeric' };
  if (y !== new Date().getFullYear()) opts.year = 'numeric';
  return new Date(y, m - 1, d).toLocaleDateString(undefined, opts);
}

/** When a card comes up next, in words. */
function dueIn(iso, today) {
  const days = logic.daysBetween(today, iso);
  if (days <= 0) return 'Due';
  return days === 1 ? 'Tomorrow' : `In ${days} days`;
}

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

/* --------------------------------------------------------------- modal */

let modalResolve = null;
/** Resolves true for OK, 'alt' for the optional third button, false for cancel. */
function ask({ title, body = '', label = null, okText = 'OK', altText = null, danger = false }) {
  $('modal-title').textContent = title;
  $('modal-body').textContent = body;
  $('modal-body').hidden = !body;
  $('modal-field').hidden = !label;
  setError('modal-error');
  $('modal-input').value = '';
  if (label) $('modal-label').textContent = label;
  $('modal-ok').textContent = okText;
  $('modal-ok').classList.toggle('danger', danger);
  $('modal-alt').hidden = !altText;
  if (altText) $('modal-alt').textContent = altText;
  $('modal-actions').classList.toggle('stacked', !!altText);
  $('modal').showModal();
  // Destructive prompts start on Cancel, so a stray Return erases nothing.
  $(label ? 'modal-input' : danger ? 'modal-cancel' : 'modal-ok').focus();
  return new Promise((resolve) => { modalResolve = resolve; });
}

function closeModal(value) {
  if ($('modal').open) $('modal').close();
  $('modal-input').value = '';
  const r = modalResolve;
  modalResolve = null;
  if (r) r(value);
}

/* ------------------------------------------------------- cue mask view */

/**
 * Renders the mask as fixed cells inside chunk groups. Passing `from` animates
 * the difference between two cue levels rather than repainting — this is the
 * one moment in the app worth animating.
 */
function renderMask(node, answer, pattern, level, { from = null, revealAll = false, cells: given = null, wrong = [] } = {}) {
  const cells = given
    ? given
    : revealAll
      ? logic.chunksOf(answer, pattern).map((c) => [...c].map((ch) => ({ char: ch, shown: true })))
      : logic.cueCells(answer, pattern, level);
  const prev = from == null ? null : logic.cueCells(answer, pattern, from);
  node.textContent = '';
  // The stylesheet sizes the cells from these, so the answer fits the screen.
  node.style.setProperty('--cells', answer.length);
  node.style.setProperty('--groups', cells.length);
  node.classList.toggle('long', answer.length > 12);
  if (node.getAttribute('role') === 'img') node.setAttribute('aria-label', describeCells(cells));
  let animated = 0;
  let pos = 0;
  cells.forEach((chunk, ci) => {
    const g = el('div', 'chunk');
    chunk.forEach((c, ji) => {
      const cell = el('span', 'cell' + (c.shown ? '' : ' hidden'));
      pos += 1;
      if (wrong.includes(pos)) cell.classList.add('miss');
      const glyph = el('span', 'glyph', c.char);
      cell.appendChild(glyph);
      if (prev) {
        const was = prev[ci][ji].shown;
        if (was !== c.shown) {
          cell.classList.add(c.shown ? 'reveal' : 'conceal');
          glyph.style.animationDelay = `${animated * 45}ms`;
          animated++;
          if (!c.shown) {
            // keep the glyph visible while it shutters closed
            cell.classList.remove('hidden');
            glyph.addEventListener('animationend', () => cell.classList.add('hidden'), { once: true });
          }
        }
      }
      g.appendChild(cell);
    });
    node.appendChild(g);
  });
}

/** The mask read aloud: what each group shows and how many characters it hides. */
function describeCells(cells) {
  return cells.map((g, i) => {
    const seen = g.filter((c) => c.shown).map((c) => c.char).join(' ');
    const hidden = g.filter((c) => !c.shown).length;
    const name = cells.length > 1 ? `Group ${i + 1}: ` : '';
    if (!hidden) return name + seen;
    return `${name}${seen ? `${seen}, then ` : ''}${hidden} blank`;
  }).join('. ');
}

const NAME = ['ByHeart', [2, 5]];

/* ============================================================== SETUP == */

let setupMode = 'generated';
let setupPhrase = '';

function rollPhrase() {
  setupPhrase = generatePassphrase(5);
  $('setup-phrase').textContent = setupPhrase;
}

function initSetup() {
  $('setup-reroll').onclick = rollPhrase;
  $('setup-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(setupPhrase);
      toast('Copied. Write it on paper too.');
    } catch {
      toast('Copy failed. Select the text by hand.');
    }
  };
  $('setup-own').onclick = () => { setSetupMode('own'); $('setup-input').focus(); };
  $('setup-back-gen').onclick = () => setSetupMode('generated');
  $('setup-input').addEventListener('input', () => {
    $('setup-strength').textContent = strengthNote($('setup-input').value);
  });
  $('setup-confirm').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSetup(); });
  $('setup-go').onclick = doSetup;
}

function setSetupMode(mode) {
  setupMode = mode;
  const own = mode === 'own';
  $('setup-generated').hidden = own;
  $('setup-own').hidden = own;
  $('setup-own-field').hidden = !own;
  $('setup-back-gen').hidden = !own;
}

function showSetup() {
  renderMask($('setup-mark'), ...NAME, 0, { revealAll: true });
  setSetupMode('generated');
  rollPhrase();
  $('setup-confirm').value = '';
  $('setup-input').value = '';
  $('setup-strength').textContent = '';
  setError('setup-error');
  show('setup');
}

async function doSetup() {
  setError('setup-error');
  const pass = setupMode === 'generated' ? setupPhrase : $('setup-input').value;
  const confirm = $('setup-confirm').value;

  if (!pass) return setError('setup-error', 'Enter a passphrase.');
  if (pass.length < 8) return setError('setup-error', 'Use at least 8 characters.');
  if (pass !== confirm) return setError('setup-error', "The two don't match. Check the spelling and spaces.");

  $('setup-go').disabled = true;
  $('setup-bench').textContent = 'Setting up';
  $('setup-bench').hidden = false;
  try {
    const iters = await benchmarkIterations(400);
    await store.setup(pass, iters);
    $('setup-confirm').value = '';
    $('setup-input').value = '';
    setupPhrase = '';
    goHome();
  } catch (e) {
    setError('setup-error', `Couldn't set the passphrase: ${e.message}`);
  } finally {
    $('setup-go').disabled = false;
    $('setup-bench').hidden = true;
  }
}

/* ============================================================= UNLOCK == */

function initUnlock() {
  $('unlock-go').onclick = doUnlock;
  $('unlock-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') doUnlock(); });
}

function showUnlock() {
  $('unlock-input').value = '';
  setError('unlock-error');
  $('unlock-spinner').hidden = true;
  renderMask($('unlock-mark'), ...NAME, 2);
  show('unlock');
}

async function doUnlock() {
  const pass = $('unlock-input').value;
  setError('unlock-error');
  if (!pass) return setError('unlock-error', 'Enter your passphrase.');

  $('unlock-go').disabled = true;
  $('unlock-spinner').hidden = false;
  // yield a frame so the spinner paints before the main thread blocks on PBKDF2
  await new Promise((r) => setTimeout(r, 30));
  try {
    await store.unlock(pass);
    $('unlock-input').value = '';
    goHome();
  } catch (e) {
    setError('unlock-error', e instanceof BadPassphrase ? "That passphrase doesn't match. Try again." : e.message);
  } finally {
    $('unlock-go').disabled = false;
    $('unlock-spinner').hidden = true;
  }
}

/* =============================================================== HOME == */

let bannerDismissed = false;

function goHome() {
  const st = store.getState();
  const today = logic.todayISO();
  const { queue, rolled } = logic.buildQueue(st.cards, today, st.sessionCap);

  // The headline is what this session actually asks of you, not the raw backlog.
  // Showing the true total here is what made a normal day read as an emergency.
  const asked = queue.length;
  const next = logic.nextDueDate(st.cards, today);
  $('due-count').textContent = asked
    ? `${plural(asked, 'card')} to review`
    : st.cards.length ? 'Nothing due today' : 'No cards yet';
  const note = asked
    ? (rolled.length ? `${rolled.length} more can wait for another session.` : '')
    : st.cards.length
      ? (next ? `Next card: ${dueIn(next, today).toLowerCase()}.` : '')
      : 'Add a number and it comes up today.';
  $('due-note').textContent = note;
  $('due-note').hidden = !note;
  $('home-card-tally').textContent = st.cards.length ? `${st.cards.length}` : '';
  // Filled only when there is something to start.
  $('home-start').textContent = asked ? 'Start review' : st.cards.length ? 'Practice' : 'Add card';
  $('home-start').classList.toggle('primary', !!asked || !st.cards.length);

  const last = store.lastExportAt();
  const age = last ? logic.daysBetween(last.slice(0, 10), today) : null;
  const stale = age === null || age > 7;
  $('backup-banner').hidden = bannerDismissed || !stale || !st.cards.length;
  $('backup-banner-text').textContent = last
    ? `Last backup was ${age} days ago. Newer changes are only on this device.`
    : "You haven't backed up yet. Your cards are only on this device.";

  show('home');
}

function initHome() {
  $('home-start').onclick = () => {
    const st = store.getState();
    if (!st.cards.length) return openEditor(null);
    const { queue, rolled } = logic.buildQueue(st.cards, logic.todayISO(), st.sessionCap);
    if (!queue.length) return showEmpty();
    startSession(queue, { optional: false, rolled });
  };
  $('home-cards').onclick = showCards;
  $('home-settings').onclick = showSettings;
  $('home-lock').onclick = () => store.lock();
  $('banner-dismiss').onclick = () => { bannerDismissed = true; $('backup-banner').hidden = true; };
  $('banner-export').onclick = doExport;

  $('empty-home').onclick = goHome;
  $('empty-add').onclick = () => openEditor(null);
  $('empty-lock').onclick = () => store.lock();
  $('empty-practice').onclick = () => {
    const st = store.getState();
    const practiceCards = logic.practiceSet(st.cards, logic.todayISO(), Math.min(5, st.cards.length));
    if (!practiceCards.length) return toast('Add a card first.');
    startSession(practiceCards, { optional: true, rolled: [] });
  };
}

function showEmpty() {
  const st = store.getState();
  const today = logic.todayISO();
  const next = logic.nextDueDate(st.cards, today);
  const none = !st.cards.length;
  $('empty-title').textContent = none ? 'No cards yet' : 'Nothing due';
  $('empty-next').textContent = none
    ? 'Add a number and it comes up today.'
    : next ? `Next card: ${dueIn(next, today).toLowerCase()}, ${shortDate(next)}.` : 'No cards are scheduled.';
  $('empty-practice').hidden = none;
  $('empty-practice-note').hidden = none;
  $('empty-add').hidden = !none;
  show('empty');
}

/* ============================================================= REVIEW == */

let session = null;
let turn = null;

function startSession(queue, { optional, rolled, seen = [] }) {
  session = { queue, i: 0, optional, rolled, results: [], seen };
  show('review');
  nextCard();
}

/** "Keep going": the next capped batch, ranked fresh now that boxes have moved. */
function continueSession() {
  const st = store.getState();
  const today = logic.todayISO();
  const seen = [...session.seen, ...session.results.map((r) => r.id)];
  const { queue, rolled } = logic.nextBatch(st.cards, today, st.sessionCap, seen);
  if (!queue.length) { session = null; return goHome(); }
  startSession(queue, { optional: false, rolled, seen });
}

function nextCard() {
  if (session.i >= session.queue.length) return showSummary();
  const card = session.queue[session.i];
  const learning = !session.optional && logic.isLearning(card);
  turn = {
    card,
    cueLevel: card.cueLevel,
    hintUsed: false,
    extraCue: 0,
    mediatorIndex: null,
    mediatorRecalled: null,
    learning,
    activity: learning ? logic.pickActivity(card) : null,
    gapHidden: learning ? logic.gapPlan(card.chunkPattern, card.learnStep) : null,
  };

  $('review-label').textContent = card.label;
  $('review-progress').textContent = `${session.i + 1} of ${session.queue.length}`;
  $('review-box').textContent = session.optional
    ? 'Practice'
    : learning ? `Learning, step ${card.learnStep + 1} of ${logic.LEARN_STEPS}` : `Box ${card.box} of ${logic.MAX_BOX}`;

  $('mediator-probe').hidden = true;
  $('feedback').hidden = true;
  $('review-hint-text').hidden = true;
  setError('review-error');
  $('review-mask').hidden = false;
  $('review-hint').disabled = false;

  if (learning && turn.activity !== 'gap') return showActivity();
  showCheck();
}

/** Step 0-2: the encoding half of a learning turn. The answer is on screen. */
function showActivity() {
  const { card, activity } = turn;
  $('review-answer-area').hidden = true;
  $('act-anchor').hidden = activity !== 'anchor';
  $('act-assemble').hidden = activity !== 'assemble';
  $('activity-note').hidden = false;

  if (activity === 'anchor') {
    $('activity-note').textContent = 'What does each group remind you of?';
    renderMask($('review-mask'), card.answer, card.chunkPattern, 0, { revealAll: true });
    renderAidRows($('anchor-fields'), card.answer, card.chunkPattern, turn.anchorDraft = (card.mediators || []).slice());
  } else {
    // The slots below already show the shape of the answer, so the cells step
    // aside. Showing the answer here would make the ordering trivial.
    $('review-mask').hidden = true;
    turn.assembleShown = false;
    $('assemble-undo').hidden = false;
    $('assemble-check').textContent = 'Check';
    const { correct, tiles } = logic.assembleTiles(card.answer, card.chunkPattern);
    turn.assembleCorrect = correct;
    turn.assemblePicked = [];
    turn.assembleTiles = tiles;
    drawAssemble();
    const extra = turn.assembleTiles.length - turn.assembleCorrect.length;
    $('activity-note').textContent = `Tap the groups in order.${extra ? ` ${extra} ${extra === 1 ? "doesn't" : "don't"} belong.` : ''}`;
  }
}

/** The retrieval half: a gap check, which is what actually gates advancement. */
function showCheck() {
  const { card, learning } = turn;
  $('act-anchor').hidden = true;
  $('act-assemble').hidden = true;
  $('review-answer-area').hidden = false;
  $('review-mask').hidden = false;

  if (learning) {
    $('activity-note').hidden = false;
    $('activity-note').textContent = 'Type the whole answer.';
    renderMask($('review-mask'), card.answer, card.chunkPattern, 0, {
      cells: logic.gapCells(card.answer, card.chunkPattern, turn.gapHidden),
    });
    // A hint would hand over the very chunk being tested.
    $('review-hint').hidden = true;
  } else {
    $('activity-note').hidden = true;
    $('review-hint').hidden = false;
    renderMask($('review-mask'), card.answer, card.chunkPattern, turn.cueLevel);
  }

  const input = $('review-input');
  input.value = '';
  input.inputMode = card.format === 'digits' || card.format === 'date' ? 'numeric' : 'text';
  input.placeholder = card.format === 'date' ? 'MM/DD/YYYY' : '';
  setTimeout(() => input.focus(), 60);
}

/** One row per group: its characters, and what they remind you of. Edits `values` in place. */
function renderAidRows(box, answer, pattern, values) {
  box.textContent = '';
  logic.chunksOf(answer, pattern).forEach((chunk, i) => {
    const row = el('div', 'aid-row');
    const label = el('label', null, chunk);
    const input = el('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.id = `${box.id}-${i}`;
    input.placeholder = 'a word or picture';
    input.value = values[i] || '';
    input.oninput = () => { values[i] = input.value; };
    label.htmlFor = input.id;
    row.append(label, input);
    box.appendChild(row);
  });
}

function drawAssemble() {
  const slots = $('assemble-slots');
  const tray = $('assemble-tiles');
  slots.textContent = '';
  tray.textContent = '';

  turn.assembleCorrect.forEach((_, i) => {
    const idx = turn.assemblePicked[i];
    const slot = el('span', 'slot' + (idx === undefined ? '' : ' filled'), idx === undefined ? '' : turn.assembleTiles[idx]);
    if (idx === undefined) slot.setAttribute('aria-label', 'empty');
    slots.appendChild(slot);
  });

  turn.assembleTiles.forEach((t, i) => {
    if (turn.assemblePicked.includes(i)) return;
    const b = el('button', 'tile', t);
    b.type = 'button';
    b.onclick = () => {
      if (turn.assemblePicked.length >= turn.assembleCorrect.length) return;
      turn.assemblePicked.push(i);
      drawAssemble();
    };
    tray.appendChild(b);
  });
}

function initReview() {
  $('review-submit').onclick = submitAnswer;

  // Anchor is encoding, not testing: it cannot be failed, it just has to be done.
  $('anchor-done').onclick = async () => {
    const { card } = turn;
    card.mediators = (turn.anchorDraft || []).map((m) => (m || '').trim());
    await store.save().catch(() => toast("Couldn't save. Check this device's storage."));
    showCheck();
  };

  $('assemble-undo').onclick = () => {
    turn.assemblePicked.pop();
    drawAssemble();
  };

  $('assemble-check').onclick = () => {
    if (turn.assembleShown) return showCheck();
    const picked = turn.assemblePicked.map((i) => turn.assembleTiles[i]);
    if (picked.length < turn.assembleCorrect.length) return toast('Place every group first.');
    if (picked.join('') === turn.assembleCorrect.join('')) {
      toast('Right. Now from memory.');
      return showCheck();
    }
    // Show the truth immediately rather than let a wrong order settle in. The
    // miss is not scored — this half of the turn is still encoding.
    turn.assembleShown = true;
    turn.assemblePicked = turn.assembleCorrect.map((c) => turn.assembleTiles.indexOf(c));
    drawAssemble();
    $('assemble-undo').hidden = true;
    $('assemble-check').textContent = 'Continue';
    $('activity-note').textContent = 'Not quite. This is the right order.';
  };
  $('review-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') submitAnswer(); });
  $('review-quit').onclick = () => {
    if (session && session.i > 0) return showSummary();
    session = null;
    goHome();
  };

  $('review-hint').onclick = () => {
    const { card } = turn;
    turn.hintUsed = true;
    $('review-hint').disabled = true;
    if (card.hint) {
      $('review-hint-text').textContent = card.hint;
      $('review-hint-text').hidden = false;
    } else {
      // No written hint on this card, so spend one more cue instead.
      const from = turn.cueLevel;
      const to = Math.min(card.chunkPattern.length, from + 1);
      turn.extraCue = to - from;
      renderMask($('review-mask'), card.answer, card.chunkPattern, to, { from });
      $('review-hint-text').textContent = to > from
        ? 'One more clue is showing.'
        : 'No more clues for this card.';
      $('review-hint-text').hidden = false;
    }
  };

  $('probe-show').onclick = () => {
    $('probe-reveal').textContent = turn.card.mediators[turn.mediatorIndex];
    $('probe-reveal').hidden = false;
    $('probe-actions').hidden = true;
    $('probe-grade').hidden = false;
  };
  $('probe-got').onclick = () => { turn.mediatorRecalled = true; openFeedback(); };
  $('probe-missed').onclick = () => { turn.mediatorRecalled = false; openFeedback(); };

  $('fb-continue').onclick = commitTurn;
}

function submitAnswer() {
  const { card } = turn;
  const raw = $('review-input').value;
  const norm = logic.normalize(raw, card.format);

  if (card.format === 'date' && norm === null) {
    return setError('review-error', raw.trim() ? "Can't read that date. Try 5/1/1990." : 'Enter a date, such as 5/1/1990.');
  }
  setError('review-error');
  turn.answerGiven = norm || '';
  turn.correct = logic.equals(turn.answerGiven, card.answer, card.format);
  turn.diff = logic.diff(card.answer, turn.answerGiven);

  const mediatorIndex = logic.shouldTestMediator(card);
  if (mediatorIndex !== null) {
    turn.mediatorIndex = mediatorIndex;
    openProbe(mediatorIndex);
  } else {
    openFeedback();
  }
}

function openProbe(index) {
  $('review-answer-area').hidden = true;
  $('activity-note').hidden = true;
  $('mediator-probe').hidden = false;
  $('probe-question').textContent = `Before the answer: what's your memory aid for group ${index + 1}?`;
  $('probe-input').value = '';
  $('probe-reveal').hidden = true;
  $('probe-actions').hidden = false;
  $('probe-grade').hidden = true;
  setTimeout(() => $('probe-input').focus(), 60);
}

function openFeedback() {
  const { card, correct, diff } = turn;
  $('review-answer-area').hidden = true;
  $('mediator-probe').hidden = true;

  // The question is over: the answer takes its place, and the cells come back
  // below it as they will look next time.
  $('review-mask').hidden = true;
  $('activity-note').hidden = true;

  $('fb-verdict').textContent = correct ? 'Correct' : 'Not quite';
  $('fb-verdict').className = 'verdict ' + (correct ? 'right' : 'wrong');

  renderMask($('fb-answer'), card.answer, card.chunkPattern, 0, {
    revealAll: true,
    wrong: [...diff.substitutions, ...diff.transpositions.flat()],
  });

  const mistakes = $('fb-diff');
  mistakes.textContent = '';
  if (!correct) {
    for (const line of logic.describeDiff(diff)) mistakes.appendChild(el('li', null, line));
    const given = turn.answerGiven;
    if (given) {
      // Set in the card's own groups when it fits them, so the two line up.
      const grouped = !diff.lengthMismatch && card.format !== 'date' && card.format !== 'text';
      mistakes.appendChild(el('li', 'typed', `You typed ${grouped ? logic.formatAnswer(given, card.chunkPattern) : given}.`));
    }
  }

  const aids = $('fb-mediators');
  aids.textContent = '';
  const chunks = logic.chunksOf(card.answer, card.chunkPattern);
  const hasAids = (card.mediators || []).some((m) => m && m.trim());
  aids.hidden = !hasAids;
  if (hasAids) {
    card.mediators.forEach((m, i) => {
      if (!m || !m.trim()) return;
      const row = el('div');
      row.append(el('dt', null, chunks[i]), el('dd', null, m));
      aids.appendChild(row);
    });
  }

  $('fb-hint').hidden = !card.hint;
  $('fb-hint').textContent = card.hint ? `Hint: ${card.hint}` : '';

  const newCue = logic.applyFade(turn.cueLevel, card.chunkPattern, correct, turn.hintUsed);
  const cap = logic.maxCueLevel(card.chunkPattern);

  const preview = $('fb-next-mask');
  preview.hidden = true;
  if (session.optional) {
    $('fb-cue').textContent = 'Practice only. Your schedule stays the same.';
  } else if (turn.learning) {
    const { graduated, learnStep } = logic.advanceLearning(card, correct);
    $('fb-cue').textContent = graduated
      ? 'Learned. From here it comes up in your regular reviews.'
      : correct
        ? `Next time: learning step ${learnStep + 1} of ${logic.LEARN_STEPS}.`
        : `Next time: back to learning step ${learnStep + 1} of ${logic.LEARN_STEPS}, with more help.`;
  } else {
    // The signature moment: the clues fall away (or come back) in place.
    const shown = Math.min(cap, turn.cueLevel + turn.extraCue);
    $('fb-cue').textContent = newCue === 0
      ? 'Next time: no clues.'
      : `Next time: ${newCue === cap ? 'the first character of every group' : `${plural(newCue, 'clue')}`}.`;
    preview.hidden = cap === 0;
    if (cap) renderMask(preview, card.answer, card.chunkPattern, newCue, newCue === shown ? {} : { from: shown });
  }

  $('feedback').hidden = false;
  $('fb-continue').focus();
}

function commitTurn() {
  const { card, correct } = turn;
  const st = store.getState();

  const outcome = logic.applyAttempt(card, {
    correct,
    hintUsed: turn.hintUsed,
    mediatorTested: turn.mediatorIndex !== null,
    mediatorRecalled: turn.mediatorRecalled,
    editDistance: turn.diff.editDistance,
    optional: !!session.optional,
    activity: turn.activity,
  }, logic.todayISO());

  st.attempts.push(outcome.attempt);

  const boxFrom = card.box;
  if (!session.optional) Object.assign(card, outcome.card);

  session.results.push({
    id: card.id,
    label: card.label,
    correct,
    due: card.dueDate,
    cueFrom: turn.cueLevel,
    cueTo: outcome.cueTo,
    boxFrom,
    boxTo: card.box,
    advanced: outcome.advanced,
    learnTo: logic.isLearning(card) ? card.learnStep : null,
    graduated: outcome.graduated,
  });
  store.save().catch(() => toast("Couldn't save. Check this device's storage."));

  session.i++;
  nextCard();
}

/* ============================================================ SUMMARY == */

function showSummary() {
  const { results } = session;
  const today = logic.todayISO();
  const right = results.filter((x) => x.correct).length;
  $('sum-score').textContent = `${right} of ${results.length} correct`;

  const list = $('sum-list');
  list.textContent = '';
  for (const x of results) {
    const li = el('li', 'item');
    const main = el('div', 'item-main', x.label);
    if (!session.optional) main.appendChild(el('span', 'note', whatChanged(x, today)));
    li.append(main, el('span', 'value' + (x.correct ? '' : ' wrong'), x.correct ? 'Correct' : 'Missed'));
    list.appendChild(li);
  }

  const { rolled } = session;
  const note = session.optional
    ? 'Practice only. Your schedule stays the same.'
    : rolled.length ? `${plural(rolled.length, 'more card is', 'more cards are')} waiting.` : '';
  $('sum-note').textContent = note;
  $('sum-note').hidden = !note;

  // Only a real session can continue: a practice run has nothing to advance to.
  const more = $('sum-more');
  more.hidden = session.optional || !rolled.length;
  more.onclick = continueSession;
  $('sum-done').classList.toggle('primary', more.hidden);
  $('sum-done').textContent = more.hidden ? 'Done' : 'Stop here';
  $('sum-done').onclick = () => { session = null; goHome(); };
  show('summary');
}

/** One line per card: where it stands now and when it comes back. */
function whatChanged(x, today) {
  const next = `next ${dueIn(x.due, today).toLowerCase()}`;
  let change = '';
  if (x.graduated) change = 'Learned';
  else if (x.learnTo != null) change = `Learning step ${x.learnTo + 1} of ${logic.LEARN_STEPS}`;
  else if (x.advanced) change = `Box ${x.boxFrom} to ${x.boxTo}`;
  else if (x.cueTo < x.cueFrom) change = x.cueTo ? `Down to ${plural(x.cueTo, 'clue')}` : 'No more clues';
  else if (x.boxFrom > x.boxTo) change = `Back to box ${x.boxTo}`;
  return change ? `${change}, ${next}` : `N${next.slice(1)}`;
}

/* ============================================================== CARDS == */

function showCards() {
  const st = store.getState();
  const today = logic.todayISO();
  const list = $('card-list');
  list.textContent = '';
  $('cards-empty').hidden = st.cards.length > 0;

  // Ranked the way a session ranks them, so this list is also the triage view:
  // whatever sits at the top is what tomorrow will actually ask for.
  const sorted = st.cards
    .slice()
    .sort((a, b) => logic.urgency(b, today) - logic.urgency(a, today) || a.label.localeCompare(b.label));

  for (const c of sorted) {
    const li = el('li');
    const btn = el('button', 'item nav');
    btn.type = 'button';
    const main = el('span', 'item-main', c.label);
    main.appendChild(el('span', 'note', cardStanding(c)));
    const due = c.dueDate <= today;
    btn.append(main, el('span', 'value' + (due ? ' due' : ''), dueIn(c.dueDate, today)));
    btn.onclick = () => openEditor(c.id);
    li.appendChild(btn);
    list.appendChild(li);
  }
  list.hidden = !sorted.length;
  show('cards');
}

/** How much help a card still gets, plus its priority when that isn't Normal. */
function cardStanding(c) {
  const cap = logic.maxCueLevel(c.chunkPattern);
  const standing = logic.isLearning(c)
    ? `Learning, step ${c.learnStep + 1} of ${logic.LEARN_STEPS}`
    : c.cueLevel ? `${Math.min(c.cueLevel, cap)} of ${plural(cap, 'clue')}` : 'No clues';
  const p = logic.cardPriority(c);
  return p === logic.PRIORITY.NORMAL ? standing : `${standing}, ${logic.PRIORITY_LABELS[p].toLowerCase()} priority`;
}

function lastReviewed(st, cardId) {
  let latest = null;
  for (const a of st.attempts) if (a.cardId === cardId && (!latest || a.ts > latest)) latest = a.ts;
  return latest ? latest.slice(0, 10) : null;
}

function initCards() {
  $('cards-back').onclick = goHome;
  $('cards-add').onclick = () => openEditor(null);
  $('cards-add-first').onclick = () => openEditor(null);
}

/* ============================================================= EDITOR == */

let draft = null;

function openEditor(id) {
  const st = store.getState();
  const card = id ? st.cards.find((c) => c.id === id) : null;

  draft = card
    ? { id: card.id, label: card.label, format: card.format, answer: card.answer, pattern: card.chunkPattern.slice(), mediators: card.mediators.slice(), hint: card.hint, priority: logic.cardPriority(card), confidence: logic.confidenceOf(card), origConfidence: logic.confidenceOf(card), origPattern: card.chunkPattern.slice(), origAnswer: card.answer }
    : { id: null, label: '', format: 'digits', answer: '', pattern: [], mediators: [], hint: '', priority: logic.PRIORITY.NORMAL, confidence: logic.CONFIDENCE.NEW, origConfidence: null, origPattern: null, origAnswer: null };

  $('edit-title').textContent = card ? 'Edit card' : 'Add card';
  $('edit-label').value = draft.label;
  $('edit-format').value = draft.format;
  $('edit-answer').value = draft.answer;
  $('edit-hint').value = draft.hint;
  $('edit-priority').value = String(draft.priority);
  $('edit-confidence').value = draft.confidence;
  $('edit-delete').hidden = !card;
  setError('edit-error');
  $('edit-progress').hidden = !card;
  if (card) {
    const last = lastReviewed(st, card.id);
    const place = logic.isLearning(card) ? `Learning, step ${card.learnStep + 1} of ${logic.LEARN_STEPS}` : `Box ${card.box} of ${logic.MAX_BOX}`;
    $('edit-progress').textContent = `${place}. ${last ? `Last reviewed ${shortDate(last)}` : 'Not reviewed yet'}.`;
  }
  $('chunk-typed').open = false;
  $('chunk-text').value = draft.pattern.join('-');

  updateFormatNote();
  updatePriorityNote();
  updateConfidenceNote();
  $('edit-answer-note').textContent = '';
  renderChunkEditor();
  checkHint();
  show('edit');
}

/**
 * Priority ranks the session, it does not gate it. Saying so here is the whole
 * reassurance for demoting a card: nothing gets abandoned, it just waits.
 */
function updatePriorityNote() {
  const notes = {
    2: 'Comes up first.',
    1: '',
    0: `Waits until there's room, or until it is ${logic.PRIORITY_DAYS * 2} days overdue.`,
  };
  $('edit-priority-note').textContent = notes[$('edit-priority').value] || '';
}

/**
 * Confidence is the entry point on the spectrum, not a permanent label — saying
 * "not at all" again later is how you send a card you have lost back to the
 * start, which is why the note spells out that it resets progress.
 */
function updateConfidenceNote() {
  const notes = {
    new: `Starts with the answer showing, then ${logic.LEARN_STEPS} short steps to typing it yourself.`,
    familiar: 'Starts with half the groups hidden.',
    known: 'Goes straight into regular reviews.',
  };
  const v = $('edit-confidence').value;
  const changed = draft.origConfidence && draft.origConfidence !== v;
  $('edit-confidence-note').textContent =
    (notes[v] || '') + (changed ? ' Saving restarts this card there.' : '');
}

const FORMAT_NOTES = {
  digits: 'Dashes and spaces are ignored.',
  alphanumeric: 'Dashes, spaces and capitals are ignored.',
  date: 'Type it any way you like, such as 5/1/1990.',
  text: 'Capitals and extra spaces are ignored.',
};

function updateFormatNote() {
  const f = $('edit-format').value;
  const ans = $('edit-answer');
  ans.inputMode = f === 'digits' || f === 'date' ? 'numeric' : 'text';
  if (!ans.value) $('edit-answer-note').textContent = FORMAT_NOTES[f];
}

/** Keeps draft.answer normalized and the pattern valid against its length. */
function syncAnswer() {
  const f = $('edit-format').value;
  draft.format = f;
  const norm = logic.normalize($('edit-answer').value, f);
  const note = $('edit-answer-note');

  if (f === 'date') {
    if (norm === null) {
      note.textContent = $('edit-answer').value ? "Can't read that as a date yet." : FORMAT_NOTES.date;
      draft.answer = '';
      renderChunkEditor();
      return;
    }
    note.textContent = `Saved as ${norm}. Type it any way you like.`;
  } else {
    note.textContent = norm ? `${plural(norm.length, f === 'digits' ? 'digit' : 'character')}. ${FORMAT_NOTES[f]}` : FORMAT_NOTES[f];
  }

  if (norm !== draft.answer) {
    draft.answer = norm || '';
    const err = logic.validatePattern(draft.pattern, draft.answer.length);
    if (err) {
      draft.pattern = draft.answer.length ? [draft.answer.length] : [];
      draft.mediators = draft.pattern.map(() => '');
    }
  }
  renderChunkEditor();
}

function renderChunkEditor() {
  const box = $('chunk-editor');
  box.textContent = '';
  const ans = draft.answer;

  // Grouping and memory aids mean nothing until there is an answer to split.
  $('edit-aids').hidden = !ans;
  $('chunk-help').hidden = !ans;
  $('chunk-typed').hidden = !ans;
  if (!ans) {
    box.appendChild(el('span', 'placeholder', 'Enter an answer first.'));
    $('mediator-fields').textContent = '';
    $('chunk-warn').hidden = true;
    renderPresets();
    return;
  }
  if (!draft.pattern.length) draft.pattern = [ans.length];

  const breaks = new Set(logic.breaksFromPattern(draft.pattern));

  for (let i = 0; i < ans.length; i++) {
    box.appendChild(el('span', 'ch', ans[i]));
    if (i < ans.length - 1) {
      const gap = el('button', 'gap');
      gap.type = 'button';
      gap.setAttribute('aria-pressed', breaks.has(i + 1) ? 'true' : 'false');
      gap.setAttribute('aria-label', `Break after character ${i + 1}`);
      gap.onclick = () => {
        const b = new Set(logic.breaksFromPattern(draft.pattern));
        if (b.has(i + 1)) b.delete(i + 1); else b.add(i + 1);
        setPattern(logic.patternFromBreaks(ans.length, [...b]));
      };
      box.appendChild(gap);
    }
  }

  $('chunk-text').value = draft.pattern.join('-');
  const singles = draft.pattern.filter((n) => n === 1).length;
  $('chunk-warn').hidden = !singles;
  if (singles) {
    $('chunk-warn').textContent = 'A one-character group shows in full when it has a clue.';
  }
  renderPresets();
  renderAidRows($('mediator-fields'), draft.answer, draft.pattern, draft.mediators);
}

function setPattern(next) {
  draft.mediators = logic.remapMediators(draft.pattern, next, draft.mediators);
  draft.pattern = next;
  renderChunkEditor();
}

function renderPresets() {
  const box = $('chunk-presets');
  box.textContent = '';
  if (!draft.answer) return;
  for (const p of logic.PRESETS) {
    const pattern = logic.presetPattern(p.id, draft.answer.length);
    const fits = !logic.validatePattern(pattern, draft.answer.length);
    if (!fits) continue;
    const chip = el('button', 'chip', p.pattern ? p.pattern.join('-') : 'One group');
    chip.type = 'button';
    chip.setAttribute('aria-pressed', String(draft.pattern.join('-') === pattern.join('-')));
    chip.onclick = () => setPattern(pattern);
    box.appendChild(chip);
  }
}

function checkHint() {
  if (!draft.answer || !draft.pattern.length) {
    $('hint-warn').hidden = true;
    return [];
  }
  const warnings = logic.hintWarnings($('edit-hint').value, draft.answer, draft.pattern);
  $('hint-warn').hidden = !warnings.length;
  $('hint-warn').textContent = warnings.join(' ');
  return warnings;
}

function initEditor() {
  $('edit-cancel').onclick = showCards;
  $('edit-format').onchange = () => { updateFormatNote(); syncAnswer(); };
  $('edit-priority').onchange = () => { draft.priority = Number($('edit-priority').value); updatePriorityNote(); };
  $('edit-confidence').onchange = () => { draft.confidence = $('edit-confidence').value; updateConfidenceNote(); };
  $('edit-answer').addEventListener('input', syncAnswer);
  $('edit-hint').addEventListener('input', checkHint);
  $('chunk-apply').onclick = () => {
    const { pattern, error } = logic.parsePatternText($('chunk-text').value, draft.answer.length);
    if (error) { $('chunk-warn').hidden = false; $('chunk-warn').textContent = error; return; }
    setPattern(pattern);
  };
  $('edit-save').onclick = saveCard;
  $('edit-delete').onclick = deleteCard;
}

/** Save lives in the bar, so its errors show at the top and point at the field. */
function editError(text, field) {
  setError('edit-error', text);
  window.scrollTo(0, 0);
  if (field) $(field).focus();
}

async function saveCard() {
  setError('edit-error');
  const st = store.getState();

  draft.label = $('edit-label').value.trim();
  draft.hint = $('edit-hint').value.trim();
  draft.priority = Number($('edit-priority').value);
  draft.confidence = $('edit-confidence').value;
  syncAnswer();

  if (!draft.label) return editError('Give the card a name.', 'edit-label');
  if (!draft.answer) return editError(draft.format === 'date' ? 'Enter a date, such as 5/1/1990.' : 'Enter the answer.', 'edit-answer');
  const patternError = logic.validatePattern(draft.pattern, draft.answer.length);
  if (patternError) return editError(patternError);

  const warnings = checkHint();
  if (warnings.length) {
    const ok = await ask({
      title: 'This hint gives it away',
      body: warnings.join(' '),
      okText: 'Save anyway',
    });
    if (!ok) return;
  }

  if (draft.id) {
    const card = st.cards.find((c) => c.id === draft.id);
    const rechunked = draft.pattern.join('-') !== draft.origPattern.join('-');
    const reanswered = draft.answer !== draft.origAnswer;
    card.label = draft.label;
    card.format = draft.format;
    card.answer = draft.answer;
    card.chunkPattern = draft.pattern;
    card.mediators = draft.mediators;
    card.hint = draft.hint;
    card.priority = draft.priority;
    // Only rewrite position when the answer actually changed it, so a pass
    // through the editor to fix a typo does not silently reset progress.
    if (draft.confidence !== draft.origConfidence) card.learnStep = logic.learnStepFor(draft.confidence);
    if (rechunked || reanswered) card.cueLevel = logic.maxCueLevel(draft.pattern);
    else card.cueLevel = Math.min(card.cueLevel, logic.maxCueLevel(draft.pattern));
    // (mediator carry-over already happened live in the editor via remapMediators)
  } else {
    st.cards.push(logic.newCard({
      label: draft.label,
      format: draft.format,
      answer: draft.answer,
      chunkPattern: draft.pattern,
      mediators: draft.mediators,
      hint: draft.hint,
      priority: draft.priority,
      confidence: draft.confidence,
    }));
  }

  await store.save();
  toast(draft.id ? 'Card saved.' : 'Card added. It comes up today.');
  showCards();
}

async function deleteCard() {
  const ok = await ask({ title: 'Delete this card?', body: `"${draft.label}" and its review history will be gone for good.`, okText: 'Delete', danger: true });
  if (!ok) return;
  const st = store.getState();
  st.cards = st.cards.filter((c) => c.id !== draft.id);
  st.attempts = st.attempts.filter((a) => a.cardId !== draft.id);
  await store.save();
  toast('Card deleted.');
  showCards();
}

/* =========================================================== SETTINGS == */

function showSettings() {
  const st = store.getState();
  const last = store.lastExportAt();
  $('settings-cap').value = st.sessionCap;
  $('settings-last').textContent = last ? shortDate(last) : 'Never';
  $('settings-meta').textContent = `${plural(st.cards.length, 'card')} and ${plural(st.attempts.length, 'review')} on this device.`;
  for (const id of ['settings-import-error', 'settings-pass-error', 'settings-erase-error']) setError(id);
  $('settings-pass').open = false;
  $('settings-erase').open = false;
  $('settings-confirm-delete').value = '';
  $('settings-newpass').value = '';
  $('settings-newpass2').value = '';
  show('settings');
}

function initSettings() {
  $('settings-back').onclick = goHome;
  $('settings-export').onclick = doExport;
  $('settings-import').onclick = () => $('import-file').click();
  $('import-file').onchange = doImport;
  $('settings-lock').onclick = () => store.lock();

  $('settings-cap').onchange = async () => {
    const cap = Math.max(1, Math.min(200, parseInt($('settings-cap').value, 10) || 15));
    $('settings-cap').value = cap;
    store.getState().sessionCap = cap;
    await store.save();
    toast(`Up to ${plural(cap, 'card')} per session.`);
  };

  $('settings-changepass').onclick = doChangePassphrase;
  $('settings-delete').onclick = doDelete;
}

async function doExport() {
  try {
    const st = store.getState();
    const pass = await ask({
      title: 'Back up your cards',
      body: 'Type your passphrase. The backup will open with the same one.',
      label: 'Passphrase',
      okText: 'Back up',
    });
    if (!pass) return;

    const iso = new Date().toISOString();
    store.markExported(iso);
    await store.save();
    const backup = await buildBackup(store.getState(), pass);

    const file = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = backupFilename();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);

    bannerDismissed = false;
    toast('Backup made. Keep it somewhere off this device.');
    if (currentScreen === 'settings') showSettings();
    else goHome();
  } catch (e) {
    toast(`Couldn't make the backup: ${e.message}`);
  }
}

async function doImport(ev) {
  const file = ev.target.files && ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  setError('settings-import-error');

  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    return setError('settings-import-error', "That file isn't a By Heart backup.");
  }

  const pass = await ask({
    title: 'Open the backup',
    body: 'An older backup may need the passphrase you had then.',
    label: 'Passphrase',
    okText: 'Open',
  });
  if (!pass) return;

  let incoming;
  try {
    incoming = await parseBackup(parsed, pass);
  } catch (e) {
    return setError('settings-import-error', e instanceof BadPassphrase ? "That passphrase doesn't open this backup." : e.message);
  }

  const mode = await ask({
    title: `Import ${plural(incoming.cards.length, 'card')}?`,
    body: 'Merge adds them to your cards. Replace erases the cards on this device first.',
    okText: 'Merge',
    altText: 'Replace',
  });
  if (!mode) return;
  const next = mode === 'alt' ? incoming : mergeStates(store.getState(), incoming);
  await store.replaceState(next);
  toast(mode === 'alt' ? 'Cards replaced.' : 'Cards merged.');
  goHome();
}

async function doChangePassphrase() {
  const newPass = $('settings-newpass').value;
  const confirm = $('settings-newpass2').value;
  setError('settings-pass-error');
  if (!newPass) return setError('settings-pass-error', 'Enter a new passphrase.');
  if (newPass.length < 8) return setError('settings-pass-error', 'Use at least 8 characters.');
  if (newPass !== confirm) return setError('settings-pass-error', "The two don't match.");

  const meta = store.readMeta();
  try {
    await store.changePassphrase(newPass, meta.iters);
    $('settings-newpass').value = '';
    $('settings-newpass2').value = '';
    $('settings-pass').open = false;
    toast('Passphrase changed.');
  } catch (e) {
    setError('settings-pass-error', `Couldn't change it: ${e.message}`);
  }
}

async function doDelete() {
  if ($('settings-confirm-delete').value.trim().toUpperCase() !== 'DELETE') {
    return setError('settings-erase-error', 'Type DELETE to confirm.');
  }
  setError('settings-erase-error');
  const ok = await ask({
    title: 'Erase everything?',
    body: 'Every card and review on this device will be gone for good. Backups you already made still open.',
    okText: 'Erase',
    danger: true,
  });
  if (!ok) return;
  store.destroyEverything();
  location.reload();
}

/* ================================================================ INIT == */

export function initUI() {
  initSetup();
  initUnlock();
  initHome();
  initReview();
  initCards();
  initEditor();
  initSettings();

  $('modal-ok').onclick = () => {
    if (!$('modal-field').hidden) {
      const v = $('modal-input').value;
      if (!v) return setError('modal-error', 'Enter your passphrase.');
      return closeModal(v);
    }
    closeModal(true);
  };
  $('modal-alt').onclick = () => closeModal('alt');
  $('modal-cancel').onclick = () => closeModal(false);
  $('modal').addEventListener('cancel', (e) => { e.preventDefault(); closeModal(false); });
  $('modal-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('modal-ok').click(); });

  store.onLock(() => {
    session = null;
    turn = null;
    draft = null;
    $('feedback').hidden = true;
    if (modalResolve) closeModal(false);
    showUnlock();
  });
}

export function route() {
  if (!store.hasVault()) return showSetup();
  if (!store.isUnlocked()) return showUnlock();
  return goHome();
}
