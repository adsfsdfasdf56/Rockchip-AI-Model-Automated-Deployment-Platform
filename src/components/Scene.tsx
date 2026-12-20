import React from 'react';
import { useParallax } from '../hooks/useParallax';
import { Icon } from './Icons';

/**
 * 全局视差背景：渐变网格 + 红橙光晕球 + 大型装饰图形（芯片 / 对话 / 图表轮廓）
 */
export function Scene() {
  const ref = useParallax();
  return (
    <>
      <div className="bg-noise" />
      <div className="bg-scene" ref={ref}>
        <div className="bg-orb parallax-layer" style={{ '--depth': 34, width: 420, height: 420, top: '-8%', right: '6%', background: 'rgba(255,74,45,0.35)' } as React.CSSProperties} />
        <div className="bg-orb parallax-layer" style={{ '--depth': 22, width: 320, height: 320, bottom: '4%', left: '10%', background: 'rgba(255,138,61,0.22)' } as React.CSSProperties} />
        <div className="bg-orb parallax-layer" style={{ '--depth': 16, width: 360, height: 360, top: '30%', left: '40%', background: 'rgba(64,32,84,0.3)' } as React.CSSProperties} />

        <div className="parallax-layer" style={{ '--depth': 14, position: 'absolute', top: '12%', right: '14%', opacity: 0.06 } as React.CSSProperties}>
          <Icon name="chip" size={230} strokeWidth={0.8} />
        </div>
        <div className="parallax-layer" style={{ '--depth': 8, position: 'absolute', bottom: '10%', right: '30%', opacity: 0.05 } as React.CSSProperties}>
          <Icon name="activity" size={180} strokeWidth={0.9} />
        </div>
        <div className="parallax-layer" style={{ '--depth': 20, position: 'absolute', top: '40%', left: '4%', opacity: 0.045 } as React.CSSProperties}>
          <Icon name="chat" size={150} strokeWidth={0.9} />
        </div>
        <div className="parallax-layer" style={{ '--depth': 10, position: 'absolute', bottom: '16%', left: '32%', opacity: 0.04 } as React.CSSProperties}>
          <Icon name="layers" size={130} strokeWidth={0.9} />
        </div>
      </div>
    </>
  );
}
