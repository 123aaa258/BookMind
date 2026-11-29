import React from 'react';
import './reactbits.css';

/**
 * React Bits · Gradient Text（MIT）裁剪版：缓慢流动的渐变标题文字。
 */
export default function GradientText({ children, className = '', colors = ['#f6f7f2', '#a8b3c7', '#f6f7f2'], speed = 9 }) {
  return (
    <span
      className={`rb-gradient-text ${className}`.trim()}
      style={{
        backgroundImage: `linear-gradient(90deg, ${colors.join(', ')})`,
        animationDuration: `${speed}s`
      }}
    >
      {children}
    </span>
  );
}
