import React, { useEffect, useMemo, useState } from 'react';
import { Badge, GlassCard, Num, Sparkline } from '../components/ui';
import { Icon, IconName } from '../components/Icons';

interface Metrics {
  cpu: number; npu: number; mem: number; temp: number; power: number;
}
const initHist = (): Metrics[] =>
  Array.from({ length: 40 }, () => ({
    cpu: 30 + Math.random() * 20,
    npu: 40 + Math.random() * 30,
    mem: 45 + Math.random() * 10,
    temp: 48 + Math.random() * 8,
    power: 4 + Math.random() * 2,
  }));

function AreaChart({
  series,
  colors,
  height = 220,
}: {
  series: number[][];
  colors: string[];
  height?: number;
}) {
  const w = 800;
  const n = series[0]?.length ?? 0;
  const max = 100;
  const paths = series.map((s) =>
    s.map((v, i) => `${(i / Math.max(n - 1, 1)) * w},${height - (v / max) * (height - 12) - 6}`).join(' '),
  );
  return (
    <svg width="100%" height={height} viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none">
      {[0.25, 0.5, 0.75].map((g) => (
        <line key={g} x1="0" x2={w} y1={height * g} y2={height * g} stroke="var(--grid-line)" strokeDasharray="4 6" />
      ))}
      {paths.map((p, i) => (
        <polygon
          key={i}
          points={`0,${height} ${p} ${w},${height}`}
          fill={colors[i]}
          opacity="0.12"
        />
      ))}
      {paths.map((p, i) => (
        <polyline key={`l${i}`} points={p} fill="none" stroke={colors[i]} strokeWidth="2" strokeLinejoin="round" />
      ))}
    </svg>
  );
}

export function Monitor() {
  const [hist, setHist] = useState<Metrics[]>(initHist);
  useEffect(() => {
    const id = window.setInterval(() => {
      setHist((h) => {
        const last = h[h.length - 1];
        const clamp = (v: number) => Math.max(2, Math.min(98, v));
        const next: Metrics = {
          cpu: clamp(last.cpu + (Math.random() - 0.5) * 14),
          npu: clamp(last.npu + (Math.random() - 0.5) * 18),
          mem: clamp(last.mem + (Math.random() - 0.5) * 4),
          temp: Math.max(40, Math.min(75, last.temp + (Math.random() - 0.5) * 2)),
          power: Math.max(2, Math.min(9, last.power + (Math.random() - 0.5) * 0.6)),
        };
        return [...h.slice(1), next];
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const cur = hist[hist.length - 1];
  const pick = (k: keyof Metrics) => hist.map((h) => h[k]);
  const cards: { key: keyof Metrics; label: string; icon: IconName; unit: string; color: string; max: number }[] = [
    { key: 'cpu', label: 'CPU 占用', icon: 'cpu', unit: '%', color: 'var(--info)', max: 100 },
    { key: 'npu', label: 'NPU 占用', icon: 'npu', unit: '%', color: 'var(--primary)', max: 100 },
    { key: 'mem', label: '内存占用', icon: 'memory', unit: '%', color: 'var(--success)', max: 100 },
    { key: 'temp', label: '核心温度', icon: 'thermo', unit: '°C', color: 'var(--warning)', max: 100 },
    { key: 'power', label: '整机功耗', icon: 'zap', unit: 'W', color: 'var(--info)', max: 100 },
  ];

  const cores = useMemo(() => [0, 1, 2].map((i) => 40 + ((Date.now() / 900 + i * 37) % 50)), []);

  return (
    <div className="page-enter">
      <div className="page-head">
        <div>
          <h1>
            运行监控 <span className="grad">Monitor</span>
          </h1>
          <p>实时展示 RK3576 开发板运行状态与 CPU / NPU / 内存 / 温度 / 功耗等关键指标。</p>
        </div>
        <Badge tone="success"><span className="status-dot" style={{ marginRight: 6 }} /> 实时刷新 · 1s</Badge>
      </div>

      <div className="grid grid-5 stagger" style={{ marginBottom: 16 }}>
        {cards.map((c) => (
          <GlassCard key={c.key} hoverable className="metric-card">
            <div className="metric-top">
              <span className="metric-label"><Icon name={c.icon} size={14} /> {c.label}</span>
              <span style={{ color: c.color }}><Icon name={c.icon} size={15} /></span>
            </div>
            <div className="metric-value">
              <Num>{c.key === 'power' ? cur.power.toFixed(1) : Math.round(cur[c.key])}</Num>
              <small>{c.unit}</small>
            </div>
            <Sparkline data={pick(c.key)} color={c.color} height={30} />
            <div className="metric-sub">
              {c.key === 'npu' && '3 核心 · 812 MHz'}
              {c.key === 'cpu' && '4×A72 + 4×A53'}
              {c.key === 'mem' && '7.4 / 16 GB'}
              {c.key === 'temp' && '阈值 85°C'}
              {c.key === 'power' && '待机 3.2 W'}
            </div>
          </GlassCard>
        ))}
      </div>

      <div className="grid split-2-1">
        <GlassCard>
          <div className="card-head">
            <div className="card-title"><span className="ico"><Icon name="activity" size={14} /></span>资源占用趋势</div>
            <div className="chart-legend">
              <span><i style={{ background: 'var(--primary)' }} />NPU</span>
              <span><i style={{ background: 'var(--info)' }} />CPU</span>
              <span><i style={{ background: 'var(--success)' }} />内存</span>
            </div>
          </div>
          <div className="card-body">
            <div className="chart-wrap">
              <AreaChart series={[pick('npu'), pick('cpu'), pick('mem')]} colors={['var(--primary)', 'var(--info)', 'var(--success)']} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 11, color: 'var(--text-3)' }}>
              <span>-40s</span><span>-30s</span><span>-20s</span><span>-10s</span><span>现在</span>
            </div>
          </div>
        </GlassCard>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <GlassCard>
            <div className="card-head">
              <div className="card-title"><span className="ico"><Icon name="npu" size={14} /></span>NPU 核心</div>
              <Badge tone="primary">6 TOPS</Badge>
            </div>
            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {cores.map((v, i) => (
                <div className="core-row" key={i}>
                  <span className="lbl">Core {i}</span>
                  <div className="progress" style={{ flex: 1 }}><i style={{ width: `${v}%` }} /></div>
                  <span className="num">{Math.round(v)}%</span>
                </div>
              ))}
              <div className="kv" style={{ fontSize: 12, marginTop: 4 }}>
                <dt>推理帧率</dt><dd>24.6 tokens/s</dd>
                <dt>模型延迟</dt><dd>86 ms</dd>
                <dt>运行模型</dt><dd>Qwen2-VL-2B</dd>
              </div>
            </div>
          </GlassCard>

          <GlassCard>
            <div className="card-head">
              <div className="card-title"><span className="ico"><Icon name="board" size={14} /></span>设备信息</div>
            </div>
            <div className="card-body">
              <dl className="kv">
                <dt>型号</dt><dd>RK3576</dd>
                <dt>固件</dt><dd>v1.9.2</dd>
                <dt>IP 地址</dt><dd>192.168.31.42</dd>
                <dt>运行时长</dt><dd>3 天 4 小时</dd>
                <dt>CPU</dt><dd>4×A72 + 4×A53</dd>
                <dt>内存</dt><dd>16 GB LPDDR4</dd>
              </dl>
            </div>
          </GlassCard>
        </div>
      </div>
    </div>
  );
}
