import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Button, GlassCard, Progress } from '../components/ui';
import { Icon } from '../components/Icons';
import { Modal } from '../components/Modal';
import { DirPicker } from '../components/DirPicker';
import { ApiError, api } from '../api/client';
import type { Artifact, CatalogModel, DownloadResult, TaskInfo, TaskStep, TaskStepStatus } from '../api/types';
import { useApp, useTask } from '../store/AppContext';
import { TASK_TYPES, TaskType } from '../data/mock';

const FIT_TONE = { 推荐: 'success', 可运行: 'info', 较吃力: 'warning' } as const;
const TASK_TONE = { LLM: 'primary', VL: 'info', 语音: 'warning', 检测: 'success', 分类: 'neutral' } as const;

const STEP_STATUS_TEXT: Record<TaskStepStatus, string> = {
  pending: '等待',
  running: '进行中',
  waiting: '需手动操作',
  success: '已完成',
  failed: '失败',
  skipped: '已跳过',
  not_implemented: '未接入',
};
const STEP_CLASS: Record<TaskStepStatus, string> = {
  pending: '',
  running: 'active',
  waiting: 'waiting',
  success: 'done',
  failed: 'failed',
  skipped: 'skipped',
  not_implemented: 'not-implemented',
};

function shortHash(h: string): string {
  return h.length > 16 ? `${h.slice(0, 8)}…${h.slice(-8)}` : h;
}

