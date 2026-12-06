# Timed Quiz, Scoreboard and Word Stats Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make a time-based quiz the default, save every finished run with a score, and add a Progress page with a scoreboard and per-word accuracy.

**Architecture:** Rework the existing `timed` mode of `QuizSession` (cycle the pool, re-queue misses, no word cap). Pure score/accuracy functions live in core. A new `quiz_runs` table stores runs; per-word stats are a query over the existing `attempts` table. New IPC handlers feed a new `Progress` view.

**Tech Stack:** Electron, React 19, TypeScript, `node:sqlite`, Vitest + Testing Library (jsdom).

**Spec:** `docs/superpowers/specs/2026-12-05-timed-quiz-design.md`

## Global Constraints

- Duration 1-60 minutes, default 1 minute (clamped in the UI).
- `accuracy = correct / (correct + missed)` (0 when there are no attempts); `score = correct * accuracy`, rounded to 2 decimals.
- A word counts once, by first try: a wrong stroke or a reveal is a miss (existing `QuizSession` behavior).
- "Commonly missed" = at least 3 attempts and accuracy under 0.7.
- Existing migrations are never edited; add one new entry to `MIGRATIONS` (user_version becomes 3).
- Every handler added to `LexichordHandlers` must be listed in `HANDLER_SET` (compile-enforced) and wired in `createHandlers`.
- Run `npm test` and `npm run typecheck` before each commit; both must pass.
- Paths: core code imports via `@core/...` in the renderer; tests live under `tests/` mirroring `src/`.

## Review Focus

- Pool smaller than the run (1-3 words, 1 hour): the quiz must keep going until time ends, with no crash and no same word twice in a row when the pool has 2+ words.
- Run ended with zero attempts (End session immediately, or time ran out on the first word): nothing is saved and there is no NaN or divide-by-zero in score or per-minute.
- Machine unplugged mid-run: paused time must not count toward elapsed time or per-minute rate.
- Entry deleted after being tested: it must vanish from Words stats without breaking the scoreboard.
- List deleted after a run: the run stays on the scoreboard with no list.

---

### Task 1: Score and stats helpers

**Files:**
- Create: `src/core/quiz/stats.ts`
- Test: `tests/core/quiz/stats.test.ts`

**Interfaces:**
- Produces:
  - `accuracy(correct: number, missed: number): number` (0..1, 0 if both 0)
  - `score(correct: number, missed: number): number` (2 dp)
  - `perMinute(correct: number, elapsedMs: number): number` (0 if `elapsedMs <= 0`; 1 dp)
  - `isTroublesome(stat: { attempts: number; accuracy: number }): boolean`
  - `interface QuizRunInput { startedAt: string; mode: Mode; durationSec: number | null; listId: number | null; kind: EntryKind; wordsShown: number; correct: number; missed: number; elapsedMs: number }`
  - `interface QuizRun extends QuizRunInput { id: number; score: number; perMinute: number }`
  - `interface SavedQuizRun { run: QuizRun; isBest: boolean }`
  - `interface WordStat { entryId: number; word: string; attempts: number; correct: number; accuracy: number; lastTestedAt: string }`

- [ ] **Step 1: Write failing tests** in `stats.test.ts`: `score(40, 0) === 40`; `score(48, 12) === 38.4`; `accuracy(0, 0) === 0`; `score(0, 0) === 0`; `perMinute(30, 60000) === 30`; `perMinute(5, 0) === 0`; `isTroublesome({attempts: 3, accuracy: 0.69})` true, `{attempts: 2, accuracy: 0}` false, `{attempts: 3, accuracy: 0.7}` false.
- [ ] **Step 2: Run** `npx vitest run tests/core/quiz/stats.test.ts` — expect FAIL (module not found).
- [ ] **Step 3: Implement** the functions and types in `stats.ts` (import `Mode` from `./session`, `EntryKind` from `../library/types`).
- [ ] **Step 4: Run** the test — expect PASS.
- [ ] **Step 5: Commit** `feat: add quiz score and word-stat helpers`.

### Task 2: Timed mode in QuizSession

