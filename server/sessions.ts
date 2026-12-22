import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';

export type SessionModelType = 'llm' | 'vl' | 'voice';

export interface ChatSession {
  id: string;
  deviceId: string;
  title: string;
  /** 绑定的模型（目录模型 id 或部署产物 id） */
  modelId: string;
  modelName: string;
  modelType: SessionModelType;
  /** 板端实际运行的文件名（由 /v1/models 回读，随会话实时更新） */
  modelFile: string | null;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

const sessionsFile = path.join(config.dataDir, 'sessions.json');

function readJson<T>(file: string, fallback: T): T {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJson(file: string, data: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

let sessions: ChatSession[] = readJson<{ sessions: ChatSession[] }>(sessionsFile, { sessions: [] }).sessions ?? [];

function save() {
  writeJson(sessionsFile, { sessions });
}

export const sessionStore = {
  list(deviceId?: string): ChatSession[] {
    const all = deviceId ? sessions.filter((s) => s.deviceId === deviceId) : sessions;
    return [...all].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  },
  get(id: string): ChatSession | undefined {
    return sessions.find((s) => s.id === id);
  },
  create(input: {
    deviceId: string;
    title: string;
    modelId: string;
    modelName: string;
    modelType: SessionModelType;
    modelFile?: string | null;
  }): ChatSession {
    const now = new Date().toISOString();
    const s: ChatSession = {
      id: `ses_${crypto.randomBytes(6).toString('hex')}`,
      deviceId: input.deviceId,
      title: input.title,
      modelId: input.modelId,
      modelName: input.modelName,
      modelType: input.modelType,
      modelFile: input.modelFile ?? null,
      messageCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    sessions.push(s);
    save();
    return s;
  },
  update(id: string, patch: Partial<ChatSession>): ChatSession | undefined {
    const s = this.get(id);
    if (!s) return undefined;
    Object.assign(s, patch, { updatedAt: new Date().toISOString() });
    save();
    return s;
  },
  remove(id: string): boolean {
    const idx = sessions.findIndex((s) => s.id === id);
    if (idx < 0) return false;
    sessions.splice(idx, 1);
    save();
    return true;
  },
};
