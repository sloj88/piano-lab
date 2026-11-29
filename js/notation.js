const STAFF_TOP = 28;
const STAFF_GAP = 12;
const STAFF_BOTTOM = STAFF_TOP + STAFF_GAP * 4;
const MEASURE_WIDTH = 145;
const TREBLE_LEAD = 88;
const BASS_LEAD = 88;
const NEUTRAL_LEAD = 24;
const LETTER_INDEX = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };

function pitchIndex(pitch) {
  const match = /^([A-G])(?:#|b)?([0-8])$/.exec(pitch);
  if (!match) throw new Error(`Cannot notate invalid pitch ${pitch}.`);
  return Number(match[2]) * 7 + LETTER_INDEX[match[1]];
}

export function treblePitchY(pitch) {
  const e4 = 4 * 7 + LETTER_INDEX.E;
  return STAFF_BOTTOM - (pitchIndex(pitch) - e4) * (STAFF_GAP / 2);
}

export function bassPitchY(pitch) {
  const g2 = 2 * 7 + LETTER_INDEX.G;
  return STAFF_BOTTOM - (pitchIndex(pitch) - g2) * (STAFF_GAP / 2);
}

function eventText(event) {
  if (event.kind !== 'rest') return `${event.pitch} ${event.rhythm}${event.hand ? ` ${event.hand}` : ''}${tieText(event)}`;
  if (event.rhythm === 'half-rest') return 'half rest, two silent beats';
  return event.rhythm === 'whole-measure-rest' ? 'waits for all four beats' : 'quarter rest, one silent beat';
}

function tieText(event) {
  return event.tieToNext ? ', tied to the first note of the next bar without a new attack' : '';
}

export function notationText(example) {
  if (example.kind === 'paired-score') {
    return example.measures.map((measure, index) => `Measure ${measure.displayNumber ?? index + 1}: RH ${measure.staves.treble.events.map(eventText).join(', ')}; LH ${measure.staves.bass.events.map(eventText).join(', ')}`).join('. ');
  }
  return example.measures.map((measure, index) => `Measure ${measure.displayNumber ?? index + 1}: ${measure.events.map(eventText).join(', ')}`).join('. ');
}

export function beatGridMarkup(example) {
  return `<div class="beat-grids">${example.measures.map((measure, measureIndex) => {
    const beats = [];
    for (let index = 0; index < measure.events.length; index += 1) {
      const event = measure.events[index];
      if (index === 0 && example.measures[measureIndex - 1]?.events.at(-1)?.tieToNext) {
        beats.push('<div class="is-held"><strong>1</strong><span>keep holding</span></div>');
        continue;
      }
      if (event.rhythm === 'eighth') {
        const next = measure.events[++index];
        const count = beats.length + 1;
        beats.push(`<div class="is-subdivided"><strong>${count} and</strong><span>${event.pitch[0]} then ${next.pitch[0]}</span></div>`);
        continue;
      }
      const label = event.kind === 'rest' ? 'rest · silent' : `${event.pitch.replace(/[0-9]$/, '')} begins`;
      beats.push(`<div${event.kind === 'rest' ? ' class="is-rest"' : ''}><strong>${beats.length + 1}</strong><span>${label}</span></div>`);
      for (let held = 1; held < event.beats; held += 1) {
        beats.push(event.kind === 'rest'
          ? `<div class="is-rest"><strong>${beats.length + 1}</strong><span>still silent</span></div>`
          : `<div class="is-held"><strong>${beats.length + 1}</strong><span>hold</span></div>`);
      }
    }
    const number = measure.displayNumber ?? measureIndex + 1;
    return `<section aria-label="Measure ${number} beat guide"><p>Measure ${number}</p><div class="beat-grid" style="--measure-beats:${example.meter.beats}">${beats.join('')}</div></section>`;
  }).join('')}</div>`;
}

function quarterRestMarkup(x, top = STAFF_TOP) {
  const middle = top + 2 * STAFF_GAP;
  // Draw the zigzag and lower hook around the middle line so no music font is needed.
  return `<g class="quarter-rest" data-rhythm="quarter-rest" aria-label="quarter rest, one silent beat" transform="translate(${x} ${middle})"><path d="M -4 -17 L 5 -7 L 0 -1 L 6 7 C 2 4 -2 5 -2 8 C -2 11 0 14 2 17 C -3 14 -6 11 -6 8 C -6 5 -4 3 -1 3 L -6 -3 L 0 -10 Z"/></g>`;
}

function staffLines(width, top = STAFF_TOP, left = 0) {
  return Array.from({ length: 5 }, (_, index) => `<line x1="${left}" y1="${top + index * STAFF_GAP}" x2="${width}" y2="${top + index * STAFF_GAP}"/>`).join('');
}

function noteMarkup(event, x, y, { label, finger, ledger, labelY = 112, stemDown = false, stemEnd, fingerY }) {
  const whole = event.rhythm === 'whole';
  const open = whole || event.rhythm === 'half';
  const stemX = x + (stemDown ? -5 : 5);
  const endY = stemEnd ?? y + (stemDown ? 29 : -29);
  const fingeringY = fingerY ?? (whole || stemDown ? y - 12 : endY - 5);
  const ledgerMarkup = ledger ? `<line class="ledger-line" x1="${x - 11}" y1="${y}" x2="${x + 11}" y2="${y}"/>` : '';
  return `${ledgerMarkup}<g class="score-note" data-pitch="${event.pitch}" data-rhythm="${event.rhythm}">
    <ellipse class="notehead${open ? whole ? ' is-whole' : ' is-half' : ''}" cx="${x}" cy="${y}" rx="${whole ? 8 : 6.2}" ry="4.3" transform="rotate(${whole ? 0 : -16} ${x} ${y})"/>
    ${whole ? '' : `<line class="note-stem" x1="${stemX}" y1="${y}" x2="${stemX}" y2="${endY}"/>`}
    ${finger ? `<text class="finger-label" x="${x}" y="${fingeringY}">${finger}</text>` : ''}
    ${label ? `<text class="pitch-label" x="${x}" y="${labelY}">${event.pitch.replace(/[0-9]$/, '')}</text>` : ''}
  </g>`;
}

function clefMarkup(clef, top = 0, { beats = 4, beatValue = 4 } = {}, left = 0) {
  const symbol = clef === 'bass' ? '𝄢' : '𝄞';
  const className = clef === 'bass' ? 'bass-clef' : 'treble-clef';
  return `<text class="${className}" x="${left + 7}" y="${top + 78}">${symbol}</text><g class="time-signature"><text x="${left + 62}" y="${top + 48}">${beats}</text><text x="${left + 62}" y="${top + 72}">${beatValue}</text></g>`;
}

function readingEventText(event, clef) {
  if (event.kind === 'rest') return eventText(event);
  const treble = ['ledger line below the staff', 'space below the staff', 'bottom line', 'first space', 'second line'];
  const bass = ['second space', 'middle line', 'third space', 'fourth line', 'fourth space'];
  const positions = clef === 'bass' ? bass : treble;
  return `${positions['CDEFG'.indexOf(event.pitch[0])]}, ${event.rhythm} note${tieText(event)}`;
}

function readingDescription(example, clef) {
  if (clef === 'neutral') {
    const steps = ['bottom line', 'first space', 'second line'];
    return 'Direction practice on a staff without a clef. ' + example.notation.staffSteps.map((step) => steps[step]).join(', ');
  }
  return example.measures.map(({ events, displayNumber }, index) => {
    const notes = events.map((event) => readingEventText(event, clef));
    return `Measure ${displayNumber ?? index + 1}: ${notes.join('; ')}`;
  }).join('. ');
}

export function scoreMarkup(example, options = {}) {
  const clef = example.notation?.clef ?? 'treble';
  const lead = clef === 'treble' ? TREBLE_LEAD : clef === 'bass' ? BASS_LEAD : NEUTRAL_LEAD;
  const measureWidth = options.shortRow ? 100 : options.enlarged ? 180 : MEASURE_WIDTH;
  const width = lead + example.measures.length * measureWidth + 12;
  const hasDynamic = example.measures.some((measure) => measure.dynamic);
  const dynamicY = options.showLabels ? 135 : 114;
  const height = hasDynamic ? dynamicY + 6 : options.showLabels ? 126 : 108;
  const flatEvents = example.measures.flatMap((measure) => measure.events);
  let flatIndex = 0;
  let tieStart;
  let measures = '';
  example.measures.forEach((measure, measureIndex) => {
    const startX = lead + measureIndex * measureWidth;
    let onset = 0;
    let notes = '';
    const beatWidth = (measureWidth - 28) / example.meter.beats;
    if (measure.dynamic) notes += `<text class="dynamic-label" x="${startX + 18}" y="${dynamicY}">${measure.dynamic}</text>`;
    if (measureIndex > 0 && measure.sectionStart) {
      notes += `<line class="barline section-barline" x1="${startX + 4}" y1="${STAFF_TOP}" x2="${startX + 4}" y2="${STAFF_BOTTOM}"/>`;
    }
    let beamY;
    let beamDown;
    for (const [eventIndex, event] of measure.events.entries()) {
      const x = startX + 18 + onset * beatWidth;
      if (event.kind === 'rest') {
        notes += event.rhythm === 'half-rest'
          ? `<rect class="half-rest" data-rhythm="half-rest" x="${x - 7}" y="${STAFF_TOP + 2 * STAFF_GAP - 5}" width="14" height="5"/>`
          : quarterRestMarkup(x);
        onset += event.beats;
        flatIndex += 1;
        continue;
      }
      const y = clef === 'neutral'
        ? STAFF_BOTTOM - (example.notation.staffSteps[flatIndex] * STAFF_GAP / 2)
        : clef === 'bass' ? bassPitchY(event.pitch) : treblePitchY(event.pitch);
      const showFinger = options.showAllFingers || (options.showStartingFinger && flatIndex === 0);
      const middle = STAFF_TOP + 2 * STAFF_GAP;
      const stemDown = clef !== 'neutral' && y < middle;
      if (tieStart && eventIndex === 0) {
        const left = tieStart.x + 6;
        const right = x - 6;
        const depth = y >= 80 ? 9 : 12;
        const side = stemDown ? -1 : 1;
        const edge = y + side * 5;
        notes += `<path class="score-tie" d="M ${left} ${edge} Q ${(left + right) / 2} ${edge + side * depth} ${right} ${edge}"/>`;
        tieStart = undefined;
      }
      if (event.tieToNext) tieStart = { x };
      if (event.rhythm === 'eighth' && Number.isInteger(onset)) {
        const nextPitch = measure.events[eventIndex + 1].pitch;
        const nextY = clef === 'bass' ? bassPitchY(nextPitch) : treblePitchY(nextPitch);
        const high = Math.min(y, nextY);
        const low = Math.max(y, nextY);
        beamDown = high < middle && middle - high >= low - middle;
        beamY = beamDown ? low + 29 : high - 29;
        const beamX = x + (beamDown ? -5 : 5);
        notes += `<line class="eighth-beam" x1="${beamX}" x2="${beamX + beatWidth / 2}" y1="${beamY}" y2="${beamY}"/>`;
      }
      const beamed = event.rhythm === 'eighth';
      notes += noteMarkup(event, x, y, {
        label: options.showLabels, finger: showFinger ? event.finger : null,
        ledger: clef === 'treble' && event.pitch === 'C4',
        stemDown: beamed ? beamDown : stemDown, stemEnd: beamed ? beamY : undefined
      });
      onset += event.beats;
      flatIndex += 1;
    }
    const measureNumber = options.measureNumbers ? `<text class="measure-number" x="${startX + 5}" y="16">${measure.displayNumber ?? measureIndex + 1}</text>` : '';
    measures += `${measureNumber}${notes}<line class="barline" x1="${startX + measureWidth}" y1="${STAFF_TOP}" x2="${startX + measureWidth}" y2="${STAFF_BOTTOM}"/>`;
  });
  const clefSymbols = clef === 'neutral' ? '' : clefMarkup(clef, 0, example.meter);
  const hand = example.hand ? `${example.hand === 'LH' ? 'left' : 'right'} hand, ` : '';
  const context = example.hand || (options.readingChallenge && clef !== 'neutral')
    ? `${clef} clef, ${hand}${example.meter.beats}/${example.meter.beatValue}. ` : '';
  const dynamic = example.measures.find((measure) => measure.dynamic)?.dynamic;
  const dynamicText = dynamic === 'p' ? 'p, soft. ' : dynamic === 'f' ? 'f, comfortably strong. ' : '';
  const description = dynamicText + (options.readingChallenge ? readingDescription(example, clef) : notationText(example));
  const direction = options.showDirections ? `<p class="score-directions">Shape: ${flatEvents.slice(1).map((event, index) => {
    const change = pitchIndex(event.pitch) - pitchIndex(flatEvents[index].pitch);
    return change === 0 ? 'repeat' : change > 0 ? 'up' : 'down';
  }).join(' · ')}</p>` : '';
  return `<figure class="score-figure${clef === 'neutral' ? ' is-neutral' : ''}">
    <div class="score-scroll" tabindex="0" aria-label="Scrollable music notation"><svg class="music-score" viewBox="0 0 ${width} ${height}" role="img" aria-label="${example.title}. ${context}${description}" style="--score-width:${width}px"><g class="staff-lines">${staffLines(width)}</g>${clefSymbols}${measures}</svg></div>
    <figcaption>${example.title}. ${options.caption ?? (options.readingChallenge ? context.trim() : description)}</figcaption>${direction}
  </figure>`;
}

function pairedPitchY(pitch, clef, bottom) {
  const reference = clef === 'treble' ? 4 * 7 + LETTER_INDEX.E : 2 * 7 + LETTER_INDEX.G;
  return bottom - (pitchIndex(pitch) - reference) * (STAFF_GAP / 2);
}

function pairedFinger(event, index, options, handEntrances) {
  const firstNoteFallback = !Array.isArray(handEntrances) && options.showEntranceFingers && index === 0;
  return !options.readingChallenge && (event.showFinger || firstNoteFallback)
    ? event.finger : null;
}

function pairedStaffEvents(events, clef, startX, measureWidth, meter, top, options, handEntrances) {
  if (events.length === 1 && events[0].kind === 'rest') {
    const x = startX + measureWidth / 2;
    return `<g class="whole-measure-rest" data-rhythm="whole-measure-rest" aria-label="wait for all four beats"><rect x="${x - 7}" y="${top + STAFF_GAP}" width="14" height="5"/></g>`;
  }
  let onset = 0;
  return events.map((event, index) => {
    const x = startX + 18 + onset * ((measureWidth - 28) / meter.beats);
    if (event.kind === 'rest') {
      onset += event.beats;
      return quarterRestMarkup(x, top);
    }
    const bottom = top + STAFF_GAP * 4;
    const y = pairedPitchY(event.pitch, clef, bottom);
    onset += event.beats;
    return noteMarkup(event, x, y, {
      label: options.showLabels, finger: pairedFinger(event, index, options, handEntrances),
      ledger: clef === 'treble' && event.pitch === 'C4', stemDown: y < top + STAFF_GAP * 2,
      fingerY: bottom + 34, labelY: bottom + 48
    });
  }).join('');
}

export function pairedScoreMarkup(example, options = {}) {
  const measureWidth = options.enlarged ? 180 : MEASURE_WIDTH;
  const staffLeft = 20;
  const lead = TREBLE_LEAD + staffLeft;
  const width = lead + example.measures.length * measureWidth + 12;
  const trebleTop = 36;
  const bassTop = 164;
  const bassBottom = bassTop + STAFF_GAP * 4;
  const dynamicY = bassBottom + (options.showLabels ? 65 : 51);
  const height = dynamicY + 10;
  const braceMiddle = (trebleTop + bassBottom) / 2;
  const brace = `<path class="grand-staff-brace" d="M 16 ${trebleTop} C 3 ${trebleTop + 12} 20 ${braceMiddle - 10} 7 ${braceMiddle} C 20 ${braceMiddle + 10} 3 ${bassBottom - 12} 16 ${bassBottom}"/>`;
  const measures = example.measures.map((measure, index) => {
    const startX = lead + index * measureWidth;
    const labels = Array.isArray(measure.handEntrances)
      ? measure.handEntrances.map(({ hand, beat }) => {
          const x = startX + 18 + (beat - 1) * ((measureWidth - 28) / example.meter.beats);
          const y = hand === 'RH' ? trebleTop - 10 : bassTop - 10;
          return `<text class="active-hand-label" x="${x}" y="${y}">${hand}</text>`;
        }).join('')
      : `<text class="active-hand-label" x="${startX + 18}" y="${measure.activeHand === 'RH' ? trebleTop - 10 : bassTop - 10}">${measure.activeHand}</text>`;
    const dynamic = measure.dynamic ? `<text class="dynamic-label" x="${startX + 18}" y="${dynamicY}">${measure.dynamic}</text>` : '';
    return `<text class="measure-number" x="${startX + 5}" y="15">${measure.displayNumber ?? index + 1}</text>
      ${labels}${dynamic}
      ${pairedStaffEvents(measure.staves.treble.events, 'treble', startX, measureWidth, example.meter, trebleTop, options, measure.handEntrances)}
      ${pairedStaffEvents(measure.staves.bass.events, 'bass', startX, measureWidth, example.meter, bassTop, options, measure.handEntrances)}
      <line class="barline paired-barline" x1="${startX + measureWidth}" y1="${trebleTop}" x2="${startX + measureWidth}" y2="${bassBottom}"/>`;
  }).join('');
  const dynamicKey = example.dynamics ? '<p class="dynamic-key"><em>p</em> = soft; <em>f</em> = strong, never forced.</p>' : '';
  const context = `Treble for right hand, bass for left hand, ${example.meter.beats}/${example.meter.beatValue}.`;
  const description = example.measures.map((measure, index) => {
    const dynamic = measure.dynamic ? `${measure.dynamic}, ` : '';
    const staves = ['treble', 'bass'].map((clef) => {
      const events = measure.staves[clef].events.map((event, eventIndex) => {
        if (options.readingChallenge) return readingEventText(event, clef);
        const finger = event.kind === 'note' ? pairedFinger(event, eventIndex, options, measure.handEntrances) : null;
        return eventText(event) + (finger ? `, finger ${finger}` : '');
      });
      const hand = clef === 'treble' ? 'RH' : 'LH';
      return options.readingChallenge ? `${clef}: ${events.join('; ')}` : `${hand} ${events.join(', ')}`;
    });
    return `Measure ${measure.displayNumber ?? index + 1}, ${dynamic}${staves.join('. ')}.`;
  }).join(' ');
  return `<figure class="score-figure paired-score-figure">
    <div class="score-scroll" tabindex="0" aria-label="Scrollable paired-staff music notation"><svg class="music-score paired-music-score" viewBox="0 0 ${width} ${height}" role="img" aria-label="${example.title}. ${context} ${description}" style="--score-width:${width}px">
      <g class="staff-lines treble-staff">${staffLines(width, trebleTop, staffLeft)}</g><g class="staff-lines bass-staff">${staffLines(width, bassTop, staffLeft)}</g>
      ${brace}<line class="barline" x1="${staffLeft}" y1="${trebleTop}" x2="${staffLeft}" y2="${bassBottom}"/>
      ${clefMarkup('treble', trebleTop - STAFF_TOP, example.meter, staffLeft)}${clefMarkup('bass', bassTop - STAFF_TOP, example.meter, staffLeft)}${measures}
    </svg></div>
    <figcaption>${example.title}. ${options.caption ?? (options.readingChallenge ? context : description)}</figcaption>${dynamicKey}
  </figure>`;
}
