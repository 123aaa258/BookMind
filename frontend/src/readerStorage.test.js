import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readReaderPosition, writeReaderPosition } from './readerStorage.js';

describe('readerStorage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('keeps progress and bookmarks separate for each book', () => {
    writeReaderPosition('book-1', { chapterIndex: 2, scrollTop: 320 });
    writeReaderPosition('book-1', { chapterIndex: 1, scrollTop: 80 }, 'bookmark');
    writeReaderPosition('book-2', { chapterIndex: 4, scrollTop: 20 });

    expect(readReaderPosition('book-1')).toEqual({ chapterIndex: 2, scrollTop: 320 });
    expect(readReaderPosition('book-1', 'bookmark')).toEqual({ chapterIndex: 1, scrollTop: 80 });
    expect(readReaderPosition('book-2')).toEqual({ chapterIndex: 4, scrollTop: 20 });
  });

  it('rejects malformed positions and clamps invalid scroll offsets', () => {
    localStorage.setItem('bookmind:reader:progress:bad-json', '{');
    localStorage.setItem('bookmind:reader:progress:bad-chapter', JSON.stringify({ chapterIndex: -1, scrollTop: 10 }));
    localStorage.setItem('bookmind:reader:progress:negative-scroll', JSON.stringify({ chapterIndex: 0, scrollTop: -10 }));

    expect(readReaderPosition('bad-json')).toBeNull();
    expect(readReaderPosition('bad-chapter')).toBeNull();
    expect(readReaderPosition('negative-scroll')).toEqual({ chapterIndex: 0, scrollTop: 0 });
    expect(readReaderPosition('missing')).toBeNull();
  });

  it('does not interrupt reading when storage is unavailable', () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('blocked'); });

    expect(() => writeReaderPosition('book-1', { chapterIndex: 0, scrollTop: 0 })).not.toThrow();
    expect(readReaderPosition('book-1')).toBeNull();
  });
});
