/// <reference types="bun-types" />
import { expect, test } from 'bun:test';
import { picturesReady } from './printWhenReady';

const pic = (complete: boolean) => {
  const handlers: Record<string, () => void> = {};
  return { complete, naturalWidth: complete ? 10 : 0, addEventListener: (t: string, f: () => void) => { handlers[t] = f; }, fire: (t: string) => handlers[t]?.() };
};

test('prints at once when every picture is already there', async () => {
  await picturesReady([pic(true), pic(true)]);
});

test('waits for the logo to load before printing', async () => {
  const logo = pic(false);
  let done = false;
  const p = picturesReady([pic(true), logo], 5000, () => 0).then(() => { done = true; });
  await Promise.resolve();
  expect(done).toBe(false);
  logo.fire('load');
  await p;
  expect(done).toBe(true);
});

test('a broken picture never stops the print', async () => {
  const broken = pic(false);
  const p = picturesReady([broken], 5000, () => 0);
  broken.fire('error');
  await p;
});

test('gives up waiting after the time limit', async () => {
  let timer: (() => void) | null = null;
  const p = picturesReady([pic(false)], 5000, (f) => { timer = f; return 0; });
  (timer as unknown as () => void)();
  await p;
});
