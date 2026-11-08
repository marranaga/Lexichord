# Lexichord MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Windows desktop app where a steno student builds lists of words and outlines, then quizzes on them by stroking on a Gemini PR machine, with spaced repetition and CSV/Plover-dictionary import.

**Architecture:** All logic that can be pure is pure TypeScript in `src/core` (stroke model, Gemini PR parser, matcher, SRS, quiz session, CSV/Plover parsing) and is unit-tested in Node. The Electron main process owns the serial port and the SQLite database and exposes them to the React renderer through a typed preload API. Quiz logic only ever sees normalized strokes through a `StrokeSource` interface, so Plover/TX Bolt sources can be added later.

**Tech Stack:** Electron, TypeScript, React, electron-vite, Vitest, `serialport`, SQLite, `csv-parse`/`csv-stringify`, electron-builder (NSIS).

**Spec:** `REQUIREMENTS.md` (repo root). Items marked *(my call)* there are not user decisions and may be changed.

## Global Constraints

- Desktop only, Windows first; serial access isolated in `src/main/serial/` (NFR Portability).
- Input is Gemini PR over serial only in MVP; Plover WebSocket, TX Bolt, hints, stats dashboard, fallback input are out (REQUIREMENTS §9).
- The app only receives strokes; it never emits keystrokes or text to other apps (NFR Input safety).
- No network calls, accounts, or telemetry; renderer CSP must forbid remote origins (NFR Privacy).
- A reveal counts as a miss (F8). A multi-stroke outline is correct only on an exact full-sequence match (F5). Any listed outline for the entry is accepted; the first is "preferred" (§2).
- Stroke-to-feedback under 100 ms perceived (NFR Latency); DB writes transactional (NFR Reliability).
- UI keyboard-navigable with screen-reader labels and sufficient contrast (NFR Accessibility).
- Every core module has unit tests; parser tests use recorded packet fixtures (NFR Testability).

## Review Focus

1. Another program (Plover) already holds the serial port → open fails; show "Close Plover or any program using this port" and stay usable, no crash. (Task 8)
2. Machine unplugged mid-quiz → session pauses, reconnect resumes at the same card, no attempt lost or double-counted. (Tasks 8, 11)
3. Dropped/garbage/partial Gemini PR bytes → parser resyncs on the next start-flag byte and emits no phantom stroke. (Task 3)
4. Plover dictionary with 100k+ entries, commands (`{^s}`, `{PLOVER:...}`), `=` and fingerspelling entries → import filters non-word entries, does not freeze the UI. (Task 13)
5. CSV with commas, quotes, newlines, a BOM, non-ASCII, duplicate words, and several outlines per word → round-trips losslessly. (Task 12)

---

## File Structure

```
src/core/steno/keys.ts        Stroke model: parse/format/normalize Plover notation
src/core/steno/gemini.ts      Gemini PR byte parser
src/core/steno/matcher.ts     OutlineMatcher (multi-stroke, any-of-N)
src/core/steno/source.ts      StrokeSource interface + status types
src/core/srs/scheduler.ts     SM-2-style scheduling
src/core/quiz/session.ts      QuizSession (smart / sequential / timed)
src/core/io/csv.ts            CSV import/export
src/core/io/plover.ts         Plover JSON import
src/main/db/schema.ts         DDL + migrations
src/main/db/repo.ts           LibraryRepo
src/main/serial/serialSource.ts  SerialStrokeSource
src/main/ipc.ts, src/main/index.ts, src/preload/index.ts
src/renderer/                 React app (library, quiz, device status)
tests/ mirrors src/ (tests/core/steno/keys.test.ts, ...)
```

---

### Task 1: Project scaffold

**Files:** Create the electron-vite `react-ts` template at repo root; `vitest.config.ts`; `.gitignore`; `tests/smoke.test.ts`. Modify `src/renderer/index.html` (CSP).

**Interfaces:**
- Produces: `npm test` (Vitest, node env), `npm run dev`, `npm run build`; strict TS; path alias `@core` → `src/core`.

