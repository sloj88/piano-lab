import assert from 'node:assert/strict';
import { PREVIOUS_SESSION_PROGRESS_KEY } from '../js/session-progress.js';
import { objectStore, readProgress, recordKey, useDatabase, waitFor, withBrowser } from '../test-support/browser.js';
import { active, step, field } from '../test-support/browser-navigation.js';

const previousKey = JSON.stringify(PREVIOUS_SESSION_PROGRESS_KEY);

for (const width of [1280, 390]) {
  await withBrowser(width, async ({ tab }) => {
    const a = await tab();
    const b = await tab();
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
    const observer = await tab();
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

    assert.equal(await read(), undefined, 'a new browser profile must have no progress record');
    assert.deepEqual(await a.evaluate("[...document.querySelectorAll('[data-home-session]')].map(node => node.dataset.homeSession)"), ['001']);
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
    assert.deepEqual(await a.evaluate("[...document.querySelectorAll('#session-list [data-session]')].map(node => node.dataset.session)"),
      ['001', '002']);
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


    const failure = await tab();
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
  });
}