**Files:**
- Modify: `src/core/quiz/session.ts` (constructor/queue, `advance`, `summary`)
- Modify: `tests/core/quiz/session.test.ts` (replace the test "timed mode finishes early when the cards run out and never repeats a miss", line ~164)

**Interfaces:**
- Consumes: `score`, `accuracy`, `perMinute` from Task 1.
- Produces: `summary()` gains `wordsShown: number` (= `total`), `elapsedMs: number` (active time, paused excluded), `score: number`, `perMinute: number`. `SessionConfig.length` is ignored when `mode === 'timed'` (the whole pool is used).

- [ ] **Step 1: Write failing tests** in `session.test.ts`:
  - `timed mode keeps cycling past the pool size until the limit`: cards `[A, B]`, limit 60000; answer 5 cards correctly (seen sequence has 5 entries and `isFinished()` is false); advance clock to 60000, `isFinished()` true.
  - `timed mode never shows the same card twice in a row when the pool has two or more cards`: drain 20 cards with `rng` fixed, assert no adjacent duplicates in the shown words.
  - `timed mode brings a missed card back after three others`: same expectation as the smart-mode test at line ~122 but with `mode: 'timed'`.
  - `timed mode with a single card keeps presenting it`.
  - `timed mode ignores config.length`: `length: 1`, cards `[A, B, C]`, three cards are reachable.
  - `summary reports score, wordsShown, elapsedMs and perMinute`: 3 correct + 1 miss at clock 30000 gives `score === 2.25`, `wordsShown === 4`, `elapsedMs === 30000`, `perMinute === 6`; paused time excluded from `elapsedMs`.
- [ ] **Step 2: Run** `npx vitest run tests/core/quiz/session.test.ts` — expect the new tests to FAIL.
- [ ] **Step 3: Implement.** In timed mode skip the `length` slice; when `advance()` leaves the queue empty, refill it with a reshuffle of all cards (respecting `config.shuffle`), and if the pool has 2+ cards and the new first card equals the card just answered, swap it with the second. Treat a missed card in timed mode like smart mode (`REQUEUE_GAP`). `isFinished()` for timed mode is then time-only. Extend `summary()` with the four new fields.
- [ ] **Step 4: Run** the file — expect all PASS (smart/sequential tests unchanged).
- [ ] **Step 5: Commit** `feat: timed quiz mode cycles the pool and scores runs`.

### Task 3: quiz_runs table and repo queries

**Files:**
- Modify: `src/main/db/schema.ts` (append migration)
- Modify: `src/main/db/repo.ts` (add methods near `recordAttempt`)
- Modify: `tests/main/db/repo.test.ts` (user_version expectation at line ~369 becomes 3; add tests)

**Interfaces:**
- Consumes: `QuizRunInput`, `QuizRun`, `SavedQuizRun`, `WordStat`, `score`, `perMinute`, `accuracy` from Task 1.
- Produces on `LibraryRepo`:
  - `saveQuizRun(input: QuizRunInput): SavedQuizRun`
  - `listQuizRuns(): QuizRun[]` — newest first, capped at 500
  - `wordStats(): WordStat[]` — only entries with at least one attempt, ordered by word

Migration columns: `id INTEGER PRIMARY KEY, started_at TEXT NOT NULL, mode TEXT NOT NULL, duration_sec INTEGER, list_id INTEGER REFERENCES lists(id) ON DELETE SET NULL, kind TEXT NOT NULL, words_shown INTEGER NOT NULL, correct INTEGER NOT NULL, missed INTEGER NOT NULL, score REAL NOT NULL, per_minute REAL NOT NULL, elapsed_ms INTEGER NOT NULL` (elapsed_ms is an addition to the spec so `QuizRun` round-trips; my call).

