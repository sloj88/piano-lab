import { assertValidCurriculum } from './content-validator.js';
import { buildChatGPTPrompt, copyPrompt } from './chatgpt-help.js';
import { renderHome as renderHomeMarkup } from './home-renderer.js';
import { musicLibrary } from './music-library.js';
import { reinforcementCatalog } from './reinforcements.js';
import { assetCatalog, sessionCatalog } from './session-catalog.js';
import { continueTarget, createNavigation, nextSessionId, revisitSession } from './session-navigation.js';
import { nextPulseFrame, pulseIntervalMs } from './pulse-guide.js';
import { continueSession, finishSession } from './session-actions.js';
import { createProgressRepository, PROGRESS_DATABASE } from './progress-database.js';
import { calculateAssessmentProgress, createSessionProgressStore, PREVIOUS_SESSION_PROGRESS_KEY } from './session-progress.js';
import { audioControlLabels, renderReadinessGuidance, renderSessionNavigation, renderSessionStep, renderStepNavigation } from './session-renderer.js';

const validation = assertValidCurriculum({ sessions: sessionCatalog, reinforcements: reinforcementCatalog, music: musicLibrary, assets: assetCatalog });
for (const warning of validation.warnings) console.warn(`[${warning.category}] ${warning.message}`);

let browserStorage;
let repository;
let updates;
try {
  browserStorage = window.localStorage;
} catch { /* Browser privacy settings may block access. */ }
try { repository = createProgressRepository(window.indexedDB); } catch { /* Fall back to this tab. */ }
try { updates = new BroadcastChannel(PROGRESS_DATABASE); } catch { /* Focus and the next edit still refresh. */ }

const saveStatus = document.querySelector('#progress-save-status');
function showSaveStatus(message) {
  saveStatus.hidden = false;
  saveStatus.textContent = message;
}
const store = createSessionProgressStore(browserStorage, sessionCatalog, {
  repository,
  onCommit: ({ resetGeneration }) => updates?.postMessage({ resetGeneration }),
  onUnavailable: () => showSaveStatus('Progress can only be kept in this tab. It may be lost when you reload or close it.')
});
let progress = await store.load();
let navigation = createNavigation(progress);
let pulseTimer = null;
let activeAudio = null;
const $ = (selector) => document.querySelector(selector);
const elements = {
  step: $('#lesson-step'), stepList: $('#step-list'), chapterNavigation: $('#chapter-session-navigation'), previous: $('#previous-step'), next: $('#next-step'),
  repeat: $('#repeat-session'), position: $('#step-position'), percent: $('#progress-percent'), fill: $('#progress-fill'),
  progressbar: $('[role="progressbar"]'), reset: $('#reset-progress'), toast: $('#toast'), release: $('#release-label'),
  positionSummary: $('#session-position-summary'), completionSummary: $('#session-completion-summary'),
  heroEyebrow: $('#session-eyebrow'), heroTitle: $('#lesson-title'), heroIntro: $('#session-intro'), shell: $('#lesson'),
  home: $('#home-view'), learning: $('#learning-view'), main: $('#main-content'),
  helpDialog: $('#chatgpt-help-dialog'), helpQuestion: $('#chatgpt-question'), helpPrompt: $('#chatgpt-prompt'),
  helpCopy: $('#copy-chatgpt-prompt'), helpStatus: $('#chatgpt-copy-status')
};

function sessionById(id) { return sessionCatalog.find((session) => session.id === id); }
function viewedSession() { return sessionById(navigation.viewingSessionId) ?? sessionCatalog[0]; }

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add('is-visible');
  window.setTimeout(() => elements.toast.classList.remove('is-visible'), 4200);
}

function handleExternalReset(next) {
  progress = next;
  navigation = createNavigation(progress);
  renderHomeView({ focus: true });
  showToast('Progress was reset in another tab. Start again from Home.');
}

async function saveProgress(action) {
  const generation = progress.resetGeneration;
  const next = await action();
  if (next.resetGeneration !== generation) {
    handleExternalReset(next);
    return false;
  }
  progress = next;
  return true;
}

async function refreshProgress() {
  const next = await store.refresh();
  if (next.resetGeneration !== progress.resetGeneration) {
    handleExternalReset(next);
  } else if (JSON.stringify(next) !== JSON.stringify(progress)) {
    progress = next;
    if (elements.learning.hidden) renderHomeView();
    else render();
  }
}