- [ ] **Step 1:** Scaffold with `npm create @quick-start/electron@latest . -- --template react-ts` (keep existing `REQUIREMENTS.md`/`docs/`), add `vitest`, `serialport`, `csv-parse`, `csv-stringify`.
- [ ] **Step 2: Write `tests/smoke.test.ts`** asserting `1 + 1 === 2`; run `npx vitest run` → PASS.
- [ ] **Step 3:** Add CSP meta `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'` and deny all `will-navigate`/`setWindowOpenHandler` in main.
- [ ] **Step 4: SQLite decision check.** Verify `import { DatabaseSync } from 'node:sqlite'` works both in `vitest` and in the Electron main process (`npm run dev`, log a `select 1`). If it does not in either, use `better-sqlite3` with `electron-builder install-app-deps` and run DB tests with `ELECTRON_RUN_AS_NODE=1`; record the choice in `docs/superpowers/plans/` notes at the top of Task 7.
- [ ] **Step 5:** `npm run dev` opens a window; `npm run build` succeeds.
- [ ] **Step 6: Commit** `chore: scaffold electron-vite react-ts with vitest`.

### Task 2: Stroke model

**Files:** Create `src/core/steno/keys.ts`; Test `tests/core/steno/keys.test.ts`.

**Interfaces:**
- Produces: `type Stroke = string` (canonical Plover notation, e.g. `"KAT"`, `"*EUPB"`, `"-T"`, `"1-9"`); `type Outline = Stroke[]`; `parseStroke(text: string): Stroke | null`; `parseOutline(text: string): Outline | null` (split on `/`); `formatOutline(o: Outline): string`; `strokeFromKeys(keys: readonly StenoKey[]): Stroke`; `STENO_ORDER` (`#STKPWHRAO*EUFRPBLGTSDZ`).

- [ ] **Step 1: Failing tests:** `parseStroke("TKPWAOEUFRPBLGTSDZ")` round-trips; `"KAT"`→`"KAT"`; `parseStroke("-T")==="-T"` (right-side T) while `parseStroke("T")==="T"` (left-side T); `"EU"` needs no hyphen; `"AOEU"` stays; `parseStroke("1")===parseStroke("#S")`; `parseStroke("1234")===parseStroke("#STPH")`; keys out of steno order (`"TS"`) → null; empty string → null; lowercase → null; `parseOutline("KAT/TEFT")` → 2 strokes; `parseOutline("KAT//TEFT")` → null.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement.** Canonical form = Plover's: keys in `STENO_ORDER`, hyphen inserted before right-side keys when there is no `A O * E U` key; number-bar rule: `#` plus any of `S T P H A O F P L T` renders as digits `1 2 3 4 5 0 6 7 8 9` and `#` is dropped (digit form is canonical, matching Plover dictionaries). Input accepts either digits or `#`.
- [ ] **Step 4:** Tests pass. **Step 5: Commit** `feat(core): steno stroke model`.

### Task 3: Gemini PR parser

**Files:** Create `src/core/steno/gemini.ts`; Test `tests/core/steno/gemini.test.ts`; fixtures `tests/fixtures/gemini/*.json` (byte arrays + expected strokes).

**Interfaces:**
- Consumes: `strokeFromKeys`.
- Produces: `class GeminiPrParser { push(chunk: Uint8Array): Stroke[]; reset(): void }`.

Bit map (verify against the QMK stenography docs before writing fixtures; bit 7 of byte 0 is the start flag, all other bytes have bit 7 = 0):

| Byte | bits 6→0 |
|---|---|
| 0 | Fn, #1, #2, #3, #4, #5, #6 |
| 1 | S1, S2, T, K, P, W, H |
| 2 | R, A, O, *1, *2, (res), (res) |
| 3 | (pwr), *3, *4, E, U, F, R |
| 4 | P, B, L, G, T, S, D |
| 5 | #7, #8, #9, #10, #11, #12, Z |

