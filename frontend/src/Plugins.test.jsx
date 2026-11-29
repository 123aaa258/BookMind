import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Plugins from './Plugins.jsx';
import { ApiError, getHealth, listPlugins } from './api.js';

vi.mock('./api.js', async () => {
  const actual = await vi.importActual('./api.js');
  return {
    ApiError: actual.ApiError,
    listPlugins: vi.fn(),
    getHealth: vi.fn()
  };
});

const PLUGINS = [
  {
    id: 'builtin-txt',
    name: '内置 TXT 解析器',
    version: '0.1.0',
    spiApiVersion: '1.0',
    description: '按章节正则切分 TXT 文本',
    author: 'BookMind',
    builtin: true,
    status: 'ACTIVE',
    extensions: ['txt'],
    source: 'builtin',
    reason: ''
  },
  {
    id: 'external-pdf',
    name: 'PDF 解析插件',
    version: '0.1.0',
    spiApiVersion: '1.0',
    description: '基于 PDFBox 解析可选文本型 PDF',
    author: 'Role 4',
    builtin: false,
    status: 'ACTIVE',
    extensions: ['pdf'],
    source: 'book-plugin-pdf-0.1.0.jar',
    reason: ''
  },
  {
    id: 'legacy-epub',
    name: '旧版 EPUB 插件',
    version: '0.0.9',
    spiApiVersion: '2.0',
    description: '',
    author: '外部贡献者',
    builtin: false,
    status: 'INCOMPATIBLE',
    extensions: ['epub'],
    source: 'legacy-epub.jar',
    reason: 'SPI 版本 2.0 与宿主 1.0 不兼容'
  },
  {
    id: 'broken',
    name: '损坏的插件',
    version: '0.0.1',
    spiApiVersion: '1.0',
    description: '',
    author: '外部贡献者',
    builtin: false,
    status: 'FAILED',
    extensions: [],
    source: 'broken.jar',
    reason: 'ServiceConfigurationError: 无法实例化实现类'
  }
];

const HEALTH = { status: 'UP', service: 'BookMind', spiApiVersion: '1.0', llmConfigured: true, llmModel: 'gpt-4o-mini' };

describe('Plugins', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listPlugins.mockResolvedValue(PLUGINS);
    getHealth.mockResolvedValue(HEALTH);
  });

  it('lists builtin and external plugins with status, SPI version, formats and model badge', async () => {
    render(<Plugins />);

    expect(await screen.findByRole('heading', { name: '内置 TXT 解析器' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'PDF 解析插件' })).toBeInTheDocument();
    expect(screen.getByTestId('model-badge')).toHaveTextContent('gpt-4o-mini');
    expect(screen.getByText(/共 4 个插件 · 内置 1 · 外部 3/)).toBeInTheDocument();
    expect(screen.getAllByText('外部 JAR', { selector: '.plugin-origin' })).toHaveLength(3);

    const pdfCard = screen.getByRole('heading', { name: 'PDF 解析插件' }).closest('.plugin-card');
    expect(within(pdfCard).getByText('PDF')).toBeInTheDocument();
    expect(within(pdfCard).getByText('已启用')).toBeInTheDocument();
    expect(screen.getAllByText('隔离诊断')).toHaveLength(2);
    expect(screen.getByText(/SPI 版本 2.0 与宿主 1.0 不兼容/)).toBeInTheDocument();
  });

  it('filters plugins by lifecycle status', async () => {
    render(<Plugins />);
    await screen.findByRole('heading', { name: '旧版 EPUB 插件' });

    fireEvent.click(screen.getByRole('button', { name: '版本不兼容 1' }));
    expect(screen.getByRole('heading', { name: '旧版 EPUB 插件' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'PDF 解析插件' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '已禁用 0' }));
    expect(await screen.findByText('没有该状态的插件')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '查看全部插件' }));
    expect(screen.getByRole('heading', { name: 'PDF 解析插件' })).toBeInTheDocument();
  });

  it('explains a missing LLM key without blocking plugin diagnostics', async () => {
    getHealth.mockResolvedValue({ status: 'UP', spiApiVersion: '1.0', llmConfigured: false, llmModel: '' });
    render(<Plugins />);

    await waitFor(() => expect(screen.getByTestId('model-badge')).toHaveTextContent('未配置'));
    expect(screen.getByText(/BOOKMIND_LLM_API_KEY/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '内置 TXT 解析器' })).toBeInTheDocument();
  });

  it('surfaces health probe failures separately from the plugin list', async () => {
    getHealth.mockRejectedValue(new Error('后端未启动'));
    render(<Plugins />);

    await waitFor(() => expect(screen.getByTestId('model-badge')).toHaveTextContent('无法获取'));
    expect(screen.getByRole('heading', { name: '内置 TXT 解析器' })).toBeInTheDocument();
  });

  it('shows a retryable error when /api/plugins fails', async () => {
    listPlugins.mockRejectedValueOnce(new ApiError('插件服务不可用', 'HTTP_ERROR', 500));
    render(<Plugins />);

    expect(await screen.findByText('HTTP_ERROR')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));

    expect(await screen.findByRole('heading', { name: '内置 TXT 解析器' })).toBeInTheDocument();
    expect(screen.queryByText('HTTP_ERROR')).not.toBeInTheDocument();
  });

  it('shows an empty state when no plugin is discovered', async () => {
    listPlugins.mockResolvedValue([]);
    render(<Plugins />);

    expect(await screen.findByText('还没有发现任何插件')).toBeInTheDocument();
    expect(screen.getByText(/外部插件需放入 plugins\/ 目录后重启服务/)).toBeInTheDocument();
  });
});
