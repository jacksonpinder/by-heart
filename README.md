# By Heart

A local-only, encrypted PWA that drills you on personal reference numbers until you can
produce them from memory. No backend, no accounts, no sync, no runtime dependencies.

The name stayed. "By heart" is already the exact idiom for reciting without the page in
front of you, it's two short words on a home screen, and it doesn't sound like a product.

---

## Local development

There is no build step. The `js/` directory is what ships.

ES modules and service workers both require an origin, so `file://` won't work. Any static
server on localhost will:

```sh
cd byheart
python3 -m http.server 8000
# then open http://localhost:8000
```

`localhost` counts as a secure context, so the service worker, Web Crypto, and
`navigator.storage.persist()` all behave the way they will in production.

### Tests

```sh
node tests/run-node.mjs      # 210 assertions, exits non-zero on failure
```

Or open `http://localhost:8000/tests/` in a browser for the same suite with a pass/fail
readout. Both runners import the same `tests/tests.js`; the logic, crypto, and backup
modules are DOM-free so they run identically in either place.

---

## Deploy

Static hosting, publish directory `.`, no build command. `netlify.toml` says exactly that.

```sh
npx netlify-cli deploy --prod --dir .
```

Or drag the folder onto the Netlify dashboard. Nothing needs configuring after that — the
site holds no state, and `_headers` carries the CSP and the rest of the security headers.

The site is publicly reachable and that's fine: there is nothing on the server to reach.
`robots.txt` and the `noindex` meta keep it out of search results. Deliberately **not**
password-protected at the hosting layer, which would only imply the server mattered.

### One deploy-time note

The CSP is applied to documents only, not to `/sw.js`. A service worker inherits the CSP
of its own script response, so `connect-src 'none'` on `/sw.js` would block `cache.addAll`
and break the shell precache on install. `_headers` scopes it accordingly.

When you change any shell file, bump `CACHE` in `sw.js`. Old caches are deleted on
activate, but a stale shell will otherwise serve indefinitely.

---

## The backup routine

**This is the part that actually protects the data.** The storage exemption for
home-screen web apps is real, but iOS can still evict under storage pressure, clearing
Safari website data can take it, and deleting the home-screen icon definitely wipes it.
The app calls `navigator.storage.persist()` on every launch, which Safari grants
heuristically — treat it as a nice-to-have, not a guarantee.

So, roughly weekly (the app nags after seven days):

1. Settings → **Back up now**, re-enter the passphrase.
2. iOS opens the share sheet. Save `byheart-backup-YYYY-MM-DD.json` to iCloud Drive.

The file is encrypted with the same passphrase under a **fresh salt and its own iteration
count**, both recorded in the envelope. That means an old backup stays openable even after
you change your passphrase or the app's KDF parameters move — you just need the passphrase
that was current *when that file was written*. It's safe at rest in iCloud.

To restore: Settings → **Import backup** → pick the file → enter its passphrase → choose
**Merge** or **Replace**. Merge keeps the newer `dueDate` for each card id and unions the
attempts log; Replace discards what's on the device.

---

## Threat model

**What this protects against**

- **A lost, stolen, or borrowed phone.** The vault is a single AES-GCM blob in
  `localStorage` under a key derived by PBKDF2-HMAC-SHA256 with a benchmarked iteration
  count (floor 600,000; it chose ~1.3M on the test hardware). Plaintext exists only in
  memory while unlocked. The app locks on `visibilitychange`, on `pagehide`, and after
  three minutes idle — so the realistic case, someone holding the phone you just handed
  them, gets an unlock screen rather than your numbers.
- **Anything server-side.** There is no server holding data, no account to breach, no
  operator to subpoena, and no third-party script that could be swapped under you. Verified
  empirically: a full review session with the network available issues **zero** network
  requests.
- **A backup file leaking.** The export is ciphertext. Losing the JSON to a synced folder,
  a shared computer, or a cloud provider gives up nothing without the passphrase.

**What this does not protect against**

- **A compromised device.** A keylogger, a malicious keyboard extension, screen recording,
  or a jailbroken OS reads the passphrase as you type it and the plaintext once unlocked.
  Nothing in a web app can prevent that.
- **Forgetting the passphrase.** There is no recovery, no reset, and no support desk. The
  key is derived from the passphrase and nothing else. Write it on paper.
- **Shoulder surfing.** The answer is displayed in full, at large size, in the feedback
  panel. That is the whole point of the app and it is not discreet.
