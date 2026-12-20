import React, { useEffect, useState } from 'react';
import { Icon } from './Icons';
import { RouteKey } from './Sidebar';

const CRUMB: Record<RouteKey, string> = {
  factory: '模型工场',
  deploy: '一键部署',
  monitor: '运行监控',
  chat: '对话调试',
};

function ThemeToggle() {
  const [theme, setTheme] = useState(() =>
    document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark',
  );
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try {
      localStorage.setItem('rk-theme', next);
    } catch {}
  };
  return (
    <button className="theme-toggle" onClick={toggle} title="切换深色 / 浅色模式" aria-label="切换主题">
      <span className="icon-swap">
        <svg className="sun" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
        <svg className="moon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />
        </svg>
      </span>
    </button>
  );
}

export function TopBar({ route, deviceOnline }: { route: RouteKey; deviceOnline: boolean }) {
  return (
    <header className="topbar glass">
      <div className="crumb">
        工作台 / <b>{CRUMB[route]}</b>
      </div>
      <div className="search-box">
        <Icon name="search" size={15} />
        <input placeholder="搜索模型、任务或文档…" />
        <kbd>⌘K</kbd>
      </div>
      <div className="topbar-right">
        <div className="device-pill">
          <span className={`status-dot ${deviceOnline ? '' : 'offline'}`} />
          {deviceOnline ? 'RK3576 · 已连接' : 'RK3576 · 未连接'}
        </div>
        <ThemeToggle />
      </div>
    </header>
  );
}