- [ ] **Step 1: Write failing tests** in `repo.test.ts`:
  - `migrates a version-2 database to 3 and keeps data`.
  - `saveQuizRun computes score and perMinute and returns isBest false for the first run of a duration`.
  - `isBest is true only when score is strictly higher than every earlier run with the same durationSec`; a higher score at a different duration does not count; a tie is not best.
  - `listQuizRuns returns newest first`.
  - `deleting a list keeps its runs with listId null`.
  - `wordStats counts attempts and accuracy per entry, excludes untested entries, and drops deleted entries`: entry with 3 attempts (2 correct) gives `accuracy ≈ 0.667`, `lastTestedAt` is the latest attempt time.
- [ ] **Step 2: Run** `npx vitest run tests/main/db/repo.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** the migration and the three methods. `wordStats` is one `GROUP BY` query joining `entries` and `attempts`. `saveQuizRun` runs inside `this.tx` so the best-check and insert are atomic.
- [ ] **Step 4: Run** the file — expect PASS.
- [ ] **Step 5: Commit** `feat: store quiz runs and compute per-word stats`.

### Task 4: IPC wiring

**Files:**
- Modify: `src/shared/api.ts`, `src/main/ipc.ts`, `tests/main/ipc.test.ts`
- (`src/preload/index.ts` builds handlers from `HANDLER_NAMES`; no change needed.)

**Interfaces:**
- Consumes: repo methods from Task 3.
- Produces on `LexichordHandlers`:
  - `saveQuizRun(run: QuizRunInput): Promise<Result<SavedQuizRun>>`
  - `listQuizRuns(): Promise<Result<QuizRun[]>>`
  - `wordStats(): Promise<Result<WordStat[]>>`

- [ ] **Step 1: Write failing tests** in `ipc.test.ts` following the existing handler-test style: each handler returns `{ ok: true, ... }` against an in-memory repo; `saveQuizRun` with `wordsShown: 0` rejects with code `invalid_run` (zero-attempt runs are never saved; validate in the repo method and add a matching repo test in Task 3's file).
- [ ] **Step 2: Run** `npx vitest run tests/main/ipc.test.ts` — expect FAIL.
- [ ] **Step 3: Implement**: add the three methods to the interface and `HANDLER_SET`, wire them with `guard(...)` in `createHandlers`, and throw `LibraryError('invalid_run', ...)` from `saveQuizRun` when `wordsShown < 1` or counts are negative.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck` — expect PASS.
- [ ] **Step 5: Commit** `feat: expose quiz run and word stat handlers`.

### Task 5: Setup, runner and summary

**Files:**
- Modify: `src/renderer/src/components/QuizSetup.tsx`, `Quiz.tsx`, `QuizSummary.tsx`
- Modify: `tests/renderer/quiz.test.tsx`

**Interfaces:**
- Consumes: `window.lexichord.saveQuizRun`, extended `summary()` from Task 2.
- Produces: `QuizChoice.timeLimitSec` is replaced by `QuizChoice.minutes: number` (1-60). `QuizSummary` props gain `score`, `perMinute`, `wordsShown`, `isBest: boolean | null` (null while saving or for runs that were not saved).

Behavior:
- Default mode is `timed`; the mode list shows Timed first. In timed mode the field is "Duration (minutes)" (default 1, clamped to 1-60, blank/invalid falls back to 1) and "Session length" is hidden. "Only entries that are due" defaults to off when mode is timed and to on for the others; switching mode resets it to that mode's default.
- `start()` requests cards with a very large limit (1_000_000) for timed mode and passes `timeLimitMs = minutes * 60000`.
- When a run finishes with `total > 0`, call `saveQuizRun` once (`startedAt` = ISO time the session began, `durationSec` = `minutes*60` for timed else `null`, `listId`, `kind`, counts and `elapsedMs` from `summary()`); show the summary immediately and fill in `isBest` when the save returns. Save failures show an alert on the summary and do not lose the summary.
- Summary shows words shown, correct, missed, accuracy, score (2 dp), correct per minute, and "New best for N minute runs!" when `isBest`.
- The running view shows time left, words shown, correct, missed.

