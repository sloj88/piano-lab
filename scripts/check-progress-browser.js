// Run with Node 22+ and CHROME_BIN set to a local Chrome or Chromium executable.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { PREVIOUS_SESSION_PROGRESS_KEY } from '../js/session-progress.js';
import { PROGRESS_DATABASE, PROGRESS_RECORD, PROGRESS_STORE } from '../js/progress-database.js';

const chromePath = process.env.CHROME_BIN ?? (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : 'chromium');
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const contentTypes = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wav': 'audio/wav' };
const server = createServer(async (request, response) => {
  const file = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname);
  if (!file.startsWith(root + sep) || !contentTypes[extname(file)]) {
    response.writeHead(404).end();
    return;
  }
  try {
    const data = await readFile(file);
    response.writeHead(200, { 'Content-Type': contentTypes[extname(file)], 'Cache-Control': 'no-store' }).end(data);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const location = `http://127.0.0.1:${server.address().port}/index.html`;

async function waitFor(attempt, description) {
  for (let tries = 0; tries < 200; tries += 1) {
    const value = await attempt();
    if (value) return value;
    await delay(50);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function tab(port, width, sockets) {
  const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' }).then((response) => response.json());
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  sockets.push(socket);
  await new Promise((done, reject) => {
    socket.addEventListener('open', done, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    if (!id) return;
    const request = pending.get(id);
    if (!request) return;
    const { done, reject, timer } = request;
    pending.delete(id);
    clearTimeout(timer);
    if (error) reject(new Error(error.message));
    else done(result);
  });
  const send = (method, params = {}) => new Promise((done, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Chrome did not complete ${method}${params.expression ? ': ' + params.expression.slice(0, 100) : ''}`));
    }, 12000);
    pending.set(id, { done, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  const visible = (selector) => `Boolean(document.querySelector(${JSON.stringify(selector)})?.getClientRects().length)`;
  const wait = (selector) => waitFor(() => evaluate(visible(selector)), selector);
  async function click(selector) {
    await wait(selector);
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  }
  async function load() {
    await send('Page.navigate', { url: location });
    await wait('[data-continue-learning]');
  }
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  return { evaluate, send, load, click, wait };
}

const databaseName = JSON.stringify(PROGRESS_DATABASE);
const objectStore = JSON.stringify(PROGRESS_STORE);
const recordKey = JSON.stringify(PROGRESS_RECORD);
const useDatabase = (mode, run) => `new Promise((resolve, reject) => {
  const connection = indexedDB.open(${databaseName}, 1);
  connection.onerror = () => reject(connection.error);
  connection.onsuccess = () => {
    const database = connection.result;
    const transaction = database.transaction(${objectStore}, ${JSON.stringify(mode)});
    const request = (${run})(transaction.objectStore(${objectStore}));
    transaction.onabort = () => { database.close(); reject(transaction.error); };
    transaction.oncomplete = () => { database.close(); resolve(request.result); };
  };
})`;
const readProgress = useDatabase('readonly', `store => store.get(${recordKey})`);
const previousKey = JSON.stringify(PREVIOUS_SESSION_PROGRESS_KEY);
const active = (id) => `[data-session="${id}"][aria-current="page"]`;
const step = (index) => `[data-step="${index}"][aria-current="step"]`;
const field = (name) => `[data-session-assessment="${name}"]`;

async function exerciseLessons(page, read, width) {
  async function open(id, index) {
    await page.click('[data-return-home]');
    const button = `[data-home-session="${id}"]`;
    const collapsed = await page.evaluate(`document.querySelector(${JSON.stringify(button)})?.closest('.chapter-panel[hidden]')?.id`);
    if (collapsed) await page.click(`[aria-controls="${collapsed}"]`);
    await page.click(button);
    await page.wait(active(id));
    if (index === undefined) return;
    await page.click(`[data-step="${index}"]`);
    await page.wait(step(index));
  }

  const imageNames = async () => (await page.send('Accessibility.getFullAXTree')).nodes
    .filter((node) => !node.ignored && node.role?.value === 'image').map((node) => node.name?.value);
  async function activateByKeyboard(selector) {
    await page.wait(selector);
    await page.evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
    assert.ok(await page.evaluate(`document.activeElement.matches(${JSON.stringify(selector)})`));
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter',
      windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r' });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  }

  await page.send('Page.bringToFront');
  await open('001', 0);
  assert.ok((await imageNames()).some((label) => /groups alternate between two and three/.test(label)));
  await page.click('[data-step="1"]');
  await page.wait(step(1));
  assert.ok((await imageNames()).some((label) => /Middle C.*just left of a complete/.test(label)));
  await open('011', 2);
  assert.ok((await imageNames()).some((label) => /C little finger 5.*G thumb 1/.test(label)));

  for (const [id, index] of [['010', 3], ['016', 3]]) {
    await open(id, index);
    await page.wait('.notation-card > .score-figure svg');
    await page.wait('.audio-details:not([open]) > summary');
    await activateByKeyboard('.score-enlarge summary');
    await page.wait('.score-enlarge[open] svg');
    assert.ok(await page.evaluate(`(() => {
      const score = document.querySelector('.score-enlarge[open] .score-scroll');
      score.focus();
      score.scrollLeft = score.scrollWidth;
      return score.clientWidth > 0 && document.activeElement === score && score.scrollLeft > 0;
    })()`));
  }

  await open('008', 3);
  await page.click('input[value="stuck"]');
  await page.wait('[data-readiness-guidance] details > summary');
  assert.ok(!(await imageNames()).some((label) => /C4 quarter/.test(label)));
  await activateByKeyboard('[data-readiness-guidance] details > summary');
  await page.wait('[data-readiness-guidance] details[open] svg');
  assert.ok((await imageNames()).some((label) => /C4 quarter/.test(label)));
  await page.wait(step(3));

  await open('024', 2);
  assert.ok(await page.evaluate("document.querySelector('#lesson-step').innerText.includes('Use Measure 2 for your rhythm attempt')"));
  assert.ok(!(await imageNames()).some((label) => /C4 half/.test(label)));
  await activateByKeyboard('.score-reveal summary');
  await page.wait('.score-reveal[open] svg');
  assert.ok((await imageNames()).some((label) => /C4 half/.test(label)));
  await page.click('[data-step="4"]');
  await page.wait(step(4));
  assert.equal(await page.evaluate("document.querySelectorAll('.paired-score-figure .finger-label').length"), 12); // six normal and six enlarged

  await page.click('[data-step="5"]');
  await page.wait(step(5));
  await page.click('input[value="stuck"]');
  await page.wait('.recovery-choice summary');
  await page.evaluate(`[...document.querySelectorAll('.recovery-choice summary')].find(summary => summary.textContent.includes('lose the count')).click()`);
  const before = await read();
  await page.click('[data-revisit-session="017"]');
  await page.wait(active('017'));
  await page.click('[data-return-from-support]');
  await page.wait(active('024'));
  await page.wait(step(5));
  assert.deepEqual(await read(), before);
  assert.equal(await page.evaluate('document.documentElement.scrollWidth'), width);
  console.log(`PASS ${width}px — instructional accessible names, score scrolling, keyboard reveals and Stuck return`);
}

async function exercise(width) {
  const profile = await mkdtemp(join(tmpdir(), 'piano-progress-'));
  const chrome = spawn(chromePath, ['--headless', '--disable-gpu', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
    { stdio: 'ignore' });
  const stopped = new Promise((done) => {
    chrome.once('error', done);
    chrome.once('exit', done);
  });
  const sockets = [];
  try {
    const port = await waitFor(async () => {
      try { return parseInt(await readFile(join(profile, 'DevToolsActivePort'), 'utf8'), 10); } catch { return null; }
    }, 'Chrome debugger');
    const a = await tab(port, width, sockets);
    const b = await tab(port, width, sockets);
    const countWrites = `
      const beginTransaction = IDBDatabase.prototype.transaction;
      window.progressWrites = 0;
      IDBDatabase.prototype.transaction = function(name, mode) {
        if (name === ${objectStore} && mode === 'readwrite') window.progressWrites += 1;
        return beginTransaction.apply(this, arguments);
      };
    `;
    await Promise.all([a, b].map((page) => page.send('Page.addScriptToEvaluateOnNewDocument', { source: countWrites })));
    await a.load();
    await b.load();
    assert.equal(await a.evaluate('innerWidth'), width);
    const read = () => a.evaluate(readProgress);
    const observer = await tab(port, width, sockets);
    await observer.load();
    let reloadCount = 0;
    async function reloadCheck(check, description) {
      await observer.send('Page.reload');
      await waitFor(async () => {
        const saved = await observer.evaluate(readProgress);
        const resumed = await observer.evaluate('document.querySelector("[data-continue-learning]")?.dataset.continueLearning');
        return check(saved) && resumed === saved.currentSessionId;
      }, description);
      reloadCount += 1;
      console.log(`  ${width}px reload ${reloadCount} — ${description}`);
    }
    async function holdTransaction() {
      // Queue a request from each success event so the write scope stays open.
      // Both application writes begin before this test transaction releases it.
      await observer.evaluate(`void ${useDatabase('readwrite', `store => {
        window.transactionHeld = false;
        window.releaseProgressTransaction = false;
        function keepAlive() {
          const request = store.get(${recordKey});
          request.onsuccess = () => {
            window.transactionHeld = true;
            if (!window.releaseProgressTransaction) keepAlive();
          };
          return request;
        }
        return keepAlive();
      }`)}`);
      await waitFor(() => observer.evaluate('window.transactionHeld'), 'held IndexedDB write scope');
    }
    const count = (page) => page.evaluate('window.progressWrites');
    const queuedWrite = (page, before) => waitFor(async () => await count(page) > before, 'queued IndexedDB write');
    const releaseTransaction = () => observer.evaluate('window.releaseProgressTransaction = true');

    await a.click('[data-continue-learning="001"]');
    await b.click('[data-continue-learning="001"]');
    assert.equal(await a.evaluate('document.querySelectorAll("#session-list [data-session]").length'), 1);
    await a.click('[data-step="4"]');
    await a.wait(step(4));
    await a.click(field('understanding'));
    await a.click('input[value="stuck"]');
    await a.wait('.recovery-choice');
    await a.click('.recovery-choice summary');
    await a.click('[data-reinforcement]');
    await a.click('[data-continue-session]');
    await a.wait(active('002'));
    await b.click('#next-step');
    await b.wait(step(1));
    await reloadCheck((saved) => saved.currentSessionId === '002' && saved.sessions['001'].completed &&
      saved.sessions['001'].understanding && saved.sessions['001'].readiness === 'stuck' &&
      saved.sessions['001'].stepIndex === 1 && saved.reinforcementHistory.length === 1, 'stale tab preserves course, completion, reflection and support');

    await a.click('[data-session="001"]');
    await a.wait(active('001'));
    await a.click('[data-step="4"]');
    await b.click('[data-step="4"]');
    await a.wait(step(4));
    await b.wait(step(4));
    {
      const [beforeA, beforeB] = await Promise.all([count(a), count(b)]);
      await holdTransaction();
      await Promise.all([a.click(field('playing')), b.click(field('understanding'))]);
      await Promise.all([queuedWrite(a, beforeA), queuedWrite(b, beforeB)]);
      await releaseTransaction();
    }
    await waitFor(async () => (await read()).sessions['001'].playing && !(await read()).sessions['001'].understanding, 'disjoint writes');
    await reloadCheck((saved) => saved.sessions['001'].playing && !saved.sessions['001'].understanding, 'disjoint writes and explicit uncheck survive');

    await a.send('Page.bringToFront');
    await waitFor(() => a.evaluate(`!document.querySelector(${JSON.stringify(field('understanding'))}).checked`), 'resumed first tab sees unchecked reflection');
    await a.click(field('understanding'));
    await waitFor(async () => (await read()).sessions['001'].understanding, 'checked reflection');
    await b.send('Page.bringToFront');
    await waitFor(() => b.evaluate(`document.querySelector(${JSON.stringify(field('understanding'))}).checked`), 'resumed tab sees current reflection');
    {
      const [beforeA, beforeB] = await Promise.all([count(a), count(b)]);
      await holdTransaction();
      // Explicit changes to the same field are entered in a deliberate order.
      await a.evaluate(`(() => { const input = document.querySelector(${JSON.stringify(field('understanding'))}); input.checked = true; input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await queuedWrite(a, beforeA);
      await b.click(field('understanding'));
      await queuedWrite(b, beforeB);
      await releaseTransaction();
    }
    await waitFor(async () => !(await read()).sessions['001'].understanding, 'last explicit same-field change');
    await reloadCheck((saved) => !saved.sessions['001'].understanding && saved.sessions['001'].playing, 'last committed value wins only for that field');

    {
      const [beforeA, beforeB] = await Promise.all([count(a), count(b)]);
      await holdTransaction();
      await a.evaluate('window.confirm = () => true');
      await a.click('#reset-progress');
      await queuedWrite(a, beforeA);
      await b.click(field('playing'));
      await queuedWrite(b, beforeB);
      await releaseTransaction();
    }
    await b.wait('[data-continue-learning="001"]');
    await reloadCheck((saved) => saved.resetGeneration === 1 && saved.currentSessionId === '001' &&
      !saved.sessions['001'].completed && !saved.sessions['001'].playing && !saved.reinforcementHistory.length, 'queued old edit cannot resurrect data after Reset');

    await a.evaluate(`localStorage.setItem(${previousKey}, JSON.stringify({
      schemaVersion: 2, currentSessionId: '025',
      sessions: { '024': { completed: true, playing: true }, '025': { stepIndex: 1, readiness: 'practicing' } }
    })); ${useDatabase('readwrite', `store => store.delete(${recordKey})`)}`);
    await b.load();
    await b.click('[data-continue-learning="025"]');
    await b.wait(step(1));
    await b.click('#next-step');
    await b.wait(step(2));
    await reloadCheck((saved) => saved.currentSessionId === '025' && saved.sessions['024'].completed &&
      saved.sessions['024'].playing && saved.sessions['025'].readiness === 'practicing' &&
      saved.sessions['025'].stepIndex === 2, 'old Chapter 01/02 progress migrates intact');
    const migrated = await read();
    await a.evaluate(`localStorage.setItem(${previousKey}, JSON.stringify({ schemaVersion: 2, currentSessionId: '001' }))`);
    await reloadCheck((saved) => JSON.stringify(saved) === JSON.stringify(migrated), 'an old-format tab cannot overwrite the current record');


    const failure = await tab(port, width, sockets);
    await failure.send('Page.addScriptToEvaluateOnNewDocument', { source: `
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        if (this.name === ${objectStore} && key === ${recordKey}) throw new DOMException('Full', 'QuotaExceededError');
        return put.call(this, value, key);
      };
    ` });
    await failure.load();
    await failure.click('[data-continue-learning="025"]');
    await failure.click('#previous-step');
    await failure.wait(step(1));
    await failure.wait('#progress-save-status');
    await reloadCheck((saved) => saved.sessions['025'].stepIndex === 2, 'quota failure retains existing persistent record');
    console.log(`PASS ${width}px — stale tab, queued edits, explicit uncheck, resume, Reset, reload, v2 migration and storage failure with ${reloadCount} reload checks`);
    await exerciseLessons(b, read, width);
  } finally {
    for (const socket of sockets) socket.close();
    chrome.kill();
    await stopped;
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}

try {
  for (const width of [1280, 390]) await exercise(width);
} finally {
  server.close();
}
