# Piano Lab final technical sign-off

**GO for a controlled January 1, 2027 start.** No technical release blocker was found in Chapters 01–02. The live application matched the tested candidate, including the quarter-rest correction. The learner reported accepting all four audio samples and all five visual and usability checks and has accepted the outstanding educational review risk.

## Learner’s risk acceptance

A qualified piano teacher did not review Sessions 001–02. Independent validation of physical technique and instructional progression remains outstanding. The learner understands and accepts this residual risk and has decided to begin January 1 without arranging that review. Teacher observation remains recommended and is no longer a launch condition.

Avoid forcing an uncomfortable reach and stop if a movement causes pain. Use the app’s guidance or seek qualified instruction if difficulties persist.

## Release candidate

Verified November 29, 2026, from a clean local `main` fast-forwarded to `origin/main` at `cbc2d1e75cb61f2114e916df604bc8b648caa54f`. This is the merge commit for [PR #22](https://github.com/sloj88/piano-lab/pull/22). It was the tip of `main` at verification. [PR #23](https://github.com/sloj88/piano-lab/pull/23) subsequently recorded the evidence in documentation and two screenshots. The SHA above identifies the application tested and deployed.

## Automated verification

Ran with Node v25.8.0 and headless Chrome 158 on macOS. Browser profiles were disposable.

| Check | Actual result |
| --- | --- |
| `npm run verify:curriculum` · unit and validation | 206 passed, zero failures. Content validation passed for 52 sessions, 95 music examples, and 36 reinforcement cards. The validator reported 51 existing educator-review warnings. |
| `npm run verify:curriculum` · catalog and learner journeys | At both 1280px and 390px, all 52 sessions and 184 steps rendered with zero errors. All 45 local WAV requests and five scenario groups passed at each width. Checks included audible-content signal tests in the unit suite, user-initiated playback and replay, painted SVG quarter rests, enlarged and short-row scores, navigation, keyboard input, Stuck/revisit/return, milestone completion, and answer concealment. |
| `npm run verify:curriculum` · progress | At both widths the browser suite passed seven reload checks, including legitimate Session 001 → 002 progression, stale-tab saves, concurrent writes, explicit unchecking, v2 migration, Reset invalidating queued edits, and storage failure preserving the last persistent record. Unit coverage includes v1 migration. |
| `npm run test:curriculum -- --extension-check` | Passed at both widths. The temporary Session 053 remained locked until ordinary Continue, then all three probe steps rendered while the 52 prior records were preserved. The release still contains 52 sessions. |

The [existing harness](curriculum-regression-harness.md) exercised the production learning rules on localhost. Its Chrome accessibility checks cover names and keyboard interaction. The human checks below supply the listening and visual observations.

## GitHub Pages

GitHub reported `main` at the repository root as the Pages source. Its latest deployment, `8146751926`, succeeded November 29 at 8:52 a.m. Central, with SHA `cbc2d1e75cb61f2114e916df604bc8b648caa54f`. The latest Pages build independently reported that same SHA as built. [Successful deployment job](https://github.com/sloj88/piano-lab/actions/runs/46275166897/job/141384783456)

- Compared public HTTPS response bodies to Git objects for all 64 tracked runtime files under `index.html`, `css/`, `js/`, and `assets/`. All returned HTTP 200 and matched byte for byte, including 45 WAVs, `js/notation.js` with the SVG quarter-rest path, and `css/styles.css` with its fill rule. Runtime mismatches were zero.
- The normal and cache-busted URLs for `index.html`, `js/notation.js`, and `css/styles.css` matched. Fresh Chrome profiles with the browser cache disabled loaded the production app at 1280px and 390px. Each recorded 18 runtime resource requests with no HTTP errors, including successful notation and stylesheet loads. [Production site](https://sloj88.github.io/piano-lab/)
- Pages sent a ten-minute cache lifetime on the sampled responses. These checks cover one network vantage point and fresh browser caches. A previously open tab or another cache can still hold older files. A fresh reload near launch resolves the open-tab case without clearing saved site data. The evidence-only commit requires no runtime deployment.

## Learner state and human acceptance

Each unseeded hosted profile opened Session 001 at **0% self-assessment, Step 1 of 5**, with the core incomplete and later sessions locked. Selecting Next saved Step 2 at 0% without completing or unlocking any lesson. A no-cache reload and Continue Learning reopened Step 2. The localhost suite separately verified legitimate unlocking and persistent state. The hosted profiles were temporary, and the learner’s regular browser was never accessed by the verification. Its separate 0% and Step 1 observation is learner-reported.

The learner accepted four recordings and five usability checks, including the first visit, first Stuck route, clefs, quarter rests, and desktop and mobile scores. The learner found both scores readable before knowing the notes. The [acceptance record](january-2027-launch-acceptance.md) lists the samples, observations, and full score images.

## Residual risks

| Risk | Severity and disposition |
| --- | --- |
| Early technique and progression | **Medium, explicitly accepted by the learner.** Qualified observation of Sessions 001–02 setup, press and release, and smaller-pattern comfort remains recommended. Independent review of instructional progression, later hand transitions, and milestone pacing remains open. Content warnings record these review needs. |
| Listening beyond the accepted samples | **Low for the start, open for later material.** Automated checks establish timing, signal presence, and asset integrity. Only the four accepted samples carry learner listening evidence. Clarity, balance, and expressive usefulness of the other recordings remain open. |
| Cross-platform display and fonts | **Low for the reviewed setup, conditional on a changed device.** Quarter rests use SVG. Clefs still rely on platform fonts. Both were accepted in the reviewed experience. Other browser and OS combinations were outside this sign-off. |
| Assistive technology | **Medium if required for initial use.** A real screen-reader session has not been performed. If the learner relies on one, confirm that Session 001 instructions, progress controls, and the Stuck route work in that setup before starting. |
| Browser-local progress | **Medium, accepted storage limitation.** The learner chose to use the same MacBook, browser, and existing browser profile at both practice locations throughout 2027. Progress stays in that profile’s local IndexedDB storage. Verified transactions protect normal writes between tabs. Keep the profile and its Piano Lab site data to preserve progress. Cloud and cross-device synchronization are outside the agreed scope. |

Physical instrument setup, practice space, and routine belong to [personal readiness](january-2027-launch-acceptance.md#personal-readiness). They are separate from software defects.

## Conditions before January 1

1. Set up the primary acoustic piano and practice space for comfortable seating, relaxed playing, and a clear view of the screen. Before first using the travel keyboard, verify its usable range, sounding C4 and C3 where available, and octave or transpose settings.
2. Confirm the intended browser and, if used, the actual screen reader can present and operate Session 001. Run any further checks in a disposable profile. Keep the learner’s January 1 starting state intact by preserving Piano Lab site data in the existing profile and leaving Reset alone.
3. Keep the verified runtime as the release candidate. If runtime files change before launch, rerun the affected checks and verify the new Pages deployment. Evidence-only edits do not change this decision.

Later teacher review and broader listening remain open. No release tag, merge, or deployment is part of this sign-off.
