import { config } from './config.js';
import { Errors } from './errors.js';
import { connectDevice } from './ssh.js';
import type { Deployment, StoredDevice } from './store.js';

export interface SwitchResult {
  switched: boolean;
  llmFile: string | null;
  elapsedMs: number;
  note: string;
}

function boardModelName(modelPath: string): string {
  const base = modelPath.split('/').pop() || modelPath;
  const idx = base.lastIndexOf('.');
  return idx > 0 ? base.slice(0, idx) : base;
}

export interface ChatPerf {
  prefillMs: number | null;
  prefillTokens: number | null;
  prefillTokPerSec: number | null;
  decodeMs: number | null;
  decodeTokens: number | null;
  decodeTokPerSec: number | null;
  memMb: number | null;
}

export interface ChatReply {
  reply: string;
  perf: ChatPerf | null;
  mode: 'text' | 'vl';
  imageRemote: string | null;
  model: { llm: string; vision: string | null };
  loadMs: number | null;
  elapsedMs: number;
  note: string;
}

export interface ChatStatus {
  active: boolean;
  busy: boolean;
  mode: 'text' | 'vl' | null;
  llmFile: string | null;
  visionFile: string | null;
  lastUsedAt: string | null;
}

export interface ChatOptions {
  prompt: string;
  image?: string;
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  topK?: number;
}

interface BoardModelsResponse {
  data?: { id?: string }[];
}

interface BoardChatResponse {
  model?: string;
  choices?: { message?: { content?: string } }[];
}

/**
 * 对话调试：通过板端 rkllm_server_demo 暴露的 OpenAI 兼容接口
 * （/v1/models、/v1/chat/completions）完成真实推理。
 * 不再使用 /root/Qwen 下手动部署的多模态 demo 与旧模型。
 */
class ChatManager {
  private inFlight = new Set<string>();
  private lastUsed = new Map<string, number>();

  private baseUrl(device: StoredDevice): string {
    return `http://${device.ip}:${config.chat.port}`;
  }