function formatBytes(n: number): string {
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

interface ConflictInfo {
  model: CatalogModel;
  fileName: string;
  path: string;
  renameTo: string;
}

export function ModelFactory({ onNavigate }: { onNavigate: (r: 'deploy') => void }) {
  const { toast } = useApp();
  const [catalog, setCatalog] = useState<CatalogModel[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'全部' | TaskType>('全部');
  const [selected, setSelected] = useState<CatalogModel | null>(null);
  const [downloaded, setDownloaded] = useState<Record<string, DownloadResult>>({});
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [artifactByModel, setArtifactByModel] = useState<Record<string, Artifact>>({});
  const [subPath, setSubPath] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dlTaskId, setDlTaskId] = useState<string | null>(null);
  const [dlModelId, setDlModelId] = useState('');
  const [conflict, setConflict] = useState<ConflictInfo | null>(null);
  const [starting, setStarting] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Artifact | null>(null);
  const [deleteFile, setDeleteFile] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const dlTask = useTask(dlTaskId);
  const handled = useRef<Set<string>>(new Set());

  const loadCatalog = useCallback(async () => {
    try {
      const list = await api.models.catalog();
      setCatalog(list);
    } catch (e) {
      toast(e instanceof Error ? e.message : '获取模型目录失败', 'error');
    } finally {
      setCatalogLoading(false);
    }
  }, [toast]);

  const loadArtifacts = useCallback(async () => {
    try {
      const list = await api.artifacts.list();
      setArtifacts(list);
      const map: Record<string, Artifact> = {};
      for (const a of list) if (!map[a.modelId]) map[a.modelId] = a;
      setArtifactByModel((prev) => ({ ...map, ...prev }));
    } catch (e) {
      toast(e instanceof Error ? e.message : '获取产物列表失败', 'error');
    }
  }, [toast]);

  useEffect(() => {
    void loadCatalog();
    void loadArtifacts();
  }, [loadCatalog, loadArtifacts]);

  const refreshCatalog = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const r = await api.models.refreshCatalog();
      await loadCatalog();
      if (r.addedCount > 0) {
        toast(`已从魔搭社区发现 ${r.addedCount} 个新的已适配 RK3576 模型`, 'success');
      } else {
        toast('未发现新的已适配 RK3576 模型（已检查魔搭社区相关仓库）', 'info');
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : '刷新模型目录失败', 'error');
    } finally {
      setRefreshing(false);
    }
  };

  // 下载任务状态处理
  useEffect(() => {
    if (!dlTask || handled.current.has(dlTask.id)) return;
    if (dlTask.status === 'completed') {
      handled.current.add(dlTask.id);
      const res = dlTask.result as DownloadResult;
      if (dlModelId) setDownloaded((s) => ({ ...s, [dlModelId]: res }));
      if (res?.artifact) {
        const art = res.artifact;
        setArtifacts((list) => [art, ...list.filter((a) => a.id !== art.id)]);
        if (dlModelId) setArtifactByModel((m) => ({ ...m, [dlModelId]: art }));
      }
      toast(dlTask.message || '模型已下载并自动登记为 RKLLM 产物', 'success');
    } else if (dlTask.status === 'failed') {
      handled.current.add(dlTask.id);
      toast(dlTask.error?.message || dlTask.message || '模型下载失败', 'error');
    }
  }, [dlTask, dlModelId, toast]);

  const startDownload = async (m: CatalogModel, opts?: { overwrite?: boolean; renameTo?: string }) => {
    if (starting) return;
    if (dlTask && (dlTask.status === 'pending' || dlTask.status === 'running')) {
      toast('已有下载任务进行中，请等待完成', 'warning');
      return;
    }
    setStarting(true);
    try {
      const r = await api.models.download({
        modelId: m.id,
        modelName: m.name,
        sizeBytes: m.sizeBytes,
        subPath,
        source: m.source,
        repo: m.repo,
        repoFile: m.repoFile,
        revision: m.revision,
        sha256: m.sha256,
        targetBoard: m.targetBoard,
        requiredRuntime: m.requiredRuntime,
        memoryRequirementMb: m.memoryRequirementMb,
        ...(opts?.overwrite ? { overwrite: true } : {}),
        ...(opts?.renameTo ? { renameTo: opts.renameTo } : {}),
      });
      setDlModelId(m.id);
      setDlTaskId(r.taskId);
      setConflict(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === 40901 && e.data) {
        const d = e.data as { fileName?: string; path?: string };
        const defaultFileName = m.repoFile ? m.repoFile.split('/').pop() || `${m.id}.rkllm` : `${m.id}.rkllm`;
        setConflict({
          model: m,
          fileName: d.fileName || defaultFileName,
          path: d.path || `/${[subPath, d.fileName].filter(Boolean).join('/')}`,
          renameTo: `${m.name.replace(/[^\w.\-]+/g, '_')}-new.rkllm`,
        });
      } else {
        toast(e instanceof Error ? e.message : '发起下载任务失败', 'error');
      }
    } finally {
      setStarting(false);
    }
  };

  const doOverwrite = () => {
    if (!conflict) return;
    void startDownload(conflict.model, { overwrite: true });
  };

  const doRename = () => {
    if (!conflict) return;
    const name = conflict.renameTo.trim();
    if (!name) {
      toast('请输入新的文件名', 'warning');
      return;
    }
    if (/[\\/]/.test(name) || name === '..') {
      toast('文件名非法：不能包含 / 或 ..', 'warning');
      return;
    }
    void startDownload(conflict.model, { renameTo: name });
  };

  const openDelete = (a: Artifact) => {
    setDeleteFile(false);
    setPendingDelete(a);
  };

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    const target = pendingDelete;
    setDeleting(true);
    try {
      const r = await api.artifacts.remove(target.id, deleteFile);
      setArtifacts((list) => list.filter((a) => a.id !== target.id));
      setArtifactByModel((prev) => {
        const next: Record<string, Artifact> = {};
        for (const [k, v] of Object.entries(prev)) if (v.id !== target.id) next[k] = v;
        return next;
      });
      setDownloaded((prev) => {
        const next = { ...prev };
        delete next[target.modelId];
        return next;
      });
      toast(r.fileDeleted ? `已删除产物并移除服务器文件：${target.fileName}` : `已删除产物：${target.fileName}`, 'success');
      setPendingDelete(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : '删除产物失败', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const list = catalog.filter(
    (m) =>
      (filter === '全部' || m.task === filter) &&
      (m.name.toLowerCase().includes(query.toLowerCase()) || m.desc.includes(query)),
  );
  const recommended = catalog.filter((m) => m.recommended);

  const dlRunningFor = (modelId: string) =>
    dlTask && dlModelId === modelId && (dlTask.status === 'pending' || dlTask.status === 'running') ? dlTask : null;
  const dlFailedFor = (modelId: string) =>
    dlTask && dlModelId === modelId && dlTask.status === 'failed' ? dlTask : null;

  const renderTaskBox = (task: TaskInfo) => (
    <div className="task-box">
      <Progress value={task.progress} success={task.status === 'completed'} />
      <div className="task-box-head">
        <span>{task.message || '处理中…'}</span>
        <span className="mono">{Math.round(task.progress)}%</span>
      </div>
      {task.logs.length > 0 && (
        <div className="task-logs">
          {task.logs.slice(-6).map((l, i) => (
            <div key={i} className={`task-log log-${l.level}`}>{l.text}</div>
          ))}
        </div>
      )}
    </div>
  );

  const renderSteps = (task: TaskInfo | null) => {
    const steps: TaskStep[] = task?.steps?.length ? task.steps : [];
    if (steps.length === 0) return null;
    return (
      <div className="steps">
        {steps.map((s, i) => (
          <div key={s.key} className={`step ${STEP_CLASS[s.status]}`}>
            <div className="step-dot">
              {s.status === 'success' ? (
                <Icon name="check" size={13} />
              ) : s.status === 'failed' ? (
                <Icon name="x" size={13} />
              ) : s.status === 'waiting' ? (
                '!'
              ) : s.status === 'skipped' || s.status === 'not_implemented' ? (
                '–'
              ) : (
                i + 1
              )}
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="step-title">
                {s.label}
                {s.status !== 'pending' && s.status !== 'success' && (
                  <span className={`step-badge ${s.status}`}>{STEP_STATUS_TEXT[s.status]}</span>
                )}
              </div>
              {(s.detail || s.status === 'pending') && (
                <div className="step-desc">{s.detail || '等待前序步骤完成'}</div>
              )}
            </div>
          </div>
        ))}
      </div>
    );
  };

  const selectedDownload = selected ? downloaded[selected.id] : undefined;
  const selectedArtifact = selected ? artifactByModel[selected.id] : undefined;
  const selectedDlRunning = selected ? dlRunningFor(selected.id) : null;
  const selectedDlFailed = selected ? dlFailedFor(selected.id) : null;

  return (
    <div className="page-enter">
      <div className="page-head">
        <div>
          <h1>
            模型工场 <span className="grad">Model Factory</span>
          </h1>
          <p>
            仅展示已适配 RK3576 的预转换 RKLLM 模型。点「获取」即自动从魔搭社区下载、校验 SHA256 并登记为可部署产物，无需人工转换。
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Badge tone="info">
            <Icon name="sparkles" size={13} /> 已适配 RK3576 · NPU 6 TOPS
          </Badge>
          <Button size="sm" variant="soft" onClick={() => void refreshCatalog()} disabled={refreshing}>
            <Icon name={refreshing ? 'refresh' : 'search'} size={13} className={refreshing ? 'spin' : ''} />
            {refreshing ? '发现中…' : '刷新目录'}
          </Button>
        </div>
      </div>

      <div className="chips" style={{ marginBottom: 16 }}>
        {TASK_TYPES.map((t) => (
          <button
            key={t}
            className={`chip ${filter === t ? 'active' : ''}`}
            onClick={() => setFilter(t)}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="grid split-2-1">
        <div>
          {catalogLoading ? (
            <GlassCard><div className="empty">正在加载模型目录…</div></GlassCard>
          ) : (
            <div className="grid grid-2">
              {list.map((m) => {
                const done = Boolean(downloaded[m.id]);
                const art = artifactByModel[m.id];
                return (
                  <GlassCard
                    key={m.id}
                    hoverable
                    className={`model-card ${selected?.id === m.id ? 'selected' : ''}`}
                    onClick={() => setSelected(m)}
                  >
                    <div className="model-top">
                      <div>
                        <div className="model-name">{m.name}</div>
                        <div className="model-meta" style={{ marginTop: 5 }}>
                          <Badge tone={TASK_TONE[m.task]}>{m.task}</Badge>
                          <span><b>{m.params}</b></span>
                          <span><b>{m.quant}</b></span>
                        </div>
                      </div>
                      <Badge tone={FIT_TONE[m.fit]}>{m.fit}</Badge>
                    </div>
                    <div className="model-desc">{m.desc}</div>
                    <div className="model-foot">
                      <span className="model-meta">
                        <span>{formatBytes(m.sizeBytes)}</span>
                        <span>{m.origin === 'discovered' ? '自动发现' : '已验证'}</span>
                      </span>
                      {art ? (
                        <Badge tone="success"><Icon name="check" size={12} /> RKLLM 已就绪</Badge>
                      ) : done ? (
                        <Badge tone="success"><Icon name="check" size={12} /> 已下载</Badge>
                      ) : (
                        <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); setSelected(m); }}>
                          <Icon name="download" size={13} /> 获取
                        </Button>
                      )}
                    </div>
                  </GlassCard>
                );
              })}
            </div>
          )}
          {!catalogLoading && list.length === 0 && (
            <GlassCard><div className="empty">没有匹配「{query}」的模型，试试其他关键词。</div></GlassCard>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <GlassCard className="hoverable">
            <div className="card-head">
              <div className="card-title">
                <span className="ico"><Icon name="board" size={14} /></span>
                RK3576 推荐模型
              </div>
              <Badge tone="success">6 TOPS</Badge>
            </div>
            <div style={{ padding: '6px 8px' }}>
              {recommended.map((m) => (
                <div
                  key={m.id}
                  className="session-item"
                  onClick={() => setSelected(m)}
                  style={{ alignItems: 'flex-start' }}
                >
                  <Icon name={m.task === 'VL' ? 'image' : m.task === '语音' ? 'mic' : m.task === '检测' ? 'zap' : 'chat'} size={15} style={{ marginTop: 2 }} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12.5 }}>{m.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{m.params} · {m.quant} · {formatBytes(m.sizeBytes)}</div>
                  </div>
                </div>
              ))}
            </div>
            <div style={{ padding: '0 18px 16px', fontSize: 11.5, color: 'var(--text-3)', lineHeight: 1.7 }}>
              推荐依据：NPU 算力 6 TOPS、内存带宽与 RKNN 算子支持度综合评分。
            </div>
          </GlassCard>

          <GlassCard>
            <div className="card-head">
              <div className="card-title"><span className="ico"><Icon name="box" size={14} /></span>模型产物</div>
              <Badge tone={artifacts.length ? 'success' : 'neutral'}>{artifacts.length} 个</Badge>
            </div>
            <div className="card-body" style={{ paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {artifacts.length === 0 && (
                <div className="empty" style={{ padding: '14px 6px' }}>暂无产物。下载已适配的魔搭预转换模型后会自动登记为可部署产物。</div>
              )}
              {artifacts.map((a) => (
                <div key={a.id} className="artifact-row">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>{a.name}{a.demo ? ' [演示]' : ''}</div>
                    <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-3)', wordBreak: 'break-all' }}>
                      {a.fileName} · {formatBytes(a.sizeBytes)} · SHA256 {shortHash(a.sha256)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <Button size="sm" variant="soft" onClick={() => onNavigate('deploy')}>
                      <Icon name="rocket" size={12} /> 去部署
                    </Button>
                    <Button size="sm" variant="danger-soft" onClick={() => openDelete(a)} aria-label={`删除产物 ${a.name}`}>
                      <Icon name="trash" size={12} /> 删除
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      </div>

      {selected && (
        <>
          <div className="drawer-mask" onClick={() => setSelected(null)} />
          <aside className="drawer">
            <div className="drawer-head">
              <div>
                <div style={{ fontSize: 17, fontWeight: 700 }}>{selected.name}</div>
                <div style={{ marginTop: 7, display: 'flex', gap: 6 }}>
                  <Badge tone={TASK_TONE[selected.task]}>{selected.task}</Badge>
                  <Badge tone={FIT_TONE[selected.fit]}>{selected.fit} RK3576</Badge>
                </div>
              </div>
              <button className="btn-icon btn btn-ghost" onClick={() => setSelected(null)} aria-label="关闭">
                <Icon name="x" size={16} />
              </button>
            </div>
            <div className="drawer-body">
              <p style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: 1.8 }}>{selected.desc}</p>
              <div className="section-title">模型信息</div>
              <dl className="kv">
                <dt>参数量</dt><dd>{selected.params}</dd>
                <dt>量化精度</dt><dd>{selected.quant}</dd>
                <dt>文件大小</dt><dd>{formatBytes(selected.sizeBytes)}</dd>
                <dt>NPU 核数</dt><dd>{selected.npuCores ?? '未知'}</dd>
                <dt>上下文长度</dt><dd>{selected.contextLength ? `${selected.contextLength} tokens` : '未知'}</dd>
                <dt>Runtime</dt><dd>{selected.requiredRuntime}</dd>
                <dt>内存需求</dt><dd>{selected.memoryRequirementMb} MB</dd>
                <dt>来源</dt><dd>魔搭社区 ModelScope（{selected.origin === 'discovered' ? '自动发现' : '内置已验证'}）</dd>
                <dt>仓库</dt><dd className="mono" style={{ wordBreak: 'break-all' }}>{selected.repo}</dd>
                <dt>仓库内文件</dt><dd className="mono" style={{ wordBreak: 'break-all' }}>{selected.repoFile}</dd>
              </dl>
              <div style={{ display: 'flex', gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
                {selected.tags.map((t) => <span key={t} className="tag">{t}</span>)}
              </div>

              <div className="section-title">服务端保存路径</div>
              <div className="path-field">
                <input className="input mono" value={`/${subPath}`} readOnly title="保存路径（相对模型根目录）" />
                <Button variant="soft" size="sm" onClick={() => setPickerOpen(true)}>
                  <Icon name="folder" size={13} /> 浏览
                </Button>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 6, lineHeight: 1.6 }}>
                文件将保存到服务端模型根目录下的 /{subPath} 目录；仅允许在模型根目录内选择。
              </div>

              <div className="section-title">一键下载（下载即登记为可部署产物）</div>
              {selectedArtifact ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <Badge tone="success" style={{ alignSelf: 'flex-start' }}>
                    <Icon name="check" size={12} /> RKLLM 产物已就绪（免转换）：{selectedArtifact.fileName}
                  </Badge>
                  <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-3)', wordBreak: 'break-all' }}>
                    SHA256: {selectedArtifact.sha256}
                  </div>
                  <Button block size="lg" onClick={() => onNavigate('deploy')}>
                    <Icon name="rocket" size={16} /> 去部署到 RK3576
                  </Button>
                  <Button block size="sm" variant="danger-soft" onClick={() => openDelete(selectedArtifact)}>
                    <Icon name="trash" size={13} /> 删除该产物
                  </Button>
                </div>
              ) : selectedDownload ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <Badge tone="success" style={{ alignSelf: 'flex-start' }}>
                    <Icon name="check" size={12} /> 已保存：{selectedDownload.filePath}
                  </Badge>
                  <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-3)', wordBreak: 'break-all' }}>
                    大小 {formatBytes(selectedDownload.actualSizeBytes)} · SHA256 {shortHash(selectedDownload.sha256)}
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {selectedDlRunning ? (
                    <>
                      <Badge tone="warning" style={{ alignSelf: 'flex-start' }}>模型下载中…</Badge>
                      {renderTaskBox(selectedDlRunning)}
                      {renderSteps(selectedDlRunning)}
                    </>
                  ) : (
                    <Button block size="lg" onClick={() => void startDownload(selected)} disabled={starting}>
                      <Icon name="download" size={16} /> 从魔搭下载 RKLLM（免转换）
                    </Button>
                  )}
                  {selectedDlFailed && (
                    <div className="inline-error">下载失败：{selectedDlFailed.error?.message || selectedDlFailed.message}</div>
                  )}
                </div>
              )}
            </div>
          </aside>
        </>
      )}

      {pickerOpen && (
        <DirPicker
          initialPath={subPath || '.'}
          onSelect={(p) => { setSubPath(p); setPickerOpen(false); }}
          onClose={() => setPickerOpen(false)}
        />
      )}

      {conflict && (
        <Modal
          title="目标路径已存在同名模型文件"
          onClose={() => setConflict(null)}
          width={520}
          footer={
            <div style={{ display: 'flex', gap: 8 }}>
              <Button variant="ghost" onClick={() => setConflict(null)}>取消</Button>
              <Button variant="danger-soft" onClick={doOverwrite} disabled={starting}>
                <Icon name="download" size={14} /> 覆盖保存
              </Button>
              <Button onClick={doRename} disabled={starting || !conflict.renameTo.trim()}>
                <Icon name="check" size={14} /> 重命名保存
              </Button>
            </div>
          }
        >
          <p style={{ fontSize: 13, lineHeight: 1.8, color: 'var(--text-2)' }}>
            服务端已存在文件 <span className="mono">{conflict.path}</span>。你可以选择覆盖原文件，或输入新文件名重新保存。
          </p>
          <label className="field" style={{ marginTop: 14 }}>
            <span>重命名保存为</span>
            <input
              className="input mono"
              value={conflict.renameTo}
              onChange={(e) => setConflict({ ...conflict, renameTo: e.target.value })}
              placeholder="重命名保存为"
            />
          </label>
        </Modal>
      )}

      {pendingDelete && (
        <Modal
          title="删除模型产物"
          onClose={() => { if (!deleting) setPendingDelete(null); }}
          width={480}
          footer={
            <div style={{ display: 'flex', gap: 8 }}>
              <Button variant="ghost" onClick={() => setPendingDelete(null)} disabled={deleting}>取消</Button>
              <Button variant="danger-soft" onClick={() => void confirmDelete()} disabled={deleting}>
                <Icon name="trash" size={14} /> {deleting ? '删除中…' : '确认删除'}
              </Button>
            </div>
          }
        >
          <p style={{ fontSize: 13, lineHeight: 1.8, color: 'var(--text-2)' }}>
            将删除已登记的产物 <b>{pendingDelete.name}</b>
            {pendingDelete.demo ? ' [演示]' : ''}（<span className="mono">{pendingDelete.fileName}</span>）。
            删除后该模型需要重新下载才能再次部署。
          </p>
          <label
            style={{
              marginTop: 14, display: 'flex', alignItems: 'center', gap: 8,
              fontSize: 12.5, color: 'var(--text-2)', cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={deleteFile}
              onChange={(e) => setDeleteFile(e.target.checked)}
              style={{ accentColor: 'var(--primary)' }}
            />
            同时删除服务器上的模型文件
          </label>
          <div className="inline-note" style={{ marginTop: 10 }}>
            仅删除模型根目录内的文件；已部署到开发板的模型不受影响。
          </div>
        </Modal>
      )}
    </div>
  );
}
