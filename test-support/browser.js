import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { PROGRESS_DATABASE, PROGRESS_RECORD, PROGRESS_STORE } from '../js/progress-database.js';

const chromePath = process.env.CHROME_BIN ?? (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : 'chromium');
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const contentTypes = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wav': 'audio/wav',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2'
};

export async function withBrowser(width, run, { overrides = new Map() } = {}) {
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    if (path === '/__fixture__') {
      response.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Disposable progress fixture</title>');
      return;
    }
    if (path === '/favicon.ico') {
      response.writeHead(204).end();
      return;
    }
    const file = resolve(root, '.' + path);
    const type = contentTypes[extname(file)];
    if (!file.startsWith(root + sep) || !type || !/^\/(?:index\.html$|js\/|css\/|assets\/)/.test(path)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const data = overrides.get(path) ?? await readFile(file);
      response.writeHead(200, { 'Content-Type': type }).end(data);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', done);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const profile = await mkdtemp(join(tmpdir(), 'piano-regression-'));
  const chrome = spawn(chromePath, ['--headless', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--mute-audio', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
    { stdio: 'ignore' });
  let launchError;
  const stopped = new Promise((done) => {
    chrome.once('error', (error) => { launchError = error; done(); });
    chrome.once('exit', done);
  });
  const sockets = [];
  try {
    const port = await waitFor(async () => {
      if (launchError) throw new Error(`Could not start Chrome at ${chromePath}`, { cause: launchError });
      try { return parseInt(await readFile(join(profile, 'DevToolsActivePort'), 'utf8'), 10); } catch { return null; }
    }, 'Chrome debugger');
    await run({ tab: () => openTab(port, width, sockets, origin), origin });
  } finally {
    for (const socket of sockets) socket.close();
    chrome.kill();
    await stopped;
    await new Promise((done) => server.close(done));
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}

export async function waitFor(attempt, description) {
  for (let tries = 0; tries < 200; tries += 1) {
    const value = await attempt();
    if (value) return value;
    await delay(50);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function openTab(port, width, sockets, origin) {
  const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' }).then((response) => response.json());
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  sockets.push(socket);
  await new Promise((done, reject) => {
    socket.addEventListener('open', done, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let sequence = 0;
  const errors = [];
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data);
    if (method === 'Runtime.exceptionThrown') {
      errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    }
    if (method === 'Network.responseReceived' && params.response.status >= 400 && params.response.url.startsWith(origin + '/')) {
      errors.push(`HTTP ${params.response.status} ${params.response.url}`);
    }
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
  async function navigate(path) {
    if (!['/index.html', '/__fixture__'].includes(path)) throw new Error(`Unexpected test page ${path}`);
    const result = await send('Page.navigate', { url: origin + path });
    if (result.errorText) throw new Error(result.errorText);
    await waitFor(() => evaluate(`location.href === ${JSON.stringify(origin + path)} && document.readyState === 'complete'`), path);
  }
  async function load() {
    await navigate('/index.html');
    await wait('[data-continue-learning]');
  }
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  return { evaluate, send, load, navigate, click, wait, errors, origin };
}

const databaseName = JSON.stringify(PROGRESS_DATABASE);
export const objectStore = JSON.stringify(PROGRESS_STORE);
export const recordKey = JSON.stringify(PROGRESS_RECORD);
export const useDatabase = (mode, run) => `new Promise((resolve, reject) => {
  const connection = indexedDB.open(${databaseName}, 1);
  connection.onupgradeneeded = () => connection.result.createObjectStore(${objectStore});
  connection.onerror = () => reject(connection.error);
  connection.onsuccess = () => {
    const database = connection.result;
    const transaction = database.transaction(${objectStore}, ${JSON.stringify(mode)});
    const request = (${run})(transaction.objectStore(${objectStore}));
    transaction.onabort = () => { database.close(); reject(transaction.error); };
    transaction.oncomplete = () => { database.close(); resolve(request.result); };
  };
})`;
export const readProgress = useDatabase('readonly', `store => store.get(${recordKey})`);
