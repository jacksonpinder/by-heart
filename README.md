# By Heart

By Heart is a flashcard app for memorizing numbers you'd otherwise have to look up, like a
library card, a license plate or a birthday.

<img src="docs/images/feedback.png" width="300" alt="By Heart after a wrong answer. The library card number 290 447 1836 is shown with the 1 and 8 in red, and the text says positions 7 and 8 were swapped. Below are a memory aid for each group and the clues that will show next time.">

## Quick start

Open **[byheart-app.netlify.app](https://byheart-app.netlify.app)**. There's no account.

1. On an iPhone, tap **Share > Add to Home Screen** first, then open it from the icon. Safari
   can delete a website's data after a week without a visit, and it doesn't share its data
   with the icon.
2. Write the passphrase on paper, then type it in. It can't be reset.
3. Tap **Add card**, enter a number and split it into groups.

To run your own copy, you need Git and Python 3:

```sh
git clone https://github.com/jacksonpinder/by-heart.git
cd by-heart
python3 -m http.server 8000
```

Then open <http://localhost:8000>. There's nothing to build or install, and any other static
file server works too.

## Example

This card is a library card number, 2904471836, split 3-3-4. It has been answered correctly
once, so two of its three clues are left:

<img src="docs/images/review.png" width="300" alt="A review of the library card. The first two groups show their first digit, 2 and 4, and the rest is blank. Below is a box for the answer.">

If you type 2904478136, By Heart shows the right number, says you swapped positions 7 and 8, and
gives the third clue back next time. Once you can type it with no clues, it comes back after 2
days, then 4, 7, 14 and 30.

A number you don't know yet starts with the whole answer showing.

## Why I made it

I made it to memorize my kids' Social Security numbers and birthdays. Since then I've used it for
license plates and other family information.

## Limits

- **Your cards are only on your device.** There's no sync. Make a backup in **Settings**, because
  deleting the app or clearing your browser's data erases them.
- **A lost passphrase can't be recovered.** The cards and the backups are encrypted with it.
- **Browsers:** Safari 15.4 or later, Firefox 98 or later, or a current Chrome or Edge. The layout is made for a
  phone and also works on a computer.
- **Dates** can be typed as month/day/year, but not day/month/year.
- **Status:** this is a personal project.

## More

- [How reviews work](docs/how-reviews-work.md)
- [What the encryption does and doesn't protect](docs/security.md)
- [Changing the code](docs/development.md)

## Credits

The passphrase words are from Josh Kaufman's
[google-10000-english](https://github.com/first20hours/google-10000-english) list.

## License

[MIT](LICENSE)
