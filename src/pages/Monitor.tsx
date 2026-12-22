import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, GlassCard, Num, Progress, Sparkline } from '../components/ui';
import { Icon, IconName } from '../components/Icons';
import { Modal } from '../components/Modal';
import { api } from '../api/client';
import type { FreqDomain, FreqResultItem, MonitorSample, TaskInfo } from '../api/types';
import { useApp, useTask } from '../store/AppContext';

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

function fmtFreq(v: number | null | undefined, unit: 'kHz' | 'Hz'): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '未知';
  if (unit === 'kHz') return `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 2)} MHz`;
  return `${(v / 1e6).toFixed(v % 1e6 === 0 ? 0 : 1)} MHz`;
}

function fmtUptime(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return '未知';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d > 0 ? `${d} 天 ${h} 小时` : h > 0 ? `${h} 小时 ${m} 分钟` : `${m} 分钟`;
}

function fmtTime(iso?: string): string {
  if (!iso) return '未知';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '未知' : d.toLocaleTimeString();
}

/** 支持空值断线的面积图（真实数据读不到时断开，不补零伪造） */
function AreaChart({
  series,
  colors,
  height = 220,
}: {
  series: (number | null)[][];
  colors: string[];
  height?: number;
}) {
  const w = 800;
  const n = series[0]?.length ?? 0;
  const max = 100;
  const toY = (v: number) => height - (v / max) * (height - 12) - 6;
  const segments = series.map((s) => {
    const segs: { x: number; y: number }[][] = [];
    let cur: { x: number; y: number }[] = [];
    s.forEach((v, i) => {
      if (v === null || !Number.isFinite(v)) {
        if (cur.length) { segs.push(cur); cur = []; }
        return;
      }
      const x = n > 1 ? (i / (n - 1)) * w : 0;
      cur.push({ x, y: toY(Math.max(0, Math.min(max, v))) });
    });
    if (cur.length) segs.push(cur);
    return segs;
  });
  return (
    <svg width="100%" height={height} viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none">
      {[0.25, 0.5, 0.75].map((g) => (
        <line key={g} x1="0" x2={w} y1={height * g} y2={height * g} stroke="var(--grid-line)" strokeDasharray="4 6" />
      ))}
      {segments.map((segs, si) =>
        segs.map((seg, i) => {
          const pts = seg.map((p) => `${p.x},${p.y}`).join(' ');
          const poly = seg.length >= 2
            ? `${seg[0].x},${height} ${pts} ${seg[seg.length - 1].x},${height}`
            : '';
          return (
            <g key={`${si}-${i}`}>
              {poly && <polygon points={poly} fill={colors[si]} opacity="0.12" />}
              {seg.length >= 2 && (
                <polyline points={pts} fill="none" stroke={colors[si]} strokeWidth="2" strokeLinejoin="round" />
              )}
              {seg.length === 1 && <circle cx={seg[0].x} cy={seg[0].y} r="2.5" fill={colors[si]} />}
            </g>
          );
        }),
      )}
    </svg>
  );
}

interface CardView {
  key: string;
  label: string;
  icon: IconName;
  color: string;
  value: string;
  unit: string;
  data: (number | null)[];
  sub: string;
}

