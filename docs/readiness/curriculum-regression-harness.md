# Curriculum regression harness

Use the browser harness to test a release candidate through the real Piano Lab application. The starting point for this implementation was the PR #20 merge at `b62612a15f676b42360cffca9f21d4423f2e19ca`, with 52 sessions and IndexedDB schema v3.

## Commands

Use Node 22 or later and a local Chrome or Chromium installation. On macOS the runner defaults to Google Chrome in Applications. Elsewhere it uses `chromium` on PATH. Set `CHROME_BIN` to the executable path when needed.

| Task | Command |
| --- | --- |
| Check one lesson or one authored step | `npm run test:curriculum -- --session 021` or `npm run test:curriculum -- --session 021 --step preview-across-keys --width 390` |
| Check a chapter | `npm run test:curriculum -- --chapter 02` |
| Check changed lessons | `npm run test:curriculum -- --changed` |
| Check every published lesson and the sampled learner journeys | `npm run test:curriculum` |
| Check every published step without running the sampled journeys | `npm run test:curriculum -- --smoke-only` |
| Check fresh progression, cross-tab saves, migration and Reset | `npm run test:progress-browser` |
| Check a hypothetical next chapter | `npm run test:curriculum -- --extension-check` |
| Run release verification | `npm run verify:curriculum` |
| Run unit and score/audio checks or check content by itself | `npm test` and `npm run validate:content` |

Browser checks default to 1280px and 390px. Add `--width 390` to a curriculum check to run just that width. Chrome playback is muted while the runner verifies that user-initiated audio plays and replays.

The identity check uses the committed catalog at `origin/main` by default. Fetch it before release verification. Use `--base <trusted-commit>` to compare against the last published build or another trusted local revision. Previously published sessions and step IDs must retain their order. New sessions can append, and new steps can append within a session. The comparison does not require a duplicated list of published IDs.

Changed scope compares loaded session data against the chosen Git baseline, including changes in the current working tree. A shared application, asset, stylesheet, notation, or reinforcement change selects the whole catalog because it can affect multiple lessons. A test- or documentation-only change can select zero lessons. Single-lesson and chapter scopes verify the selected lessons’ local recordings. A full run checks every authored WAV over HTTP and runs the interactive samples.

## Safe fixtures and ordinary navigation

Every width starts a new headless Chrome process with a unique temporary `--user-data-dir`, a randomly allocated loopback server port, and its own debugger endpoint. The runner never attaches to an already-running Chrome process. It starts without a saved progress record. The seeder accepts only schema v3 and writes exclusively from its blank loopback fixture page. The fixture route exists in the test server. The production index, catalog, navigation rules and application scripts are served from the working tree.

A fixture starts from the application's empty shape, sets the requested position and example assessments, and passes the result through the production normalizer. A direct-access fixture marks earlier sessions completed, including prerequisites, and leaves later sessions locked. It can seed the first step, an in-progress step, a completed session, Practicing, or Stuck. A fresh-profile test separately exercises the real lock, Continue, and reload without seeding any completed session.

The browser then loads Piano Lab and uses Home, Continue, the session list and the step controls. The current position is compared with the seeded record after each step. Within a width, one profile can visit the whole catalog through repeated local fixture setup. The server closes, Chrome exits, and the runner removes the temporary profile in cleanup. Real learning data on another origin or in an existing profile is outside that browser instance.

## Evidence and failure output

- The catalog sweep checks the active session, step title, ordinal and stored step ID. It checks authored block structure, phase labels, notation and accessible names, audio source bindings, check-in controls, viewport overflow, and runtime or local HTTP errors. The release validator separately checks references, prerequisites and music structure.
- Learner journeys cover a completed revisit and Repeat, Practicing and Stuck, return to the originating step, Chapters 01 and 02 milestones, and protected answers. Sampled components exercise a counted recording, listening choice, score reveal, treble and bass notation, paired hand labels, enlarged scrolling, short score rows, beat guides and keyboard controls. Sessions 001, 007, 021, 024, 036 and 052 have specific regression checks.
- The progress runner uses two app tabs on a shared test origin. It tests stale completion, different- and same-field writes, explicit unchecking, focus refresh, a queued edit after Reset, reload, v2 migration, old-format writes, and a quota failure. The unit suite also covers v1 migration and unknown schema handling.
- The append probe generates the next ID and chapter from the current catalog. A test-server-only response adds the probe while serving the real application. The old save initially keeps the new session locked. Continue opens it, and the runner checks that every prior session record is preserved and exercises all probe steps. The working-tree catalog contains no probe.

Output gives counts and elapsed time by width. Failures identify the session and step or learner journey, include browser errors when available, and return a nonzero exit code. A missing Chrome executable, unknown selection, or invalid baseline also fails explicitly.

The normalizer and data-driven markup checks share parts of the production model. They detect integration regressions, while the score and PCM unit tests provide separate evidence for authored music and audio. Chrome checks at two viewport widths do not establish compatibility with every browser, phone, or assistive technology. Keyboard events and accessible names are browser-level checks. Piano technique, comprehension, intelligibility, pacing, and screen-reader use still require people and actual devices.

## Post-merge verification of PR #20

| Finding | Harness evidence |
| --- | --- |
| REAUD-01 | Same-origin transactional and reload scenarios, including migration, Reset and quota failure. |
| REAUD-02 | Session 024 directs the short route to bar 2 and reveals the answer only on request. |
| REAUD-03 | Sessions 010 and 016 show their scores, closed optional audio, and keyboard-accessible enlarged views. |
| REAUD-04 | Session 001 renders the complete-group landmark, the fourth-C rule and the missing-C3 alternative. |
| REAUD-05 | Session 008 opens the correct folded treble score. The bass guidance and all N005 starts are checked in the existing unit suite. |
| REAUD-06 | Chrome exposes meaningful instructional image names and accepts keyboard input for sampled controls. |
| REAUD-07 | The paired P03 score renders six authored finger labels with the hand labels in place. |
| REAUD-08 | All seven former Practicing self-links are absent. A genuine Stuck revisit preserves the saved state and returns to the originating step. |

The full sweep exercised all 52 sessions and 184 steps at both widths, with zero errors, and verified all 45 WAV responses. The release workflow’s browser catalog stage took 74.8 seconds, including both Chrome startups, asset preflight, and the sampled journeys. The desktop and narrow runs took 36.0 and 38.0 seconds respectively. The temporary Session 053 opened all three probe steps at both widths after ordinary Continue, while preserving the preceding 52 saved records. The suite had 206 passing tests and content validation covered 52 sessions, 95 music examples and 36 reinforcement cards. There were 51 existing educator-review warnings. The musical fixtures and bundled audio match the PR #20 merge.
