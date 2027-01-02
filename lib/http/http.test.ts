/// <reference types="bun-types" />
import { afterEach, describe, expect, test } from 'bun:test';
import { outsideFetch } from './outsideFetch';
import { pageNumber, pageSize } from './pageSize';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

describe('outsideFetch', () => {
  test('gives up on a server that never answers', async () => {
    globalThis.fetch = ((_: string, init: RequestInit) => new Promise((_ok, no) => init.signal!.addEventListener('abort', () => no(init.signal!.reason)))) as unknown as typeof fetch;
    const alive = setInterval(() => {}, 20); // the mock holds no socket open, and the time limit alone does not keep Bun awake
    const t = Date.now();
    expect(await outsideFetch('https://slow.example/x', {}, 50)).toBeNull();
    expect(Date.now() - t).toBeLessThan(2000);
    clearInterval(alive);
  });
  test('an unreachable server is "no answer", not a crash', async () => {
    globalThis.fetch = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
    expect(await outsideFetch('https://down.example/x', {})).toBeNull();
  });
  test('an answer, even a refusal, is passed on', async () => {
    globalThis.fetch = (async () => new Response('no', { status: 400 })) as unknown as typeof fetch;
    expect((await outsideFetch('https://ok.example/x', {}))?.status).toBe(400);
  });
});

test('a request can never ask for everything', () => {
  const o = { usual: 50, most: 50 };
  expect([null, '20', '100000', '-1', '0', 'abc'].map((v) => pageSize(v, o))).toEqual([50, 20, 50, 50, 50, 50]);
  expect([null, '3', '-2', 'x'].map(pageNumber)).toEqual([1, 3, 1, 1]);
});
