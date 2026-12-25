# Security

Your cards are encrypted with AES-256-GCM and stored in the browser's `localStorage`. The key comes
from your passphrase through PBKDF2-HMAC-SHA256. The app times your device to pick between 600,000
and 2,000,000 rounds. 600,000 is
[OWASP's recommendation](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

The app has no server and no analytics, and its content security policy blocks requests to
other sites. The code hasn't had an outside security review.

## What it protects against

- **Someone picking up your phone.** The app locks when you leave it, and after three minutes without
  a tap or a key press.
- **Someone getting a backup file.** It's encrypted with the passphrase you typed when you made it.

## What it doesn't protect against

- **A weak passphrase.** Anyone with your backup file can try as many as they like. The app's own
  suggestion is five random words from a list of 4,096, about 60 bits.
- **A device that's already compromised**, by a keylogger, a screen recorder or a browser extension
  that can read pages.
- **Someone looking over your shoulder.** The answer is shown in large type.
- **Someone reading the device's memory** soon after you lock it. JavaScript can't wipe a string, so
  parts of a card can stay in memory for a while.

## Not secret

The salt, the number of rounds, the data format's version and the date of your last backup are
stored unencrypted. They don't help anyone without the passphrase.

## Backups

**Settings > Back up now** saves a file named like `byheart-backup-2026-03-10.json`. Keep it somewhere
other than your device. The app reminds you when the last one is more than a week old.

To restore, use **Settings > Import backup**. **Merge** adds the backup's cards to yours. When both
have the same card, it keeps the one you reviewed most recently, or the one on your device if neither
is newer. **Replace** erases your cards first.

A backup opens with the passphrase it was made with, even if you've changed yours since.
