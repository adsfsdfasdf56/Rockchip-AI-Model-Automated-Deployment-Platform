import React, { useEffect, useState } from 'react';
import { Scene } from './components/Scene';
import { Sidebar, RouteKey } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { ModelFactory } from './pages/ModelFactory';
import { Deploy } from './pages/Deploy';
import { Monitor } from './pages/Monitor';
import { Chat } from './pages/Chat';

function getRoute(): RouteKey {
  const h = window.location.hash.replace('#/', '');
  return (['factory', 'deploy', 'monitor', 'chat'] as const).includes(h as RouteKey)
    ? (h as RouteKey)
    : 'factory';
}

export default function App() {
  const [route, setRoute] = useState<RouteKey>(getRoute);
  const [deviceOnline, setDeviceOnline] = useState(false);

  useEffect(() => {
    const fn = () => setRoute(getRoute());
    window.addEventListener('hashchange', fn);
    return () => window.removeEventListener('hashchange', fn);
  }, []);

  const navigate = (r: RouteKey) => {
    window.location.hash = `#/${r}`;
  };

  return (
    <div className="app">
      <Scene />
      <Sidebar route={route} onNavigate={navigate} />
      <div className="main">
        <TopBar route={route} deviceOnline={deviceOnline} />
        {route === 'factory' && <ModelFactory onNavigate={() => navigate('deploy')} />}
        {route === 'deploy' && <Deploy onNavigate={() => navigate('chat')} onOnline={setDeviceOnline} />}
        {route === 'monitor' && <Monitor />}
        {route === 'chat' && <Chat />}
      </div>
    </div>
  );
}