  private async fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async chat(device: StoredDevice, opts: ChatOptions): Promise<ChatReply> {
    const prompt = String(opts.prompt ?? '').trim();
    if (!prompt) throw Errors.validation('请输入要发送给模型的内容');
    if (opts.image) throw Errors.validation('当前板端 rkllm_server_demo 为纯文本 LLM 服务，不支持图片输入');
    if (this.inFlight.has(device.id)) throw Errors.conflict('模型正在推理中，请等待当前请求完成');

    this.inFlight.add(device.id);
    const started = Date.now();
    try {
      const body = {
        model: 'rkllm',
        messages: [{ role: 'user', content: prompt }],
        stream: false,
        temperature: opts.temperature ?? config.chat.temperature,
        top_p: opts.topP ?? config.chat.topP,
        top_k: opts.topK ?? 1,
        max_tokens: opts.maxTokens ?? config.chat.maxTokens,
        repeat_penalty: 1.1,
        frequency_penalty: 0,
        presence_penalty: 0,
        enable_thinking: false,
      };
      let res: Response;
      try {
        res = await this.fetchWithTimeout(
          `${this.baseUrl(device)}/v1/chat/completions`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          },
          config.chat.timeoutMs,
        );
      } catch (e) {
        const err = e as Error;
        const reason = err.name === 'AbortError'
          ? `请求超时（${Math.round(config.chat.timeoutMs / 1000)} 秒）`
          : err.message;
        throw Errors.connectFailed(
          `无法调用板端推理服务 http://${device.ip}:${config.chat.port}（${reason}），请确认已部署并启动 rkllm_server_demo`,
        );
      }
      const text = await res.text();
      if (!res.ok) {
        throw Errors.connectFailed(`板端推理服务返回错误（HTTP ${res.status}）`, text.slice(0, 300));
      }
      let json: BoardChatResponse;
      try {
        json = JSON.parse(text) as BoardChatResponse;
      } catch {
        throw Errors.connectFailed('板端推理服务返回了无法解析的响应', text.slice(0, 200));
      }
      const content = json.choices?.[0]?.message?.content ?? '';
      if (!content.trim()) throw Errors.connectFailed('板端推理服务返回了空回复', text.slice(0, 200));
      this.lastUsed.set(device.id, Date.now());
      return {
        reply: content.trim(),
        perf: null,
        mode: 'text',
        imageRemote: null,
        model: { llm: json.model || 'rkllm', vision: null },
        loadMs: null,
        elapsedMs: Date.now() - started,
        note: '由板端 rkllm_server_demo（Flask OpenAI 兼容接口 /v1/chat/completions）推理生成；当前 keep_history=0，每条消息独立推理。',
      };
    } finally {
      this.inFlight.delete(device.id);
    }
  }

  async status(device: StoredDevice): Promise<ChatStatus> {
    const last = this.lastUsed.get(device.id);
    const base: ChatStatus = {
      active: false,
      busy: this.inFlight.has(device.id),
      mode: 'text',
      llmFile: null,
      visionFile: null,
      lastUsedAt: last ? new Date(last).toISOString() : null,
    };
    try {
      const res = await this.fetchWithTimeout(`${this.baseUrl(device)}/v1/models`, { method: 'GET' }, 4000);
      if (!res.ok) return base;
      const json = (await res.json()) as BoardModelsResponse;
      return { ...base, active: true, llmFile: json.data?.[0]?.id || null };
    } catch {
      return base;
    }
  }

  async reset(deviceId: string): Promise<void> {
    // rkllm_server_demo 不保留服务端会话（keep_history=0），重置仅清理本地状态
    this.lastUsed.delete(deviceId);
  }

  /**
   * 切模：停掉当前推理服务 → 拉起目标模型的 start.sh → 健康检查。
   * 健康检查不通过则立即停止服务并抛错，不伪装成功。
   */
  async switchModel(device: StoredDevice, dep: Deployment): Promise<SwitchResult> {
    const started = Date.now();
    const target = boardModelName(dep.modelPath);
    const current = await this.status(device);
    if (current.active && current.llmFile === target) {
      return { switched: false, llmFile: target, elapsedMs: Date.now() - started, note: '板端已运行该模型，无需切换' };
    }
    const session = await connectDevice(device);
    const logFile = `${config.deploy.serviceDir.replace(/\/+$/, '')}/server.log`;
    try {
      await session.exec("pkill -f '[f]lask_server.py' >/dev/null 2>&1 || true; sleep 1", 15000);
      const startRes = await session.exec(
        `(setsid bash ${shellQuote(dep.startScript)} > ${shellQuote(logFile)} 2>&1 < /dev/null &) ; echo STARTED`,
        15000,
      );
      if (!/STARTED/.test(startRes.stdout)) {
        throw Errors.connectFailed(`启动目标模型失败：${(startRes.stderr || startRes.stdout).trim().slice(-300)}`);
      }
      const healthStarted = Date.now();
      while (Date.now() - healthStarted < config.deploy.healthTimeoutMs) {
        await new Promise((r) => setTimeout(r, 1500));
        const probe = await session.exec(
          "if pgrep -f '[f]lask_server.py' >/dev/null 2>&1; then echo PROC_OK; curl -s -m 3 http://127.0.0.1:8080/v1/models || echo CURL_FAIL; else echo PROC_DEAD; fi",
          12000,
        );
        const out = probe.stdout || '';
        if (/PROC_DEAD/.test(out)) {
          const tail = await session.exec(`tail -30 ${shellQuote(logFile)} 2>/dev/null || true`, 10000);
          await this.stopService(session);
          throw Errors.connectFailed(`目标模型 ${dep.name} 启动后进程退出（模型加载失败）`, tail.stdout.trim().slice(-800));
        }
        const m = out.match(/"id"\s*:\s*"([^"]+)"/);
        if (m && m[1] === target) {
          return { switched: true, llmFile: m[1], elapsedMs: Date.now() - started, note: `已切换到 ${dep.name}` };
        }
      }
      await this.stopService(session);
      throw Errors.connectFailed(`目标模型 ${dep.name} 在 ${Math.round(config.deploy.healthTimeoutMs / 1000)} 秒内未通过健康检查，已停止服务`);
    } finally {
      try { session.close(); } catch {}
    }
  }

  private async stopService(session: { exec(cmd: string, timeoutMs?: number): Promise<unknown> }) {
    try {
      await session.exec("pkill -f '[f]lask_server.py' >/dev/null 2>&1 || true", 10000);
    } catch {}
  }
}

function shellQuote(s: string): string {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

export const chatManager = new ChatManager();
