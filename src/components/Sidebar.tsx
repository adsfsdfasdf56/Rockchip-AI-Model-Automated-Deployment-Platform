import React from 'react';
import { Icon, IconName } from './Icons';
import { useApp } from '../store/AppContext';

export type RouteKey = 'factory' | 'deploy' | 'monitor' | 'chat' | 'devices';

const NAV: { key: RouteKey; label: string; icon: IconName; num: string }[] = [
  { key: 'factory', label: '模型工场', icon: 'layers', num: '01' },
  { key: 'deploy', label: '一键部署', icon: 'rocket', num: '02' },
  { key: 'monitor', label: '运行监控', icon: 'activity', num: '03' },
  { key: 'chat', label: '对话调试', icon: 'chat', num: '04' },
  { key: 'devices', label: '设备管理', icon: 'board', num: '05' },
];

export function Sidebar({
  route,
  onNavigate,
}: {
  route: RouteKey;
  onNavigate: (r: RouteKey) => void;
}) {
  const { currentDevice } = useApp();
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
          <span className={`dot ${currentDevice ? '' : 'offline'}`} />
          <div>
            <b>{currentDevice ? currentDevice.name : '未选择设备'}</b>
            <span>{currentDevice ? `${currentDevice.ip}:${currentDevice.port}` : '请在设备管理中添加'}</span>
          </div>
        </div>
        <div className="board-soon">
          目标板型 <i>RK3576</i>
        </div>
      </div>
    </aside>
  );
}
