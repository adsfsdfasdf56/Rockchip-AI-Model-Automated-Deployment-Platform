import type {
  ApiEnvelope, ApiMode, Artifact, CatalogModel, CatalogRefreshResult, ChatReply, ChatSession, ChatStatus,
  DeployResult, Deployment, Device, DeviceInput, DeviceOverrides,
  DirList, FreqDomain, FreqResultItem, MetaInfo, MonitorSample, PrecheckResult, RemoteDirListing, TaskInfo, TaskLog,
} from './types';

export class ApiError extends Error {
  code: number;
  data?: unknown;
  detail?: string;
  constructor(message: string, code = 50000, data?: unknown, detail?: string) {
    super(message);
    this.code = code;
    this.data = data;
    this.detail = detail;
  }
}

export const IS_STATIC_MOCK = import.meta.env.VITE_API_MODE === 'mock';

let mode: ApiMode = IS_STATIC_MOCK ? 'mock' : 'real';
let mockApi: typeof import('./mockAdapter') | null = null;

async function ensureMock() {
  if (!mockApi) mockApi = await import('./mockAdapter');
  return mockApi;
}

export function currentMode(): ApiMode {
  return mode;
}

export async function initMode(): Promise<ApiMode> {
  if (IS_STATIC_MOCK) {
    mode = 'mock';
    return mode;
  }
  try {
    const res = await fetch('/api/meta');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as ApiEnvelope<MetaInfo>;
    if (json.code !== 0) throw new Error(json.message);
    mode = json.data.mode === 'mock' ? 'mock' : 'real';
    return mode;
  } catch {
    // 真实构建下连接失败不得降级为 Mock
    mode = 'real';
    throw new ApiError('无法连接后端服务，请确认后端已启动（默认端口 3001）', 50201);
  }
}

export async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('无法连接后端服务，请确认后端已启动（默认端口 3001）', 50201);
  }
  let json: ApiEnvelope<T> | null = null;
  try {
    json = (await res.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiError(`后端返回了无法解析的响应（HTTP ${res.status}）`, 50000);
  }
  if (!res.ok || json.code !== 0) {
    throw new ApiError(json.message || `请求失败（HTTP ${res.status}）`, json.code || 50000, json.data, (json as unknown as { detail?: string }).detail);
  }
  return json.data;
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  if (mode === 'mock') {
    const m = await ensureMock();
    return m.mockRequest<T>(method, url, body);
  }
  return request<T>(method, url, body);
}

