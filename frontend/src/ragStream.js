/**
 * Incremental parser for Server-Sent Events (SSE) used by POST /api/rag/ask/stream.
 * Chunks may split anywhere, so events are only dispatched once a full block arrives.
 */
export function createSseParser(onEvent) {
  let buffer = '';

  function parseBlock(block) {
    if (!block) return;
    let event = 'message';
    const data = [];
    block.split(/\r\n|\n|\r/).forEach((line) => {
      if (!line || line.startsWith(':')) return;
      const colon = line.indexOf(':');
      const field = colon === -1 ? line : line.slice(0, colon);
      let value = colon === -1 ? '' : line.slice(colon + 1);
      if (value.startsWith(' ')) value = value.slice(1);
      if (field === 'event') event = value;
      else if (field === 'data') data.push(value);
    });
    if (data.length) onEvent({ event, data: data.join('\n') });
  }

  return {
    push(chunk) {
      buffer += String(chunk ?? '');
      const separator = /\r\n\r\n|\n\n|\r\r/;
      let match = separator.exec(buffer);
      while (match) {
        parseBlock(buffer.slice(0, match.index));
        buffer = buffer.slice(match.index + match[0].length);
        match = separator.exec(buffer);
      }
    },
    flush() {
      parseBlock(buffer);
      buffer = '';
    }
  };
}
