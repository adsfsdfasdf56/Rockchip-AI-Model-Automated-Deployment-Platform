import React, { useEffect, useRef, useState } from 'react';
import { Badge, Button, GlassCard, Progress } from '../components/ui';
import { Icon } from '../components/Icons';
import { MODELS, RECOMMENDED_IDS, TASK_TYPES, Model, TaskType } from '../data/mock';

const FIT_TONE = { 推荐: 'success', 可运行: 'info', 较吃力: 'warning' } as const;
const TASK_TONE = { LLM: 'primary', VL: 'info', 语音: 'warning', 检测: 'success', 分类: 'neutral' } as const;

const CONVERT_STEPS = ['拉取原始权重', 'INT8 量化', '转换 RKNN', '精度校验', '产出部署包'];

export function ModelFactory({ onNavigate }: { onNavigate: (r: 'deploy') => void }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'全部' | TaskType>('全部');
  const [selected, setSelected] = useState<Model | null>(null);
  const [downloaded, setDownloaded] = useState<Set<string>>(new Set());
  const [dlProgress, setDlProgress] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [convStep, setConvStep] = useState(-1);
  const timers = useRef<number[]>([]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const startDownload = (m: Model) => {
    if (downloading) return;
    setDownloading(true);
    setDlProgress(0);
    let p = 0;
    const tick = () => {
      p = Math.min(100, p + 8 + Math.random() * 14);
      setDlProgress(p);
      if (p < 100) {
        timers.current.push(window.setTimeout(tick, 180));
      } else {
        setDownloaded((s) => new Set(s).add(m.id));
        setDownloading(false);
      }
    };
    tick();
  };

  const startConvert = () => {
    if (convStep >= 0) return;
    setConvStep(0);
    CONVERT_STEPS.forEach((_, i) => {
      timers.current.push(
        window.setTimeout(() => setConvStep(i + 1), 700 * (i + 1)),
      );
    });
  };

  const list = MODELS.filter(
    (m) =>
      (filter === '全部' || m.task === filter) &&
      (m.name.toLowerCase().includes(query.toLowerCase()) ||
        m.desc.includes(query)),
  );
  const recommended = MODELS.filter((m) => RECOMMENDED_IDS.includes(m.id));

  return (
    <div className="page-enter">
      <div className="page-head">
        <div>
          <h1>
            模型工场 <span className="grad">Model Factory</span>
          </h1>
          <p>浏览魔搭社区模型，按 RK3576 板型智能推荐，一键转换为 RKNN 部署文件。</p>
        </div>
        <Badge tone="info">
          <Icon name="sparkles" size={13} /> 已适配 RK3576 · NPU 6 TOPS
        </Badge>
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
          <div className="grid grid-2">
            {list.map((m) => (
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
                    <span>⬇ {m.downloads}</span>
                    <span>{m.size}</span>
                  </span>
                  {downloaded.has(m.id) ? (
                    <Badge tone="success"><Icon name="check" size={12} /> 已下载</Badge>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); setSelected(m); }}>
                      <Icon name="download" size={13} /> 获取
                    </Button>
                  )}
                </div>
              </GlassCard>
            ))}
          </div>
          {list.length === 0 && (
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
                    <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{m.params} · {m.quant} · {m.size}</div>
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
              <div className="card-title"><span className="ico"><Icon name="convert" size={14} /></span>转换流水线</div>
            </div>
            <div className="card-body" style={{ paddingTop: 14 }}>
              <div className="steps">
                {CONVERT_STEPS.map((s, i) => (
                  <div key={s} className={`step ${convStep > i ? 'done' : convStep === i ? 'active' : ''}`}>
                    <div className="step-dot">{convStep > i ? <Icon name="check" size={13} /> : i + 1}</div>
                    <div>
                      <div className="step-title">{s}</div>
                      <div className="step-desc">
                        {i === 0 && '从魔搭社区同步权重'}
                        {i === 1 && 'INT8 量化压缩'}
                        {i === 2 && 'RKNN-Toolkit2 转换'}
                        {i === 3 && '对比原模型精度'}
                        {i === 4 && '生成 .rknn 与配置'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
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
                <dt>文件大小</dt><dd>{selected.size}</dd>
                <dt>下载次数</dt><dd>{selected.downloads}</dd>
                <dt>来源</dt><dd>魔搭社区 ModelScope</dd>
              </dl>
              <div style={{ display: 'flex', gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
                {selected.tags.map((t) => <span key={t} className="tag">{t}</span>)}
              </div>

              <div className="section-title">下载与转换</div>
              {downloaded.has(selected.id) ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <Badge tone="success" style={{ alignSelf: 'flex-start' }}><Icon name="check" size={12} /> 模型已就绪</Badge>
                  {convStep >= CONVERT_STEPS.length ? (
                    <>
                      <Badge tone="success" style={{ alignSelf: 'flex-start' }}><Icon name="check" size={12} /> RKNN 转换完成</Badge>
                      <Button block size="lg" onClick={() => onNavigate('deploy')}>
                        <Icon name="rocket" size={16} /> 去部署到 RK3576
                      </Button>
                    </>
                  ) : (
                    <Button block size="lg" onClick={startConvert} disabled={convStep >= 0}>
                      <Icon name="convert" size={16} /> {convStep >= 0 ? '转换中…' : '一键转换为 RKNN'}
                    </Button>
                  )}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <Button block size="lg" onClick={() => startDownload(selected)} disabled={downloading}>
                    <Icon name="download" size={16} /> {downloading ? '下载中…' : '下载模型'}
                  </Button>
                  {downloading && (
                    <>
                      <Progress value={dlProgress} />
                      <div style={{ fontSize: 11, color: 'var(--text-3)', textAlign: 'right' }}>
                        {Math.round(dlProgress)}% · {selected.size}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </aside>
        </>
      )}
    </div>
  );
}
