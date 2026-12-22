import React, { useEffect, useState } from 'react';
import { Scene } from './components/Scene';
import { Sidebar, RouteKey } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { AppProvider, useApp } from './store/AppContext';
import { ModelFactory } from './pages/ModelFactory';
import { Deploy } from './pages/Deploy';
import { Monitor } from './pages/Monitor';
import { Chat } from './pages/Chat';
import { Devices } from './pages/Devices';

function getRoute(): RouteKey {
  const h = window.location.hash.replace('#/', '');
  return (['factory', 'deploy', 'monitor', 'chat', 'devices'] as const).includes(h as RouteKey)
    ? (h as RouteKey)
    : 'factory';
}

function Shell() {
  const [route, setRoute] = useState<RouteKey>(getRoute);
  const [visited, setVisited] = useState<RouteKey[]>(() => [getRoute()]);
  const { ready } = useApp();

  useEffect(() => {
    const fn = () => setRoute(getRoute());
    window.addEventListener('hashchange', fn);
    return () => window.removeEventListener('hashchange', fn);
  }, []);

  // 页面保活：访问过的页面保持挂载，切走时不销毁，避免会话/采样状态丢失
  useEffect(() => {
    setVisited((v) => (v.includes(route) ? v : [...v, route]));
  }, [route]);

  const navigate = (r: RouteKey) => {
    window.location.hash = `#/${r}`;
  };

  const page = (r: RouteKey) => {
    switch (r) {
      case 'factory': return <ModelFactory onNavigate={() => navigate('deploy')} />;
      case 'deploy': return <Deploy onNavigate={(k) => navigate(k)} />;
      case 'monitor': return <Monitor />;
      case 'chat': return <Chat />;
      case 'devices': return <Devices />;
    }
  };

  return (
    <div className="app">
      <Scene />
      <Sidebar route={route} onNavigate={navigate} />
      <div className="main">
        <TopBar route={route} />
        {!ready ? (
          <div className="page-enter">
            <div className="empty">正在初始化…</div>
          </div>
        ) : (
          visited.map((r) => (
            <div key={r} className="page-slot" style={{ display: r === route ? 'block' : 'none' }}>
              {page(r)}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