- **Forensic memory recovery.** JavaScript strings cannot be reliably zeroed. `lock()`
  drops every reference to the plaintext and the derived key, but until the garbage
  collector runs and the pages are reused, fragments may persist in process memory.
- **A hostile browser extension** on a desktop browser, which sits inside the origin and
  can read anything the page can.

---

## Decisions worth flagging

Places where the spec left room, or where two lines of it pulled in different directions.

**Argon2id: evaluated, not implemented.** Every browser route to it is a WASM blob, which
is a runtime dependency. PBKDF2-HMAC-SHA256 at 600k+ is native to Web Crypto and is the
current OWASP floor.

**Iteration count is capped at 2,000,000.** The benchmark targets 400ms, but a fast desktop
could otherwise pick a count that makes an older phone crawl. The floor is the one that
matters; the ceiling is just sanity.

**Single-chunk cards have a maximum cue level of 0.** §4 says the *None* preset means "cue
level always 0," while the fade rule says new cards start at max and the cap is the chunk
count — which would be 1. Resolved in favour of the explicit statement: a lone chunk has no
scaffold to fade, so it is always tested blank.

**Session-cap overflow does not rewrite `dueDate`.** "Roll the rest to tomorrow" is
implemented by leaving those cards alone. They stay overdue, which preserves their true
overdue age and puts them at the front of tomorrow's selection automatically. Rewriting the
date would discard exactly the information the cap ordering depends on. The summary still
reports how many were held back.

**Priority ranks the queue; it does not gate it.** Cards carry `priority` — High, Normal
(the default), or Low. Selection ranks by `daysOverdue + priority * PRIORITY_DAYS` rather
than by overdue age alone, so importance decides who gets the day's slots, but a neglected
card climbs and eventually takes one regardless. At `PRIORITY_DAYS = 14` a Low card
overtakes a same-day Normal after two weeks and a same-day High after four.

A strict gate was the other option and it is simpler to reason about, but it lets a card go
unseen indefinitely while the app reports nothing wrong — the one failure mode a memory
system cannot have. Escalation costs some predictability in the ordering and buys the
guarantee that nothing silently rots.

**There are four steps below cue level max, because the cue ladder had no rung for
"I don't know this at all."** Its easiest setting — every chunk showing its initial — is
still a recall test. A card you have never seen started at *produce six of nine characters
cold*, which is not a memory exercise, it is a blank wall.

Retrieval practice only pays off when retrieval succeeds; on genuinely unlearned material
it does not help, so the fix is encoding work first, not a gentler test. Cards carry a
`learnStep`, and `null` means "on the cue ladder" — the original behaviour, which is what
every pre-existing card migrates to.

| Step | Activity | On screen | Why |
| --- | --- | --- | --- |
| 0 | Anchor | Whole answer, chunked; write a mediator per chunk | Generation effect, elaborative encoding |
| 1 | Assemble | Chunks as tiles among one-character near misses | Recognition precedes recall; guarantees a success |
| 2 | Fill the gap | One chunk blanked, rest fully visible | Cued recall |
| 3 | Fill the gap | Half the chunks blanked | Bridges to cue max |

Each turn is one activity followed by a gap check, and only the check moves the card. A
miss costs one step rather than resetting to zero — losing everything is a reason not to
try again. Graduation lands at `cueLevel = maxCueLevel`, so difficulty rises monotonically
across the join rather than jumping.

Two things this deliberately does **not** do. It is not an expanding-interval schedule:
Landauer & Bjork argued expanding retrieval was superior, Karpicke & Roediger later found
equal intervals better for long-term retention, and that question is live enough that
inventing a schedule around it would be guessing. Scheduling stays with the box system and
this ladder only decides how much of the answer is on screen. And learning cards stay in
box 1 rather than earning intervals — an interval earned before the card can be produced
at all is an interval earned on nothing.

Learning cards carry an urgency bonus of half a priority tier. A card you cannot produce
outranks an equal-priority card you can, but a High review card still beats a Low learning
card, so learning cannot swallow the whole session.

**The home screen counts the session, not the backlog.** It shows how many cards this
session will actually ask for — `min(due, sessionCap)` — with the remainder as a quiet
second line. Showing the true due total there made an ordinary day read as an emergency,
which is what the cap exists to prevent. Overflow is reachable deliberately via **Keep
going** on the summary, which starts a fresh capped batch; those are real reviews and move
boxes normally.

**Asking for a hint blocks box advancement**, not just the cue fade. The spec says a card
advances only when answered correctly at cue level 0, and that hint use feeds the fade rule.
It doesn't explicitly say hints block the advance — but if they didn't, the escape hatch
would be free, and an interval would stretch on a recall that never happened cold.

