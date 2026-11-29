import assert from 'node:assert/strict';

export const active = (id) => `[data-session="${id}"][aria-current="page"]`;
export const step = (index) => `[data-step="${index}"][aria-current="step"]`;
export const field = (name) => `[data-session-assessment="${name}"]`;

export async function openSession(page, id) {
  await page.click('[data-return-home]');
  const button = `[data-home-session="${id}"]`;
  const collapsed = await page.evaluate(`document.querySelector(${JSON.stringify(button)})?.closest('.chapter-panel[hidden]')?.id`);
  if (collapsed) await page.click(`[aria-controls="${collapsed}"]`);
  await page.click(button);
  await page.wait(active(id));
}

export async function openStep(page, index) {
  await page.click(`[data-step="${index}"]`);
  await page.wait(step(index));
}

export async function imageNames(page) {
  const { nodes } = await page.send('Accessibility.getFullAXTree');
  return nodes.filter((node) => !node.ignored && node.role?.value === 'image').map((node) => node.name?.value);
}

export async function activateByKeyboard(page, selector) {
  await page.wait(selector);
  await page.evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
  assert.ok(await page.evaluate(`document.activeElement.matches(${JSON.stringify(selector)})`));
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter',
    windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r' });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
}
