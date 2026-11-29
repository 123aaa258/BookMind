#!/usr/bin/env node
/**
 * 合并前真实后端联调验证（PR-F1 / F2 / F3 契约）。
 *
 * 前提：后端已启动（默认 http://localhost:8080），且已包含前端构建产物（可选）。
 * 用法：
 *   node scripts/verify-backend.mjs
 *   node scripts/verify-backend.mjs --base-url http://localhost:8080 --file ../samples/books/sample-oss-guide.txt
 *   node scripts/verify-backend.mjs --skip-llm --keep
 *
 * 退出码：0 全部通过（允许 WARN/SKIP）；1 存在失败步骤。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createSseParser } from '../src/ragStream.js';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

if (flag('--help') || flag('-h')) {
  console.log(`BookMind 合并前后端联调验证

选项：
  --base-url <url>     后端地址，默认 ${process.env.BOOKMIND_BASE_URL || 'http://localhost:8080'}
  --file <path>        上传一本真实书籍做验证（默认优先使用书库已有书籍，否则自动生成 TXT）
  --skip-llm           跳过真实模型作答，仅校验流式接口契约
  --keep               保留脚本创建的临时书籍
  --timeout <ms>       普通请求超时，默认 20000
  --stream-timeout <ms> 流式问答超时，默认 120000
  -h, --help           显示帮助`);
  process.exit(0);
}

const baseUrl = option('--base-url', process.env.BOOKMIND_BASE_URL || 'http://localhost:8080').replace(/\/+$/, '');
const uploadFile = option('--file', process.env.BOOKMIND_VERIFY_BOOK || '');
const skipLlm = flag('--skip-llm');
const keepBook = flag('--keep');
const timeoutMs = Number(option('--timeout', '20000'));
const streamTimeoutMs = Number(option('--stream-timeout', '120000'));

const results = [];
const state = { health: null, llmConfigured: false, book: null, chapters: [], synthetic: false, keyword: '' };

function line(status, name, detail) {
  const prefix = { PASS: '[PASS]', FAIL: '[FAIL]', WARN: '[WARN]', SKIP: '[SKIP]' }[status];
  console.log(`${prefix} ${name}${detail ? `\n       ${detail}` : ''}`);
  results.push({ status, name, detail });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function step(name, run) {
  try {
    const outcome = await run();
    if (outcome && typeof outcome === 'object' && outcome.status) line(outcome.status, name, outcome.detail);
    else line('PASS', name, outcome);
  } catch (error) {
    const cause = error.cause?.code || error.cause?.message;
    line('FAIL', name, `${error.message || String(error)}${cause ? `（${cause}）` : ''}`);
  }
}

function skip(name, reason) {
  line('SKIP', name, reason);
}

async function http(pathname, { timeout = timeoutMs, ...options } = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, { signal: AbortSignal.timeout(timeout), ...options });
  const text = await response.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { response, status: response.status, body, contentType: response.headers.get('content-type') || '' };
}

function errorDetail(response) {
  const payload = response.body;
  if (payload && typeof payload === 'object') {
    return `${response.status} ${payload.code || 'HTTP_ERROR'}: ${payload.message || ''}`.trim();
  }
  return `${response.status} ${String(payload || '').slice(0, 160)}`.trim();
}

async function uploadBook(buffer, fileName, mimeType) {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimeType }), fileName);
  return http('/api/books/upload', { method: 'POST', body: form });
}

function parseSseEvents(events) {
  return events.map(({ event, data }) => {
    try {
      return { event, data: data ? JSON.parse(data) : null };
    } catch {
      return { event, data };
    }
  });
}

async function readStream(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const events = [];
  const parser = createSseParser((event) => events.push(event));
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      parser.push(decoder.decode(value, { stream: true }));
    }
    parser.push(decoder.decode());
    parser.flush();
  } finally {
    reader.releaseLock();
  }
  return parseSseEvents(events);
}

function pickKeyword(content) {
  const compact = String(content || '').replace(/\s+/g, ' ').trim();
  return compact.slice(0, Math.min(8, Math.max(4, compact.length)));
}

async function searchKeyword(keyword) {
  const params = new URLSearchParams({ q: keyword, topK: '5' });
  if (state.book?.id) params.set('bookId', state.book.id);
  return http(`/api/rag/search?${params.toString()}`);
}

async function main() {
  console.log(`BookMind 后端联调验证 → ${baseUrl}（Node ${process.version}）\n`);

  await step('健康检查 GET /api/health', async () => {
    const response = await http('/api/health');
    assert(response.status === 200, `期望 200，实际 ${errorDetail(response)}`);
    const payload = response.body;
    assert(payload?.status === 'UP', `status 期望 UP，实际 ${payload?.status}`);
    assert(/^\d+\.\d+/.test(String(payload?.spiApiVersion)), `spiApiVersion 异常：${payload?.spiApiVersion}`);
    assert(typeof payload.llmConfigured === 'boolean', 'llmConfigured 必须为布尔值');
    state.health = payload;
    state.llmConfigured = payload.llmConfigured;
    return `SPI v${payload.spiApiVersion} · LLM ${payload.llmConfigured ? '已配置' : '未配置'} · model ${payload.llmModel || '-'}`;
  });

  if (!state.health) {
    console.error(`\n后端不可达：${baseUrl}\n请先启动 book-server（java -jar book-server/target/book-server-0.1.0-SNAPSHOT.jar）后重试。`);
    process.exit(1);
  }

  await step('书库状态 GET /api/library/status', async () => {
    const response = await http('/api/library/status');
    assert(response.status === 200, `期望 200，实际 ${errorDetail(response)}`);
    const payload = response.body;
    assert(Number.isInteger(payload?.bookCount) && payload.bookCount >= 0, 'bookCount 必须为非负整数');
    assert(Array.isArray(payload.failures), 'failures 必须为数组');
    return `藏书 ${payload.bookCount} 本 · 失败项 ${payload.failures.length}`;
  });

  await step('书库扫描 POST /api/library/scan', async () => {
    const response = await http('/api/library/scan', { method: 'POST', timeout: Math.max(timeoutMs, 60000) });
    assert(response.status === 200, `期望 200，实际 ${errorDetail(response)}`);
    const payload = response.body;
    assert(Number.isInteger(payload?.scannedCount), 'scannedCount 必须为整数');
    assert(Number.isInteger(payload?.indexedCount), 'indexedCount 必须为整数');
    assert(Number.isInteger(payload?.removedCount), 'removedCount 必须为整数');
    return `扫描 ${payload.scannedCount} · 索引 ${payload.indexedCount} · 移除 ${payload.removedCount} · 失败 ${payload.failures?.length ?? 0}`;
  });

  await step('准备验证书籍', async () => {
    if (uploadFile) {
      const absolute = path.resolve(uploadFile);
      const buffer = await readFile(absolute);
      const fileName = path.basename(absolute);
      const isPdf = /\.pdf$/i.test(fileName);
      const response = await uploadBook(buffer, fileName, isPdf ? 'application/pdf' : 'text/plain');
      assert(response.status === 201, `上传失败 ${errorDetail(response)}`);
      state.book = response.body;
      return `上传 ${fileName}（${(buffer.length / 1024).toFixed(1)} KB）→ 《${state.book.title}》id=${state.book.id}`;
    }

    const list = await http('/api/books');
    assert(list.status === 200, `书籍列表失败 ${errorDetail(list)}`);
    if (Array.isArray(list.body) && list.body.length) {
      state.book = list.body.find((item) => item.chapterCount > 0) || list.body[0];
      return `复用书库已有书籍《${state.book.title}》id=${state.book.id}`;
    }

    const marker = `BMF3MARKER${Date.now()}`;
    const text = [
      '第一章 联调验证',
      '',
      `本段包含唯一标记 ${marker}，用于验证本地检索、引用定位与阅读器跳转。`,
      '',
      '第二章 引用核对',
      '',
      '引用编号必须与原文片段一一对应，禁止模型凭空编造。',
      ''
    ].join('\n');
    const response = await uploadBook(new TextEncoder().encode(text), `bookmind-verify-${Date.now()}.txt`, 'text/plain');
    assert(response.status === 201, `自动生成书籍上传失败 ${errorDetail(response)}`);
    state.book = response.body;
    state.synthetic = true;
    state.keyword = marker;
    return `自动生成并上传《${state.book.title}》id=${state.book.id}（结束时会自动删除）`;
  });

  await step('书籍详情 GET /api/books/{id}', async () => {
    assert(state.book, '缺少可用书籍，前置步骤失败');
    const response = await http(`/api/books/${encodeURIComponent(state.book.id)}`);
    assert(response.status === 200, `期望 200，实际 ${errorDetail(response)}`);
    const payload = response.body;
    assert(payload.id === state.book.id, 'id 与列表不一致');
    assert(payload.title && payload.chapterCount >= 1, 'title/chapterCount 异常');
    assert(typeof payload.hasCover === 'boolean', 'hasCover 必须为布尔值');
    state.book = payload;
    return `《${payload.title}》· ${String(payload.format).toUpperCase()} · ${payload.chapterCount} 章 · 封面 ${payload.hasCover ? '有' : '无'}`;
  });

  await step('章节目录 GET /api/books/{id}/chapters', async () => {
    assert(state.book, '缺少可用书籍，前置步骤失败');
    const response = await http(`/api/books/${encodeURIComponent(state.book.id)}/chapters`);
    assert(response.status === 200, `期望 200，实际 ${errorDetail(response)}`);
    const list = response.body;
    assert(Array.isArray(list) && list.length > 0, '目录必须为非空数组');
    list.forEach((chapter, index) => {
      assert(chapter.index === index, `第 ${index} 章 index 期望 ${index}，实际 ${chapter.index}`);
      assert(chapter.title && chapter.locator, `第 ${index} 章缺少 title 或 locator`);
    });
    state.chapters = list;
    return `${list.length} 章 · 首章 ${list[0].locator} · 末章 ${list[list.length - 1].locator}`;
  });

  await step('章节正文 GET /api/books/{id}/chapters/0', async () => {
    assert(state.book && state.chapters.length, '缺少目录，前置步骤失败');
    const response = await http(`/api/books/${encodeURIComponent(state.book.id)}/chapters/0`);
    assert(response.status === 200, `期望 200，实际 ${errorDetail(response)}`);
    const payload = response.body;
    assert(payload.index === 0, `index 期望 0，实际 ${payload.index}`);
    assert(payload.locator === state.chapters[0].locator, '正文 locator 与目录不一致');
    assert(String(payload.content || '').trim().length > 0, '正文内容为空');
    state.keyword = state.keyword || pickKeyword(payload.content);
    return `${payload.locator} · ${String(payload.title)} · ${payload.content.length} 字符 · 检索关键词「${state.keyword}」`;
  });

  await step('封面 GET /api/books/{id}/cover', async () => {
    assert(state.book, '缺少可用书籍，前置步骤失败');
    if (!state.book.hasCover) return { status: 'SKIP', detail: '本书无封面，跳过封面接口校验' };
    const response = await fetch(`${baseUrl}/api/books/${encodeURIComponent(state.book.id)}/cover`, { signal: AbortSignal.timeout(timeoutMs) });
    const contentType = response.headers.get('content-type') || '';
    assert(response.status === 200, `期望 200，实际 ${response.status}`);
    assert(contentType.startsWith('image/'), `Content-Type 期望 image/*，实际 ${contentType}`);
    return `${contentType} · ${(await response.arrayBuffer()).byteLength} 字节`;
  });

  await step('本地检索 GET /api/rag/search', async () => {
    assert(state.book && state.keyword, '缺少书籍或关键词，前置步骤失败');
    const attempts = [state.keyword, state.keyword.slice(0, 4)].filter((value, index, list) => value && list.indexOf(value) === index);
    let lastResponse = null;
    let hits = [];
    let used = '';
    for (const keyword of attempts) {
      lastResponse = await searchKeyword(keyword);
      assert(lastResponse.status === 200, `检索失败 ${errorDetail(lastResponse)}`);
      hits = Array.isArray(lastResponse.body) ? lastResponse.body : [];
      used = keyword;
      if (hits.length) break;
    }
    assert(hits.length > 0, `关键词「${attempts.join('/')}」均未命中任何原文证据`);

    const locators = new Set(state.chapters.map((chapter) => chapter.locator));
    hits.forEach((hit, index) => {
      assert(hit.bookId === state.book.id, `第 ${index} 条命中 bookId 越界：${hit.bookId}`);
      assert(hit.snippet && hit.locator, `第 ${index} 条命中缺少 snippet 或 locator`);
      assert(locators.has(hit.locator), `第 ${index} 条命中 locator「${hit.locator}」不在章节目录中，阅读器将无法跳转`);
    });
    return `命中 ${hits.length} 条（关键词「${used}」）· 首条 ${hits[0].locator} · score ${Number(hits[0].score).toFixed(2)}`;
  });

  await step('流式问答 POST /api/rag/ask/stream', async () => {
    assert(state.book && state.keyword, '缺少书籍或关键词，前置步骤失败');
    const question = `根据原文，「${state.keyword}」出现在哪一章？请引用原文作答。`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), streamTimeoutMs);
    let response;
    try {
      response = await fetch(`${baseUrl}/api/rag/ask/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({ question, bookId: state.book.id, topK: 5, history: [] }),
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }

    if (!state.llmConfigured || skipLlm) {
      if (response.status >= 400) {
        const payload = await response.json().catch(() => null);
        assert(payload?.code === 'LLM_NOT_CONFIGURED', `未配置 Key 时期望 LLM_NOT_CONFIGURED，实际 ${response.status} ${payload?.code || ''}`);
        return `未配置模型 Key：已按契约返回 ${response.status} LLM_NOT_CONFIGURED（前端会展示配置引导）`;
      }
      const events = await readStream(response);
      const errorEvent = events.find((item) => item.event === 'error');
      assert(errorEvent, '未配置 Key 时既没有 HTTP 错误，也没有 error 事件');
      assert(errorEvent.data?.code === 'LLM_NOT_CONFIGURED', `error 事件期望 LLM_NOT_CONFIGURED，实际 ${errorEvent.data?.code}`);
      return '未配置模型 Key：已按契约在流内返回 error/LLM_NOT_CONFIGURED';
    }

    if (response.status !== 200) {
      const detail = await response.text().catch(() => '');
      throw new Error(`建流失败 ${response.status} ${detail.slice(0, 200)}`.trim());
    }
    const events = await readStream(response);
    const citations = events.find((item) => item.event === 'citations')?.data || [];
    const deltas = events.filter((item) => item.event === 'delta').map((item) => item.data?.content || '').join('');
    const done = events.find((item) => item.event === 'done');
    const failure = events.find((item) => item.event === 'error');

    assert(!failure, `流内 error 事件：${failure?.data?.code} ${failure?.data?.message || ''}`);
    assert(citations.length > 0, '未返回任何 citations，前端引用区将为空');
    assert(deltas.trim().length > 0, '未收到任何 delta 文本');
    assert(done, '未收到 done 事件（模型名与完成态无法确认）');

    const locators = new Set(state.chapters.map((chapter) => chapter.locator));
    citations.forEach((citation, index) => {
      assert(citation.refNumber === index + 1, `第 ${index} 条引用 refNumber 期望 ${index + 1}，实际 ${citation.refNumber}`);
      assert(citation.bookId === state.book.id, `第 ${index} 条引用 bookId 越界：${citation.bookId}`);
      assert(citation.excerpt, `第 ${index} 条引用缺少 excerpt`);
      assert(locators.has(citation.locator), `第 ${index} 条引用 locator「${citation.locator}」不在章节目录中，阅读器将无法跳转`);
    });
    return `引用 ${citations.length} 条 · 回答 ${deltas.length} 字符 · model ${done.data?.model || '-'} · 首个 locator ${citations[0].locator}`;
  });

  await step('前端静态资源 GET /', async () => {
    const response = await fetch(`${baseUrl}/`, { signal: AbortSignal.timeout(timeoutMs) });
    const contentType = response.headers.get('content-type') || '';
    const html = await response.text();
    if (response.status === 404) {
      return { status: 'WARN', detail: '后端未内置前端产物（开发期可用 npm run dev 联调）' };
    }
    assert(response.status === 200, `期望 200，实际 ${response.status}`);
    assert(html.includes('BookMind'), '首页 HTML 未包含 BookMind 标识');
    assert(contentType.includes('text/html'), `Content-Type 期望 text/html，实际 ${contentType}`);
    return `已内置前端首页（${html.length} 字节）`;
  });

  if (state.synthetic && state.book && !keepBook) {
    await step('清理临时书籍 DELETE /api/books/{id}', async () => {
      const response = await http(`/api/books/${encodeURIComponent(state.book.id)}`, { method: 'DELETE' });
      assert(response.status === 204, `期望 204，实际 ${errorDetail(response)}`);
      const after = await http(`/api/books/${encodeURIComponent(state.book.id)}`);
      assert(after.status === 404, `删除后仍可访问，期望 404，实际 ${after.status}`);
      return `已删除临时书籍并确认 404`;
    });
  } else if (state.synthetic) {
    line('WARN', '清理临时书籍', `--keep 已启用，保留 id=${state.book.id} 供人工检查`);
  }

  const count = (status) => results.filter((item) => item.status === status).length;
  const failed = count('FAIL');
  console.log(`\n汇总：通过 ${count('PASS')} · 失败 ${failed} · 警告 ${count('WARN')} · 跳过 ${count('SKIP')}`);
  if (state.book) console.log(`验证书籍：${state.book.id}《${state.book.title}》${keepBook ? '（已保留）' : ''}`);
  if (!state.llmConfigured) console.log('提示：设置 BOOKMIND_LLM_API_KEY 后重跑本脚本，可验证真实流式回答与引用一致性。');
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error(`\n脚本异常终止：${error.message}`);
  process.exit(1);
});