export function Monitor() {
  const { mode, currentDevice, subscribeMonitor, toast, wsStatus } = useApp();
  const [hist, setHist] = useState<Metrics[]>(initHist);
  const [sample, setSample] = useState<MonitorSample | null>(null);
  const [rh, setRh] = useState<MonitorSample[]>([]);
  const [sampleReceived, setSampleReceived] = useState(false);

  // 调频相关状态
  const [domains, setDomains] = useState<FreqDomain[]>([]);
  const [domainsLoading, setDomainsLoading] = useState(false);
  const [domainsError, setDomainsError] = useState('');
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [applyTaskId, setApplyTaskId] = useState<string | null>(null);
  const [startingApply, setStartingApply] = useState(false);
  const applyTask = useTask(applyTaskId);
  const handled = useRef<Set<string>>(new Set());
  const devId = currentDevice?.id;

  const loadDomains = useCallback(async (id: string, silent = false) => {
    setDomainsLoading(true);
    setDomainsError('');
    try {
      const r = await api.freq.options(id);
      setDomains(r.domains);
      setSelected((prev) => {
        const next: Record<string, number> = {};
        for (const d of r.domains) {
          const prevVal = prev[d.key];
          if (d.supported && prevVal && d.available.includes(prevVal)) next[d.key] = prevVal;
          else if (d.supported) next[d.key] = d.current && d.available.includes(d.current) ? d.current : d.available[d.available.length - 1];
          else next[d.key] = 0;
        }
        return next;
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : '读取可用频率失败';
      setDomainsError(msg);
      setDomains([]);
      if (!silent) toast(msg, 'error');
    } finally {
      setDomainsLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    setDomains([]);
    setSelected({});
    setDomainsError('');
    setApplyTaskId(null);
    if (devId) void loadDomains(devId);
  }, [devId, loadDomains]);

  // 真实模式：订阅 WS 监控样本
  useEffect(() => {
    if (mode !== 'real' || !devId) {
      setSample(null);
      setRh([]);
      setSampleReceived(false);
      return;
    }
    setSample(null);
    setRh([]);
    setSampleReceived(false);
    const unsub = subscribeMonitor(devId, (s) => {
      setSample(s);
      setSampleReceived(true);
      setRh((h) => [...h.slice(-47), s]);
    });
    return unsub;
  }, [mode, devId, subscribeMonitor]);

  // Mock 模式：保留演示动画
  useEffect(() => {
    if (mode !== 'mock') return;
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
  }, [mode]);

  // 调频任务状态处理
  useEffect(() => {
    if (!applyTask || handled.current.has(applyTask.id)) return;
    if (applyTask.status === 'completed') {
      handled.current.add(applyTask.id);
      toast(applyTask.message || '性能调频成功', 'success');
      if (devId) void loadDomains(devId, true);
    } else if (applyTask.status === 'failed') {
      handled.current.add(applyTask.id);
      toast(applyTask.error?.message || applyTask.message || '性能调频失败', 'error');
      if (devId) void loadDomains(devId, true);
    }
  }, [applyTask, devId, toast, loadDomains]);

  const mockCur = hist[hist.length - 1];
  const mockPick = (k: keyof Metrics) => hist.map((h) => h[k]);

  const realCards: CardView[] = [
    {
      key: 'cpu', label: 'CPU 占用', icon: 'cpu', color: 'var(--info)',
      value: sample?.cpu !== null && sample?.cpu !== undefined ? String(Math.round(sample.cpu)) : '未知',
      unit: sample?.cpu !== null && sample?.cpu !== undefined ? '%' : '',
      data: rh.map((s) => s.cpu),
      sub: `主频 ${fmtFreq(sample?.freqs?.cpu0, 'kHz')} / ${fmtFreq(sample?.freqs?.cpu4, 'kHz')}`,
    },
    {
      key: 'npu', label: 'NPU 占用', icon: 'npu', color: 'var(--primary)',
      value: sample?.npu !== null && sample?.npu !== undefined ? String(Math.round(sample.npu)) : '未知',
      unit: sample?.npu !== null && sample?.npu !== undefined ? '%' : '',
      data: rh.map((s) => s.npu),
      sub: `NPU 频率 ${fmtFreq(sample?.freqs?.npu, 'Hz')}`,
    },
    {
      key: 'mem', label: '内存占用', icon: 'memory', color: 'var(--success)',
      value: sample?.mem !== null && sample?.mem !== undefined ? String(Math.round(sample.mem)) : '未知',
      unit: sample?.mem !== null && sample?.mem !== undefined ? '%' : '',
      data: rh.map((s) => s.mem),
      sub: sample?.memUsedMb !== null && sample?.memUsedMb !== undefined && sample?.memTotalMb !== null && sample?.memTotalMb !== undefined
        ? `${Math.round(sample.memUsedMb)} / ${Math.round(sample.memTotalMb)} MB`
        : '未知',
    },
    {
      key: 'temp', label: '核心温度', icon: 'thermo', color: 'var(--warning)',
      value: sample?.temp !== null && sample?.temp !== undefined ? String(Math.round(sample.temp)) : '未知',
      unit: sample?.temp !== null && sample?.temp !== undefined ? '°C' : '',
      data: rh.map((s) => s.temp),
      sub: '来源 thermal_zone',
    },
    {
      key: 'power', label: '整机功耗', icon: 'zap', color: 'var(--info)',
      value: '未知', unit: '', data: [],
      sub: '未接入功耗采集',
    },
  ];

  const mockCards: CardView[] = [
    { key: 'cpu', label: 'CPU 占用', icon: 'cpu', color: 'var(--info)', value: String(Math.round(mockCur.cpu)), unit: '%', data: mockPick('cpu'), sub: '4×A72 + 4×A53（演示）' },
    { key: 'npu', label: 'NPU 占用', icon: 'npu', color: 'var(--primary)', value: String(Math.round(mockCur.npu)), unit: '%', data: mockPick('npu'), sub: '3 核心（演示）' },
    { key: 'mem', label: '内存占用', icon: 'memory', color: 'var(--success)', value: String(Math.round(mockCur.mem)), unit: '%', data: mockPick('mem'), sub: '7.4 / 16 GB（演示）' },
    { key: 'temp', label: '核心温度', icon: 'thermo', color: 'var(--warning)', value: String(Math.round(mockCur.temp)), unit: '°C', data: mockPick('temp'), sub: '阈值 85°C（演示）' },
    { key: 'power', label: '整机功耗', icon: 'zap', color: 'var(--info)', value: mockCur.power.toFixed(1), unit: 'W', data: mockPick('power'), sub: '待机 3.2 W（演示）' },
  ];

  const cards = mode === 'real' ? realCards : mockCards;

  const chartSeries: (number | null)[][] =
    mode === 'real'
      ? [
          Array.from({ length: 48 }, (_, i) => rh[i - (48 - rh.length)]?.npu ?? null),
          Array.from({ length: 48 }, (_, i) => rh[i - (48 - rh.length)]?.cpu ?? null),
          Array.from({ length: 48 }, (_, i) => rh[i - (48 - rh.length)]?.mem ?? null),
        ]
      : [mockPick('npu'), mockPick('cpu'), mockPick('mem')];

  const cores = useMemo(
    () => (mode === 'real'
      ? (sample?.cores || []).map((v) => (v === null || v === undefined ? null : Math.max(0, Math.min(100, v))))
      : [0, 1, 2].map((i) => 40 + ((Date.now() / 900 + i * 37) % 50))),
    [mode, sample],
  );

  const supportedDomains = domains.filter((d) => d.supported);
  const canApply = Boolean(devId) && domains.length === 5 && supportedDomains.length === 5 &&
    domains.every((d) => Number(selected[d.key]) > 0);

  const applyHighest = () => {
    const next: Record<string, number> = {};
    for (const d of domains) {
      if (d.supported && d.available.length > 0) next[d.key] = d.available[d.available.length - 1];
      else next[d.key] = 0;
    }
    setSelected(next);
  };

  const submitApply = async () => {
    if (!devId || startingApply) return;
    if (!canApply) {
      toast('部分频率域不可用或未选择目标频率，无法执行定频', 'warning');
      return;
    }
    setStartingApply(true);
    try {
      const payload: Record<string, number> = {};
      for (const d of domains) payload[d.key] = selected[d.key];
      const r = await api.freq.apply(devId, payload);
      setApplyTaskId(r.taskId);
      setConfirmOpen(false);
    } catch (e) {
      toast(e instanceof Error ? e.message : '发起定频任务失败', 'error');
    } finally {
      setStartingApply(false);
    }
  };

  const applyRunning = applyTask && (applyTask.status === 'pending' || applyTask.status === 'running');
  const applyResult =
    applyTask && !applyRunning
      ? (applyTask.result as { items: FreqResultItem[]; allSuccess: boolean; note?: string } | undefined)
      : undefined;
  const resultItems: FreqResultItem[] = applyResult?.items || [];

  const renderTaskBox = (task: TaskInfo) => (
    <div className="task-box">
      <Progress value={task.progress} success={task.status === 'completed'} />
      <div className="task-box-head">
        <span>{task.message || '处理中…'}</span>
        <span className="mono">{Math.round(task.progress)}%</span>
      </div>
    </div>
  );

  return (
    <div className="page-enter">
      <div className="page-head">
        <div>
          <h1>
            运行监控 <span className="grad">Monitor</span>
          </h1>
          <p>
            {mode === 'real'
              ? '通过后端 SSH 定时采样（每 2 秒）并经 WebSocket 推送 RK3576 运行状态；无法读取的指标标记为「未知」。'
              : 'Mock 演示模式：以下指标为演示动画数据，不代表真实设备状态。'}
          </p>
        </div>
        {mode === 'real' ? (
          <Badge tone={sampleReceived ? 'success' : 'warning'}>
            <span className={`status-dot ${sampleReceived ? '' : 'offline'}`} style={{ marginRight: 6 }} />
            {sampleReceived ? '实时推送 · 2s' : wsStatus === 'online' ? '等待设备采样…' : 'WebSocket 离线'}
          </Badge>
        ) : (
          <Badge tone="info">Mock 演示数据 · 1s</Badge>
        )}
      </div>

      {mode === 'real' && !currentDevice && (
        <GlassCard style={{ marginBottom: 16 }}>
          <div className="empty">
            还没有选择设备。请先在「设备管理」中添加并选择一台 RK3576，监控数据来源于真实 SSH 采样。
            <div style={{ marginTop: 12 }}>
              <Button size="sm" variant="soft" onClick={() => { window.location.hash = '#/devices'; }}>
                <Icon name="board" size={13} /> 去设备管理
              </Button>
            </div>
          </div>
        </GlassCard>
      )}

      <div className="grid grid-5 stagger" style={{ marginBottom: 16 }}>
        {cards.map((c) => {
          const known = c.data.filter((v): v is number => v !== null && Number.isFinite(v));
          return (
            <GlassCard key={c.key} hoverable className="metric-card">
              <div className="metric-top">
                <span className="metric-label"><Icon name={c.icon} size={14} /> {c.label}</span>
                <span style={{ color: c.color }}><Icon name={c.icon} size={15} /></span>
              </div>
              <div className="metric-value">
                {c.value === '未知' ? (
                  <span style={{ fontSize: 22, color: 'var(--text-3)' }}>未知</span>
                ) : (
                  <>
                    <Num>{c.value}</Num>
                    <small>{c.unit}</small>
                  </>
                )}
              </div>
              {known.length >= 2 ? (
                <Sparkline data={known} color={c.color} height={30} />
              ) : (
                <div style={{ height: 30, fontSize: 11, color: 'var(--text-3)', display: 'flex', alignItems: 'center' }}>
                  {mode === 'real' ? (sampleReceived ? '暂无趋势数据' : '等待采样') : ''}
                </div>
              )}
              <div className="metric-sub">{c.sub}</div>
            </GlassCard>
          );
        })}
      </div>

      <div className="grid split-2-1" style={{ marginBottom: 16 }}>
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
              <AreaChart series={chartSeries} colors={['var(--primary)', 'var(--info)', 'var(--success)']} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 11, color: 'var(--text-3)' }}>
              <span>-{mode === 'real' ? '96s' : '40s'}</span><span>-30s</span><span>-20s</span><span>-10s</span><span>现在</span>
            </div>
            {mode === 'real' && !sampleReceived && (
              <div style={{ fontSize: 11.5, color: 'var(--text-3)', marginTop: 8 }}>
                {currentDevice ? '尚未收到监控样本：请确认设备可达、root SSH 密码正确，或稍候重试。' : '未选择设备。'}
              </div>
            )}
          </div>
        </GlassCard>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <GlassCard>
            <div className="card-head">
              <div className="card-title"><span className="ico"><Icon name="npu" size={14} /></span>NPU 核心</div>
              <Badge tone="primary">6 TOPS</Badge>
            </div>
            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {cores.length === 0 && (
                <div style={{ fontSize: 12, color: 'var(--text-3)' }}>核心占用：未知</div>
              )}
              {cores.map((v, i) => (
                <div className="core-row" key={i}>
                  <span className="lbl">Core {i}</span>
                  <div className="progress" style={{ flex: 1 }}><i style={{ width: `${v ?? 0}%` }} /></div>
                  <span className="num">{v === null ? '未知' : `${Math.round(v)}%`}</span>
                </div>
              ))}
              <div className="kv" style={{ fontSize: 12, marginTop: 4 }}>
                <dt>推理帧率</dt><dd>{mode === 'real' ? '未知' : '24.6 tokens/s'}</dd>
                <dt>模型延迟</dt><dd>{mode === 'real' ? '未知' : '86 ms'}</dd>
                <dt>运行模型</dt><dd>{mode === 'real' ? (currentDevice?.display.models[0] || '未知') : 'Qwen2-VL-2B'}</dd>
              </div>
            </div>
          </GlassCard>

          <GlassCard>
            <div className="card-head">
              <div className="card-title"><span className="ico"><Icon name="board" size={14} /></span>设备信息</div>
              {mode === 'real' && currentDevice && <Badge tone="neutral">{currentDevice.name}</Badge>}
            </div>
            <div className="card-body">
              {mode === 'real' ? (
                <dl className="kv">
                  <dt>设备</dt><dd>{currentDevice ? `${currentDevice.name}（${currentDevice.ip}）` : '未选择'}</dd>
                  <dt>系统版本</dt><dd>{currentDevice?.display.os || '未知'}</dd>
                  <dt>NPU 驱动</dt><dd>{currentDevice?.display.npuDriver || '未知'}</dd>
                  <dt>RKNN Runtime</dt><dd>{currentDevice?.display.rknnRuntime || '未知'}</dd>
                  <dt>运行时长</dt><dd>{fmtUptime(sample?.uptimeSec)}</dd>
                  <dt>CPU 小核簇</dt><dd>{fmtFreq(sample?.freqs?.cpu0, 'kHz')}</dd>
                  <dt>CPU 大核簇</dt><dd>{fmtFreq(sample?.freqs?.cpu4, 'kHz')}</dd>
                  <dt>NPU</dt><dd>{fmtFreq(sample?.freqs?.npu, 'Hz')}</dd>
                  <dt>GPU</dt><dd>{fmtFreq(sample?.freqs?.gpu, 'Hz')}</dd>
                  <dt>DDR</dt><dd>{fmtFreq(sample?.freqs?.ddr, 'Hz')}</dd>
                  <dt>样本时间</dt><dd>{fmtTime(sample?.time)}</dd>
                </dl>
              ) : (
                <dl className="kv">
                  <dt>型号</dt><dd>RK3576（演示）</dd>
                  <dt>固件</dt><dd>v1.9.2（演示）</dd>
                  <dt>IP 地址</dt><dd>{currentDevice?.ip || '192.168.31.42'}</dd>
                  <dt>运行时长</dt><dd>3 天 4 小时（演示）</dd>
                  <dt>CPU</dt><dd>4×A72 + 4×A53</dd>
                  <dt>内存</dt><dd>16 GB LPDDR4</dd>
                </dl>
              )}
            </div>
          </GlassCard>
        </div>
      </div>

      {/* 性能调频 */}
      <GlassCard>
        <div className="card-head">
          <div className="card-title">
            <span className="ico"><Icon name="zap" size={14} /></span>性能调频（CPU / NPU / GPU / DDR）
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Button size="sm" variant="ghost" onClick={() => devId && void loadDomains(devId)} disabled={!devId || domainsLoading}>
              <Icon name="refresh" size={13} className={domainsLoading ? 'spin' : ''} /> 刷新可用频率
            </Button>
            <Button size="sm" variant="soft" onClick={applyHighest} disabled={supportedDomains.length === 0}>
              <Icon name="sparkles" size={13} /> 最高性能预设
            </Button>
          </div>
        </div>
        <div className="card-body">
          {!currentDevice && (
            <div className="empty">请先选择设备后再读取可用频率。</div>
          )}
          {currentDevice && (
            <>
              <div className="inline-note" style={{ marginBottom: 12 }}>
                由后端上传并执行 <span className="mono">rkllm/scripts/fix_freq_rk3576.sh</span>，通过 <span className="mono">--cpu0= --cpu4= --npu= --gpu= --ddr=</span> 参数下发目标频率，执行后逐项回读校验并返回结果。调频仅在运行时生效，开发板重启后恢复默认策略。
              </div>
              {domainsError && <div className="inline-error" style={{ marginBottom: 12 }}>读取频率失败：{domainsError}</div>}
              {domainsLoading && domains.length === 0 && (
                <div style={{ fontSize: 12.5, color: 'var(--text-3)' }}>正在通过后端连接设备读取可用频率…</div>
              )}
              {domains.length > 0 && (
                <div className="freq-grid">
                  {domains.map((d) => {
                    const curVal = selected[d.key];
                    return (
                      <div key={d.key} className={`freq-item ${d.supported ? '' : 'unsupported'}`}>
                        <div className="freq-item-head">
                          <div>
                            <div className="freq-label">{d.label}</div>
                            <div className="mono freq-node">{d.node}</div>
                          </div>
                          <Badge tone={d.supported ? 'info' : 'neutral'}>
                            当前 {fmtFreq(d.current, d.unit)}
                          </Badge>
                        </div>
                        {d.supported ? (
                          <select
                            className="input device-select"
                            style={{ width: '100%', marginTop: 8 }}
                            value={curVal ?? ''}
                            onChange={(e) => setSelected({ ...selected, [d.key]: Number(e.target.value) })}
                          >
                            {d.available.map((v) => (
                              <option key={v} value={v}>
                                {fmtFreq(v, d.unit)}（{v} {d.unit}）
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div className="freq-unsupported">
                            未知 / 不支持：{d.reason || '设备未提供该频率节点'}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {domains.length > 0 && !canApply && (
                <div className="inline-error" style={{ marginTop: 12 }}>
                  部分频率域不可用或未选择目标频率，无法执行一键定频（5 个频率域均需可用并选定目标值）。
                </div>
              )}
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 16, flexWrap: 'wrap' }}>
                <Button onClick={() => setConfirmOpen(true)} disabled={!canApply || Boolean(applyRunning) || Boolean(startingApply)}>
                  <Icon name="check" size={15} /> 确认执行定频
                </Button>
                {applyRunning && applyTask && <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{applyTask.message}</span>}
                <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                  目标值：{domains.filter((d) => d.supported).map((d) => `${d.key.toUpperCase()} ${fmtFreq(selected[d.key], d.unit)}`).join(' · ') || '—'}
                </span>
              </div>
              {applyRunning && applyTask && (
                <div style={{ marginTop: 14 }}>
                  {renderTaskBox(applyTask)}
                  <div className="task-logs" style={{ marginTop: 8 }}>
                    {applyTask.logs.slice(-8).map((l, i) => (
                      <div key={i} className={`task-log log-${l.level}`}>{l.text}</div>
                    ))}
                  </div>
                </div>
              )}
              {applyTask && (applyTask.status === 'completed' || applyTask.status === 'failed') && (
                <div style={{ marginTop: 14 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                    <Badge tone={applyTask.status === 'completed' ? 'success' : 'error'}>
                      {applyTask.status === 'completed' ? '调频成功' : '调频存在问题'}
                    </Badge>
                    <span style={{ fontSize: 12.5, color: 'var(--text-2)' }}>
                      {applyTask.status === 'completed' ? applyTask.message : (applyTask.error?.message || applyTask.message)}
                    </span>
                  </div>
                  {resultItems.length > 0 && (
                    <div className="freq-result-list">
                      {resultItems.map((it) => {
                        const dom = domains.find((d) => d.key === it.key);
                        const unit = dom?.unit || 'Hz';
                        return (
                          <div key={it.key} className={`freq-result ${it.success ? 'ok' : 'fail'}`}>
                            <span className="freq-result-icon">
                              <Icon name={it.success ? 'check' : 'x'} size={13} />
                            </span>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div className="freq-result-label">{it.label}</div>
                              <div className="freq-result-msg">{it.message}</div>
                            </div>
                            <div className="mono freq-result-val">
                              目标 {fmtFreq(it.requested, unit)} / 回读 {fmtFreq(it.actual, unit)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {applyResult?.note && <div className="inline-note" style={{ marginTop: 8 }}>{applyResult.note}</div>}
                </div>
              )}
            </>
          )}
        </div>
      </GlassCard>

      {confirmOpen && (
        <Modal
          title="确认执行性能调频"
          onClose={() => setConfirmOpen(false)}
          width={520}
          footer={
            <div style={{ display: 'flex', gap: 8 }}>
              <Button variant="ghost" onClick={() => setConfirmOpen(false)}>取消</Button>
              <Button onClick={() => void submitApply()} disabled={startingApply || !canApply}>
                <Icon name="check" size={14} /> {startingApply ? '提交中…' : '确认执行'}
              </Button>
            </div>
          }
        >
          <p style={{ fontSize: 13, lineHeight: 1.8, color: 'var(--text-2)' }}>
            将通过后端上传并执行定频脚本，把以下频率设置到设备 {currentDevice?.name}（{currentDevice?.ip}）：
          </p>
          <dl className="kv" style={{ marginTop: 10 }}>
            {domains.map((d) => (
              <React.Fragment key={d.key}>
                <dt>{d.label}</dt>
                <dd>{d.supported ? fmtFreq(selected[d.key], d.unit) : '不可用'}</dd>
              </React.Fragment>
            ))}
          </dl>
          <div className="inline-note" style={{ marginTop: 12 }}>
            调频仅在运行时生效，开发板重启后恢复默认策略。执行完成后将逐项回读校验并展示成功/失败结果。
          </div>
        </Modal>
      )}
    </div>
  );
}
