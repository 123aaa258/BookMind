import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import GrokBot from '../GrokBot.jsx';
import GradientText from './GradientText.jsx';
import ShinyText from './ShinyText.jsx';
import SpotlightCard from './SpotlightCard.jsx';

describe('React Bits 组件', () => {
  it('SpotlightCard 跟随鼠标写入 spotlight 坐标并渲染子内容', () => {
    const { container } = render(<SpotlightCard className="probe"><p>证据卡片</p></SpotlightCard>);
    const card = container.querySelector('.rb-spotlight-card');

    expect(screen.getByText('证据卡片')).toBeInTheDocument();
    fireEvent.mouseMove(card, { clientX: 120, clientY: 48 });

    expect(card.style.getPropertyValue('--spotlight-x')).toBe('120px');
    expect(card.style.getPropertyValue('--spotlight-y')).toBe('48px');
  });

  it('ShinyText / GradientText 在关闭动效时仍输出可读文字', () => {
    const { container } = render(
      <div>
        <ShinyText text="LOCAL LUCENE" disabled />
        <GradientText>AI 伴读</GradientText>
      </div>
    );

    expect(screen.getByText('LOCAL LUCENE')).toHaveClass('rb-shiny-disabled');
    expect(screen.getByText('AI 伴读')).toHaveClass('rb-gradient-text');
    expect(container.querySelector('.rb-gradient-text').style.animationDuration).toBe('9s');
  });
});

describe('GrokBot 吉祥物', () => {
  it('待机时显示 STANDBY，思考时切换为 THINKING 且保持装饰性', () => {
    const { container, rerender } = render(<GrokBot />);
    expect(container.querySelector('.grok-bot')).toHaveAttribute('data-state', 'idle');
    expect(container.querySelector('.grok-bot-caption')).toHaveTextContent('STANDBY');
    expect(container.querySelector('.grok-bot')).toHaveAttribute('aria-hidden', 'true');

    rerender(<GrokBot state="thinking" />);
    expect(container.querySelector('.grok-bot')).toHaveAttribute('data-state', 'thinking');
    expect(container.querySelector('.grok-bot-caption')).toHaveTextContent('THINKING');
  });
});
