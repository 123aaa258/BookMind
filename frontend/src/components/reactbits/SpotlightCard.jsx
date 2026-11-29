import React, { useRef } from 'react';
import './reactbits.css';

/**
 * React Bits · Spotlight Card（MIT）裁剪版：跟随鼠标位置在卡片上打一束柔光。
 * 仅使用 CSS 变量 + 原生鼠标事件，无额外运行时依赖。
 */
export default function SpotlightCard({ children, className = '', spotlightColor = 'rgba(255, 255, 255, 0.16)', ...rest }) {
  const cardRef = useRef(null);

  function handleMouseMove(event) {
    const card = cardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    card.style.setProperty('--spotlight-x', `${event.clientX - rect.left}px`);
    card.style.setProperty('--spotlight-y', `${event.clientY - rect.top}px`);
    card.style.setProperty('--spotlight-color', spotlightColor);
  }

  return (
    <div ref={cardRef} className={`rb-spotlight-card ${className}`.trim()} onMouseMove={handleMouseMove} {...rest}>
      {children}
    </div>
  );
}
