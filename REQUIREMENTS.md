# Lexichord — Requirements

## 1. Overview
Lexichord is a desktop flashcard app for steno students. Users build a personal library of words and steno outlines, then are quizzed: the app shows a word and the user strokes the outline on a connected steno machine. The app checks the stroke. Version 1 is for the author and a few steno friends. It is local-first, with no accounts.

## 2. Decisions so far
| Area | Decision |
|---|---|
| Platform | Desktop app (Windows first; Mac/Linux *(my call)*) |
| Stack | Electron + TypeScript + React |
| Hardware | Dedicated steno machines |
| Input | Direct serial (Gemini PR first) behind a stroke-source interface. Plover WebSocket is an optional second source. |
| Verification | Any outline listed on the entry is correct; the first is marked preferred |
| Library | Manual CRUD, lists/decks, Plover JSON import, CSV import/export |
| Quiz | Smart queue with repeat-on-miss, sequential run, and timed drill |
| Progress | Spaced repetition |
| Storage | Local only; export for sharing |
| Fallback | None in v1 |
| Audience | Author plus a few friends |

## 3. User stories
- As a student, I add a word with one or more outlines so I can practice it.
- As a student, I stroke a word's outline and get immediate right/wrong feedback.
- As a student, I group entries into lists so I can drill one topic at a time.
- As a student, I import a subset of my Plover dictionary instead of retyping.
- As a student, I see which entries are due so I practice what I'm forgetting.
- As a student, I miss a word, see the answer, and get it again later in the session.
- As a student, I share a list with a friend as a CSV.
- As a student, I connect my machine once and the app remembers it.

## 4. Functional requirements
### Must
- **F1 Library:** add, edit, delete entries (word + ≥1 outline, one marked preferred).
- **F2 Lists:** create, rename, delete lists; an entry may belong to several lists.
- **F3 Input:** receive strokes from a steno machine over serial using Gemini PR; show connection status; reconnect after unplug.
- **F4 Stroke-source interface:** quiz logic consumes normalized strokes, independent of device protocol.
- **F5 Verification:** a multi-stroke outline is correct only if the full stroke sequence matches a listed outline exactly.
- **F6 Quiz:** pick a list and a session length; show the word; accept strokes; mark correct/incorrect.
- **F7 Repeat-on-miss:** missed entries return later in the same session.
- **F8 Reveal:** user can reveal the answer; a reveal counts as a miss.
- **F9 Spaced repetition:** each entry has a due date and ease/interval updated after each attempt; sessions can be built from due entries.
- **F10 Persistence:** all data stored locally and survives restarts.
- **F11 CSV import/export** of lists (word, outlines, list name).

### Should
- **F12 Plover JSON import** with a way to choose which entries to bring in (paste word list or search), not the whole dictionary.
- **F13 Quiz modes:** sequential run (ordered/shuffled) and timed drill (accuracy plus speed).
- **F14 Hints:** progressive hint (e.g. first stroke, key count) before reveal; hints reduce the score.
- **F15 Stats:** per-entry attempts, accuracy, last seen; per-session summary.
- **F16 Stroke capture when adding:** stroke the outline on the machine to fill the field instead of typing.
- **F17 Plover WebSocket source** as an alternative stroke source.

### Could
- Tags/notes on entries; Plover JSON export; TX Bolt parser; streak display; backup/restore file.

## 5. Non-functional requirements
- **Latency:** stroke-to-feedback under 100 ms perceived.
- **Offline:** fully functional with no network.
- **Privacy:** no telemetry, accounts, or network calls in v1; data stays on device.
- **Reliability:** no data loss on crash mid-session; writes are transactional.
- **Input safety:** the app must never write stroke output to other apps (it receives only).
- **Accessibility *(my call)*:** keyboard-navigable UI, screen-reader labels, sufficient contrast, no required time pressure outside the optional timed mode.
- **Portability:** serial access isolated so adding macOS/Linux is not a rewrite.
- **Testability:** the Gemini PR parser and outline matcher are pure functions with unit tests, including recorded packet fixtures.

## 6. Steno input: trade-offs
| Option | Pros | Cons |
|---|---|---|
| Plover WebSocket plugin | All machines Plover supports; no protocol code | Requires Plover + third-party plugin; message format varies by plugin/version; no versioned spec found |
| Direct serial (Gemini PR/TX Bolt) | No dependency; exact strokes | One program owns the port, so Plover must be closed; one parser per protocol |
| NKRO keyboard | Simple | Not for dedicated machines; OS rollover limits |

Browser note: Web Serial works in Chromium and Firefox 151+, not Safari, and has per-session permission prompts. The desktop choice avoids this.

## 7. Open questions
1. Which protocol does the author's machine use? (Check Plover → Configure → Machine. Gemini PR is the default for most modern writers.)
2. Can a word's outline be stroked on a machine mapped by a non-default system (e.g. non-English theory, Phoenix, Lapwing)? Does the matcher need dictionary-specific rules?
3. How to resolve the port-ownership conflict with Plover: documented "close Plover" step, or default to Plover WebSocket when Plover is running?
4. Spaced-repetition algorithm: SM-2 or a simpler Leitner box scheme?
5. Does one outline ever differ in meaning from its word (e.g. briefs, phrases, fingerspelling, `{^s}`-style Plover commands in imports)? How are these handled or filtered on import?
6. Is it acceptable that a reveal counts as a miss, and what do hints cost?
7. Windows-only for v1, or also macOS/Linux?
8. Distribution to friends: installer, portable build, or source?

## 8. Non-goals for v1
- Mobile and web versions
- Accounts, cloud sync, social features
- *(my call)* Plover-style text output or translation
- *(my call)* Theory lessons, WPM tutor, or generated courses
- No fallback input (on-screen or typed) in v1

## 9. Proposed MVP scope
**In:** F1–F11 and F13 (all three quiz modes, since requested), plus F12 import if time allows.
**Order of build:** (1) data model and local storage, (2) Gemini PR parser and stroke-source interface with fixtures, (3) outline matcher, (4) library UI, (5) quiz flow and repeat-on-miss, (6) spaced repetition, (7) CSV/Plover import.
**Out:** TX Bolt, Plover WebSocket, hints beyond reveal, stats dashboard, fallback input.
**Done when:** the author can import a list, connect a machine, run a due-based quiz with correct/incorrect feedback, and share the list with a friend by CSV.

*(Note: F13's timed drill and F12 push MVP scope; trimming them is the easiest way to shrink the first release.)*
