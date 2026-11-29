const KEYS = {
  progress: 'bookmind:reader:progress:',
  bookmark: 'bookmind:reader:bookmark:'
};

export function readReaderPosition(bookId, kind = 'progress') {
  try {
    const value = JSON.parse(localStorage.getItem(`${KEYS[kind]}${bookId}`));
    if (!value || !Number.isInteger(value.chapterIndex) || value.chapterIndex < 0) return null;
    return { chapterIndex: value.chapterIndex, scrollTop: Math.max(0, Number(value.scrollTop) || 0) };
  } catch {
    return null;
  }
}

export function writeReaderPosition(bookId, position, kind = 'progress') {
  try {
    localStorage.setItem(`${KEYS[kind]}${bookId}`, JSON.stringify(position));
  } catch {
    // Storage restrictions must not interrupt reading.
  }
}