window.addEventListener('focus', refreshProgress);
window.addEventListener('pageshow', refreshProgress);
window.addEventListener('storage', (event) => {
  if (event.storageArea !== browserStorage) return;
  if (event.key === PREVIOUS_SESSION_PROGRESS_KEY && !saveStatus.textContent) {
    showSaveStatus('An older Piano Lab tab saved to the previous record. Reload that tab to use your current progress.');
  }
});
updates?.addEventListener('message', ({ data }) => {
  // An ordinary edit in another tab leaves the active exercise and audio alone.
  if (elements.learning.hidden || data?.resetGeneration > progress.resetGeneration) refreshProgress();
});

function updateMetadata(session) {
  document.title = `Piano Lab — Session ${session.id}: ${session.title}`;
  elements.release.textContent = `Session ${session.id}`;
  elements.heroEyebrow.textContent = `${session.type} · ${session.duration.min}–${session.duration.max} minute core`;
  elements.heroTitle.innerHTML = session.presentation
    ? `${session.presentation.titleLead}<br><em>${session.presentation.titleEmphasis}</em>`
    : session.title;
  elements.heroIntro.textContent = session.summary ?? session.objective;
  elements.shell.setAttribute('aria-label', `Session ${session.id}: ${session.title}`);
}

function updateProgress(session, state) {
  const percent = calculateAssessmentProgress(session, state);
  elements.percent.textContent = `${percent}%`;
  elements.fill.style.width = `${percent}%`;
  elements.progressbar.setAttribute('aria-valuenow', percent);
  elements.positionSummary.textContent = `Position: Step ${state.stepIndex + 1} of ${session.steps.length}`;
  elements.completionSummary.textContent = state.completed ? 'Core completed' : 'Core in progress';
}

function renderNavigation(session, state) {
  elements.chapterNavigation.innerHTML = renderSessionNavigation(sessionCatalog, progress, session.id);
  const list = elements.chapterNavigation.querySelector('.session-list');
  const active = list.querySelector('[aria-current="page"]');
  if (active && list.scrollWidth > list.clientWidth) {
    list.scrollLeft += active.getBoundingClientRect().left - list.getBoundingClientRect().left;
  }
  if (active && list.scrollHeight > list.clientHeight) {
    const offset = active.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom;
    if (offset > 0) list.scrollTop += offset;
  }
  elements.stepList.innerHTML = renderStepNavigation(session, state);
}

function configureEnding(session, state) {
  const finish = $('[data-finish-session]');
  const continueButton = $('[data-continue-session]');
  if (!finish || !continueButton) return;
  finish.disabled = state.completed;
  const target = continueTarget(session.id, sessionCatalog, progress);
  continueButton.hidden = !target;
  if (target) {
    continueButton.dataset.targetSession = target.sessionId;
    continueButton.dataset.advancesCurrent = String(target.advancesCurrent);
    continueButton.textContent = `Continue to Session ${target.sessionId}`;
  }
}

function stopActiveMedia() {
  if (pulseTimer) {
    window.clearInterval(pulseTimer);
    pulseTimer = null;
  }
  if (activeAudio) {
    activeAudio.pause();
    activeAudio = null;
  }
}

