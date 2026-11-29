# Piano Lab January 1, 2027 launch acceptance

**Recorded November 29, 2026.** The learner reported the results below from listening to the four existing recordings and reviewing the hosted GitHub Pages app and the dedicated score captures. The score captures came from the actual app on localhost in disposable Chrome profiles. The record describes usability observations. It does not establish musical correctness, technique, or independent educator approval.

## Audio · 4 of 4 accepted

| Session and recording | Learner observation |
| --- | --- |
| 030 · Two Beats to a Bar. [`assets/audio/c02-030-model.wav`](https://sloj88.github.io/piano-lab/assets/audio/c02-030-model.wav) | The spoken “1, 2” was steady. The piano entered and kept the established tempo. |
| 032 · Three Beats to a Bar. [`assets/audio/c02-032-model.wav`](https://sloj88.github.io/piano-lab/assets/audio/c02-032-model.wav) | The spoken “1, 2, 3” was steady. The piano entered and kept the established tempo. |
| 006 · Rhythm Echoes, Echo A. [`assets/audio/r002-a-counted.wav`](https://sloj88.github.io/piano-lab/assets/audio/r002-a-counted.wav) | The counted echo sounded appropriate. |
| 021 · Across the Keys, rhythm and count. [`assets/audio/p03-rhythm-count.wav`](https://sloj88.github.io/piano-lab/assets/audio/p03-rhythm-count.wav) | The demonstration with speech over piano sounded appropriate. |

A preparatory count-in sets the pulse and cues the first note. Continuous counting helps a learner track the same pulse through sounded notes, holds, and rests. The [Session 030 and 032 instructions](../../js/chapter-02-sessions.js#L133) describe a two- or three-beat preparatory count and distinguish the learner’s own counting while playing. Their models use preparatory speech only. [Session 006](../../js/session-catalog.js#L446) tells the learner that its counted version also speaks through the pattern. [Session 021](../../js/session-catalog.js#L1064) describes four preparatory counts followed by speech across all eight measures, including the piano rest on beat 2 of measure 7. The [generation settings](../../scripts/generate-audio.js#L195) agree with all four descriptions.

## Visual and usability · 5 of 5 accepted

| Check | Learner observation |
| --- | --- |
| Quarter rests | Passed. The quarter rests appeared as readable symbols. |
| Treble and bass clefs | No visual concerns reported. |
| Session 001 first visit | Step descriptions, visuals, and overall experience accepted. |
| Score readability | The learner could see the notation and hand labels and found the scores readable even though they had not yet learned the notes. [Session 021 at 1280px](images/session-021-complete-paired-score-1280.png), [Session 052 at 390px](images/session-052-expanded-short-rows-390.png) |
| Session 001 Stuck support | Understandable and usable. |

Session 021 shows all eight measures of *Across the Keys*. Two overlapping browser screenshots of the same horizontally scrolling score were joined at the original scale. Session 052 shows all eight measures of *Window Lights* in the expanded two-bar rows without horizontal scrolling. Both PNGs match the original [evidence commit](https://github.com/sloj88/piano-lab/commit/86732640bd9dc942b4971a85b288108a29c12ea7) byte for byte.

## Protect the learner’s starting position

The learner reported that their regular browser still showed Session 001 at 0% and Step 1 of 5. The app displays the percentage as self-assessment and tracks core completion separately. The release checks used fresh temporary profiles. For any repeat check, open the [hosted app](https://sloj88.github.io/piano-lab/) in a fresh browser Guest session or a disposable profile. Use the screenshots or the [local regression harness](curriculum-regression-harness.md) for later lessons. The harness seeds progress on localhost only.

## Personal readiness

- **Home.** The acoustic piano is the primary learning instrument.
- **Iowa condo.** Use the travel keyboard for weekday practice while working in Iowa. Before using it, check its usable key range, confirm sounding C4 and C3 where available, and verify octave shift and transpose settings. Use the manual or a knowledgeable helper.
- **Both locations.** Set up stable, comfortable seating with supported feet. Place the screen where it is easy to read while playing and keep the playing position relaxed.
- **Pace.** Sessions are self-paced and can be done at either location on any day. Choose a manageable 10–15-minute window and pause or repeat as needed.

**Device plan for 2027.** The learner will use the same MacBook at home and in Iowa, with one consistent browser and the existing Piano Lab browser profile throughout the year. Progress stays in that profile’s local IndexedDB database. Keep the profile and its Piano Lab site data so progress carries between locations. The learner chose this setup for simplicity. Different devices and profiles do not synchronize, and adding synchronization is outside the agreed scope.

Preserve the learner’s January 1 starting state. Keep Reset and practice checks out of the regular profile, and leave its Piano Lab site data intact.

Qualified teacher observation remains recommended for early seating, reach, press and release, and the smaller hand pattern. Later checks include the G3-to-C3 return, dynamics, and the pacing of independent reading and milestones. If the learner uses a screen reader, verify the first lesson and Stuck route with their actual setup before starting. See the [final technical sign-off](january-2027-final-signoff.md) for the learner’s risk acceptance and remaining launch conditions.
