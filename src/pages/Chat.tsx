import React, { useEffect, useRef, useState } from 'react';
import { Badge, Button, GlassCard } from '../components/ui';
import { Icon, IconName } from '../components/Icons';
import { CHAT_MODELS, MOCK_REPLY, SESSIONS, ModelType } from '../data/mock';

interface Msg {
  role: 'user' | 'ai';
  text: string;
  image?: string;
}

const TYPE_META: Record<ModelType, { icon: IconName; label: string; tone: 'info' | 'warning' | 'primary' }> = {
  vl: { icon: 'image', label: 'VL · 图片输入', tone: 'info' },
  voice: { icon: 'mic', label: '语音输入', tone: 'warning' },
  llm: { icon: 'chat', label: '文本对话', tone: 'primary' },
};

export function Chat() {
  const [modelIdx, setModelIdx] = useState(0);
  const [sessionId, setSessionId] = useState('s1');
  const [messages, setMessages] = useState<Msg[]>([
    { role: 'ai', text: '你好！我是运行在 RK3576 上的多模态助手。选择不同模型后，我可以支持图片理解、语音转写或文本对话。' },
  ]);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const [image, setImage] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [temp, setTemp] = useState(0.7);
  const [topP, setTopP] = useState(0.9);
  const [maxTok, setMaxTok] = useState(512);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const model = CHAT_MODELS[modelIdx];
  const meta = TYPE_META[model.type];

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 99999, behavior: 'smooth' });
  }, [messages, typing]);

  useEffect(() => {
    if (!recording) return;
    const id = window.setTimeout(() => setRecording(false), 3200);
    return () => window.clearTimeout(id);
  }, [recording]);

  const send = () => {
    if ((!input.trim() && !image) || typing) return;
    const userMsg: Msg = { role: 'user', text: input.trim() || (model.type === 'vl' ? '请描述这张图片' : model.type === 'voice' ? '请转写这段音频' : '…'), image: image ?? undefined };
    setMessages((m) => [...m, userMsg]);
    setInput('');
    setImage(null);
    setTyping(true);
    window.setTimeout(() => {
      const reply = MOCK_REPLY[model.type];
      setMessages((m) => [...m, { role: 'ai', text: reply }]);
      setTyping(false);
    }, 1200);
  };

  const pickImage = (f: File | undefined) => {
    if (!f) return;
    setImage(URL.createObjectURL(f));
  };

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

      <div className="chat-layout">
        <GlassCard className="chat-sessions" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="nav-label" style={{ padding: '2px 6px 10px' }}>会话列表</div>
          {SESSIONS.map((s) => (
            <div key={s.id} className={`session-item ${sessionId === s.id ? 'active' : ''}`} onClick={() => setSessionId(s.id)}>
              <Icon name={s.type === 'vl' ? 'image' : s.type === 'voice' ? 'mic' : 'chat'} size={15} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.title}</div>
                <div style={{ fontSize: 10.5, color: 'var(--text-3)' }}>{s.model}</div>
              </div>
            </div>
          ))}
          <Button variant="ghost" size="sm" style={{ marginTop: 'auto' }}>
            <Icon name="refresh" size={13} /> 新建会话
          </Button>
        </GlassCard>

        <GlassCard className="chat-main">
          <div className="card-head">
            <div className="card-title"><span className="ico"><Icon name="chip" size={14} /></span>{model.name}</div>
            <div className="model-switch">
              {CHAT_MODELS.map((m, i) => (
                <button key={m.name} className={`chip ${i === modelIdx ? 'active' : ''}`} onClick={() => setModelIdx(i)}>
                  <Icon name={TYPE_META[m.type].icon} size={13} />{m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="chat-scroll" ref={scrollRef}>
            {messages.map((m, i) => (
              <div key={i} className={`msg ${m.role}`}>
                <div className="msg-avatar">
                  <Icon name={m.role === 'ai' ? 'chip' : 'chat'} size={15} />
                </div>
                <div className="msg-bubble">
                  {m.text}
                  {m.image && <img className="thumb" src={m.image} alt="上传图片" />}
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
                    <img src={image} alt="" />
                    image_upload.png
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
              {model.type === 'vl' && (
                <button className="tool-btn" title="上传图片" onClick={() => fileRef.current?.click()}>
                  <Icon name="image" size={17} />
                </button>
              )}
              {model.type === 'voice' && (
                <button className={`tool-btn ${recording ? 'recording' : ''}`} title="语音输入" onClick={() => setRecording((r) => !r)}>
                  <Icon name="mic" size={17} />
                </button>
              )}
              {model.type === 'voice' && (
                <button className="tool-btn" title="上传音频" onClick={() => fileRef.current?.click()}>
                  <Icon name="upload" size={17} />
                </button>
              )}
              <input ref={fileRef} type="file" accept={model.type === 'vl' ? 'image/*' : 'audio/*'} hidden onChange={(e) => pickImage(e.target.files?.[0])} />
              <textarea
                className="chat-textarea"
                rows={1}
                placeholder={
                  model.type === 'vl'
                    ? '输入问题，或点击左侧按钮上传图片…'
                    : model.type === 'voice'
                      ? '点击麦克风录音，或上传音频文件…'
                      : '输入消息，与板端模型对话…'
                }
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
              />
              <button className="send-btn" onClick={send} disabled={typing || (!input.trim() && !image)} aria-label="发送">
                <Icon name="send" size={17} />
              </button>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-3)' }}>
              模型输出由板端 RKNN 推理生成 · Enter 发送 / Shift+Enter 换行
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
          <div className="section-title">运行状态</div>
          <dl className="kv">
            <dt>推理延迟</dt><dd>86 ms</dd>
            <dt>生成速度</dt><dd>24.6 tok/s</dd>
            <dt>NPU 占用</dt><dd>62%</dd>
          </dl>
        </GlassCard>
      </div>
    </div>
  );
}
