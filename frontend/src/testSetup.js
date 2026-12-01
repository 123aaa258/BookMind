import '@testing-library/jest-dom';

if (typeof globalThis.localStorage === 'undefined') {
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      clear: () => values.clear(),
      getItem: (key) => values.has(String(key)) ? values.get(String(key)) : null,
      key: (index) => Array.from(values.keys())[index] || null,
      get length() { return values.size; },
      removeItem: (key) => values.delete(String(key)),
      setItem: (key, value) => values.set(String(key), String(value))
    }
  });
}
