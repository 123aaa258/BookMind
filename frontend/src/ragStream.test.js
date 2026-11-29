import { describe, expect, it, vi } from 'vitest';
import { createSseParser } from './ragStream.js';

function collect() {
  const events = [];
  const parser = createSseParser((event) => events.push(event));
  return { events, parser };
}

describe('createSseParser', () => {
  it('parses named events split across arbitrary chunk boundaries', () => {
    const { events, parser } = collect();
    parser.push('event: citations\ndata: [{"refNumber":1,');
    parser.push('"bookId":"b1"}]\n\nevent: delta\ndata: {"content":"根据书中第 3 页');
    parser.push(' [1]，"}\n\n');
    parser.flush();

    expect(events).toEqual([
      { event: 'citations', data: '[{"refNumber":1,"bookId":"b1"}]' },
      { event: 'delta', data: '{"content":"根据书中第 3 页 [1]，"}' }
    ]);
  });

  it('supports CRLF, comments and multi-line data fields', () => {
    const { events, parser } = collect();
    parser.push(': keep-alive\r\nevent: delta\r\ndata: 第一行\r\ndata: 第二行\r\n\r\n');
    parser.flush();

    expect(events).toEqual([{ event: 'delta', data: '第一行\n第二行' }]);
  });

  it('flushes a trailing block that never received a blank line', () => {
    const { events, parser } = collect();
    parser.push('event: done\ndata: {"model":"gpt-4o-mini"}');
    expect(events).toHaveLength(0);
    parser.flush();
    expect(events).toEqual([{ event: 'done', data: '{"model":"gpt-4o-mini"}' }]);
  });

  it('ignores heartbeat blocks without data', () => {
    const onEvent = vi.fn();
    const parser = createSseParser(onEvent);
    parser.push('event: ping\n\n');
    parser.flush();
    expect(onEvent).not.toHaveBeenCalled();
  });
});
