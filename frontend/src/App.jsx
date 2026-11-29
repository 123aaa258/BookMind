import React, { useEffect, useState } from 'react';
import Bookshelf from './Bookshelf.jsx';
import Companion from './Companion.jsx';
import Plugins from './Plugins.jsx';
import Reader from './Reader.jsx';

const NAV_TABS = [
  { id: 'shelf', label: '书架' },
  { id: 'reader', label: '阅读器' },
  { id: 'companion', label: 'AI 伴读' },
  { id: 'plugins', label: '插件管理' }
];

function citationKeyword(excerpt) {
  const compact = String(excerpt || '').replace(/\s+/g, ' ').replace(/^[\s.…]+|[\s.…]+$/g, '');
  return compact.length > 24 ? compact.slice(0, 24) : compact;
}

export default function App() {
  const [activeTab, setActiveTab] = useState('shelf');
  const [selectedBook, setSelectedBook] = useState(null);
  const [readerTarget, setReaderTarget] = useState(null);
  const [health, setHealth] = useState({ status: 'CHECKING', spiApiVersion: '-', llmConfigured: false });

  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data) => {
        if (!cancelled) setHealth(data);
      })
      .catch(() => {
        if (!cancelled) setHealth({ status: 'OFFLINE', spiApiVersion: '-', llmConfigured: false });
      });
    return () => { cancelled = true; };
  }, []);

  function openBook(book) {
    setSelectedBook(book);
    setReaderTarget(null);
    setActiveTab('reader');
  }

  function openCitation(citation) {
    if (!citation?.bookId) return;
    setSelectedBook({ id: citation.bookId, title: citation.bookTitle || '未命名书籍' });
    setReaderTarget({ locator: citation.locator, keyword: citationKeyword(citation.excerpt) });
    setActiveTab('reader');
  }

  return (
    <div className="bm-shell">
      <header className="bm-header">
        <div className="bm-brand"><img src="/logo.png" alt="BookMind logo" className="bm-logo" /><div><h1>BookMind</h1><p>本地书库与 AI 伴读</p></div></div>
        <nav className="bm-nav" aria-label="主导航">{NAV_TABS.map((tab) => <button key={tab.id} type="button" aria-current={activeTab === tab.id ? 'page' : undefined} className={activeTab === tab.id ? 'bm-tab active' : 'bm-tab'} onClick={() => setActiveTab(tab.id)}>{tab.label}</button>)}</nav>
        <div className="bm-status" data-testid="health-badge"><span className={`health-dot ${health.status === 'UP' ? 'online' : ''}`} /><span>后端状态: <strong>{health.status}</strong> · SPI v{health.spiApiVersion}</span></div>
      </header>

      <main className="bm-main">
        {activeTab === 'shelf' && <Bookshelf onOpenBook={openBook} />}
        {activeTab === 'reader' && <Reader key={`${selectedBook?.id || 'none'}:${readerTarget?.locator || ''}:${readerTarget?.keyword || ''}`} book={selectedBook} target={readerTarget} onBackToShelf={() => setActiveTab('shelf')} />}
        <div className={activeTab === 'companion' ? 'tab-panel' : 'tab-panel tab-panel-hidden'}>
          <Companion onOpenCitation={openCitation} />
        </div>
        {activeTab === 'plugins' && <Plugins />}
      </main>
    </div>
  );
}
