import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BILL_REQUEST_TTL_MS,
  billRequestKey,
  forgetBillRequest,
  recallBillRequest,
  rememberBillRequest,
} from './bill-request-store';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  } as Storage;
}

const KEY = billRequestKey('estikana', 'table-4');
const ID = '11111111-2222-4333-8444-555555555555';

describe('bill request persistence', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the accepted bill reachable after a reload', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    rememberBillRequest(KEY, ID, 1_000);
    expect(recallBillRequest(KEY, 1_000 + 60_000)).toBe(ID);
  });

  it('scopes the id per project and table so a new table starts clean', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    rememberBillRequest(billRequestKey('estikana', 'table-4'), ID, 1_000);
    expect(recallBillRequest(billRequestKey('estikana', 'table-5'), 1_000)).toBeNull();
    expect(recallBillRequest(billRequestKey('demo', 'table-4'), 1_000)).toBeNull();
  });

  it("forgets last night's bill instead of showing it on tonight's table", () => {
    vi.stubGlobal('localStorage', memoryStorage());
    rememberBillRequest(KEY, ID, 1_000);
    expect(recallBillRequest(KEY, 1_000 + BILL_REQUEST_TTL_MS + 1)).toBeNull();
  });

  it('rejects a corrupted or non-uuid value instead of firing a 400', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    globalThis.localStorage.setItem(KEY, 'not-json');
    expect(recallBillRequest(KEY, 1_000)).toBeNull();
    globalThis.localStorage.setItem(KEY, JSON.stringify({ id: 'nope', at: 1_000 }));
    expect(recallBillRequest(KEY, 1_000)).toBeNull();
  });

  it('survives storage that throws (Safari private mode)', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    });
    expect(() => rememberBillRequest(KEY, ID)).not.toThrow();
    expect(recallBillRequest(KEY)).toBeNull();
    expect(() => forgetBillRequest(KEY)).not.toThrow();
  });
});
