import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Button, GlassCard, Progress } from '../components/ui';
import { Icon } from '../components/Icons';
import { BoardDirPicker } from '../components/BoardDirPicker';
import { api } from '../api/client';
import type { Artifact, DeployResult, PrecheckItem, PrecheckResult } from '../api/types';
import { useApp, useTask } from '../store/AppContext';

const PRECHECK_META: { key: string; label: string }[] = [
  { key: 'online', label: '设备是否在线' },
  { key: 'board', label: '开发板型号是否匹配' },
  { key: 'arch', label: '系统架构是否兼容' },
  { key: 'npu', label: 'NPU 驱动是否正常' },
  { key: 'runtime', label: 'RKNN Runtime 是否匹配' },
  { key: 'storage', label: '剩余存储空间是否足够' },
  { key: 'memory', label: '内存是否满足运行要求' },
  { key: 'file', label: '模型文件是否完整' },
];

const BASE_STEPS: { key: string; label: string }[] = [
  { key: 'push', label: '推送模型' },
  { key: 'runtime', label: '安装运行时' },
  { key: 'config', label: '写入配置' },
  { key: 'start', label: '启动服务' },
  { key: 'health', label: '健康检查' },
];

function fmtTime(iso?: string): string {
  if (!iso) return '未知';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '未知' : d.toLocaleString();
}

function shortHash(h: string): string {
  return h.length > 16 ? `${h.slice(0, 8)}…${h.slice(-8)}` : h;
}