**Optional practice doesn't touch cue level either.** The spec exempts boxes and due dates.
Cue level is left alone too, since box advancement depends on reaching level 0 and a freebie
shouldn't be able to feed that.

**The hint button reveals your written hint; if a card has none, it reveals one more chunk
initial instead.** Either way it's logged as `hintUsed`.

**Added `mediatorRecalled` to the attempts schema**, alongside the specified
`mediatorTested`. Recording that a mediator was tested without recording whether it was
retrieved would make the log unable to answer the question it exists to answer.

**Dates default to no chunking, and this matters more than it looks.** A normalized date is
stored as `1990-05-01`, dashes included, and `chunkPattern` sums to the full stored length.
So chunking a date on its own dashes puts a separator next to a separator
(`1___---0_---0_`). It's allowed — you can override the default — but the default exists for
a good reason. There's a test pinning this behaviour so it doesn't get "fixed" by accident.

**Two bugs the browser smoke test caught** that the unit tests could not, both worth knowing
about if you refactor:

- `newCard()` destructured `chunkPattern` while the editor's draft named the field
  `pattern`, so every new card silently lost its grouping and collapsed to a single chunk.
  `newCard()` now throws if the pattern doesn't sum to the answer length.
- The review screen was fully populated but `show('review')` was never called, so starting a
  session appeared to do nothing.

---

## Design

The reasoning for the palette, type and cells is in the comment at the top of
`css/app.css`. In short:

- **Palette.** Greenbar ledger paper, printed so people could follow long columns of
  figures. The green band appears only where it helps you track: every other group in an
  answer and every other row in the card list. Red means wrong, error or erase. Blue means
  tappable, or correct.
- **Type.** The system face for everything you read. Monospace is kept for the characters
  you memorize and the wordmark. Sentence case throughout, with no small uppercase labels.
  Sizes are in rem, and on iOS the root size follows the phone's Text Size setting.
- **The cells.** An answer is a row of ruled cells that fills and empties as clues come and
  go. `renderMask()` passes the cell and group counts to CSS, which sizes the cells to fit
  one line. Ungrouped dates used to run off the side of a phone. Answers of 13 characters
  or more wrap between groups.
- **Motion.** One animated moment: the clues closing after an answer. It is a linear
  shutter, and it is effectively off under `prefers-reduced-motion`.
- **Controls.** Back and Cancel sit top left, the screen's action top right. The button that
  moves you on stays at the bottom. Confirmations use the native `<dialog>`, and one that
  destroys data starts on Cancel. Errors appear beside the thing that caused them, not in a
  toast.

### Interface copy

- Say what happens, in the words you would use out loud. No encryption or
  memory-science terms on screen.
- One word per thing: **card**, **clue** (a character shown for you), **memory aid** (your
  word or picture for a group), **hint** (the line you wrote), **box**, **back up**.
  In the code these are still `cueLevel` and `mediators`, because saved data uses those names.
- Buttons name the action: "Delete card", not "OK".
- An error says what is wrong and what to do next. No apologies.
- No em dashes, no exclamation marks, no text that only repeats the heading.

### What has been checked

- Text contrast is calculated at 4.5:1 or better in both schemes. Blank rules clear 3:1.
- The main screens were driven in jsdom and drawn at 390px, 320px and 200% text. That is a
  drawing, not a browser. It does not cover the iOS keyboard, VoiceOver, animation or
  launching offline, so check those on a phone after changing the interface.
- Buttons are at least 44px tall. The group editor's breaks are 24px wide (the WCAG 2.2 AA
  minimum) because they sit between two characters, with the hit area stretched past the mark.

---

## Layout

```
index.html              all screens, strict CSP, PWA meta
sw.js                   app shell cache only, never user data
manifest.webmanifest
_headers                security headers; CSP scoped to documents
netlify.toml
css/app.css             palette reasoning at the top
js/
  app.js                bootstrap: worker, persistence, auto-lock, routing
  ui.js                 every screen and interaction
  logic.js              pure: normalize, chunk, cue mask, diff, fade, scheduler
  store.js              the only module that touches localStorage or holds plaintext
  crypto.js             PBKDF2, AES-GCM, passphrase generation
  backup.js             export envelope, import, merge
  wordlist.js           4096 words, 12 bits each, 60 bits at five words
tests/
  tests.js              210 assertions
  index.html            browser runner
  run-node.mjs          CLI runner
```

---

## License

MIT. See [LICENSE](LICENSE).
