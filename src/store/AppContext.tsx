import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api, currentMode, initMode } from '../api/client';
import type { ApiMode, Device, MonitorSample, TaskInfo } from '../api/types';

type ToastTone = 'success' | 'error' | 'warning' | 'info';
interface ToastItem { id: number; message: string; tone: ToastTone }

interface AppContextValue {
  ready: boolean;
  mode: ApiMode;
  wsStatus: 'connecting' | 'online' | 'offline';
  devices: Device[];
  refreshDevices: () => Promise<Device[]>;
  currentDeviceId: string;
  setCurrentDeviceId: (id: string) => void;
  currentDevice: Device | null;
  toast: (message: string, tone?: ToastTone) => void;
  tasks: Record<string, TaskInfo>;
  subscribeMonitor: (deviceId: string | null, cb: (sample: MonitorSample) => void) => () => void;
}

const AppContext = createContext<AppContextValue | null>(null);
const DEVICE_KEY = 'rk-current-device';

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<ApiMode>(currentMode());
  const [devices, setDevices] = useState<Device[]>([]);
  const [wsStatus, setWsStatus] = useState<'connecting' | 'online' | 'offline'>('offline');
  const [currentDeviceId, setCurrentDeviceIdState] = useState<string>(() => {
    try { return localStorage.getItem(DEVICE_KEY) || ''; } catch { return ''; }
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [tasks, setTasks] = useState<Record<string, TaskInfo>>({});
  const toastId = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const monitorListeners = useRef<Map<string, Set<(s: MonitorSample) => void>>>(new Map());
  const desiredMonitor = useRef<string | null>(null);

  const toast = useCallback((message: string, tone: ToastTone = 'info') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, message, tone }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5200);
  }, []);

  const refreshDevices = useCallback(async () => {
    try {
      const list = await api.devices.list();
      setDevices(list);
      setCurrentDeviceIdState((prev) => {
        const valid = list.some((d) => d.id === prev) ? prev : list[0]?.id || '';
        try {
          if (valid) localStorage.setItem(DEVICE_KEY, valid);
          else localStorage.removeItem(DEVICE_KEY);
        } catch {}
        return valid;
      });
      return list;
    } catch (e) {
      toast(e instanceof Error ? e.message : '获取设备列表失败', 'error');
      return [];
    }
  }, [toast]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const m = await initMode();
        if (!cancelled) setMode(m);
      } catch (e) {
        if (!cancelled) {
          setMode('real');
          toast(e instanceof Error ? e.message : '无法连接后端服务', 'error');
        }
      }
      try {
        const list = await api.devices.list();
        if (!cancelled) {
          setDevices(list);
          setCurrentDeviceIdState((prev) => {
            const valid = list.some((d) => d.id === prev) ? prev : list[0]?.id || '';
            try {
              if (valid) localStorage.setItem(DEVICE_KEY, valid);
              else localStorage.removeItem(DEVICE_KEY);
            } catch {}
            return valid;
          });
        }
      } catch (e) {
        if (!cancelled && e instanceof ApiError && e.code !== 50201) toast(e.message, 'error');
      }
      if (!cancelled) setReady(true);
    })();
    return () => { cancelled = true; };
  }, [toast]);

  const setCurrentDeviceId = useCallback((id: string) => {
    setCurrentDeviceIdState(id);
    try { localStorage.setItem(DEVICE_KEY, id); } catch {}
  }, []);

  // WebSocket（仅真实模式）：任务推送 + 监控订阅，断线重连
  useEffect(() => {
    if (!ready || mode !== 'real') return;
    let closed = false;
    let retry = 1000;
    let timer = 0;
    const connect = () => {
      if (closed) return;
      setWsStatus('connecting');
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      let ws: WebSocket;
      try {
        ws = new WebSocket(`${proto}://${window.location.host}/ws`);
      } catch {
        setWsStatus('offline');
        timer = window.setTimeout(connect, retry);
        retry = Math.min(10000, retry * 2);
        return;
      }
      wsRef.current = ws;
      ws.onopen = () => {
        retry = 1000;
        setWsStatus('online');
        if (desiredMonitor.current) {
          ws.send(JSON.stringify({ type: 'subscribe', monitorDeviceId: desiredMonitor.current }));
        }
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data as string) as
            | { type: 'task'; task: TaskInfo }
            | { type: 'monitor'; deviceId: string; data: MonitorSample };
          if (msg.type === 'task') {
            setTasks((t) => ({ ...t, [msg.task.id]: msg.task }));
          } else if (msg.type === 'monitor') {
            const set = monitorListeners.current.get(msg.deviceId);
            set?.forEach((cb) => cb(msg.data));
          }
        } catch {}
      };
      ws.onclose = () => {
        if (closed) return;
        setWsStatus('offline');
        timer = window.setTimeout(connect, retry);
        retry = Math.min(10000, retry * 2);
      };
      ws.onerror = () => {
        try { ws.close(); } catch {}
      };
    };
    connect();
    return () => {
      closed = true;
      window.clearTimeout(timer);
      try { wsRef.current?.close(); } catch {}
    };
  }, [ready, mode]);

  const subscribeMonitor = useCallback((deviceId: string | null, cb: (s: MonitorSample) => void) => {
    if (!deviceId) return () => {};
    let set = monitorListeners.current.get(deviceId);
    if (!set) {
      set = new Set();
      monitorListeners.current.set(deviceId, set);
    }
    set.add(cb);
    desiredMonitor.current = deviceId;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'subscribe', monitorDeviceId: deviceId }));
    }
    return () => {
      const s = monitorListeners.current.get(deviceId);
      s?.delete(cb);
      if (s && s.size === 0) monitorListeners.current.delete(deviceId);
      if (desiredMonitor.current === deviceId) {
        desiredMonitor.current = null;
        const cur = wsRef.current;
        if (cur && cur.readyState === WebSocket.OPEN) {
          cur.send(JSON.stringify({ type: 'subscribe', monitorDeviceId: null }));
        }
      }
    };
  }, []);

  const currentDevice = useMemo(
    () => devices.find((d) => d.id === currentDeviceId) || null,
    [devices, currentDeviceId],
  );

  const value: AppContextValue = {
    ready, mode, wsStatus, devices, refreshDevices, currentDeviceId, setCurrentDeviceId,
    currentDevice, toast, tasks, subscribeMonitor,
  };

  return (
    <AppContext.Provider value={value}>
      {children}
      <div className="toast-host" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`}>
            <span className="toast-dot" />
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内使用');
  return ctx;
}

/** 订阅异步任务：优先 WS 推送，同时 REST 轮询兜底 */
export function useTask(taskId: string | null): TaskInfo | null {
  const { tasks } = useApp();
  const [task, setTask] = useState<TaskInfo | null>(() => (taskId ? tasks[taskId] || null : null));

  useEffect(() => {
    if (!taskId) {
      setTask(null);
      return;
    }
    let cancelled = false;
    const fetchOnce = async () => {
      try {
        const t = await api.tasks.get(taskId);
        if (!cancelled) setTask(t);
        return t;
      } catch {
        return null;
      }
    };
    void fetchOnce();
    const id = window.setInterval(async () => {
      const t = await fetchOnce();
      if (t && (t.status === 'completed' || t.status === 'failed' || t.status === 'canceled')) {
        window.clearInterval(id);
      }
    }, 1100);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [taskId]);

  useEffect(() => {
    if (taskId && tasks[taskId]) setTask(tasks[taskId]);
  }, [taskId, tasks]);

  return task;
}