- [ ] **Step 1: Failing tests:** one packet per fixture yields the expected stroke (`KAT`, `*`, `STKPWHRAO*EUFRPBLGTSDZ` all keys, `1`); two packets in one chunk → two strokes; one packet split across three `push` calls → one stroke.
- [ ] **Step 2 (Review Focus 3):** garbage bytes before a start byte are discarded; a packet cut short by a new start byte emits nothing and restarts; Fn-only packet emits nothing; a packet with no keys down (all zero after flag) emits nothing.
- [ ] **Step 3:** Run → FAIL. **Step 4:** Implement a buffer-based state machine: a byte with bit 7 set starts a new packet (dropping any partial), 5 more continuation bytes complete it.
- [ ] **Step 5:** Tests pass. **Step 6: Commit** `feat(core): Gemini PR parser`.

### Task 4: Outline matcher and StrokeSource

**Files:** Create `src/core/steno/matcher.ts`, `src/core/steno/source.ts`; Test `tests/core/steno/matcher.test.ts`.

**Interfaces:**
- Consumes: `Stroke`, `Outline`.
- Produces: `type MatchResult = 'correct' | 'partial' | 'wrong'`; `class OutlineMatcher { constructor(accepted: Outline[]); feed(stroke: Stroke): MatchResult; reset(): void }`; `type DeviceStatus = 'disconnected' | 'connecting' | 'connected' | 'busy' | 'error'`; `interface StrokeSource { onStroke(cb: (s: Stroke) => void): () => void; onStatus(cb: (s: DeviceStatus, detail?: string) => void): () => void; start(): Promise<void>; stop(): Promise<void> }`.

- [ ] **Step 1: Failing tests:** single-stroke match → `'correct'`; accepted `[["KAT"],["KA","T"]]`: `feed("KA")`→`'partial'` then `feed("T")`→`'correct'`; `feed("KAT")` also `'correct'`; wrong stroke → `'wrong'` and the buffer resets so the next correct sequence works; a proper prefix followed by a wrong stroke → `'wrong'`; after `'correct'` the matcher resets; empty `accepted` always `'wrong'`.
- [ ] **Step 2:** FAIL → implement → PASS. **Step 3: Commit** `feat(core): outline matcher and stroke source interface`.

### Task 5: Spaced repetition scheduler

**Files:** Create `src/core/srs/scheduler.ts`; Test `tests/core/srs/scheduler.test.ts`.

**Interfaces:**
- Produces: `interface SrsState { ease: number; intervalDays: number; reps: number; dueAt: string /* ISO */ }`; `const NEW_STATE: Omit<SrsState,'dueAt'>` (`ease 2.5, intervalDays 0, reps 0`); `schedule(prev: SrsState | null, correct: boolean, now: Date): SrsState`; `isDue(s: SrsState | null, now: Date): boolean` (null = new = due).

SM-2-style, *(my call, resolves open question 4)*: correct → reps 1: 1 day, reps 2: 6 days, then `round(interval × ease)`, ease unchanged; miss → reps 0, interval 1 day, ease `max(1.3, ease − 0.2)`.

- [ ] **Step 1: Failing tests** for each branch with exact `dueAt` values from a fixed `now`; ease floor at 1.3 after many misses; null prev behaves as new; `isDue(null)` true, due-in-future false, due-now true.
- [ ] **Step 2:** FAIL → implement → PASS. **Step 3: Commit** `feat(core): SM-2-style scheduler`.

### Task 6: Quiz session engine

**Files:** Create `src/core/quiz/session.ts`; Test `tests/core/quiz/session.test.ts`.

**Interfaces:**
- Consumes: `OutlineMatcher`, `Stroke`, `Outline`.
- Produces: `interface Card { entryId: number; word: string; outlines: Outline[] }`; `interface Attempt { entryId: number; correct: boolean; revealed: boolean; elapsedMs: number }`; `type Mode = 'smart' | 'sequential' | 'timed'`; `interface SessionConfig { mode: Mode; cards: Card[]; length: number; shuffle: boolean; timeLimitMs?: number; rng?: () => number }`; `class QuizSession { constructor(cfg: SessionConfig, now: () => number); current(): Card | null; feed(stroke: Stroke): MatchResult | 'ignored'; reveal(): Outline; pause(): void; resume(): void; isFinished(): boolean; attempts(): readonly Attempt[]; summary(): { total: number; correct: number; missed: number; revealed: number } }`.