export const api = {
  meta: () => request<MetaInfo>('GET', '/api/meta'),

  devices: {
    list: () => call<Device[]>('GET', '/api/devices'),
    create: (input: DeviceInput) => call<Device>('POST', '/api/devices', input),
    update: (id: string, input: Partial<DeviceInput>) => call<Device>('PUT', `/api/devices/${id}`, input),
    remove: (id: string) => call<{ id: string }>('DELETE', `/api/devices/${id}`),
    test: (id: string) => call<{ reachable: boolean; latencyMs: number; message: string }>('POST', `/api/devices/${id}/test`),
    probe: (id: string) => call<Device>('POST', `/api/devices/${id}/probe`),
    overrides: (id: string, overrides: DeviceOverrides) => call<Device>('PUT', `/api/devices/${id}/overrides`, overrides),
  },

  fs: {
    list: (path: string) => call<DirList>('GET', `/api/fs/list?path=${encodeURIComponent(path)}`),
    mkdir: (parent: string, name: string) => call<{ path: string }>('POST', '/api/fs/mkdir', { parent, name }),
  },

  models: {
    catalog: () => call<CatalogModel[]>('GET', '/api/models/catalog'),
    refreshCatalog: () => call<CatalogRefreshResult>('POST', '/api/models/catalog/refresh'),
    download: (payload: {
      modelId: string; modelName: string; sizeBytes?: number; subPath?: string;
      fileName?: string; overwrite?: boolean; renameTo?: string;
      source?: string; repo?: string; repoFile?: string; revision?: string;
      sha256?: string; targetBoard?: string; requiredRuntime?: string; memoryRequirementMb?: number;
    }) => call<{ taskId: string }>('POST', '/api/models/download', payload),
  },

  artifacts: {
    list: () => call<Artifact[]>('GET', '/api/artifacts'),
    remove: (id: string, deleteFile = false) =>
      call<{ id: string; fileDeleted: boolean }>('DELETE', `/api/artifacts/${id}${deleteFile ? '?deleteFile=1' : ''}`),
  },

  /** 板端目录浏览（SSH） */
  deviceFs: {
    list: (deviceId: string, path: string) =>
      call<RemoteDirListing>('GET', `/api/devices/${deviceId}/fs/list?path=${encodeURIComponent(path)}`),
    mkdir: (deviceId: string, path: string) =>
      call<{ path: string }>('POST', `/api/devices/${deviceId}/fs/mkdir`, { path }),
  },

  freq: {
    options: (deviceId: string) => call<{ domains: FreqDomain[]; sampledAt: string }>('GET', `/api/devices/${deviceId}/freq/options`),
    apply: (deviceId: string, payload: Record<string, number>) =>
      call<{ taskId: string }>('POST', `/api/devices/${deviceId}/freq/apply`, payload),
  },

  precheck: (deviceId: string, payload: { artifactId: string; remoteDir?: string }) =>
    call<{ taskId: string }>('POST', `/api/devices/${deviceId}/precheck`, payload),

  deploy: (deviceId: string, payload: { artifactId: string; remoteDir?: string }) =>
    call<{ taskId: string }>('POST', `/api/devices/${deviceId}/deploy`, payload),

  chat: {
    send: (deviceId: string, payload: {
      prompt: string; image?: string; maxTokens?: number; modelType?: string;
      temperature?: number; topP?: number; sessionId?: string;
    }) =>
      call<ChatReply & { switched?: { switched: boolean; llmFile: string | null; note: string } | null }>(
        'POST', `/api/devices/${deviceId}/chat`, payload),
    status: (deviceId: string) => call<ChatStatus>('GET', `/api/devices/${deviceId}/chat/status`),
    reset: (deviceId: string) => call<{ deviceId: string }>('POST', `/api/devices/${deviceId}/chat/reset`),
    deployments: (deviceId: string) => call<Deployment[]>('GET', `/api/devices/${deviceId}/deployments`),
  },

  sessions: {
    list: (deviceId: string) => call<ChatSession[]>('GET', `/api/devices/${deviceId}/sessions`),
    create: (deviceId: string, payload: { title: string; modelId?: string; modelName?: string; modelType?: string }) =>
      call<ChatSession>('POST', `/api/devices/${deviceId}/sessions`, payload),
    update: (id: string, payload: Partial<Pick<ChatSession, 'title' | 'modelName' | 'modelType' | 'modelId'>>) =>
      call<ChatSession>('PATCH', `/api/sessions/${id}`, payload),
    remove: (id: string) => call<{ id: string }>('DELETE', `/api/sessions/${id}`),
  },

  tasks: {
    list: () => call<TaskInfo[]>('GET', '/api/tasks'),
    get: (id: string) => call<TaskInfo>('GET', `/api/tasks/${id}`),
    logs: (id: string) => call<TaskLog[]>('GET', `/api/tasks/${id}/logs`),
    /** 等待态继续：recheck = 已在终端执行命令，重新检测；skip = 跳过检查 */
    continue: (id: string, choice: 'recheck' | 'skip' = 'recheck') =>
      call<TaskInfo>('POST', `/api/tasks/${id}/continue`, { choice }),
    cancel: (id: string) => call<TaskInfo>('POST', `/api/tasks/${id}/cancel`),
  },
};

export type { Artifact, ChatReply, ChatStatus, DeployResult, Device, FreqDomain, FreqResultItem, MonitorSample, PrecheckResult, TaskInfo };
