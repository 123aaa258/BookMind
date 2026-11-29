import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Bookshelf from './Bookshelf.jsx';
import { deleteBook, getLibraryStatus, listBooks, scanLibrary, uploadBook } from './api.js';

vi.mock('./api.js', () => ({
  listBooks: vi.fn(),
  uploadBook: vi.fn(),
  deleteBook: vi.fn(),
  scanLibrary: vi.fn(),
  getLibraryStatus: vi.fn()
}));

const BOOK = { id: 'book-1', title: '分布式系统导论', author: '王五', format: 'txt', chapterCount: 12, hasCover: false };
const EMPTY_STATUS = { bookCount: 0, lastScanAt: null, failures: [] };

describe('Bookshelf', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listBooks.mockResolvedValue([]);
    getLibraryStatus.mockResolvedValue(EMPTY_STATUS);
    window.confirm = vi.fn(() => true);
  });

  it('renders book metadata, library totals and corrupted-file diagnostics', async () => {
    listBooks.mockResolvedValue([BOOK]);
    getLibraryStatus.mockResolvedValue({
      bookCount: 1,
      lastScanAt: '2026-11-27T08:00:00Z',
      failures: [{ file: 'broken.pdf', errorCode: 'CORRUPTED_FILE', message: '文件头无效' }]
    });
    render(<Bookshelf />);

    expect(await screen.findByRole('heading', { name: BOOK.title })).toBeInTheDocument();
    expect(screen.getByText('王五')).toBeInTheDocument();
    expect(screen.getByText('12 章')).toBeInTheDocument();
    expect(screen.getByText('1 本')).toBeInTheDocument();
    expect(screen.getByText('broken.pdf')).toBeInTheDocument();
    expect(screen.getByText('CORRUPTED_FILE')).toBeInTheDocument();
  });

  it('opens the selected book in the reader', async () => {
    listBooks.mockResolvedValue([BOOK]);
    const onOpenBook = vi.fn();
    render(<Bookshelf onOpenBook={onOpenBook} />);

    fireEvent.click(await screen.findByRole('button', { name: '阅读', exact: true }));

    expect(onOpenBook).toHaveBeenCalledWith(BOOK);
  });

  it('delegates keyword and format filters to the books API', async () => {
    render(<Bookshelf />);
    await waitFor(() => expect(listBooks).toHaveBeenCalled());
    fireEvent.change(screen.getByPlaceholderText('搜索书名或作者'), { target: { value: ' 分布式 ' } });
    fireEvent.change(screen.getByLabelText('按格式筛选'), { target: { value: 'txt' } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));

    await waitFor(() => expect(listBooks).toHaveBeenLastCalledWith({ format: 'txt', query: '分布式' }));
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }));
    await waitFor(() => expect(listBooks).toHaveBeenLastCalledWith({ format: '', query: '' }));
  });

  it('shows an actionable empty state', async () => {
    render(<Bookshelf />);
    expect(await screen.findByText('书架还是空的')).toBeInTheDocument();
    expect(screen.getByText(/上传一本 TXT 或 PDF/)).toBeInTheDocument();
  });

  it('uploads a selected TXT file and refreshes the shelf', async () => {
    listBooks.mockResolvedValueOnce([]).mockResolvedValue([BOOK]);
    uploadBook.mockResolvedValue(BOOK);
    render(<Bookshelf />);
    await screen.findByText('书架还是空的');
    const file = new File(['第一章 内容'], 'demo.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByLabelText('选择要上传的 TXT 或 PDF 文件'), { target: { files: [file] } });

    expect(await screen.findByText('《分布式系统导论》已添加到书架。')).toBeInTheDocument();
    expect(uploadBook).toHaveBeenCalledWith(file);
    expect(await screen.findByRole('heading', { name: BOOK.title })).toBeInTheDocument();
  });

  it('accepts drag-and-drop uploads', async () => {
    uploadBook.mockResolvedValue(BOOK);
    render(<Bookshelf />);
    await screen.findByText('书架还是空的');
    const file = new File(['%PDF-1.4'], 'demo.pdf', { type: 'application/pdf' });
    fireEvent.drop(screen.getByText('添加一本书').closest('.upload-panel'), { dataTransfer: { files: [file] } });
    await waitFor(() => expect(uploadBook).toHaveBeenCalledWith(file));
  });

  it('rejects unsupported local file types before upload', async () => {
    render(<Bookshelf />);
    await screen.findByText('书架还是空的');
    const file = new File(['epub'], 'demo.epub');
    fireEvent.change(screen.getByLabelText('选择要上传的 TXT 或 PDF 文件'), { target: { files: [file] } });
    expect(await screen.findByText('仅支持 TXT 或 PDF 文件。')).toBeInTheDocument();
    expect(uploadBook).not.toHaveBeenCalled();
  });

  it('explains plugin-related upload failures', async () => {
    uploadBook.mockRejectedValue({ code: 'UNSUPPORTED_FORMAT', message: 'PDF plugin unavailable' });
    render(<Bookshelf />);
    await screen.findByText('书架还是空的');
    const file = new File(['%PDF-1.4'], 'demo.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('选择要上传的 TXT 或 PDF 文件'), { target: { files: [file] } });

    expect(await screen.findByText(/请确认 PDF 插件已安装并处于 ACTIVE 状态/)).toBeInTheDocument();
    expect(screen.getByText('UNSUPPORTED_FORMAT')).toBeInTheDocument();
  });

  it('deletes a book only after confirmation', async () => {
    listBooks.mockResolvedValueOnce([BOOK]).mockResolvedValue([]);
    deleteBook.mockResolvedValue(null);
    render(<Bookshelf />);
    fireEvent.click(await screen.findByRole('button', { name: '删除《分布式系统导论》' }));

    expect(window.confirm).toHaveBeenCalled();
    await waitFor(() => expect(deleteBook).toHaveBeenCalledWith('book-1'));
    expect(await screen.findByText('《分布式系统导论》已从书架移除。')).toBeInTheDocument();
    expect(await screen.findByText('书架还是空的')).toBeInTheDocument();
  });

  it('scans the local library and reports indexed counts', async () => {
    scanLibrary.mockResolvedValue({ scannedCount: 3, indexedCount: 2, removedCount: 1, failures: [] });
    render(<Bookshelf />);
    fireEvent.click(screen.getByRole('button', { name: '扫描书库' }));

    expect(await screen.findByText('扫描完成：检查 3 个文件，已索引 2 本书，移除 1 本。')).toBeInTheDocument();
    expect(scanLibrary).toHaveBeenCalledOnce();
  });
});
