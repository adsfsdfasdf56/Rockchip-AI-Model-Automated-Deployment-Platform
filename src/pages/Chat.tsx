import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Button, GlassCard } from '../components/ui';
import { Icon, IconName } from '../components/Icons';
import { ModelType } from '../data/mock';
import { api } from '../api/client';
import type { ChatPerf, ChatReply, ChatSession, ChatStatus, Deployment } from '../api/types';
import { useApp } from '../store/AppContext';

interface Msg {
  role: 'user' | 'ai';
  text: string;
  image?: string;
  error?: boolean;
  perf?: ChatPerf | null;
  mode?: 'text' | 'vl';
}

interface PickedImage {
  preview: string;
  dataUrl: string;
  name: string;
}

const TYPE_META: Record<ModelType, { icon: IconName; label: string; tone: 'info' | 'warning' | 'primary' }> = {
  vl: { icon: 'image', label: 'VL · 图片输入', tone: 'info' },
  voice: { icon: 'mic', label: '语音输入', tone: 'warning' },
  llm: { icon: 'chat', label: '文本对话', tone: 'primary' },
};

/** 可切换的输入能力（真实模式仅支持文本） */
const MODEL_TYPES: ModelType[] = ['llm', 'vl', 'voice'];

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export function Chat() {
  const { mode, currentDevice, toast } = useApp();
  const isReal = mode === 'real';
  const [modelType, setModelType] = useState<ModelType>('llm');
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const greeting = isReal
    ? '你好！我是运行在 RK3576 上的板端模型助手（rkllm_server_demo），发出指令即可开始对话。'
    : '你好！我是运行在 RK3576 上的多模态助手。选择不同模型后，我可以支持图片理解、语音转写或文本对话。';
  const [messages, setMessages] = useState<Msg[]>([{ role: 'ai', text: greeting }]);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const [image, setImage] = useState<PickedImage | null>(null);
  const [recording, setRecording] = useState(false);
  const [temp, setTemp] = useState(0.7);
  const [topP, setTopP] = useState(0.9);
  const [maxTok, setMaxTok] = useState(512);
  const [lastReply, setLastReply] = useState<ChatReply | null>(null);
  const [chatStatus, setChatStatus] = useState<ChatStatus | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const meta = TYPE_META[modelType];
  const deviceId = currentDevice?.id || '';
  const noDevice = isReal && !deviceId;
  const activeSession = sessions.find((s) => s.id === sessionId) || null;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 99999, behavior: 'smooth' });
  }, [messages, typing]);

  useEffect(() => {
    if (!recording) return;
    const id = window.setTimeout(() => setRecording(false), 3200);
    return () => window.clearTimeout(id);
  }, [recording]);

  /** 刷新会话列表与板端已部署模型 */
  const loadSessions = useCallback(async () => {
    if (!deviceId) {
      setSessions([]);
      return;
    }
    try {
      const list = await api.sessions.list(deviceId);
      setSessions(list);
      setSessionId((prev) => (prev && list.some((s) => s.id === prev) ? prev : list[0]?.id || ''));
    } catch (e) {
      toast(e instanceof Error ? e.message : '获取会话列表失败', 'error');
    }
  }, [deviceId, toast]);

  const loadDeployments = useCallback(async () => {
    if (!deviceId) {
      setDeployments([]);
      return;
    }
    try {
      setDeployments(await api.chat.deployments(deviceId));
    } catch {
      setDeployments([]);
    }
  }, [deviceId]);

  useEffect(() => {
    void loadSessions();
    void loadDeployments();
  }, [loadSessions, loadDeployments]);

  useEffect(() => {
    if (!isReal || !deviceId) {
      setChatStatus(null);
      return;
    }
    let cancelled = false;
    api.chat
      .status(deviceId)
      .then((s) => { if (!cancelled) setChatStatus(s); })
      .catch(() => { /* 状态查询失败不阻塞对话 */ });
    return () => { cancelled = true; };
  }, [isReal, deviceId]);

  const send = async () => {
    const prompt = input.trim();
    if ((!prompt && !image) || typing) return;
    if (noDevice) {
      toast('请先在设备管理中添加并选择当前开发板', 'warning');
      return;
    }
    const userMsg: Msg = {
      role: 'user',
      text: prompt || (modelType === 'vl' ? '请描述这张图片' : '…'),
      image: image?.preview,
    };
    const payloadImage = image?.dataUrl;
    setMessages((m) => [...m, userMsg]);
    setInput('');
    setImage(null);
    setTyping(true);
    try {
      const res = await api.chat.send(deviceId, {
        prompt: prompt || (payloadImage ? '请描述这张图片' : ''),
        image: payloadImage,
        maxTokens: maxTok,
        temperature: temp,
        topP,
        modelType,
        ...(sessionId ? { sessionId } : {}),
      });
      setLastReply(res);
      setMessages((m) => [...m, { role: 'ai', text: res.reply || '（模型未返回文本）', perf: res.perf, mode: res.mode }]);
      if (res.switched?.switched) {
        toast(res.switched.note || '已切换板端模型', 'info');
      }
      await loadSessions();
      if (isReal) {
        api.chat.status(deviceId).then(setChatStatus).catch(() => undefined);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : '模型推理失败';
      setMessages((m) => [...m, { role: 'ai', text: `推理失败：${msg}`, error: true }]);
      toast(msg, 'error');
    } finally {
      setTyping(false);
    }
  };

  const pickImage = (f: File | undefined) => {
    if (!f) return;
    if (isReal) {
      toast('真实模式当前仅支持纯文本对话（板端 rkllm_server_demo），不支持图片/语音输入', 'warning');
      return;
    }
    if (f.type && !f.type.startsWith('image/')) {
      toast('仅支持上传图片文件（png / jpg / webp / bmp）', 'warning');
      return;
    }
    if (f.size > MAX_IMAGE_BYTES) {
      toast(`图片过大（${(f.size / 1048576).toFixed(1)} MB），最大支持 8 MB`, 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl.startsWith('data:image/')) {
        toast('图片读取失败，请重试', 'error');
        return;
      }
      setImage({ preview: URL.createObjectURL(f), dataUrl, name: f.name });
    };
    reader.onerror = () => toast('图片读取失败，请重试', 'error');
    reader.readAsDataURL(f);
  };

  /** 新建会话：真正在后端落库，并可绑定板端已部署模型 */
  const createSession = async () => {
    if (!deviceId) {
      toast('请先在设备管理中添加并选择当前开发板', 'warning');
      return;
    }
    const dep = deployments[0];
    try {
      const s = await api.sessions.create(deviceId, {
        title: `新会话 ${sessions.length + 1}`,
        ...(dep ? { modelId: dep.artifactId, modelName: dep.name, modelType: 'llm' } : {}),
      });
      setSessions((list) => [s, ...list]);
      setSessionId(s.id);
      setMessages([{ role: 'ai', text: greeting }]);
      setLastReply(null);
      setImage(null);
      toast('已新建会话', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '新建会话失败', 'error');
    }
  };

  /** 切换会话绑定的板端模型 */
  const bindModel = async (dep: Deployment) => {
    if (!sessionId) {
      toast('请先新建或选择一个会话', 'warning');
      return;
    }
    try {
      await api.sessions.update(sessionId, { modelId: dep.artifactId, modelName: dep.name });
      await loadSessions();
      toast(`会话已绑定板端模型：${dep.name}`, 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '切换会话模型失败', 'error');
    }
  };

  const resetSession = async () => {
    if (typing) return;
    if (isReal && deviceId) {
      try {
        await api.chat.reset(deviceId);
        toast('已重置对话状态（板端服务 keep_history=0，不保留上下文）', 'success');
      } catch (e) {
        toast(e instanceof Error ? e.message : '重置会话失败', 'error');
        return;
      }
    }
    setMessages([{ role: 'ai', text: greeting }]);
    setLastReply(null);
    setImage(null);
    if (isReal) {
      api.chat.status(deviceId).then(setChatStatus).catch(() => undefined);
    }
  };

  const perf = lastReply?.perf || null;
  const sessionModelText = activeSession
    ? `${activeSession.modelName}${activeSession.modelFile ? ` · ${activeSession.modelFile}` : ''}`
    : '未绑定模型';
  const runtimeRows: { label: string; value: string }[] = isReal
    ? [
        { label: '推理延迟', value: perf ? `${perf.decodeMs != null ? Math.round(perf.decodeMs) : '未知'} ms（decode）` : '未知' },
        { label: '生成速度', value: perf?.decodeTokPerSec != null ? `${perf.decodeTokPerSec.toFixed(1)} tok/s` : '未知' },
        { label: 'Prefill', value: perf?.prefillMs != null ? `${Math.round(perf.prefillMs)} ms / ${perf.prefillTokPerSec ?? '—'} tok/s` : '未知' },
        { label: '模型加载', value: lastReply?.loadMs != null ? `${(lastReply.loadMs / 1000).toFixed(1)} s` : '未知' },
        { label: '运行内存', value: perf?.memMb != null ? `${perf.memMb} MB` : '未知' },
        { label: '会话模型', value: sessionModelText },
        { label: '板端模型', value: chatStatus?.llmFile || lastReply?.model?.llm || '未知' },
        { label: '视觉模型', value: chatStatus?.visionFile || lastReply?.model?.vision || '不支持（纯文本 LLM）' },
        { label: '会话状态', value: chatStatus?.active ? (chatStatus.busy ? '推理中' : '活跃（文本模式）') : '未启动' },
        { label: 'NPU 占用', value: '未知（见运行监控）' },
      ]
    : [
        { label: '推理延迟', value: lastReply?.perf?.decodeMs != null ? `${Math.round(lastReply.perf.decodeMs)} ms（Mock 演示）` : '86 ms（Mock 演示）' },
        { label: '生成速度', value: lastReply?.perf?.decodeTokPerSec != null ? `${lastReply.perf.decodeTokPerSec.toFixed(1)} tok/s（Mock 演示）` : '24.6 tok/s（Mock 演示）' },
        { label: '会话模型', value: sessionModelText },
        { label: 'NPU 占用', value: '62%（Mock 演示）' },
      ];

  return (
    <div className="page-enter">
      <div className="page-head">
        <div>
          <h1>
            对话调试 <span className="grad">Chat Lab</span>
          </h1>
          <p>与部署在 RK3576 上的模型实时交流，输入能力随模型类型自动切换。</p>
        </div>
        <Badge tone={meta.tone}><Icon name={meta.icon} size={13} /> {meta.label}</Badge>
      </div>

      {noDevice && (
        <div className="inline-error" style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Icon name="lock" size={15} />
          当前未选择开发板：请先前往「设备管理」添加设备并连接，真实对话将使用当前设备的板端模型。
        </div>
      )}

      <div className="chat-layout">
        <GlassCard className="chat-sessions" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="nav-label" style={{ padding: '2px 6px 10px' }}>会话列表</div>
          {sessions.length === 0 && (
            <div style={{ fontSize: 11.5, color: 'var(--text-3)', padding: '4px 6px' }}>
              暂无会话，点击下方「新建会话」开始。
            </div>
          )}
          {sessions.map((s) => (
            <div key={s.id} className={`session-item ${sessionId === s.id ? 'active' : ''}`} onClick={() => setSessionId(s.id)}>
              <Icon name={s.modelType === 'vl' ? 'image' : s.modelType === 'voice' ? 'mic' : 'chat'} size={15} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.title}</div>
                <div style={{ fontSize: 10.5, color: 'var(--text-3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {s.modelName}{s.modelFile ? ` · ${s.modelFile}` : ''}
                </div>
              </div>
            </div>
          ))}
          <Button variant="ghost" size="sm" style={{ marginTop: 'auto' }} onClick={() => void createSession()} disabled={typing || !deviceId}>
            <Icon name="refresh" size={13} /> 新建会话
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void resetSession()} disabled={typing}>
            <Icon name="x" size={13} /> 清空当前对话
          </Button>
        </GlassCard>

        <GlassCard className="chat-main">
          <div className="card-head">
            <div className="card-title"><span className="ico"><Icon name="chip" size={14} /></span>{activeSession?.modelName || '未绑定模型'}</div>
            <div className="model-switch">
              {MODEL_TYPES.map((t) => (
                <button
                  key={t}
                  className={`chip ${t === modelType ? 'active' : ''}`}
                  style={isReal && t !== 'llm' ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
                  title={isReal && t !== 'llm' ? '真实模式当前仅支持文本对话（板端 rkllm_server_demo）' : undefined}
                  onClick={() => {
                    if (isReal && t !== 'llm') {
                      toast('真实模式当前仅支持文本对话（板端 rkllm_server_demo）', 'warning');
                      return;
                    }
                    setModelType(t);
                  }}
                >
                  <Icon name={TYPE_META[t].icon} size={13} />{TYPE_META[t].label}
                </button>
              ))}
            </div>
          </div>

          {deployments.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '0 16px 10px' }}>
              <span style={{ fontSize: 11.5, color: 'var(--text-3)', alignSelf: 'center' }}>板端已部署模型：</span>
              {deployments.map((d) => (
                <button
                  key={d.artifactId}
                  className={`chip ${activeSession?.modelId === d.artifactId ? 'active' : ''}`}
                  title={`${d.modelPath}\n启动脚本：${d.startScript}`}
                  onClick={() => void bindModel(d)}
                >
                  <Icon name="chip" size={12} />{d.name}
                </button>
              ))}
            </div>
          )}

          <div className="chat-scroll" ref={scrollRef}>
            {messages.map((m, i) => (
              <div key={i} className={`msg ${m.role}`}>
                <div className="msg-avatar">
                  <Icon name={m.role === 'ai' ? 'chip' : 'chat'} size={15} />
                </div>
                <div className="msg-bubble" style={m.error ? { color: 'var(--danger, #f87171)' } : undefined}>
                  {m.text}
                  {m.image && <img className="thumb" src={m.image} alt="上传图片" />}
                  {m.perf && (
                    <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 6 }}>
                      {m.mode === 'vl' ? '图片模式' : '文本模式'} · decode {m.perf.decodeMs != null ? `${Math.round(m.perf.decodeMs)} ms` : '—'}
                      {m.perf.decodeTokPerSec != null ? ` · ${m.perf.decodeTokPerSec.toFixed(1)} tok/s` : ''}
                      {m.perf.memMb != null ? ` · 内存 ${m.perf.memMb} MB` : ''}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {typing && (
              <div className="msg ai">
                <div className="msg-avatar"><Icon name="chip" size={15} /></div>
                <div className="msg-bubble"><span className="typing"><i /><i /><i /></span></div>
              </div>
            )}
          </div>

          <div className="chat-input">
            {(image || recording) && (
              <div className="attach-row">
                {image && (
                  <span className="attach-chip">
                    <img src={image.preview} alt="" />
                    {image.name}
                    <button onClick={() => setImage(null)} aria-label="移除图片"><Icon name="x" size={12} /></button>
                  </span>
                )}
                {recording && (
                  <span className="attach-chip">
                    <span className="wave-bars">{[0, 1, 2, 3, 4].map((i) => <i key={i} style={{ animationDelay: `${i * 0.1}s` }} />)}</span>
                    正在录音…
                  </span>
                )}
              </div>
            )}
            <div className="chat-input-row">
              {modelType === 'vl' && (
                <button className="tool-btn" title="上传图片" onClick={() => fileRef.current?.click()}>
                  <Icon name="image" size={17} />
                </button>
              )}
              {modelType === 'voice' && (
                <button
                  className={`tool-btn ${recording ? 'recording' : ''}`}
                  title={isReal ? '真实模式暂未接入语音输入' : '语音输入'}
                  onClick={() => {
                    if (isReal) {
                      toast('真实模式暂未接入语音模型，仅支持文本与图片输入', 'warning');
                      return;
                    }
                    setRecording((r) => !r);
                  }}
                >
                  <Icon name="mic" size={17} />
                </button>
              )}
              {modelType === 'voice' && (
                <button
                  className="tool-btn"
                  title={isReal ? '真实模式暂未接入音频上传' : '上传音频'}
                  onClick={() => {
                    if (isReal) {
                      toast('真实模式暂未接入语音模型，仅支持文本与图片输入', 'warning');
                      return;
                    }
                    fileRef.current?.click();
                  }}
                >
                  <Icon name="upload" size={17} />
                </button>
              )}
              <input ref={fileRef} type="file" accept={modelType === 'vl' ? 'image/*' : 'audio/*'} hidden onChange={(e) => { pickImage(e.target.files?.[0]); e.target.value = ''; }} />
              <textarea
                className="chat-textarea"
                rows={1}
                placeholder={
                  noDevice
                    ? '请先在设备管理中添加并选择开发板'
                    : typing
                      ? '正在等待板端模型回复…'
                      : modelType === 'vl'
                        ? '输入问题，或点击左侧按钮上传图片…'
                        : modelType === 'voice'
                          ? '输入消息（真实模式暂不支持语音输入）…'
                          : '输入消息，与板端模型对话…'
                }
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
              />
              <button className="send-btn" onClick={() => void send()} disabled={typing || (!input.trim() && !image) || noDevice} aria-label="发送">
                <Icon name="send" size={17} />
              </button>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-3)' }}>
              {isReal
                ? `板端 rkllm_server_demo（Flask OpenAI API /v1/chat/completions）：每条消息独立推理、不保留多轮上下文${typing ? ' · 正在等待回复…' : ''}`
                : 'Mock 演示回复，不代表真实板端推理结果 · Enter 发送 / Shift+Enter 换行'}
            </div>
          </div>
        </GlassCard>

        <GlassCard className="chat-params" style={{ padding: 18 }}>
          <div className="card-title" style={{ marginBottom: 16 }}>
            <span className="ico"><Icon name="settings" size={14} /></span>推理参数
          </div>
          {[
            { label: 'Temperature', val: temp, set: setTemp, min: 0, max: 2, step: 0.05 },
            { label: 'Top P', val: topP, set: setTopP, min: 0, max: 1, step: 0.05 },
            { label: 'Max Tokens', val: maxTok, set: setMaxTok, min: 64, max: 2048, step: 64 },
          ].map((p) => (
            <div className="param-row" key={p.label}>
              <div className="param-top"><span>{p.label}</span><b>{p.val}</b></div>
              <input
                type="range"
                min={p.min}
                max={p.max}
                step={p.step}
                value={p.val}
                onChange={(e) => p.set(Number(e.target.value))}
                style={{ ['--val']: `${((p.val - p.min) / (p.max - p.min)) * 100}%` } as React.CSSProperties}
              />
            </div>
          ))}
          {isReal && (
            <div style={{ fontSize: 11, color: 'var(--text-3)', lineHeight: 1.6, marginBottom: 8 }}>
              Temperature / Top P / Max Tokens 会透传给板端 rkllm_server_demo（当前部署为纯文本 RKLLM 模型，不支持图片/语音输入）。
            </div>
          )}
          <div className="section-title">运行状态</div>
          <dl className="kv">
            {runtimeRows.map((r) => (
              <React.Fragment key={r.label}>
                <dt>{r.label}</dt>
                <dd style={{ wordBreak: 'break-all' }}>{r.value}</dd>
              </React.Fragment>
            ))}
          </dl>
          {isReal && lastReply?.note && (
            <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 10, lineHeight: 1.6 }}>{lastReply.note}</div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
