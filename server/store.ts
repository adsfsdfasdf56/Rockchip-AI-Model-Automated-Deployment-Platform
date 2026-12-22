import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';

export interface ProbeCache {
  probedAt: string;
  reachable: boolean;
  error?: string;
  os?: string | null;
  npuDriver?: string | null;
  rknnRuntime?: string | null;
  models?: string[];
  currentTasks?: string[];
}

export interface LastPrecheck {
  taskId: string;
  artifactId: string;
  at: string;
  passed: boolean;
  checks: { key: string; label: string; passed: boolean; detail: string }[];
}

export interface DeviceOverrides {
  os?: string;
  npuDriver?: string;
  rknnRuntime?: string;
  models?: string[];
  currentTasks?: string[];
}

export interface Deployment {
  /** 部署产物 id */
  artifactId: string;
  modelId: string;
  name: string;
  /** 板端模型子目录（<目标目录>/<模型名>） */
  modelDir: string;
  /** 板端模型文件绝对路径 */
  modelPath: string;
  /** 该模型专属启动脚本绝对路径 */
  startScript: string;
  deployedAt: string;
}

export interface StoredDevice {
  id: string;
  name: string;
  ip: string;
  port: number;
  username: string;
  passwordEnc?: string;
  note?: string;
  modelsDir: string;
  createdAt: string;
  updatedAt: string;
  cache?: ProbeCache;
  overrides?: DeviceOverrides;
  lastPrecheck?: LastPrecheck;
  /** 已部署到板端的模型（用于对话调试自动切模） */
  deployments?: Deployment[];
}

export interface PublicDevice {
  id: string;
  name: string;
  ip: string;
  port: number;
  username: string;
  hasPassword: boolean;
  note?: string;
  modelsDir: string;
  createdAt: string;
  updatedAt: string;
  cache?: ProbeCache;
  overrides?: DeviceOverrides;
  lastPrecheck?: LastPrecheck;
  display: {
    os: string;
    osOverridden: boolean;
    npuDriver: string;
    npuDriverOverridden: boolean;
    rknnRuntime: string;
    rknnRuntimeOverridden: boolean;
    models: string[];
    modelsOverridden: boolean;
    currentTasks: string[];
    currentTasksOverridden: boolean;
  };
}

export interface Artifact {
  id: string;
  modelId: string;
  name: string;
  fileName: string;
  filePath: string;
  sizeBytes: number;
  sha256: string;
  targetBoard: string;
  requiredRuntime: string;
  memoryRequirementMb: number;
  /** 模型上下文长度（来自模型目录，部署时按此加载） */
  contextLength?: number;
  createdAt: string;
  demo: boolean;
  /** 魔搭等外部来源仓库（真实下载的预转换模型） */
  sourceRepo?: string;
  sourceFile?: string;
}

const devicesFile = path.join(config.dataDir, 'devices.json');
const artifactsFile = path.join(config.dataDir, 'artifacts.json');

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

let devices: StoredDevice[] = readJson<{ devices: StoredDevice[] }>(devicesFile, { devices: [] }).devices ?? [];
let artifacts: Artifact[] = readJson<{ artifacts: Artifact[] }>(artifactsFile, { artifacts: [] }).artifacts ?? [];

function saveDevices() {
  writeJson(devicesFile, { devices });
}
function saveArtifacts() {
  writeJson(artifactsFile, { artifacts });
}

function unknownText(v: unknown): string {
  if (v === null || v === undefined || v === '') return '未知';
  return String(v);
}

export function toPublicDevice(d: StoredDevice): PublicDevice {
  const o = d.overrides || {};
  const c = d.cache;
  const pick = <T,>(ov: T | undefined, probed: T | undefined, fallback: T): { value: T; overridden: boolean } => {
    if (ov !== undefined && ov !== null && (Array.isArray(ov) ? ov.length > 0 : String(ov) !== '')) {
      return { value: ov, overridden: true };
    }
    if (probed !== undefined && probed !== null) return { value: probed, overridden: false };
    return { value: fallback, overridden: false };
  };
  const os = pick(o.os, c?.os ?? undefined, undefined);
  const npuDriver = pick(o.npuDriver, c?.npuDriver ?? undefined, undefined);
  const rknnRuntime = pick(o.rknnRuntime, c?.rknnRuntime ?? undefined, undefined);
  const models = pick(o.models, c?.models, []);
  const currentTasks = pick(o.currentTasks, c?.currentTasks, []);
  const { passwordEnc: _omit, ...rest } = d;
  return {
    ...rest,
    hasPassword: Boolean(d.passwordEnc),
    display: {
      os: unknownText(os.value),
      osOverridden: os.overridden,
      npuDriver: unknownText(npuDriver.value),
      npuDriverOverridden: npuDriver.overridden,
      rknnRuntime: unknownText(rknnRuntime.value),
      rknnRuntimeOverridden: rknnRuntime.overridden,
      models: models.value as string[],
      modelsOverridden: models.overridden,
      currentTasks: currentTasks.value as string[],
      currentTasksOverridden: currentTasks.overridden,
    },
  };
}

export const deviceStore = {
  list(): StoredDevice[] {
    return devices;
  },
  listPublic(): PublicDevice[] {
    return devices.map(toPublicDevice);
  },
  get(id: string): StoredDevice | undefined {
    return devices.find((d) => d.id === id);
  },
  getPublic(id: string): PublicDevice | undefined {
    const d = this.get(id);
    return d ? toPublicDevice(d) : undefined;
  },
  create(input: Omit<StoredDevice, 'id' | 'createdAt' | 'updatedAt'>): StoredDevice {
    const now = new Date().toISOString();
    let id = '';
    do {
      id = `rk3576-${crypto.randomBytes(3).toString('hex')}`;
    } while (devices.some((d) => d.id === id));
    const d: StoredDevice = { ...input, id, createdAt: now, updatedAt: now };
    devices.push(d);
    saveDevices();
    return d;
  },
  update(id: string, patch: Partial<StoredDevice>): StoredDevice | undefined {
    const d = this.get(id);
    if (!d) return undefined;
    Object.assign(d, patch, { updatedAt: new Date().toISOString() });
    saveDevices();
    return d;
  },
  remove(id: string): boolean {
    const idx = devices.findIndex((d) => d.id === id);
    if (idx < 0) return false;
    devices.splice(idx, 1);
    saveDevices();
    return true;
  },
  save() {
    saveDevices();
  },
};

export const artifactStore = {
  list(): Artifact[] {
    return [...artifacts].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  },
  get(id: string): Artifact | undefined {
    return artifacts.find((a) => a.id === id);
  },
  add(a: Artifact) {
    artifacts.push(a);
    saveArtifacts();
  },
  remove(id: string): boolean {
    const idx = artifacts.findIndex((a) => a.id === id);
    if (idx < 0) return false;
    artifacts.splice(idx, 1);
    saveArtifacts();
    return true;
  },
  save() {
    saveArtifacts();
  },
};