Rules: first wrong stroke on a card records a miss immediately; the card advances only on correct or reveal; reveal = miss; `smart` re-queues a missed card 3 positions later (end if fewer); `sequential` never repeats; `timed` finishes when `now() - start ≥ timeLimitMs` (paused time excluded) or cards run out; `length` caps the number of distinct cards; `feed` after finish returns `'ignored'`.

- [ ] **Step 1: Failing tests** (inject fake clock/rng): correct first try → one attempt `correct:true`; wrong then correct → one miss attempt, card advances, in `smart` it re-appears later and a later correct is a second attempt; reveal returns preferred outline first and records `revealed:true, correct:false`; `sequential` miss does not re-queue; `timed` stops at limit and ignores strokes; `pause` excludes elapsed time and `feed` while paused returns `'ignored'` (Review Focus 2); empty card list → finished immediately; `length` smaller than cards truncates; seeded shuffle deterministic.
- [ ] **Step 2:** FAIL → implement → PASS. **Step 3: Commit** `feat(core): quiz session engine`.

### Task 7: SQLite storage

**Files:** Create `src/main/db/schema.ts`, `src/main/db/repo.ts`; Test `tests/main/db/repo.test.ts` (in-memory DB).

**Interfaces:**
- Consumes: `SrsState`, `Outline`, `formatOutline`, `parseOutline`.
- Produces: `class LibraryRepo { constructor(db) }` with: `addEntry(word: string, outlines: Outline[], listIds?: number[]): Entry`; `updateEntry(id, { word?, outlines? }): Entry`; `deleteEntry(id): void`; `listEntries(listId?: number): Entry[]`; `createList(name): List`; `renameList(id, name): void`; `deleteList(id): void`; `setMembership(entryId, listIds: number[]): void`; `cardsForQuiz(listId: number | null, now: Date, onlyDue: boolean, limit: number): Card[]`; `recordAttempt(a: Attempt, at: Date): void` (writes attempt + `schedule()` result in one transaction); `getSetting/setSetting(key, value)`. `Entry = { id; word; outlines: Outline[]; listIds: number[]; srs: SrsState | null }`.

Schema: `entries(id, word UNIQUE)`, `outlines(entry_id, position, outline)` (position 0 = preferred), `lists(id, name UNIQUE)`, `list_entries(list_id, entry_id)`, `review_state(entry_id PK, ease, interval_days, reps, due_at)`, `attempts(id, entry_id, at, correct, revealed, elapsed_ms)`, `settings(key PK, value)`; `PRAGMA user_version` migrations; `foreign_keys=ON`, `journal_mode=WAL`.

- [ ] **Step 1: Failing tests:** add → list round-trip preserves outline order; duplicate word rejected with a typed error; an entry with zero outlines rejected; invalid outline text rejected; deleting a list keeps its entries; deleting an entry removes its review state and attempts; an entry in two lists appears in both; `cardsForQuiz(onlyDue:true)` excludes entries whose `dueAt` is future and includes new entries; `recordAttempt` that throws mid-way leaves no partial rows; data persists across reopening a file DB.
- [ ] **Step 2:** FAIL → implement → PASS. **Step 3: Commit** `feat(main): SQLite library repository`.

### Task 8: Serial stroke source

**Files:** Create `src/main/serial/serialSource.ts`; Test `tests/main/serial/serialSource.test.ts` (injected fake port factory).

