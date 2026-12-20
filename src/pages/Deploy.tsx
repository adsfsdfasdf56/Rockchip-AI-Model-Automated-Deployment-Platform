import React, { useEffect, useRef, useState } from 'react';
import { Badge, Button, GlassCard } from '../components/ui';
import { Icon } from '../components/Icons';

const DEPLOY_STEPS = [
  { t: '推送模型', d: 'adb push .rknn 至 /userdata/models' },
  { t: '安装运行时', d: '校验 rknn-toolkit-lite 与依赖' },
  { t: '写入配置', d: '生成推理配置与启动脚本' },
  { t: '启动服务', d: '拉起 rknn_server 并加载模型' },
  { t: '健康检查', d: '推理冒烟测试与延迟统计' },
];

type Conn = 'usb' | 'ssh' | 'net';

export function Deploy({ onNavigate, onOnline }: { onNavigate: (r: 'chat') => void; onOnline: (v: boolean) => void }) {
  const [conn, setConn] = useState<Conn>('usb');
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [step, setStep] = useState(-1);
  const [logs, setLogs] = useState<string[]>(['[boot] rknn deploy agent v0.4.2 就绪']);
  const timers = useRef<number[]>([]);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  useEffect(() => {
    logRef.current?.scrollTo({ top: 99999 });
  }, [logs]);

  const pushLog = (t: string, cls = '') =>
    setLogs((l) => [...l, `${cls}|${t}`]);

  const connect = () => {
    if (connecting || connected) return;
    setConnecting(true);
    pushLog(`[conn] 正在通过 ${conn === 'usb' ? 'USB/ADB' : conn === 'ssh' ? 'SSH' : '网络发现'} 连接 RK3576…`);
    timers.current.push(
      window.setTimeout(() => {
        setConnected(true);
        setConnecting(false);
        onOnline(true);
        pushLog('[conn] 设备已连接: RK3576 · 192.168.31.42 · 固件 v1.9.2', 'ok');
      }, 1100),
    );
  };

  const startDeploy = () => {
    if (step >= 0) return;
    setStep(0);
    DEPLOY_STEPS.forEach((s, i) => {
      timers.current.push(
        window.setTimeout(() => {
          setStep(i + 1);
          pushLog(`[deploy] ✔ ${s.t} — ${s.d}`, 'ok');
          if (i === DEPLOY_STEPS.length - 1) {
            pushLog('[deploy] 全部完成，平均首字延迟 86ms，推理 24.6 tokens/s', 'hl');
          }
        }, 950 * (i + 1)),
      );
    });
  };

  const done = step >= DEPLOY_STEPS.length;

  return (
    <div className="page-enter">
      <div className="page-head">
        <div>
          <h1>
            一键部署 <span className="grad">Deploy</span>
          </h1>
          <p>连接 RK3576 开发板，自动完成模型推送、运行时安装、服务启动与健康检查。</p>
        </div>
        <Badge tone={connected ? 'success' : 'neutral'}>
          <span className={`status-dot ${connected ? '' : 'offline'}`} style={{ marginRight: 6 }} />
          {connected ? '设备在线' : '设备离线'}
        </Badge>
      </div>

      <div className="grid split-2-1">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <GlassCard>
            <div className="card-head">
              <div className="card-title"><span className="ico"><Icon name="board" size={14} /></span>设备连接</div>
              <Badge tone="primary">RK3576</Badge>
            </div>
            <div className="card-body" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="chips">
                  {([['usb', 'USB / ADB'], ['ssh', 'SSH'], ['net', '网络发现']] as [Conn, string][]).map(([k, l]) => (
                    <button key={k} className={`chip ${conn === k ? 'active' : ''}`} onClick={() => setConn(k)}>
                      {l}
                    </button>
                  ))}
                </div>
                <div className="field">
                  <span>设备地址</span>
                  <input className="input" defaultValue={conn === 'ssh' ? 'root@192.168.31.42' : conn === 'usb' ? 'adb:RK3576' : '192.168.31.0/24'} />
                </div>
                <div className="kv" style={{ fontSize: 12 }}>
                  <dt>固件版本</dt><dd>v1.9.2</dd>
                  <dt>NPU 驱动</dt><dd>rknpu2 0.9.8</dd>
                  <dt>已装模型</dt><dd>Qwen2-VL-2B · YOLOv8n</dd>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ borderRadius: 14, overflow: 'hidden', border: '1px solid var(--border)', background: 'var(--bg-input)', flex: 1, display: 'grid', placeItems: 'center', minHeight: 150 }}>
                  <Icon name="board" size={64} strokeWidth={1} style={{ color: 'var(--primary)', opacity: 0.75 }} />
                </div>
                <Button block size="lg" onClick={connect} disabled={connecting || connected}>
                  <Icon name={connected ? 'check' : 'usb'} size={16} />
                  {connected ? '已连接 RK3576' : connecting ? '正在连接…' : '连接设备'}
                </Button>
              </div>
            </div>
          </GlassCard>

          <GlassCard>
            <div className="card-head">
              <div className="card-title"><span className="ico"><Icon name="rocket" size={14} /></span>部署流水线</div>
              {done ? <Badge tone="success">部署完成</Badge> : step >= 0 ? <Badge tone="warning">部署中</Badge> : <Badge tone="neutral">待开始</Badge>}
            </div>
            <div className="card-body">
              <div className="steps">
                {DEPLOY_STEPS.map((s, i) => (
                  <div key={s.t} className={`step ${step > i ? 'done' : step === i ? 'active' : ''}`}>
                    <div className="step-dot">
                      {step > i ? <Icon name="check" size={13} /> : step === i ? <Icon name="refresh" size={13} className="spin" /> : i + 1}
                    </div>
                    <div>
                      <div className="step-title">{s.t}</div>
                      <div className="step-desc">{s.d}</div>
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 18, display: 'flex', gap: 10 }}>
                {!done ? (
                  <Button size="lg" onClick={startDeploy} disabled={!connected || step >= 0}>
                    <Icon name="play" size={16} /> {step >= 0 ? '部署进行中…' : '开始一键部署'}
                  </Button>
                ) : (
                  <Button size="lg" onClick={() => onNavigate('chat')}>
                    <Icon name="chat" size={16} /> 开始对话调试
                  </Button>
                )}
                {!connected && <span style={{ fontSize: 12, color: 'var(--text-3)', alignSelf: 'center' }}>请先连接设备</span>}
              </div>
            </div>
          </GlassCard>
        </div>

        <GlassCard style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-head">
            <div className="card-title"><span className="ico"><Icon name="terminal" size={14} /></span>部署日志</div>
            <Badge tone="neutral">live</Badge>
          </div>
          <div style={{ padding: 14, flex: 1 }}>
            <div className="terminal" ref={logRef}>
              {logs.map((l, i) => {
                const [cls, text] = l.includes('|') ? l.split('|') as [string, string] : ['', l];
                return (
                  <div className="ln" key={i}>
                    <span className="t">{String(i + 1).padStart(2, '0')}</span>
                    <span className={cls}>{text}</span>
                  </div>
                );
              })}
              <span className="cursor-block" />
            </div>
          </div>
          <div style={{ padding: '0 18px 16px', fontSize: 11.5, color: 'var(--text-3)', display: 'flex', gap: 14 }}>
            <span>模型: Qwen2-VL-2B.rknn</span>
            <span>目标: /userdata/models</span>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
