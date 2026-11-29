import React, { useCallback, useEffect, useRef, useState } from 'react';
import { deleteBook, getLibraryStatus, listBooks, scanLibrary, uploadBook } from './api.js';
import Icon from './Icon.jsx';

const ERROR_GUIDES = {
  UNSUPPORTED_FORMAT: '暂不支持该格式。上传 PDF 前，请确认 PDF 插件已安装并处于 ACTIVE 状态。',
  CORRUPTED_FILE: '文件无法解析，可能已经损坏。请检查文件完整性后重试。',
  ENCRYPTED_DOCUMENT: '暂不支持加密文档，请先移除文档密码后重试。'
};

function formatScanTime(value) {
  if (!value) return '尚未扫描';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function BookCard({ book, busy, onDelete, onOpen }) {
  const [coverFailed, setCoverFailed] = useState(false);
  return (
    <article className="book-card">
      <div className="book-cover">
        <span className="cover-monogram">{(book.title || '书').slice(0, 1)}</span>
        <span className="cover-caption">BOOKMIND</span>
        {book.hasCover && !coverFailed && <img src={`/api/books/${encodeURIComponent(book.id)}/cover`} alt={`《${book.title}》封面`} onError={() => setCoverFailed(true)} />}
      </div>
      <div className="book-info">
        <div className="book-meta"><span>{String(book.format).toUpperCase()}</span><span>{book.chapterCount} 章</span></div>
        <h3>{book.title}</h3>
        <p>{book.author || '未知作者'}</p>
        <div className="book-actions">
          <button className="read-button" type="button" onClick={() => onOpen?.(book)}>阅读</button>
          <button className="icon-button delete-button" type="button" aria-label={`删除《${book.title}》`} disabled={busy} onClick={() => onDelete(book)}><Icon name="trash" size={16} /></button>
        </div>
      </div>
    </article>
  );
}

export default function Bookshelf({ onOpenBook }) {
  const [books, setBooks] = useState([]);
  const [status, setStatus] = useState(null);
  const [format, setFormat] = useState('');
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState(null);
  const [diagnosticError, setDiagnosticError] = useState('');
  const [notice, setNotice] = useState('');
  const fileInput = useRef(null);
  const requestId = useRef(0);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await getLibraryStatus());
      setDiagnosticError('');
    } catch (err) {
      setDiagnosticError(err.message);
    }
  }, []);

  const refreshBooks = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const result = await listBooks({ format, query: appliedQuery });
      if (currentRequest === requestId.current) setBooks(Array.isArray(result) ? result : []);
    } catch (err) {
      if (currentRequest === requestId.current) setError(err);
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [format, appliedQuery]);

  useEffect(() => {
    refreshBooks();
    return () => { requestId.current += 1; };
  }, [refreshBooks]);

  useEffect(() => { refreshStatus(); }, [refreshStatus]);

  async function refreshAll() {
    await Promise.all([refreshBooks(), refreshStatus()]);
  }

  async function handleUpload(file) {
    if (!file) return;
    setNotice('');
    setError(null);
    if (!/\.(txt|pdf)$/i.test(file.name)) {
      setError(new Error('仅支持 TXT 或 PDF 文件。'));
      return;
    }
    if (file.size === 0) {
      setError(new Error('不能上传空文件。'));
      return;
    }
    setBusy('upload');
    try {
      const created = await uploadBook(file);
      setNotice(`《${created.title}》已添加到书架。`);
      await refreshAll();
    } catch (err) {
      setError(err);
    } finally {
      setBusy('');
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function handleScan() {
    setBusy('scan');
    setError(null);
    setNotice('');
    try {
      const result = await scanLibrary();
      setNotice(`扫描完成：检查 ${result.scannedCount} 个文件，已索引 ${result.indexedCount} 本书，移除 ${result.removedCount || 0} 本。`);
      await refreshAll();
    } catch (err) {
      setError(err);
    } finally {
      setBusy('');
    }
  }

  async function handleDelete(book) {
    if (!window.confirm(`确定从书架删除《${book.title}》吗？此操作会同时移除其检索索引。`)) return;
    setBusy(`delete-${book.id}`);
    setError(null);
    setNotice('');
    try {
      await deleteBook(book.id);
      setNotice(`《${book.title}》已从书架移除。`);
      await refreshAll();
    } catch (err) {
      setError(err);
    } finally {
      setBusy('');
    }
  }

  const failures = status?.failures || [];
  const hasFilters = Boolean(format || appliedQuery);

  return (
    <div className="bookshelf-view">
      <section className="shelf-heading">
        <div><span className="eyebrow">YOUR LIBRARY</span><h2>个人书架</h2><p>把本地书籍放在一处，安静阅读，随时检索。</p></div>
        <button className="secondary-button" type="button" disabled={Boolean(busy)} onClick={handleScan}><Icon name="scan" />{busy === 'scan' ? '正在扫描…' : '扫描书库'}</button>
      </section>

      <div className="shelf-layout">
        <section className="collection-panel" aria-label="书籍列表">
          <form className="shelf-toolbar" onSubmit={(event) => { event.preventDefault(); setAppliedQuery(query.trim()); }}>
            <label className="search-field"><Icon name="search" size={17} /><span className="sr-only">搜索书名或作者</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索书名或作者" /></label>
            <select aria-label="按格式筛选" value={format} onChange={(event) => setFormat(event.target.value)}><option value="">全部格式</option><option value="txt">TXT</option><option value="pdf">PDF</option></select>
            <button className="primary-button" type="submit">搜索</button>
            {hasFilters && <button className="text-button" type="button" onClick={() => { setQuery(''); setAppliedQuery(''); setFormat(''); }}>清除筛选</button>}
          </form>

          {notice && <div className="notice success" role="status"><Icon name="check" /><span>{notice}</span></div>}
          {error && <div className="notice error" role="alert"><Icon name="alert" /><div><strong>{error.code || '操作未完成'}</strong><p>{ERROR_GUIDES[error.code] || error.message}</p></div><button type="button" className="text-button" onClick={refreshBooks}>重试</button></div>}

          {loading ? <div className="book-grid" aria-label="正在加载书籍">{[1, 2, 3, 4].map((item) => <div className="book-card skeleton" key={item}><div className="book-cover" /><div className="skeleton-lines"><span /><span /><span /></div></div>)}</div> : books.length ? (
            <div className="book-grid">{books.map((book) => <BookCard key={book.id} book={book} busy={Boolean(busy)} onDelete={handleDelete} onOpen={onOpenBook} />)}</div>
          ) : !error && <div className="empty-state"><Icon name="book" size={34} /><h3>{hasFilters ? '没有匹配的书籍' : '书架还是空的'}</h3><p>{hasFilters ? '尝试更换关键词或格式。' : '上传一本 TXT 或 PDF，或者扫描本地书库目录。'}</p>{hasFilters && <button className="text-button" type="button" onClick={() => { setQuery(''); setAppliedQuery(''); setFormat(''); }}>查看全部书籍</button>}</div>}
        </section>

        <aside className="library-sidebar">
          <section className={`upload-panel ${dragging ? 'dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); if (!busy) handleUpload(event.dataTransfer.files[0]); }}>
            <Icon name="upload" size={25} />
            <h3>添加一本书</h3>
            <p>拖拽 TXT / PDF 到这里</p>
            <button className="secondary-button" type="button" disabled={Boolean(busy)} onClick={() => fileInput.current?.click()}>{busy === 'upload' ? '正在上传…' : '选择文件'}</button>
            <input ref={fileInput} className="sr-only" type="file" aria-label="选择要上传的 TXT 或 PDF 文件" accept=".txt,.pdf,text/plain,application/pdf" disabled={Boolean(busy)} onChange={(event) => handleUpload(event.target.files[0])} />
            <small>文件仅保存在你的本地书库</small>
          </section>

          <section className="library-status"><div className="status-title"><h3>书库概况</h3><span className="status-dot" /></div><dl><div><dt>藏书</dt><dd>{status?.bookCount ?? books.length} 本</dd></div><div><dt>诊断</dt><dd>{failures.length ? `${failures.length} 项异常` : '正常'}</dd></div></dl><p>上次扫描：{formatScanTime(status?.lastScanAt)}</p>{diagnosticError && <p className="diagnostic-error">状态获取失败：{diagnosticError}</p>}</section>

          {failures.length > 0 && <section className="failure-panel" aria-label="损坏文件诊断"><h3><Icon name="alert" />需要处理的文件</h3>{failures.map((failure, index) => <details key={`${failure.file}-${index}`}><summary><span>{failure.file}</span><strong>{failure.errorCode}</strong></summary><p>{failure.message}</p></details>)}</section>}
        </aside>
      </div>
    </div>
  );
}