**Interfaces:**
- Consumes: `StrokeSource`, `GeminiPrParser`.
- Produces: `class SerialStrokeSource implements StrokeSource { constructor(opts: { path: string; open: PortFactory; retryMs?: number }) }`; `listPorts(): Promise<{ path: string; label: string }[]>`; Gemini PR settings 9600 8N1 *(verify against the author's machine)*.

- [ ] **Step 1: Failing tests:** bytes from the fake port become `onStroke` calls; status goes `connecting`→`connected`; open error with an access-denied/EBUSY message → status `busy` with detail "Close Plover or any program using this port" and a retry timer, no throw (Review Focus 1); port `close`/`error` event after connected → `disconnected`, then reconnect attempts every `retryMs`, and strokes flow again after reconnect without duplicate listeners; `stop()` cancels retries and closes; parser is `reset()` on every reconnect.
- [ ] **Step 2:** FAIL → implement against `serialport` → PASS. **Step 3:** Manual hardware check: connect the machine, log strokes from `npm run dev`, confirm they match what the machine shows; record machine/protocol in `docs/hardware-notes.md` (answers open question 1). **Step 4: Commit** `feat(main): serial Gemini PR stroke source`.

### Task 9: IPC and preload API

**Files:** Create `src/main/ipc.ts`, `src/preload/index.ts`, `src/shared/api.ts`; Modify `src/main/index.ts`; Test `tests/main/ipc.test.ts` (handler functions called directly).

**Interfaces:**
- Produces: `interface LexichordApi` in `src/shared/api.ts` exposed as `window.lexichord`: all `LibraryRepo` methods as async functions; `device: { ports(): Promise<...>; select(path): Promise<void>; onStroke(cb): () => void; onStatus(cb): () => void }`; `importCsv(text)`, `exportCsv(listId)`, `importPlover(json, filter)` (stubs until Tasks 12–13). The DB lives at `app.getPath('userData')/lexichord.db`; selected port path is stored via `setSetting('serialPath')` and reopened at launch.

- [ ] **Step 1: Failing tests:** each handler delegates to the repo and returns plain serializable data; a repo error becomes `{ ok:false, code, message }`, not an unhandled rejection; `device.select` persists the setting and restarts the source.
- [ ] **Step 2:** FAIL → implement → PASS (`contextIsolation: true`, `nodeIntegration: false`). **Step 3: Commit** `feat: typed IPC bridge`.

### Task 10: Library and device UI

**Files:** Create `src/renderer/` components: `App.tsx` (nav), `Library.tsx`, `EntryForm.tsx`, `ListsPanel.tsx`, `DeviceBar.tsx`; Test `tests/renderer/library.test.tsx` (Vitest + `@testing-library/react`, jsdom, mocked `window.lexichord`).

**Interfaces:** Consumes `LexichordApi`. Produces the library screen (F1, F2) and a persistent device status bar with port picker (F3).

- [ ] **Step 1: Failing tests:** adding an entry with two outlines shows both with the first marked "preferred"; invalid outline text shows an inline error and does not call the API; duplicate word shows the repo error; delete asks for confirmation; assigning an entry to two lists shows it under both; `DeviceBar` renders `busy` detail text as an alert; every control reachable by Tab and every input has an accessible label.
- [ ] **Step 2:** FAIL → implement → PASS. **Step 3:** Run `npm run dev`, add entries by hand, restart, confirm persistence. **Step 4: Commit** `feat(ui): library, lists, and device bar`.

### Task 11: Quiz UI

**Files:** Create `src/renderer/Quiz.tsx`, `QuizSetup.tsx`, `QuizSummary.tsx`; Test `tests/renderer/quiz.test.tsx`.

**Interfaces:** Consumes `QuizSession`, `window.lexichord.device.onStroke/onStatus`, `cardsForQuiz`, `recordAttempt`. Produces setup (list, mode, length, due-only, time limit), the card screen (word, correct/incorrect feedback, Reveal button), and the summary.

- [ ] **Step 1: Failing tests (mock stroke feed):** a correct stroke shows success and advances; a wrong stroke shows incorrect and keeps the card; Reveal shows the preferred outline and counts a miss; each attempt calls `recordAttempt` exactly once; device status `disconnected` during a session calls `pause()` and shows "Reconnect your machine to continue", and returning to `connected` resumes at the same card (Review Focus 2); an empty list shows "Nothing to quiz" instead of starting; feedback is announced via an `aria-live` region and Reveal is reachable by keyboard.
- [ ] **Step 2:** FAIL → implement → PASS. **Step 3:** Manual end-to-end with the machine: run all three modes. **Step 4: Commit** `feat(ui): quiz flow`.

### Task 12: CSV import/export

**Files:** Create `src/core/io/csv.ts`; Modify `src/main/ipc.ts`, library UI (Import/Export buttons using native file dialogs); Test `tests/core/io/csv.test.ts`.

**Interfaces:**
- Consumes: `parseOutline`, `formatOutline`.
- Produces: columns `word,outlines,list` where `outlines` is the outlines joined by `|` (first = preferred); `exportCsv(rows: CsvRow[]): string`; `parseCsv(text: string): { rows: CsvRow[]; errors: { line: number; message: string }[] }`; `CsvRow = { word: string; outlines: Outline[]; list: string }`.

- [ ] **Step 1: Failing tests (Review Focus 5):** round-trip of words containing comma, quote, newline, and non-ASCII; leading UTF-8 BOM stripped; CRLF handled; row with invalid outline reported in `errors` with its line number while other rows import; duplicate words merge outlines; missing header → one clear error; empty file → no rows, no throw.
- [ ] **Step 2:** FAIL → implement → PASS; wire to IPC so import skips words already in the library and reports counts. **Step 3: Commit** `feat: CSV import/export`.

### Task 13: Plover dictionary import (Should)

**Files:** Create `src/core/io/plover.ts`; Modify import UI (word-list paste + search); Test `tests/core/io/plover.test.ts`.

**Interfaces:**
- Consumes: `parseOutline`.
- Produces: `parsePloverDict(json: string): Map<string, Outline[]>` (translation → outlines, skipping entries that fail `isImportable`); `isImportable(translation: string): boolean` (false if it contains `{` or `=`, is empty, or is a single character); `selectWords(dict, words: string[]): { found: CsvRow-like[]; missing: string[] }`; `searchDict(dict, query, limit)`.

- [ ] **Step 1: Failing tests (Review Focus 4):** `{"KAT":"cat","KAT/TKPWHR":"cat","S-P":"{^ ^}","TK-LS":"{PLOVER:ADD_TRANSLATION}","-T":"the"}` yields `cat` with two outlines, `the`, and nothing else; malformed JSON → typed error not a throw; a 300k-entry synthetic dict parses in under 2 s and `searchDict` returns at most `limit` results; `selectWords` reports unknown words in `missing`.
- [ ] **Step 2:** FAIL → implement → PASS; run parsing in a worker or `setImmediate`-chunked pass so the UI stays responsive. **Step 3: Commit** `feat: Plover dictionary import`.

### Task 14: Packaging for friends

**Files:** Modify `electron-builder.yml`, `package.json` scripts; Create `README.md` (install, "close Plover before running", how to find your machine's protocol).

- [ ] **Step 1:** Configure an NSIS installer *(my call, resolves open question 8)*; `npm run build:win` produces `dist/Lexichord-Setup-<version>.exe`.
- [ ] **Step 2:** Install on a clean Windows profile; confirm launch, library persistence across restart, and serial connect.
- [ ] **Step 3: Commit** `chore: windows installer and README`.

---

## Self-Review

- **Spec coverage:** F1/F2 → 7, 10; F3 → 8, 10; F4 → 4; F5 → 4, 6; F6–F8 → 6, 11; F9 → 5, 7; F10 → 7; F11 → 12; F12 → 13; F13 → 6, 11. Not planned (spec says Should/Could and out of MVP): F14 hints, F15 stats, F16 stroke capture, F17 Plover WebSocket. NFRs: Privacy → 1; Reliability → 7; Accessibility → 10, 11; Input safety → no emit path exists; Latency → verified manually in Task 11.
- **Type consistency:** `Stroke`/`Outline` (Task 2) → `OutlineMatcher` (4) → `Card`/`Attempt` (6) → `LibraryRepo.cardsForQuiz/recordAttempt` (7) → `LexichordApi` (9) → UI (10, 11).
- **Open assumptions to confirm:** Gemini PR bit map and 9600 baud (Task 3/8), `node:sqlite` viability (Task 1), SM-2 variant (Task 5), NSIS installer (Task 14).
