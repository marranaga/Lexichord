# Timed quiz, scoreboard and word stats: design

## Intent
Students want a quiz measured by time ("how many can I get right in a minute") instead of only a word count, with a saved history of runs and a view of which words they know well and which they keep missing.

## Goals
- Timed quiz is the default quiz type. Duration 1-60 minutes, default 1.
- Track words shown, correct, missed and a score per run.
- Save every finished run; show a scoreboard.
- Show per-word accuracy for every word ever tested (strong vs. commonly missed).

## Non-goals
- No cloud sync, accounts or sharing of scores.
- No change to smart/sequential word-count quizzes beyond sitting beside the new default.
- No separate per-word stats table.

## Anti-goals
- A long timed run must not end early because the word pool ran out.
- Spaced-repetition scheduling must not be broken by the new mode.

## Approaches
1. **Extend the existing session and derive stats from `attempts` (chosen).** Least new code, one source of truth. A very large attempts table could slow the word view later; not a concern now.
2. Separate timed session class: duplicates matching/pause/reveal logic.
3. Dedicated per-word stats table: faster reads, but a second copy of the data that can drift.

## Design
**Scoring.** A word counts once, by first try: a wrong stroke or a reveal is a miss. `accuracy = correct / (correct + missed)`; `score = correct * accuracy`. Also stored/shown: correct per minute. Scoreboard ranks within the same duration.

**Session (`src/core/quiz/session.ts`).** The existing `timed` mode ignores the word-count cap, reshuffles and cycles the pool until time runs out, and re-queues missed words sooner (same gap rule as smart mode). Paused time (machine disconnected) is excluded, as today. `summary()` gains words shown, score and correct-per-minute. Pure functions for score/accuracy live in core and are unit tested.

**Storage (`src/main/db/schema.ts`).** New migration adds `quiz_runs` (id, started_at, mode, duration_sec, list_id nullable, kind, words_shown, correct, missed, score, per_minute). Existing migrations are not edited. List name is not denormalized; a deleted list sets `list_id` to null.

**Repo/IPC (`repo.ts`, `ipc.ts`, `api.ts`, preload).** `saveQuizRun`, `listQuizRuns(duration?)` (best first, plus recent), `wordStats()` (query over `attempts`: attempts, correct, accuracy, last tested, per entry; only entries with at least one attempt).

**UI.**
- `QuizSetup`: default mode Timed, minutes field 1-60 (clamped), "only due" defaults off for timed and on for the others. Smart/Sequential keep the session-length field.
- `Quiz`/`QuizSummary`: running view shows time left, shown/correct/missed; summary shows score, correct per minute and whether it is a new best for that duration. Run is saved when it ends.
- New top-level **Progress** view (nav entry beside Home/Library/Quiz) with tabs: **Scoreboard** (best per duration, recent runs) and **Words** (accuracy, attempts, last tested; sort weakest/strongest; filter commonly missed, defined as at least 3 attempts and accuracy under 70%).

## Left to the builder
Exact styling, tab component details, pagination of long word lists (match the Library's pattern), empty-state copy. Threshold for "commonly missed" above is my call and easy to change.

## Testing
Unit tests for score/accuracy, timed cycling past pool size, miss re-queue, migration, `wordStats` and `listQuizRuns` queries; renderer tests for setup defaults, summary, Progress tabs.