function renderHomeView({ focus = false } = {}) {
  stopActiveMedia();
  elements.learning.hidden = true;
  elements.home.hidden = false;
  elements.home.innerHTML = renderHomeMarkup(sessionCatalog, progress);
  elements.release.textContent = 'Chapter 01';
  document.title = 'Piano Lab — Learn on Your Piano';
  if (focus) {
    elements.main.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function openSession(sessionId, { focus = true } = {}) {
  const nextNavigation = revisitSession(sessionId, sessionCatalog, progress, navigation);
  if (nextNavigation.viewingSessionId !== sessionId) return;
  navigation = { viewingSessionId: nextNavigation.viewingSessionId };
  elements.home.hidden = true;
  elements.learning.hidden = false;
  render({ focus });
}

function render({ focus = false } = {}) {
  stopActiveMedia();
  const session = viewedSession();
  const state = progress.sessions[session.id];
  updateMetadata(session);
  elements.step.innerHTML = renderSessionStep(session, state.stepIndex, state, {
    music: musicLibrary, reinforcements: reinforcementCatalog, assets: assetCatalog,
    endOfCatalog: nextSessionId(session.id, sessionCatalog) === null, supportOriginId: navigation.supportOriginId
  });
  renderNavigation(session, state);
  updateProgress(session, state);
  configureEnding(session, state);
  elements.previous.disabled = state.stepIndex === 0;
  elements.next.textContent = state.stepIndex === session.steps.length - 1 ? 'Go to session check-in' : 'Next step';
  elements.position.textContent = `${state.stepIndex + 1} / ${session.steps.length}`;
  if (focus) {
    elements.step.focus({ preventScroll: true });
    elements.shell.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

elements.home.addEventListener('click', (event) => {
  const chapterToggle = event.target.closest('[data-chapter-toggle]');
  if (chapterToggle) {
    const panel = document.getElementById(chapterToggle.getAttribute('aria-controls'));
    const expanded = chapterToggle.getAttribute('aria-expanded') === 'true';
    chapterToggle.setAttribute('aria-expanded', String(!expanded));
    panel.hidden = expanded;
    return;
  }
  const target = event.target.closest('[data-continue-learning], [data-home-session]');
  if (target) openSession(target.dataset.continueLearning ?? target.dataset.homeSession);
});
document.addEventListener('click', (event) => {
  const home = event.target.closest('[data-return-home]');
  if (!home) return;
  event.preventDefault();
  renderHomeView({ focus: true });
});

async function goToStep(index) {
  const session = viewedSession();
  const bounded = Math.max(0, Math.min(index, session.steps.length - 1));
  if (await saveProgress(() => store.setStepIndex(session.id, bounded)) && viewedSession().id === session.id && !elements.learning.hidden) render({ focus: true });
}

elements.chapterNavigation.addEventListener('click', (event) => {
  const button = event.target.closest('[data-session]');
  if (!button) return;
  navigation = revisitSession(button.dataset.session, sessionCatalog, progress, navigation);
  if (navigation.viewingSessionId === navigation.supportOriginId) navigation = { viewingSessionId: navigation.viewingSessionId };
  render({ focus: true });
});
elements.stepList.addEventListener('click', (event) => {
  const button = event.target.closest('[data-step]');
  if (button) goToStep(Number(button.dataset.step));
});
elements.step.addEventListener('change', async (event) => {
  const session = viewedSession();
  const state = progress.sessions[session.id];
  const step = session.steps[state.stepIndex];
  const stepAssessment = event.target.closest('[data-step-assessment]');
  const sessionAssessment = event.target.closest('[data-session-assessment]');
  const readiness = event.target.closest('input[name="readiness"]');
  let action;
  if (stepAssessment) action = () => store.setStepAssessment(session.id, step.id, stepAssessment.dataset.stepAssessment, stepAssessment.checked);
  if (sessionAssessment) action = () => store.setSessionAssessment(session.id, sessionAssessment.dataset.sessionAssessment, sessionAssessment.checked);
  if (readiness) action = () => store.setReadiness(session.id, readiness.value);
  if (!action || !await saveProgress(action) || viewedSession().id !== session.id || elements.learning.hidden) return;
  if (progress.sessions[session.id].stepIndex !== state.stepIndex) {
    render({ focus: true });
    return;
  }
  const saved = progress.sessions[session.id];
  for (const input of elements.step.querySelectorAll('[data-step-assessment]')) {
    input.checked = saved.stepAssessments[step.id][input.dataset.stepAssessment];
  }
  for (const input of elements.step.querySelectorAll('[data-session-assessment]')) {
    input.checked = saved[input.dataset.sessionAssessment];
  }
  if (readiness || saved.readiness !== state.readiness) {
    for (const input of elements.step.querySelectorAll('input[name="readiness"]')) input.checked = input.value === saved.readiness;
  }
  renderNavigation(session, saved);
  updateProgress(session, saved);
  configureEnding(session, saved);
  if (readiness || saved.readiness !== state.readiness) {
    stopActiveMedia();
    $('[data-readiness-guidance]').innerHTML = renderReadinessGuidance(session, progress.sessions[session.id], reinforcementCatalog,
      { music: musicLibrary, assets: assetCatalog });
  }
});
elements.step.addEventListener('click', async (event) => {
  if (event.target.closest('[data-ask-chatgpt]')) {
    openHelpDialog();
    return;
  }
  const audioControl = event.target.closest('[data-audio-control]');
  if (audioControl) {
    const card = audioControl.closest('[data-audio-card]');
    const audio = card.querySelector(`[data-audio-id="${audioControl.dataset.audioControl}"]`);
    const status = card.querySelector('.audio-status');
    if (activeAudio && activeAudio !== audio) activeAudio.pause();
    activeAudio = audio;
    audio.currentTime = 0;
    const { audioAction, audioAccessibleAction, audioLabel } = audioControl.dataset;
    const replay = audioControlLabels(audioAction, audioAccessibleAction, true);
    status.textContent = `Playing audio: ${audioLabel}`;
    audioControl.textContent = replay.text;
    audioControl.setAttribute('aria-label', replay.accessible);
    audio.onended = () => {
      status.textContent = `Audio finished: ${audioLabel}. Replay whenever you need.`;
      activeAudio = null;
    };
    audio.play().catch(() => {
      status.textContent = 'Audio could not play in this browser. You can reveal the notes and revisit this listening task.';
      activeAudio = null;
    });
    return;
  }
  const listeningAnswer = event.target.closest('[data-listening-answer]');
  if (listeningAnswer) {
    const card = listeningAnswer.closest('[data-listening-pair]');
    card.dataset.selectedAnswer = listeningAnswer.dataset.listeningAnswer;
    card.querySelectorAll('[data-listening-answer]').forEach((button) => button.setAttribute('aria-pressed', String(button === listeningAnswer)));
    if (card.querySelector('[data-listening-reveal]').hidden) card.querySelector('[data-reveal-answer]').disabled = false;
    card.querySelector('.audio-status').textContent = `${listeningAnswer.textContent} selected. Reveal when you are ready to check.`;
    return;
  }
  const revealAnswer = event.target.closest('[data-reveal-answer]');
  if (revealAnswer) {
    const card = revealAnswer.closest('[data-listening-pair]');
    const selected = card.dataset.selectedAnswer;
    if (!selected) return;
    const reveal = card.querySelector('[data-listening-reveal]');
    reveal.hidden = false;
    const result = selected === card.dataset.answer ? 'Your choice matches.' : 'Your choice was different this time.';
    card.querySelector('.audio-status').textContent = `${result} The answer and notes are revealed.`;
    revealAnswer.textContent = 'Answer revealed';
    revealAnswer.disabled = true;
    return;
  }
  const pulseStart = event.target.closest('[data-pulse-start]');
  if (pulseStart) {
    const guide = pulseStart.closest('[data-pulse-guide]');
    const cells = [...guide.querySelectorAll('[data-pulse-index]')];
    const status = guide.querySelector('[data-pulse-status]');
    if (pulseTimer) {
      window.clearInterval(pulseTimer);
      pulseTimer = null;
      pulseStart.textContent = 'Continue guide';
      status.textContent = 'Paused';
      return;
    }
    let current = Number(guide.dataset.current ?? -1);
    if (current >= cells.length - 1) current = -1;
    const tick = () => {
      cells.forEach((cell) => cell.removeAttribute('aria-current'));
      const frame = nextPulseFrame(current, cells.length);
      current = frame.current;
      if (frame.complete) {
        window.clearInterval(pulseTimer);
        pulseTimer = null;
        guide.dataset.current = String(cells.length - 1);
        pulseStart.textContent = 'Play guide again';
        status.textContent = `Complete · ${cells.length} steady beats`;
        return;
      }
      guide.dataset.current = String(current);
      cells[current].setAttribute('aria-current', 'true');
      const beatLabel = cells[current].querySelector('span').textContent;
      status.textContent = `Beat ${current + 1} of ${cells.length}: ${beatLabel}`;
    };
    tick();
    if (current < cells.length) pulseTimer = window.setInterval(tick, pulseIntervalMs(Number(guide.dataset.bpm)));
    pulseStart.textContent = 'Pause guide';
    return;
  }
  const pulseReset = event.target.closest('[data-pulse-reset]');
  if (pulseReset) {
    const guide = pulseReset.closest('[data-pulse-guide]');
    if (pulseTimer) window.clearInterval(pulseTimer);
    pulseTimer = null;
    guide.dataset.current = '-1';
    guide.querySelectorAll('[data-pulse-index]').forEach((cell) => cell.removeAttribute('aria-current'));
    guide.querySelector('[data-pulse-start]').textContent = 'Start guide';
    guide.querySelector('[data-pulse-status]').textContent = `Ready · ${guide.dataset.bpm} beats per minute`;
    return;
  }
  const reinforcement = event.target.closest('[data-reinforcement]');
  if (reinforcement) {
    if (await saveProgress(() => store.recordReinforcement(reinforcement.dataset.reinforcement, reinforcement.dataset.reinforcementKind))) {
      showToast('Support activity recorded.');
    }
    return;
  }
  const revisit = event.target.closest('[data-revisit-session]');
  if (revisit) {
    const origin = navigation.viewingSessionId;
    navigation = revisitSession(revisit.dataset.revisitSession, sessionCatalog, progress, navigation);
    if (navigation.viewingSessionId !== origin && !navigation.supportOriginId) {
      navigation = { ...navigation, supportOriginId: origin };
    }
    render({ focus: true });
    return;
  }
  if (event.target.closest('[data-return-from-support]') && navigation.supportOriginId) {
    openSession(navigation.supportOriginId);
    return;
  }
  if (event.target.closest('[data-finish-session]')) {
    const session = viewedSession();
    if (!await saveProgress(() => finishSession(store, session.id)) || viewedSession().id !== session.id || elements.learning.hidden) return;
    render();
    const conclusion = $('#catalog-completion-heading');
    if (conclusion) conclusion.focus({ preventScroll: true });
    showToast(`Session ${session.id} is complete${conclusion ? '' : ' for today'}. You can repeat it whenever you choose.`);
    return;
  }
  const continueButton = event.target.closest('[data-continue-session]');
  if (continueButton) {
    const session = viewedSession();
    const target = continueButton.dataset.targetSession;
    if (!target) return;
    const advances = continueButton.dataset.advancesCurrent === 'true';
    if (!await saveProgress(() => continueSession(store, session.id, target, advances)) ||
        viewedSession().id !== session.id || elements.learning.hidden) return;
    openSession(target);
  }
});
elements.previous.addEventListener('click', () => goToStep(progress.sessions[viewedSession().id].stepIndex - 1));
elements.next.addEventListener('click', () => {
  const session = viewedSession();
  const state = progress.sessions[session.id];
  if (state.stepIndex < session.steps.length - 1) return goToStep(state.stepIndex + 1);
  const ending = $('.session-ending');
  ending?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  ending?.focus({ preventScroll: true });
});

function updateHelpPrompt() {
  const session = viewedSession();
  const state = progress.sessions[session.id];
  elements.helpPrompt.value = buildChatGPTPrompt(session, session.steps[state.stepIndex], elements.helpQuestion.value);
}

function openHelpDialog() {
  elements.helpQuestion.value = '';
  elements.helpStatus.textContent = '';
  updateHelpPrompt();
  if (typeof elements.helpDialog.showModal === 'function') elements.helpDialog.showModal();
  else elements.helpDialog.setAttribute('open', '');
  elements.helpQuestion.focus();
}
elements.helpQuestion.addEventListener('input', updateHelpPrompt);
elements.helpDialog.querySelector('[data-close-help]').addEventListener('click', () => {
  if (typeof elements.helpDialog.close === 'function') elements.helpDialog.close();
  else elements.helpDialog.removeAttribute('open');
});
elements.helpCopy.addEventListener('click', async () => {
  const copied = await copyPrompt(elements.helpPrompt.value, navigator.clipboard);
  if (copied) {
    elements.helpStatus.textContent = 'Prompt copied. Open ChatGPT and paste it when you are ready.';
    return;
  }
  elements.helpPrompt.focus();
  elements.helpPrompt.select();
  elements.helpPrompt.setSelectionRange(0, elements.helpPrompt.value.length);
  elements.helpStatus.textContent = 'Automatic copying was blocked. The prompt is selected—use your device’s Copy command, then paste it into ChatGPT.';
});
elements.repeat.addEventListener('click', async () => {
  const session = viewedSession();
  if (await saveProgress(() => store.setStepIndex(session.id, 0)) && viewedSession().id === session.id && !elements.learning.hidden) {
    render({ focus: true });
    showToast('Session restarted. Your completion and reflections were kept.');
  }
});
elements.reset.addEventListener('click', async () => {
  if (window.confirm('Reset Piano Lab progress on this browser? Your original v0.1 progress record will be kept.')) {
    progress = await store.reset();
    navigation = createNavigation(progress);
    renderHomeView({ focus: true });
  }
});

renderHomeView();
