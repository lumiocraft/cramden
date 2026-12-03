# Cramden

[![ci](https://github.com/lumiocraft/cramden/actions/workflows/ci.yml/badge.svg)](https://github.com/lumiocraft/cramden/actions/workflows/ci.yml) [![license: MIT](https://img.shields.io/badge/license-MIT-orange.svg)](LICENSE) ![offline](https://img.shields.io/badge/runs-offline-brightgreen) ![no account](https://img.shields.io/badge/account-none-lightgrey)

Tell it your exam dates, your topics and how sure you feel about each one. It builds a day-by-day study plan that spends more time on weak topics, serves the nearest exam first, ends with review days, and exports to your calendar. A second tab answers "what do I need on the final to get X?".

One page, no install, no account, nothing uploaded. [Open it in a browser](https://lumiocraft.github.io/cramden/) or open `index.html` from a download.

![study plan](docs/plan.svg)

## Use it

1. Download the repo (or `index.html` plus the `src` folder) and open `index.html` in any modern browser.
2. Add each exam with its date. Write topics one per line, then a comma and your confidence from 1 (weak) to 5 (strong): `Integrals, 2`.
3. Set study hours per day and any rest days. Press **Load example** to see a full plan first.
4. Press **Download calendar file (.ics)** to import the sessions into Google Calendar, Outlook or Apple Calendar, or **Print**.

Your inputs are kept in this browser's local storage only. The page makes no network requests.

![grade target](docs/grade.svg)

## How the plan is made

- A topic needs `(6 - confidence) x 2` blocks of 30 minutes: 10 blocks for a weak topic, 2 for a strong one. Each topic also gets one review block.
- Each block goes to the exam with the highest "work left per day left". The nearest, least-prepared exam is served first.
- Within an exam, the topic with the most work left goes first, and the same topic never gets more than two blocks in a row when another topic is available (mixing topics is a common study recommendation, and it keeps days varied).
- Review blocks only open in the last 2 days before an exam. Nothing is scheduled for an exam on or after its date.
- If your hours cannot cover everything, the plan says exactly how many blocks and hours are missing instead of squeezing them in.

## Honest limits

- The plan is a transparent rule of thumb, not a learning-science model. The block counts (2 to 10 per topic) are defaults chosen for simplicity, not research results. Treat the output as a draft you adjust.
- Exams more than 400 days away are skipped with a warning (usually a year typo). Two exams with the same name are shown as "Name" and "Name (2)".
- Confidence is your own guess. Garbage in, garbage out.
- The grade calculator assumes simple weighted averages. It does not know about dropped scores, curves or minimum-pass rules. If weights add up to less than 100% it treats the rest as zero and tells you.
- Calendar events use floating local time with no time zone, one session after another starting at your chosen time. Sessions that would pass midnight are left out. Import was not tested in every calendar app; Google Calendar, Outlook and Apple Calendar all read standard `.ics`, but check the first import.
- Tested: the planning and grade logic with 14 automated tests (CI runs them). The page itself was loaded and rendered in headless Chrome for the screenshots above. It was not tested on phones or screen readers.

## Tests

```
node --test
```

## Licence

MIT. See [LICENSE](LICENSE).

---

Made by Lumiocraft - https://github.com/lumiocraft
