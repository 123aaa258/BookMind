import React from 'react';
import './reactbits.css';

/**
 * React Bits · Shiny Text（MIT）裁剪版：沿文字扫过的一道高光。
 * 关闭动效时自动退化为普通文字，保证 prefers-reduced-motion 下可读。
 */
export default function ShinyText({ text, disabled = false, speed = 4.5, className = '' }) {
  return (
    <span
      className={`rb-shiny-text ${disabled ? 'rb-shiny-disabled' : ''} ${className}`.trim()}
      style={{ animationDuration: `${speed}s` }}
    >
      {text}
    </span>
  );
}
