# Lexichord

A flashcard trainer for steno students. Build your own library of words and the steno outlines for
each one, then get quizzed: Lexichord shows a word, you stroke the outline on your steno machine, and
it checks the stroke.

Windows desktop app. Everything stays on your computer: no account, no network calls.

> **Status: MVP.** The stroke parser is tested against recorded packets and a simulated serial port, but
> it has **not yet been tried on a real steno machine**. See [docs/hardware-notes.md](docs/hardware-notes.md)
> for the checklist, and please record what you find.

## Install

1. Run `Lexichord-Setup-<version>.exe`. It installs for your user only (no administrator prompt).
2. Windows may show a "Windows protected your PC" screen because the installer is not code-signed.
   Choose **More info → Run anyway**.

## Connect your steno machine

Lexichord reads strokes straight from the machine's serial port using the **Gemini PR** protocol
(9600 baud, 8N1). Machines running QMK firmware (the Georgi, for example) can send it; professional
writers vary, so check yours: open Plover → **Configure → Machine** and look for **Gemini PR**. TX Bolt
and Stentura protocols are not supported yet.

1. **Close Plover** (and anything else using the machine). Only one program can hold the port.
   If the port is held, Lexichord says so in the bar at the top.
2. Plug the machine in, pick its port from **Steno machine port**, and wait for **Connected**.
   Lexichord remembers the port and reconnects by itself after you unplug and replug.
3. The bar at the top shows the **last stroke** Lexichord received, and a wrong answer in a quiz says
   what you stroked. If those do not match what you pressed, check the machine's protocol and settings.

There is no on-screen keyboard fallback in this version: quizzes need a connected machine.

## Using it

**Library.** Choose **Add an entry** (or **Edit** on a word) to open the entry page. Type the word, then
an outline in each outline field; **+** adds another field and the tick marks the preferred outline. Any
listed outline counts as correct in a quiz. Use `/` between strokes (`KA/T`). **Search** finds words
containing your text; `*` is a wildcard (`ca*` starts with "ca", `*ing` ends in "ing"). **Delete** asks
for confirmation in a pop-up first. Outlines are written the way Plover writes them, so `TS` is stored as `T-S` and `#S` as `1`.
Group words into lists, and put a word in as many lists as you like.

**Briefs.** Tick **This is a brief** on an entry to mark it as a brief. Its "word" can be a whole phrase
(`as soon as possible`). Briefs show a *brief* label, the library's **Show** menu filters words and briefs,
and the quiz setup's **Practise** menu limits a quiz to words or briefs.

**Quiz.** Pick a list and a mode:

- **Smart queue**: missed words come back a few cards later in the same session.
- **Sequential run**: one pass through the list, no repeats.
- **Timed drill**: as many as you can before the clock runs out.

"Only entries that are due" uses spaced repetition (an SM-2 style schedule): words you get right when
they are due come back after longer gaps, and misses come back tomorrow. Practising a word early does not
push its next review further out. The timed drill and the results screen show how quickly you answered. A **Reveal answer** counts as a miss. If the
machine disconnects mid-quiz, the quiz pauses on the same card and carries on when it reconnects.

**Import and export.**

- *CSV*: columns `word,outlines,list,brief`, one row per word per list, outlines separated by `|`.
  `brief` is `yes` for briefs and blank otherwise; files without that column still import:

  ```csv
  word,outlines,list,brief
  cat,KAT|KA/T,Basics,
  as soon as possible,A/SPA,Phrases,yes
  ```

  Importing adds words that are not in your library yet. Words you already have keep your outlines but
  are put into the lists the file names, so a list a friend shares arrives complete. Importing the same
  file twice changes nothing. CSV carries words, outlines, and lists, **not your quiz progress**.
- *Plover dictionary*: **Import from a Plover dictionary** opens an import screen. Load a Plover `.json`
  dictionary (usually `%LOCALAPPDATA%\plover\plover\main.json`) and page through every word with its
  outlines. Tick words and choose **Import selected**, filter the list and choose **Import all matching**,
  or **Import all** words. Commands, suffixes, and similar non-word entries are left out, and each word's
  shortest outline is preferred. Loading a dictionary imports nothing by itself.

> Opening a CSV in Excel may turn outlines that start with `-` (such as `-T`) into formula errors. Edit
> the file in a text editor, or import the columns into Excel as **Text**.

## Your data

Words, lists, and progress live in a single SQLite file, `lexichord.db`, in Lexichord's per-user data
folder (normally `%APPDATA%\Lexichord`). To back up or share your words, use **Export CSV**; to keep your
progress too, copy that file while Lexichord is closed.

## Development

Needs Node.js with the built-in `node:sqlite` module (developed on Node 26; the app bundles Electron's own
Node).

```sh
npm install
npm run dev          # run the app with hot reload
npm test             # unit and UI tests
npm run typecheck    # all three TypeScript projects
npm run build:win    # installer in dist/
```

Layout: `src/core` is plain TypeScript with no Electron or Node dependencies (stroke model, Gemini PR
parser, matcher, scheduler, quiz engine, CSV and Plover parsing); `src/main` owns the serial port, the
database, and the file dialogs; `src/renderer` is the React UI; `src/shared` is the typed bridge between
them. Requirements and the build plan are in [REQUIREMENTS.md](REQUIREMENTS.md) and
[docs/superpowers/plans](docs/superpowers/plans).

## Not in this version

Mobile or web builds, accounts and sync, hints and detailed statistics, TX Bolt or Plover-WebSocket input,
and macOS or Linux builds. See the MVP scope in [REQUIREMENTS.md](REQUIREMENTS.md).