- [ ] **Step 1: Update existing tests** whose helper `start()` relies on the default mode: make it select `smart` explicitly when no mode is given. Then write failing tests:
  - `defaults to Timed with 1 minute and only-due unticked`.
  - `switching to Sequential shows Session length and ticks only-due`.
  - `a duration of 90 is clamped to 60 minutes` (assert the countdown starts at 1:00:00-style display or assert the saved `durationSec === 3600` after ending).
  - `ending a timed run saves it and the summary shows score and per-minute` (use fake timers; stroke 3 correct, 1 reveal; assert `t.repo.listQuizRuns()[0]` has `correct 3, missed 1, score 2.25`).
  - `ending a run with no attempts saves nothing` (`listQuizRuns()` is empty).
  - `a second, higher-scoring run shows the new-best message`; a first run does not.
  - `a timed run keeps cycling a 3-word list past 3 words`.
- [ ] **Step 2: Run** `npx vitest run tests/renderer/quiz.test.tsx` — expect FAIL.
- [ ] **Step 3: Implement** the three components as described.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck` — expect PASS.
- [ ] **Step 5: Commit** `feat: timed quiz is the default and runs are saved`.

### Task 6: Progress view

**Files:**
- Create: `src/renderer/src/components/Progress.tsx`, `Scoreboard.tsx`, `WordStats.tsx`
- Modify: `src/renderer/src/App.tsx` (add `'progress'` to `View`, nav button "Progress" after Quiz), `src/renderer/src/components/Home.tsx` only if its `onNavigate` type needs the new view
- Test: `tests/renderer/progress.test.tsx`

**Interfaces:**
- Consumes: `listQuizRuns`, `wordStats` from Task 4; `isTroublesome` from Task 1.
- Produces: `<Progress />` with an accessible tab list ("Scoreboard", "Words").

Behavior:
- **Scoreboard:** timed runs grouped by `durationSec` (one section per duration, "N minute runs", best score first, top 10 each, columns: score, correct, missed, per minute, date). Below, "Recent runs": last 20 of any mode with mode label. Empty state: "No quizzes yet. Take a quiz to see your scores here."
- **Words:** table of word, attempts, correct, accuracy %, last tested. Sort control: Weakest first (default) / Strongest first. Checkbox "Only words I often miss" applies `isTroublesome`. Paginated 25 per page using the same pattern as `Library.tsx` (`PAGE_SIZE`, clamped page). Empty state: "No words tested yet."

- [ ] **Step 1: Write failing tests** with `installApi` and repo seeding (add entries, `recordAttempt` several times, `saveQuizRun`):
  - `scoreboard groups timed runs by duration and ranks best first`.
  - `recent runs list includes non-timed runs`.
  - `empty states render for no runs and no tested words`.
  - `words sort weakest first by default and strongest first when switched`.
  - `Only words I often miss hides a word with 2 attempts and one at 70% but shows one with 3 attempts at 33%`.
  - `a deleted entry no longer appears under Words`.
  - `a run whose list was deleted still appears`.
  - `the 26th word appears on page 2`.
  - `App shows a Progress nav button that opens the page` (render `App`).
- [ ] **Step 2: Run** `npx vitest run tests/renderer/progress.test.tsx` — expect FAIL.
- [ ] **Step 3: Implement** the components; reuse existing CSS classes where they fit and add minimal styles to `main.css` for the tables and tabs.
- [ ] **Step 4: Run** `npm test`, `npm run typecheck`, `npm run lint` — expect PASS.
- [ ] **Step 5: Commit** `feat: add Progress page with scoreboard and word stats`.

---

## Self-Review

- **Spec coverage:** score formula (T1), cycling/requeue/no cap (T2), `quiz_runs` and `wordStats` (T3), handlers (T4), setup defaults, summary, new-best, save (T5), Progress tabs, sorting, "commonly missed", pagination, App nav (T6). Non-goals untouched; smart/sequential keep their length field.
- **Calls beyond the spec:** `elapsed_ms` column; one `listQuizRuns()` with client-side grouping instead of a duration parameter; first run at a duration is never "new best"; zero-attempt runs are rejected, not saved; non-timed runs are saved with `durationSec = null` and appear only under Recent runs.
- **Known wrinkle:** a word on screen when time expires is not counted as shown (no attempt was recorded for it).
