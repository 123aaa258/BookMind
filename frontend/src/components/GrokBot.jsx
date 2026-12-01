import React from 'react';
import { motion } from 'motion/react';
import './GrokBot.css';

const MOTION = {
  idle: { halo: { opacity: 0.35, scale: 1 }, spark: 26 },
  thinking: { halo: { opacity: 0.9, scale: 1.08 }, spark: 2.4 },
  streaming: { halo: { opacity: 0.7, scale: 1.04 }, spark: 6 }
};

/**
 * Grok Bot 风格伴读吉祥物：极简方形头部 + 双眼 + 天线星火，
 * 待机时轻微呼吸，检索思考时天线加速旋转，流式回答时星火脉冲。
 */
export default function GrokBot({ state = 'idle', size = 66 }) {
  const preset = MOTION[state] || MOTION.idle;
  const active = state !== 'idle';

  return (
    <div className={`grok-bot ${state}`} style={{ '--grok-bot-size': `${size}px` }} data-state={state} aria-hidden="true">
      <motion.span
        className="grok-bot-halo"
        animate={preset.halo}
        transition={active ? { duration: 1.4, repeat: Infinity, repeatType: 'mirror', ease: 'easeInOut' } : { duration: 0.5 }}
      />
      <span className="grok-bot-head">
        <span className="grok-bot-eye" />
        <span className="grok-bot-eye" />
        <span className="grok-bot-mouth" />
      </span>
      <motion.span
        className="grok-bot-spark"
        animate={{ rotate: active ? 360 : 0 }}
        transition={active ? { duration: preset.spark, repeat: Infinity, ease: 'linear' } : { duration: 0.4 }}
      >
        <i />
      </motion.span>
      <span className="grok-bot-caption">{active ? 'THINKING' : 'STANDBY'}</span>
    </div>
  );
}
