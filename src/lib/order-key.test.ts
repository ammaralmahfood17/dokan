import { afterEach, describe, expect, it, vi } from 'vitest';
import { orderKeyStorageName, readOrderKey, writeOrderKey, clearOrderKey } from './order-key';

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

const NAME = orderKeyStorageName('estikana', 'table-4');

describe('order key persistence', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps a valid uuid across reads (the reload case)', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    const key = '22222222-2222-4222-8222-222222222222';
    writeOrderKey(NAME, key);
    expect(readOrderKey(NAME)).toBe(key);
    clearOrderKey(NAME);
    expect(readOrderKey(NAME)).toBeNull();
  });

  it('drops a corrupted value instead of sending a 400', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    localStorage.setItem(NAME, 'not-a-uuid');
    expect(readOrderKey(NAME)).toBeNull();
  });

  it('scopes the key by project and table', () => {
    expect(orderKeyStorageName('a', 't1')).not.toBe(orderKeyStorageName('a', 't2'));
    expect(orderKeyStorageName('a', 't1')).not.toBe(orderKeyStorageName('b', 't1'));
  });

  it('survives blocked storage without throwing', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    });
    expect(() => writeOrderKey(NAME, '22222222-2222-4222-8222-222222222222')).not.toThrow();
    expect(readOrderKey(NAME)).toBeNull();
    expect(() => clearOrderKey(NAME)).not.toThrow();
  });
});
