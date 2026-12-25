# Changing the code

It's plain JavaScript modules with no build step and no dependencies. Run it as the
[README](../README.md#quick-start) says. Opening `index.html` from disk doesn't work, because browsers
don't load modules from `file://`.

| File | What's in it |
| --- | --- |
| `js/logic.js` | Dates, comparing answers, clues and scheduling. No DOM, so it's all testable. |
| `js/ui.js` | Every screen |
| `js/store.js` | Locking, and everything saved on the device |
| `js/crypto.js` | Key derivation, encryption and passphrases |
| `js/backup.js` | Making, reading and merging backups |
| `js/wordlist.js` | Words for passphrases |
| `sw.js` | Offline cache |
| `_headers` | Security headers, in Netlify's format |

## Tests

With Node 22.7 or later:

```sh
node tests/run-node.mjs
```

They cover `logic.js`, `crypto.js`, `backup.js` and parts of `store.js`. All but the `store.js` ones
also run in a browser at <http://localhost:8000/tests/>. The screens have no automated tests, so try
your change by hand.

The offline cache works on localhost too, so a browser that has opened the app keeps running the old
code after you change it. Use a new private window each time, or turn on **Bypass for network** under
**Application > Service workers** in Chrome's developer tools.

## Before you publish

If you changed a file listed in `sw.js`, change the `CACHE` name there. Otherwise people who already
have the app keep the old version.

To publish on Netlify, drag the folder onto its dashboard or run:

```sh
npx netlify-cli deploy --prod --dir .
```

On another host, set the headers in `_headers` yourself.

## Wording

- One word per thing: card, clue, memory aid, hint, box, back up. In the code a clue is `cueLevel`, a
  memory aid is `mediators` and a group is a chunk. Saved cards use those names, so they can't change.
- Errors say what's wrong and what to do next.
