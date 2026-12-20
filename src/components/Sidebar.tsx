import React from 'react';
import { Icon, IconName } from './Icons';

export type RouteKey = 'factory' | 'deploy' | 'monitor' | 'chat';

const NAV: { key: RouteKey; label: string; icon: IconName; num: string }[] = [
  { key: 'factory', label: '模型工场', icon: 'layers', num: '01' },
  { key: 'deploy', label: '一键部署', icon: 'rocket', num: '02' },
  { key: 'monitor', label: '运行监控', icon: 'activity', num: '03' },
  { key: 'chat', label: '对话调试', icon: 'chat', num: '04' },
];

export function Sidebar({
  route,
  onNavigate,
}: {
  route: RouteKey;
  onNavigate: (r: RouteKey) => void;
}) {
  return (
    <aside className="sidebar glass">
      <div className="brand">
        <div className="brand-mark">
          <Icon name="chip" size={21} strokeWidth={1.8} />
        </div>
        <div>
          <div className="brand-name">RK AI Studio</div>
          <div className="brand-sub">Rockchip Deploy</div>
        </div>
      </div>

      <nav className="nav">
        <div className="nav-label">工作台</div>
        {NAV.map((n) => (
          <button
            key={n.key}
            className={`nav-item ${route === n.key ? 'active' : ''}`}
            onClick={() => onNavigate(n.key)}
          >
            <Icon name={n.icon} size={17} />
            {n.label}
            <span className="nav-num">{n.num}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-foot">
        <div className="board-chip">
          <span className="dot" />
          <div>
            <b>RK3576</b>
            <span>当前开发板 · 6 TOPS</span>
          </div>
        </div>
        <div className="board-soon">
          即将支持 <i>RK3588</i> <i>RK3568</i> <i>RV1106</i>
        </div>
      </div>
    </aside>
  );
}