function formatBytes(n: number): string {
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

export function Deploy({ onNavigate }: { onNavigate: (r: 'chat' | 'devices') => void }) {
  const { currentDevice, refreshDevices, toast, mode } = useApp();
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [artifactId, setArtifactId] = useState('');
  const [precheckTaskId, setPrecheckTaskId] = useState<string | null>(null);
  const [deployTaskId, setDeployTaskId] = useState<string | null>(null);
  const [busy, setBusy] = useState<'test' | 'probe' | ''>('');
  const [starting, setStarting] = useState('');
  const [remoteDir, setRemoteDir] = useState('');
  const [dirPickerOpen, setDirPickerOpen] = useState(false);
  const precheckTask = useTask(precheckTaskId);
  const deployTask = useTask(deployTaskId);
  const handled = useRef<Set<string>>(new Set());
  const logRef = useRef<HTMLDivElement>(null);

  const loadArtifacts = useCallback(async () => {
    try {
      const list = await api.artifacts.list();
      setArtifacts(list);
      setArtifactId((prev) => (prev && list.some((a) => a.id === prev) ? prev : list[0]?.id || ''));
    } catch (e) {
      toast(e instanceof Error ? e.message : '获取产物列表失败', 'error');
    }
  }, [toast]);

  useEffect(() => {
    void loadArtifacts();
  }, [loadArtifacts]);

  // 切换设备时清空任务与产物选择状态，并重置目标目录为设备默认目录
  const devId = currentDevice?.id;
  const devModelsDir = currentDevice?.modelsDir || '';
  useEffect(() => {
    setPrecheckTaskId(null);
    setDeployTaskId(null);
  }, [devId]);
  // 设备默认目录变化（如上次部署记住了新目录）时同步目标目录
  useEffect(() => {
    setRemoteDir(devModelsDir);
  }, [devModelsDir]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: 99999 });
  }, [deployTask?.logs.length]);

  // 部署前检查任务状态处理
  useEffect(() => {
    if (!precheckTask || handled.current.has(precheckTask.id)) return;
    if (precheckTask.status === 'completed') {
      handled.current.add(precheckTask.id);
      toast(precheckTask.message || '部署前检查全部通过', 'success');
      void refreshDevices();
    } else if (precheckTask.status === 'failed') {
      handled.current.add(precheckTask.id);
      const res = precheckTask.result as PrecheckResult | undefined;
      const failed = res?.checks?.filter((c) => !c.passed) || [];
      if (failed.length > 0) {
        toast(`部署前检查未通过（${failed.length} 项失败）：${failed[0].label} — ${failed[0].detail}`, 'error');
      } else {
        toast(precheckTask.error?.message || precheckTask.message || '部署前检查失败', 'error');
      }
      void refreshDevices();
    }
  }, [precheckTask, toast, refreshDevices]);

  // 部署任务状态处理
  useEffect(() => {
    if (!deployTask || handled.current.has(deployTask.id)) return;
    if (deployTask.status === 'completed') {
      handled.current.add(deployTask.id);
      toast(deployTask.message || '部署任务完成', 'success');
      void refreshDevices();
    } else if (deployTask.status === 'failed') {
      handled.current.add(deployTask.id);
      toast(deployTask.error?.message || deployTask.message || '部署失败', 'error');
      void refreshDevices();
    }
  }, [deployTask, toast, refreshDevices]);

  const testConnection = async () => {
    if (!currentDevice || busy) return;
    setBusy('test');
    try {
      const r = await api.devices.test(currentDevice.id);
      toast(`${r.message}（延迟 ${r.latencyMs} ms）`, 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '连接测试失败', 'error');
    } finally {
      setBusy('');
    }
  };

  const probe = async () => {
    if (!currentDevice || busy) return;
    setBusy('probe');
    try {
      await api.devices.probe(currentDevice.id);
      await refreshDevices();
      toast('设备探测完成', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '设备探测失败', 'error');
    } finally {
      setBusy('');
    }
  };

  const startPrecheck = async () => {
    if (!currentDevice || starting) return;
    if (!artifactId) {
      toast('请先选择部署产物（可在模型工场完成下载）', 'warning');
      return;
    }
    const dir = (remoteDir || currentDevice.modelsDir).trim();
    if (!dir.startsWith('/')) {
      toast('板端部署目录必须为绝对路径', 'warning');
      return;
    }
    setStarting('precheck');
    try {
      const r = await api.precheck(currentDevice.id, { artifactId, remoteDir: dir });
      setPrecheckTaskId(r.taskId);
      setDeployTaskId(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : '发起部署前检查失败', 'error');
    } finally {
      setStarting('');
    }
  };

  const startDeploy = async () => {
    if (!currentDevice || starting) return;
    if (!artifactId) return;
    const dir = (remoteDir || currentDevice.modelsDir).trim();
    if (!dir.startsWith('/')) {
      toast('板端部署目录必须为绝对路径', 'warning');
      return;
    }
    setStarting('deploy');
    try {
      const r = await api.deploy(currentDevice.id, { artifactId, remoteDir: dir });
      setDeployTaskId(r.taskId);
    } catch (e) {
      toast(e instanceof Error ? e.message : '发起部署任务失败', 'error');
    } finally {
      setStarting('');
    }
  };

  if (!currentDevice) {
    return (
      <div className="page-enter">
        <div className="page-head">
          <div>
            <h1>
              一键部署 <span className="grad">Deploy</span>
            </h1>
            <p>选择已登记的设备，先通过 8 项部署前检查，再自动部署 rkllm_server_demo 到 RK3576。</p>
          </div>
        </div>
        <GlassCard>
          <div className="empty" style={{ display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'center' }}>
            <span>还没有可用的设备，请先在「设备管理」中添加 RK3576 的 IP 与 SSH 信息。</span>
            <Button onClick={() => onNavigate('devices')}>
              <Icon name="board" size={15} /> 去添加设备
            </Button>
          </div>
        </GlassCard>
      </div>
    );
  }

  const selectedArtifact = artifacts.find((a) => a.id === artifactId) || null;
  const precheckRunning = precheckTask && (precheckTask.status === 'pending' || precheckTask.status === 'running');
  const deployRunning = deployTask && (deployTask.status === 'pending' || deployTask.status === 'running');

  const preResult =
    precheckTask && !precheckRunning ? (precheckTask.result as PrecheckResult | undefined) : undefined;
  const lastPre = currentDevice.lastPrecheck;
  const lastPreChecks: PrecheckItem[] | null =
    lastPre && lastPre.artifactId === artifactId ? lastPre.checks : null;
  const checks: PrecheckItem[] | null = preResult?.checks ?? lastPreChecks;
  const precheckPassed = Boolean(
    (preResult?.passed && preResult.artifactId === artifactId) ||
    (!precheckRunning && lastPre && lastPre.passed && lastPre.artifactId === artifactId),
  );

  const deployResult = deployTask && !deployRunning ? (deployTask.result as DeployResult | undefined) : undefined;
  const deploySteps = BASE_STEPS.map((base) => {
    const live = deployTask?.steps?.find((s) => s.key === base.key);
    const fromRes = deployResult?.steps?.find((s) => s.key === base.key);
    const src = deployRunning ? live : (fromRes || live);
    return {
      key: base.key,
      label: src?.label || base.label,
      status: src?.status ?? ('pending' as const),
      detail: src?.detail || (deployRunning ? '等待执行' : '待执行'),
    };
  });

  const checkMap = new Map((checks || []).map((c) => [c.key, c]));
  const passedCount = checks ? checks.filter((c) => c.passed).length : 0;

  return (
    <div className="page-enter">
      <div className="page-head">
        <div>
          <h1>
            一键部署 <span className="grad">Deploy</span>
          </h1>
          <p>先完成 8 项部署前检查，全部通过后自动推送模型、部署 rkllm_server_demo 并启动板端推理服务，健康检查通过即就绪。</p>
        </div>
        {precheckPassed ? (
          <Badge tone="success"><Icon name="shield" size={13} /> 部署前检查已通过</Badge>
        ) : (
          <Badge tone="warning"><Icon name="shield" size={13} /> 需通过全部检查</Badge>
        )}
      </div>

      <div className="grid split-2-1">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <GlassCard>
            <div className="card-head">
              <div className="card-title">
                <span className="ico"><Icon name="board" size={14} /></span>当前设备
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {mode === 'mock' && <Badge tone="neutral">Mock 模式</Badge>}
                <Badge tone={currentDevice.cache?.reachable ? 'success' : 'neutral'}>
                  <span className={`status-dot ${currentDevice.cache?.reachable ? '' : 'offline'}`} style={{ marginRight: 6 }} />
                  {currentDevice.cache?.reachable ? '最近探测可达' : '未探测/不可达'}
                </Badge>
              </div>
            </div>
            <div className="card-body">
              <dl className="kv deploy-kv">
                <dt>设备名称</dt><dd>{currentDevice.name}</dd>
                <dt>设备 ID</dt><dd className="mono">{currentDevice.id}</dd>
                <dt>IP / 端口</dt><dd>{currentDevice.ip}:{currentDevice.port}（root · 密码认证）</dd>
                <dt>系统版本</dt><dd>{currentDevice.display.os || '未知'}</dd>
                <dt>NPU 驱动</dt><dd>{currentDevice.display.npuDriver || '未知'}</dd>
                <dt>RKNN Runtime</dt><dd>{currentDevice.display.rknnRuntime || '未知'}</dd>
                <dt>已部署模型</dt><dd>{currentDevice.display.models.length ? currentDevice.display.models.join('、') : '无 / 未知'}</dd>
                <dt>当前运行任务</dt><dd>{currentDevice.display.currentTasks.length ? currentDevice.display.currentTasks.join('、') : '无 / 未知'}</dd>
                <dt>最近探测</dt><dd>{fmtTime(currentDevice.cache?.probedAt)}</dd>
                <dt>板端模型目录</dt><dd className="mono">{currentDevice.modelsDir}</dd>
              </dl>
              <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
                <Button size="sm" variant="soft" onClick={() => void testConnection()} disabled={Boolean(busy)}>
                  <Icon name="wifi" size={13} /> {busy === 'test' ? '测试中…' : '测试连接'}
                </Button>
                <Button size="sm" variant="soft" onClick={() => void probe()} disabled={Boolean(busy)}>
                  <Icon name={busy === 'probe' ? 'refresh' : 'search'} size={13} className={busy === 'probe' ? 'spin' : ''} /> 重新探测
                </Button>
                <Button size="sm" variant="ghost" onClick={() => onNavigate('devices')}>
                  <Icon name="settings" size={13} /> 设备管理
                </Button>
              </div>
            </div>
          </GlassCard>

          <GlassCard>
            <div className="card-head">
              <div className="card-title">
                <span className="ico"><Icon name="box" size={14} /></span>选择部署产物
              </div>
              <Button variant="ghost" size="sm" onClick={() => void loadArtifacts()}>
                <Icon name="refresh" size={13} /> 刷新
              </Button>
            </div>
            <div className="card-body">
              {artifacts.length === 0 ? (
                <div className="empty">
                  暂无部署产物。请先在「模型工场」从魔搭下载已适配 RK3576 的预转换 RKLLM 模型。
                  <div style={{ marginTop: 12 }}>
                    <Button size="sm" variant="soft" onClick={() => { window.location.hash = '#/factory'; }}>
                      <Icon name="layers" size={13} /> 去模型工场
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="artifact-select">
                  {artifacts.map((a) => (
                    <label key={a.id} className={`artifact-option ${artifactId === a.id ? 'active' : ''}`}>
                      <input type="radio" name="artifact" checked={artifactId === a.id} onChange={() => { setArtifactId(a.id); }} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>
                          {a.name}{a.demo ? ' [演示产物]' : ''}
                        </div>
                        <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-3)', wordBreak: 'break-all' }}>
                          {a.fileName} · {formatBytes(a.sizeBytes)} · 要求 Runtime ≥ {a.requiredRuntime} · 内存需求 {a.memoryRequirementMb} MB
                        </div>
                        <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-3)', wordBreak: 'break-all' }}>
                          SHA256 {shortHash(a.sha256)}
                        </div>
                      </div>
                      <Badge tone="primary">{a.targetBoard.toUpperCase()}</Badge>
                    </label>
                  ))}
                </div>
              )}
              {selectedArtifact && (
                <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 8 }}>板端部署位置</div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span className="mono" style={{ fontSize: 12, wordBreak: 'break-all' }}>
                      {remoteDir || currentDevice.modelsDir}
                    </span>
                    <Button size="sm" variant="soft" onClick={() => setDirPickerOpen(true)}>
                      <Icon name="folder" size={13} /> 浏览板端目录
                    </Button>
                    {(remoteDir || currentDevice.modelsDir) !== currentDevice.modelsDir && (
                      <Button size="sm" variant="ghost" onClick={() => setRemoteDir(currentDevice.modelsDir)}>
                        <Icon name="refresh" size={13} /> 恢复默认
                      </Button>
                    )}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 6 }}>
                    模型将落在该目录下的独立子目录中，每个模型配一份 start.sh，便于对话调试时按模型切换。
                  </div>
                </div>
              )}
            </div>
          </GlassCard>

          <GlassCard>
            <div className="card-head">
              <div className="card-title">
                <span className="ico"><Icon name="shield" size={14} /></span>部署前检查（8 项）
              </div>
              {checks ? (
                <Badge tone={checks.every((c) => c.passed) ? 'success' : 'error'}>
                  {passedCount} / {checks.length} 通过
                </Badge>
              ) : (
                <Badge tone="neutral">待检查</Badge>
              )}
            </div>
            <div className="card-body">
              {precheckRunning && precheckTask && (
                <div style={{ marginBottom: 14 }}>
                  <Progress value={precheckTask.progress} />
                  <div className="task-box-head">
                    <span>{precheckTask.message || '检查中…'}</span>
                    <span className="mono">{Math.round(precheckTask.progress)}%</span>
                  </div>
                </div>
              )}
              <div className="precheck-grid">
                {PRECHECK_META.map((meta) => {
                  const c = checkMap.get(meta.key);
                  const cls = !c ? 'pending' : c.passed ? 'passed' : 'failed';
                  return (
                    <div key={meta.key} className={`precheck-item ${cls}`}>
                      <div className="precheck-head">
                        <span className="precheck-icon">
                          {!c ? (
                            <Icon name="clock" size={14} />
                          ) : c.passed ? (
                            <Icon name="check" size={14} />
                          ) : (
                            <Icon name="x" size={14} />
                          )}
                        </span>
                        <span className="precheck-label">{meta.label}</span>
                        {c && (
                          <Badge tone={c.passed ? 'success' : 'error'}>{c.passed ? '通过' : '失败'}</Badge>
                        )}
                      </div>
                      <div className="precheck-detail">
                        {c ? c.detail : precheckRunning ? '检查中…' : '尚未检查'}
                      </div>
                    </div>
                  );
                })}
              </div>
              {checks && !checks.every((c) => c.passed) && (
                <div className="inline-error" style={{ marginTop: 12 }}>
                  存在未通过项，禁止开始部署。请修复后重新执行部署前检查。
                </div>
              )}
              <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap', alignItems: 'center' }}>
                <Button onClick={() => void startPrecheck()} disabled={!selectedArtifact || Boolean(precheckRunning) || Boolean(starting)}>
                  <Icon name={precheckRunning ? 'refresh' : 'shield'} size={15} className={precheckRunning ? 'spin' : ''} />
                  {precheckRunning ? '检查中…' : '开始部署前检查'}
                </Button>
                <Button
                  variant="primary"
                  onClick={() => void startDeploy()}
                  disabled={!precheckPassed || Boolean(deployRunning) || Boolean(precheckRunning) || Boolean(starting)}
                >
                  <Icon name={deployRunning ? 'refresh' : 'rocket'} size={15} className={deployRunning ? 'spin' : ''} />
                  {deployRunning ? '部署进行中…' : '开始部署'}
                </Button>
                {!precheckPassed && (
                  <span style={{ fontSize: 12, color: 'var(--text-3)' }}>需先通过全部 8 项检查才允许部署</span>
                )}
              </div>
            </div>
          </GlassCard>

          <GlassCard>
            <div className="card-head">
              <div className="card-title">
                <span className="ico"><Icon name="rocket" size={14} /></span>部署流水线
              </div>
              {deployTask?.status === 'completed' ? (
                <Badge tone="success">部署完成</Badge>
              ) : deployTask?.status === 'failed' ? (
                <Badge tone="error">部署失败</Badge>
              ) : deployRunning ? (
                <Badge tone="warning">部署中</Badge>
              ) : (
                <Badge tone="neutral">待开始</Badge>
              )}
            </div>
            <div className="card-body">
              <div className="steps">
                {deploySteps.map((s, i) => {
                  const cls =
                    s.status === 'success'
                      ? 'done'
                      : s.status === 'failed'
                        ? 'failed'
                        : s.status === 'not_implemented' || s.status === 'skipped'
                          ? 'skipped'
                          : s.status === 'running' || (deployRunning && s.status === 'pending' && i === deploySteps.findIndex((x) => x.status === 'pending'))
                            ? 'active'
                            : '';
                  return (
                    <div key={s.key} className={`step ${cls}`}>
                      <div className="step-dot">
                        {s.status === 'success' ? (
                          <Icon name="check" size={13} />
                        ) : s.status === 'failed' ? (
                          <Icon name="x" size={13} />
                        ) : s.status === 'not_implemented' || s.status === 'skipped' ? (
                          <Icon name="clock" size={13} />
                        ) : cls === 'active' ? (
                          <Icon name="refresh" size={13} className="spin" />
                        ) : (
                          i + 1
                        )}
                      </div>
                      <div>
                        <div className="step-title">{s.label}</div>
                        <div className="step-desc">{s.detail}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
              {deployRunning && deployTask && (
                <div style={{ marginTop: 14 }}>
                  <Progress value={deployTask.progress} />
                  <div className="task-box-head">
                    <span>{deployTask.message || '部署中…'}</span>
                    <span className="mono">{Math.round(deployTask.progress)}%</span>
                  </div>
                </div>
              )}
              {deployResult?.note && (
                <div className="inline-note" style={{ marginTop: 12 }}>{deployResult.note}</div>
              )}
              {deployResult && (
                <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
                  <Button size="sm" variant="soft" onClick={() => onNavigate('chat')}>
                    <Icon name="chat" size={13} /> 去对话调试
                  </Button>
                </div>
              )}
            </div>
          </GlassCard>
        </div>

        <GlassCard style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-head">
            <div className="card-title">
              <span className="ico"><Icon name="terminal" size={14} /></span>部署日志
            </div>
            <Badge tone="neutral">{deployTask ? deployTask.status : 'idle'}</Badge>
          </div>
          <div style={{ padding: 14, flex: 1 }}>
            <div className="terminal" ref={logRef}>
              {(!deployTask || deployTask.logs.length === 0) && (
                <div className="ln"><span className="t">--</span><span>等待开始部署前检查与部署…</span></div>
              )}
              {deployTask?.logs.map((l, i) => (
                <div className="ln" key={i}>
                  <span className="t">{String(i + 1).padStart(2, '0')}</span>
                  <span className={l.level === 'success' ? 'ok' : l.level === 'error' ? 'err' : l.level === 'warn' ? 'warn' : ''}>{l.text}</span>
                </div>
              ))}
              <span className="cursor-block" />
            </div>
          </div>
          <div style={{ padding: '0 18px 16px', fontSize: 11.5, color: 'var(--text-3)', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
            <span>产物: {selectedArtifact ? selectedArtifact.fileName : '未选择'}</span>
            <span>目标: {remoteDir || currentDevice.modelsDir}</span>
            {precheckTask && <span>检查任务: {precheckTask.id}</span>}
          </div>
        </GlassCard>
      </div>

      {dirPickerOpen && (
        <BoardDirPicker
          deviceId={currentDevice.id}
          initialPath={remoteDir || currentDevice.modelsDir}
          onSelect={(p) => {
            setRemoteDir(p);
            setDirPickerOpen(false);
            toast(`已选择板端部署目录：${p}`, 'success');
          }}
          onClose={() => setDirPickerOpen(false)}
        />
      )}
    </div>
  );
}
