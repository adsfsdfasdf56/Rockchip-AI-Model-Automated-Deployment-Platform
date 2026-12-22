import { ApiError } from './client';
import { MOCK_REPLY, MODELS } from '../data/mock';
import type {
  Artifact, CatalogRefreshResult, ChatSession, DeployResult, Deployment, Device, DirList, FreqDomain,
  FreqResultItem, PrecheckItem, RemoteDirListing, TaskInfo, TaskLog, TaskType,
} from './types';

const nowIso = () => new Date().toISOString();
const uid = (p: string) => `${p}_${Math.random().toString(16).slice(2, 10)}`;

function makeDevice(id: string, name: string, ip: string, overrides: Partial<Device> = {}): Device {
  return {
    id,
    name,
    ip,
    port: 22,
    username: 'root',
    hasPassword: true,
    note: 'Mock 演示设备',
    modelsDir: '/userdata/models',
    createdAt: nowIso(),
    updatedAt: nowIso(),
    cache: {
      probedAt: nowIso(),
      reachable: false,
      os: null,
      npuDriver: null,
      rknnRuntime: null,
      models: [],
      currentTasks: [],
      error: '当前为 Mock 演示模式，未真实连接设备',
    },
    display: {
      os: 'Linux 6.1.75 aarch64 / Debian GNU/Linux 12 (bookworm) [Mock]',
      osOverridden: false,
      npuDriver: '0.9.8 [Mock]',
      npuDriverOverridden: false,
      rknnRuntime: '1.6.0 [Mock]',
      rknnRuntimeOverridden: false,
      models: ['Qwen2-VL-2B-Instruct.rknn', 'YOLOv8n.rknn'],
      modelsOverridden: false,
      currentTasks: ['rkllm_server'],
      currentTasksOverridden: false,
    },
    ...overrides,
  };
}

let devices: Device[] = [
  makeDevice('rk3576-a1b2c3', 'RK3576 演示开发板', '192.168.31.42'),
];
let artifacts: Artifact[] = [];
let dirs: Record<string, string[]> = {
  '.': ['qwen', 'yolo', 'whisper'],
  qwen: ['Qwen2.5-1.5B-Instruct'],
  yolo: [],
  whisper: [],
};

const tasks = new Map<string, TaskInfo>();

/** Mock 板端目录树（仅用于演示目录浏览与新建） */
let boardTree: Record<string, string[]> = {
  '/': ['root', 'userdata', 'opt', 'tmp'],
  '/root': ['rkllm_server_demo'],
  '/root/rkllm_server_demo': ['rkllm_server'],
  '/root/rkllm_server_demo/rkllm_server': [],
  '/userdata': ['models'],
  '/userdata/models': [],
  '/opt': [],
  '/tmp': [],
};

let deployments: Record<string, Deployment[]> = {};
let sessions: ChatSession[] = [];

function emitTask(t: TaskInfo) {
  tasks.set(t.id, { ...t, logs: [...t.logs] });
}

function createTask(type: TaskType, deviceId?: string): TaskInfo {
  const t: TaskInfo = {
    id: uid('task'),
    type,
    deviceId,
    status: 'running',
    progress: 0,
    message: '任务已创建（Mock）',
    logs: [],
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  emitTask(t);
  return t;
}

function log(t: TaskInfo, text: string, level: TaskLog['level'] = 'info') {
  t.logs.push({ time: nowIso(), level, text });
  t.updatedAt = nowIso();
  emitTask(t);
}

function finish(t: TaskInfo, result: unknown, message: string) {
  t.status = 'completed';
  t.progress = 100;
  t.message = message;
  t.result = result;
  t.updatedAt = nowIso();
  emitTask(t);
}

function fail(t: TaskInfo, code: number, message: string, result?: unknown) {
  t.status = 'failed';
  t.message = message;
  t.error = { code, message };
  if (result !== undefined) t.result = result;
  log(t, message, 'error');
}

function later(ms: number, fn: () => void) {
  setTimeout(fn, ms);
}

function findDevice(id: string): Device {
  const d = devices.find((x) => x.id === id);
  if (!d) throw new ApiError('设备不存在，可能已被删除', 40401);
  return d;
}

function parseUrl(url: string): { path: string; query: URLSearchParams } {
  const u = new URL(url, 'http://mock.local');
  return { path: u.pathname, query: u.searchParams };
}

const MOCK_FREQ_DOMAINS: FreqDomain[] = [
  { key: 'cpu0', label: 'CPU 小核簇 (policy0)', node: '/sys/devices/system/cpu/cpufreq/policy0', kind: 'cpufreq', unit: 'kHz', available: [408000, 816000, 1416000, 1800000, 2016000, 2208000], current: 1800000, supported: true },
  { key: 'cpu4', label: 'CPU 大核簇 (policy4)', node: '/sys/devices/system/cpu/cpufreq/policy4', kind: 'cpufreq', unit: 'kHz', available: [408000, 1008000, 1608000, 2016000, 2304000], current: 2016000, supported: true },
  { key: 'npu', label: 'NPU', node: '/sys/class/devfreq/27700000.npu', kind: 'devfreq', unit: 'Hz', available: [500000000, 700000000, 900000000, 1000000000], current: 900000000, supported: true },
  { key: 'gpu', label: 'GPU', node: '/sys/class/devfreq/27800000.gpu', kind: 'devfreq', unit: 'Hz', available: [300000000, 500000000, 700000000, 950000000], current: 700000000, supported: true },
  { key: 'ddr', label: 'DDR', node: '/sys/class/devfreq/dmc', kind: 'devfreq', unit: 'Hz', available: [528000000, 1068000000, 1560000000, 2112000000], current: 1560000000, supported: true },
];

const PRECHECK_LABELS: [string, string][] = [
  ['online', '设备是否在线'],
  ['board', '开发板型号是否匹配'],
  ['arch', '系统架构是否兼容'],
  ['npu', 'NPU 驱动是否正常'],
  ['runtime', 'RKNN Runtime 是否匹配'],
  ['storage', '剩余存储空间是否足够'],
  ['memory', '内存是否满足运行要求'],
  ['file', '模型文件是否完整'],
];

export async function mockRequest<T>(method: string, url: string, body?: unknown): Promise<T> {
  const { path, query } = parseUrl(url);
  const b = (body ?? {}) as Record<string, unknown>;
  await new Promise((r) => setTimeout(r, 80));

  // meta
  if (method === 'GET' && path === '/api/meta') {
    return {
      mode: 'mock', version: '0.2.0-mock', modelsRoot: 'data/models', artifactsDir: 'data/artifacts',
      defaultModelsDir: '/userdata/models',
    } as T;
  }

  // devices
  if (method === 'GET' && path === '/api/devices') return devices as T;
  if (method === 'POST' && path === '/api/devices') {
    if (String(b.username || 'root') !== 'root') throw new ApiError('权限不足：仅支持 root 账号 SSH 登录（不做 sudo 提权）', 40101);
    if (!String(b.name || '').trim()) throw new ApiError('设备名称不能为空', 42201);
    if (!String(b.ip || '').trim()) throw new ApiError('设备 IP 地址不能为空', 42201);
    if (!String(b.password || '')) throw new ApiError('请填写 SSH 密码（仅支持密码认证）', 42201);
    const dev = makeDevice(`rk3576-${Math.random().toString(16).slice(2, 8)}`, String(b.name), String(b.ip), {
      port: Number(b.port || 22), note: String(b.note || ''), modelsDir: String(b.modelsDir || '/userdata/models'),
      createdAt: nowIso(), updatedAt: nowIso(),
    });
    devices = [...devices, dev];
    return dev as T;
  }
  let m = path.match(/^\/api\/devices\/([^/]+)$/);
  if (m && method === 'PUT') {
    const d = findDevice(m[1]);
    if (b.username && String(b.username) !== 'root') throw new ApiError('权限不足：仅支持 root 账号 SSH 登录（不做 sudo 提权）', 40101);
    const updated: Device = {
      ...d,
      name: b.name !== undefined ? String(b.name) : d.name,
      ip: b.ip !== undefined ? String(b.ip) : d.ip,
      port: b.port !== undefined ? Number(b.port) : d.port,
      note: b.note !== undefined ? String(b.note) : d.note,
      modelsDir: b.modelsDir !== undefined ? String(b.modelsDir) : d.modelsDir,
      updatedAt: nowIso(),
    };
    devices = devices.map((x) => (x.id === d.id ? updated : x));
    return updated as T;
  }
  if (m && method === 'DELETE') {
    findDevice(m[1]);
    const delId = m[1];
    devices = devices.filter((x) => x.id !== delId);
    return { id: delId } as T;
  }
  m = path.match(/^\/api\/devices\/([^/]+)\/test$/);
  if (m && method === 'POST') {
    findDevice(m[1]);
    return { reachable: true, latencyMs: 12, message: 'Mock 模式：模拟连接测试成功' } as T;
  }
  m = path.match(/^\/api\/devices\/([^/]+)\/probe$/);
  if (m && method === 'POST') {
    const d = findDevice(m[1]);
    return d as T;
  }
  m = path.match(/^\/api\/devices\/([^/]+)\/overrides$/);
  if (m && method === 'PUT') {
    const d = findDevice(m[1]);
    const display = { ...d.display };
    if (b.os !== undefined) { display.os = String(b.os) || d.display.os; display.osOverridden = Boolean(b.os); }
    if (b.npuDriver !== undefined) { display.npuDriver = String(b.npuDriver) || d.display.npuDriver; display.npuDriverOverridden = Boolean(b.npuDriver); }
    if (b.rknnRuntime !== undefined) { display.rknnRuntime = String(b.rknnRuntime) || d.display.rknnRuntime; display.rknnRuntimeOverridden = Boolean(b.rknnRuntime); }
    if (Array.isArray(b.models)) { display.models = b.models.map(String); display.modelsOverridden = b.models.length > 0; }
    if (Array.isArray(b.currentTasks)) { display.currentTasks = b.currentTasks.map(String); display.currentTasksOverridden = b.currentTasks.length > 0; }
    const updated = { ...d, display, updatedAt: nowIso() };
    devices = devices.map((x) => (x.id === d.id ? updated : x));
    return updated as T;
  }

  // fs
  if (method === 'GET' && path === '/api/fs/list') {
    const rel = query.get('path') || '.';
    const key = rel === '.' || rel === '' ? '.' : rel.replace(/^\.\//, '');
    const list = dirs[key] || [];
    const full = (name: string) => (key === '.' ? name : `${key}/${name}`);
    const result: DirList = {
      path: key,
      root: 'data/models',
      writable: true,
      dirs: list.map((name) => ({ name, path: full(name) })),
    };
    return result as T;
  }
  if (method === 'POST' && path === '/api/fs/mkdir') {
    const parent = String(b.parent || '.').replace(/^\.\//, '') || '.';
    const name = String(b.name || '').trim();
    if (!name || /[\\/]/.test(name) || name === '..') throw new ApiError('目录名非法：不能为空，且不能包含 / 或 ..', 42201);
    const list = dirs[parent] || [];
    if (list.includes(name)) throw new ApiError('目标目录已存在', 40901);
    dirs = { ...dirs, [parent]: [...list, name], [parent === '.' ? name : `${parent}/${name}`]: [] };
    return { path: parent === '.' ? name : `${parent}/${name}` } as T;
  }

  // models catalog
  if (method === 'GET' && path === '/api/models/catalog') return MODELS as T;
  if (method === 'POST' && path === '/api/models/catalog/refresh') {
    const result: CatalogRefreshResult = {
      added: [],
      addedCount: 0,
      unchangedCount: MODELS.length,
      skipped: [],
      errors: [],
      total: MODELS.length,
    };
    return result as T;
  }

  // board-side fs（SSH 目录浏览，Mock）
  m = path.match(/^\/api\/devices\/([^/]+)\/fs\/list$/);
  if (m && method === 'GET') {
    const d = findDevice(m[1]);
    const target = query.get('path') || d.modelsDir || '/userdata/models';
    if (!target.startsWith('/')) throw new ApiError('板端目录必须为绝对路径', 42201);
    if (/^\/(proc|sys|dev|run)(\/|$)/.test(target)) throw new ApiError('该路径属于系统伪文件系统，不支持浏览', 42201);
    const entries = (boardTree[target] || []).map((name) => ({
      name,
      path: `${target.replace(/\/+$/, '')}/${name}`,
      isDirectory: true,
      sizeBytes: 0,
      writable: true,
      modifiedAt: Date.now() / 1000,
    }));
    const parent = target === '/' ? null : target.replace(/\/+$/, '').split('/').slice(0, -1).join('/') || '/';
    const listing: RemoteDirListing = { path: target, parent, entries, via: 'sftp' };
    return listing as T;
  }
  m = path.match(/^\/api\/devices\/([^/]+)\/fs\/mkdir$/);
  if (m && method === 'POST') {
    findDevice(m[1]);
    const raw = String(b.path || '').trim();
    if (!raw) throw new ApiError('请填写要创建的板端目录路径', 42201);
    if (!raw.startsWith('/')) throw new ApiError('板端目录必须为绝对路径', 42201);
    if (/^\/(proc|sys|dev|run)(\/|$)/.test(raw)) throw new ApiError('该路径属于系统伪文件系统，不支持创建目录', 42201);
    const parts = raw.replace(/\/+$/, '').split('/').filter(Boolean);
    let cur = '';
    for (const p of parts) {
      const next = `${cur}/${p}`;
      if (!boardTree[next]) boardTree[next] = [];
      const parentList = boardTree[cur] || [];
      if (!parentList.includes(p)) boardTree[cur] = [...parentList, p];
      cur = next;
    }
    return { path: raw } as T;
  }
  m = path.match(/^\/api\/devices\/([^/]+)\/fs\/writable$/);
  if (m && method === 'GET') {
    findDevice(m[1]);
    return { path: query.get('path') || '', writable: true } as T;
  }

  // deployments（板端已部署模型）
  m = path.match(/^\/api\/devices\/([^/]+)\/deployments$/);
  if (m && method === 'GET') {
    const d = findDevice(m[1]);
    return (deployments[d.id] || []) as unknown as T;
  }

  // sessions
  m = path.match(/^\/api\/devices\/([^/]+)\/sessions$/);
  if (m && method === 'GET') {
    const d = findDevice(m[1]);
    return sessions.filter((s) => s.deviceId === d.id) as T;
  }
  if (m && method === 'POST') {
    const d = findDevice(m[1]);
    const title = String(b.title || '').trim() || '新会话';
    const modelId = String(b.modelId || '').trim();
    const dep = (deployments[d.id] || []).find((x) => x.artifactId === modelId || x.modelId === modelId);
    const modelName = dep ? dep.name : String(b.modelName || '').trim() || '未绑定模型';
    const modelType = (b.modelType === 'vl' || b.modelType === 'voice' ? b.modelType : 'llm') as ChatSession['modelType'];
    const s: ChatSession = {
      id: uid('sess'),
      deviceId: d.id,
      title,
      modelId: modelId || modelName,
      modelName,
      modelType,
      modelFile: dep ? dep.modelPath.split('/').pop() || null : null,
      messageCount: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    sessions = [s, ...sessions];
    return s as T;
  }
  m = path.match(/^\/api\/sessions\/([^/]+)$/);
  if (m && method === 'PATCH') {
    const s = sessions.find((x) => x.id === m![1]);
    if (!s) throw new ApiError('会话不存在', 40401);
    const updated: ChatSession = {
      ...s,
      title: typeof b.title === 'string' && b.title.trim() ? b.title.trim() : s.title,
      modelName: typeof b.modelName === 'string' && b.modelName.trim() ? b.modelName.trim() : s.modelName,
      modelType: b.modelType === 'vl' || b.modelType === 'voice' || b.modelType === 'llm' ? b.modelType : s.modelType,
      modelId: typeof b.modelId === 'string' && b.modelId.trim() ? b.modelId.trim() : s.modelId,
      updatedAt: nowIso(),
    };
    sessions = sessions.map((x) => (x.id === s.id ? updated : x));
    return updated as T;
  }
  if (m && method === 'DELETE') {
    const id = m[1];
    if (!sessions.some((x) => x.id === id)) throw new ApiError('会话不存在', 40401);
    sessions = sessions.filter((x) => x.id !== id);
    return { id } as T;
  }

  // download
  if (method === 'POST' && path === '/api/models/download') {
    const modelId = String(b.modelId || '');
    const modelName = String(b.modelName || '');
    const subPath = String(b.subPath || '').replace(/^\.\//, '');
    const cat = MODELS.find((x) => x.id === modelId);
    if (!cat) throw new ApiError('该模型不在已适配目录中，请先刷新模型目录', 42201);
    const isModelScope = true;
    const safeName = modelName.replace(/[^\w.\-]+/g, '_');
    let fileName = isModelScope ? String(b.repoFile || cat.repoFile).split('/').pop() || `${safeName}.rkllm` : String(b.fileName || `${safeName}.model`);
    if (b.renameTo) fileName = String(b.renameTo);
    const existing = (dirs[subPath] || []).some((x) => x === fileName);
    if (existing && !b.overwrite && !b.renameTo) {
      throw new ApiError('目标路径已存在同名模型文件', 40901, { fileName, path: `${subPath || '.'}/${fileName}`, canOverwrite: true, canRename: true });
    }
    const t = createTask('download');
    const steps: [number, string, TaskLog['level']][] = isModelScope
      ? [
          [10, `解析魔搭仓库：${String(b.repo)}/${String(b.repoFile)}（Mock）`, 'info'],
          [45, `模拟流式下载 ${fileName}`, 'info'],
          [80, '模拟校验 SHA256 与文件大小', 'info'],
          [100, '魔搭预转换模型已登记为 RKLLM 产物（免转换，Mock）', 'success'],
        ]
      : [
          [25, `校验保存目录：${subPath || '.'}（Mock）`, 'info'],
          [55, `创建占位模型文件：${fileName}`, 'info'],
          [80, '写入模型元数据清单（SHA256 / 大小）', 'info'],
          [100, '演示下载完成（该模型未配置魔搭仓库）', 'warn'],
        ];
    steps.forEach(([p, msg, level], i) => later(280 * (i + 1), () => {
      t.progress = p;
      t.message = msg;
      log(t, msg, level);
      if (i === steps.length - 1) {
        if (isModelScope) {
          const size = Number(b.sizeBytes || 0) || 1413050828;
          const sha256 = String(b.sha256 || Array.from({ length: 64 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join(''));
          const art: Artifact = {
            id: uid('art'), modelId, name: modelName, fileName,
            filePath: `data/models/${subPath ? `${subPath}/` : ''}${fileName}`,
            sizeBytes: size, sha256, targetBoard: String(b.targetBoard || 'RK3576').toUpperCase(),
            requiredRuntime: String(b.requiredRuntime || '1.3.1'), memoryRequirementMb: Number(b.memoryRequirementMb || 2048),
            ...(b.contextLength ? { contextLength: Number(b.contextLength) } : {}),
            createdAt: nowIso(), demo: false, sourceRepo: String(b.repo), sourceFile: String(b.repoFile),
          };
          artifacts = [art, ...artifacts.filter((a) => a.id !== art.id)];
          finish(t, {
            source: 'modelscope', demo: false, modelId, modelName, fileName,
            filePath: art.filePath, absPath: art.filePath, actualSizeBytes: size,
            declaredSizeBytes: Number(b.sizeBytes || 0) || null, sha256, artifact: art,
            repo: String(b.repo), repoFile: String(b.repoFile), revision: String(b.revision || 'master'),
          }, `已从魔搭社区下载并校验完成（Mock，${(size / 1048576).toFixed(1)} MB），已自动登记 RKLLM 产物`);
          return;
        }
        const sha256 = 'mock' + Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2);
        finish(t, {
          demo: true, modelId, modelName, filePath: `${subPath || '.'}/${fileName}`,
          manifestPath: `${subPath || '.'}/${fileName}.manifest.json`, actualSizeBytes: 65536,
          declaredSizeBytes: Number(b.sizeBytes || 0) || null, sha256,
        }, '演示下载完成，已按所选路径落盘占位文件与元数据清单');
      }
    }));
    return { taskId: t.id } as T;
  }

  // artifacts
  if (method === 'GET' && path === '/api/artifacts') return artifacts as T;
  m = path.match(/^\/api\/artifacts\/([^/]+)$/);
  if (m && method === 'DELETE') {
    const id = m[1];
    if (!artifacts.some((a) => a.id === id)) throw new ApiError('产物不存在或已被删除', 40401);
    artifacts = artifacts.filter((a) => a.id !== id);
    return { id, fileDeleted: false } as T;
  }

  // freq
  m = path.match(/^\/api\/devices\/([^/]+)\/freq\/options$/);
  if (m && method === 'GET') {
    findDevice(m[1]);
    return { domains: MOCK_FREQ_DOMAINS.map((d) => ({ ...d })), sampledAt: nowIso() } as T;
  }
  m = path.match(/^\/api\/devices\/([^/]+)\/freq\/apply$/);
  if (m && method === 'POST') {
    const d = findDevice(m[1]);
    const t = createTask('freq-apply', d.id);
    const items: FreqResultItem[] = [];
    later(300, () => {
      t.progress = 30;
      log(t, `Mock 模式：连接 ${d.ip}:${d.port}（root）`, 'info');
    });
    later(600, () => {
      t.progress = 65;
      log(t, 'Mock 模式：上传并执行定频脚本（演示）', 'warn');
    });
    later(1000, () => {
      for (const def of MOCK_FREQ_DOMAINS) {
        const req = Number(b[def.key] || def.available[def.available.length - 1]);
        items.push({ key: def.key, label: def.label, requested: req, actual: req, success: true, message: `Mock 回读频率 ${req}${def.unit} 与目标一致` });
        log(t, `✔ ${def.label}：Mock 回读校验通过`, 'success');
      }
      finish(t, { items, allSuccess: true, note: '调频仅在运行时生效，开发板重启后恢复默认策略（Mock 演示）' }, '性能调频成功（Mock 演示，所有项校验通过）');
    });
    return { taskId: t.id } as T;
  }

  // precheck
  m = path.match(/^\/api\/devices\/([^/]+)\/precheck$/);
  if (m && method === 'POST') {
    const d = findDevice(m[1]);
    const artifact = artifacts.find((a) => a.id === String(b.artifactId));
    if (!artifact) throw new ApiError('部署产物不存在或已被删除', 40401);
    const t = createTask('precheck', d.id);
    later(900, () => {
      const checks: PrecheckItem[] = PRECHECK_LABELS.map(([key, label]) => ({
        key, label, passed: true, detail: `Mock 演示：${label}通过`,
      }));
      t.progress = 100;
      const res = { passed: true, checks, artifactId: artifact.id, remoteDir: String(b.remoteDir || d.modelsDir) };
      const updated = { ...d, lastPrecheck: { taskId: t.id, artifactId: artifact.id, at: nowIso(), passed: true, checks }, updatedAt: nowIso() };
      devices = devices.map((x) => (x.id === d.id ? updated : x));
      finish(t, res, '部署前检查全部通过（Mock 演示）');
    });
    return { taskId: t.id } as T;
  }

  // deploy
  m = path.match(/^\/api\/devices\/([^/]+)\/deploy$/);
  if (m && method === 'POST') {
    const d = findDevice(m[1]);
    const artifact = artifacts.find((a) => a.id === String(b.artifactId));
    if (!artifact) throw new ApiError('部署产物不存在，请先在模型工场重新转换', 40401);
    const pre = d.lastPrecheck;
    if (!pre || !pre.passed || pre.artifactId !== artifact.id) {
      throw new ApiError('请先完成并通过部署前检查（全部 8 项）后再开始部署', 42201);
    }
    const remoteDir = String(b.remoteDir || d.modelsDir || '/userdata/models');
    const modelSlug = (artifact.name || artifact.fileName.replace(/\.rkllm$/i, ''))
      .replace(/[^\w.\-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'model';
    const modelDir = `${remoteDir.replace(/\/+$/, '')}/${modelSlug}`;
    const t = createTask('deploy', d.id);
    later(400, () => { t.progress = 45; log(t, `Mock 演示：推送 ${artifact.fileName} 到 ${modelDir}`, 'info'); });
    later(800, () => { t.progress = 75; log(t, 'Mock 演示：部署 rkllm_server_demo 并启动 Flask 服务', 'info'); });
    later(1200, () => {
      const result: DeployResult = {
        upload: { ok: true, remotePath: `${modelDir}/${artifact.fileName}`, expectedSha256: artifact.sha256, remoteSha256: artifact.sha256 },
        service: {
          serviceDir: '/root/rkllm_server_demo', srvDir: '/root/rkllm_server_demo/rkllm_server',
          script: '/root/rkllm_server_demo/start_server.sh', logFile: '/root/rkllm_server_demo/server.log',
          port: 8080, modelId: artifact.fileName.replace(/\.rkllm$/, ''), url: `http://${d.ip}:8080`,
        },
        steps: [
          { key: 'push', label: '推送模型', status: 'success', detail: `已推送至 ${modelDir}/${artifact.fileName}，SHA256 校验一致（Mock）` },
          { key: 'runtime', label: '安装运行时', status: 'success', detail: 'Flask 与 librkllmrt.so 已就绪（Mock）' },
          { key: 'config', label: '写入配置', status: 'success', detail: `已写入 ${modelDir}/start.sh（Mock）` },
          { key: 'start', label: '启动服务', status: 'success', detail: '已后台启动 flask_server.py（Mock）' },
          { key: 'health', label: '健康检查', status: 'success', detail: `模型 ${artifact.fileName.replace(/\.rkllm$/, '')} 已就绪（Mock）` },
        ],
        note: 'Mock 模式：演示完整部署流水线（推送 → 运行时 → 配置 → 启动 → 健康检查）',
      };
      log(t, '✔ 推送模型 — Mock 演示推送成功', 'success');
      log(t, '✔ 安装运行时 — Mock 演示完成', 'success');
      log(t, '✔ 写入配置 — Mock 演示完成', 'success');
      log(t, '✔ 启动服务 — Mock 演示完成', 'success');
      log(t, '✔ 健康检查 — Mock 演示 /v1/models 就绪', 'success');
      const dep: Deployment = {
        artifactId: artifact.id,
        modelId: artifact.modelId,
        name: artifact.name,
        modelDir,
        modelPath: `${modelDir}/${artifact.fileName}`,
        startScript: `${modelDir}/start.sh`,
        deployedAt: nowIso(),
      };
      const list = deployments[d.id] || [];
      deployments = { ...deployments, [d.id]: [dep, ...list.filter((x) => x.artifactId !== dep.artifactId)] };
      const updatedDevice = { ...d, modelsDir: remoteDir, updatedAt: nowIso() };
      devices = devices.map((x) => (x.id === d.id ? updatedDevice : x));
      finish(t, result, '部署完成，板端 rkllm_server_demo 已就绪（Mock 演示）');
    });
    return { taskId: t.id } as T;
  }

  // chat（Mock 演示）
  m = path.match(/^\/api\/devices\/([^/]+)\/chat\/status$/);
  if (m && method === 'GET') {
    const d = findDevice(m[1]);
    const list = deployments[d.id] || [];
    const running = list[0];
    return {
      active: Boolean(running),
      busy: false,
      mode: 'text',
      llmFile: running ? running.modelPath.split('/').pop()?.replace(/\.[^.]+$/, '') || null : null,
      visionFile: null,
      lastUsedAt: nowIso(),
    } as T;
  }
  m = path.match(/^\/api\/devices\/([^/]+)\/chat\/reset$/);
  if (m && method === 'POST') {
    findDevice(m[1]);
    return { deviceId: m[1] } as T;
  }
  m = path.match(/^\/api\/devices\/([^/]+)\/chat$/);
  if (m && method === 'POST') {
    const d = findDevice(m[1]);
    await new Promise((r) => setTimeout(r, 900));
    const type = (String(b.modelType || '') === 'voice' ? 'voice' : b.image ? 'vl' : 'llm') as 'voice' | 'vl' | 'llm';
    const sessionId = String(b.sessionId || '').trim();
    const sess = sessions.find((x) => x.id === sessionId);
    let switched: { switched: boolean; llmFile: string | null; note: string } | null = null;
    if (sess) {
      const dep = (deployments[d.id] || []).find((x) => x.artifactId === sess.modelId || x.modelId === sess.modelId);
      if (dep) {
        const llmFile = dep.modelPath.split('/').pop()?.replace(/\.[^.]+$/, '') || null;
        switched = { switched: true, llmFile, note: `已切换到板端模型 ${dep.name}（Mock）` };
        sessions = sessions.map((x) => (x.id === sess.id ? { ...x, modelFile: llmFile, modelName: dep.name, messageCount: x.messageCount + 1, updatedAt: nowIso() } : x));
      } else {
        sessions = sessions.map((x) => (x.id === sess.id ? { ...x, messageCount: x.messageCount + 1, updatedAt: nowIso() } : x));
      }
    }
    return {
      reply: MOCK_REPLY[type],
      perf: { prefillMs: 86, prefillTokens: 12, prefillTokPerSec: 139.5, decodeMs: 420, decodeTokens: 10, decodeTokPerSec: 23.8, memMb: 1024 },
      mode: b.image ? 'vl' : 'text',
      imageRemote: null,
      model: { llm: 'Mock-Demo.rkllm', vision: 'Mock-Demo.rknn' },
      loadMs: 0,
      elapsedMs: 900,
      note: 'Mock 演示回复，不代表真实板端推理结果',
      switched,
    } as T;
  }

  // tasks
  if (method === 'GET' && path === '/api/tasks') return [...tasks.values()].reverse() as T;
  m = path.match(/^\/api\/tasks\/([^/]+)$/);
  if (m && method === 'GET') {
    const t = tasks.get(m[1]);
    if (!t) throw new ApiError('任务不存在或已过期', 40401);
    return { ...t, logs: [...t.logs] } as T;
  }
  m = path.match(/^\/api\/tasks\/([^/]+)\/logs$/);
  if (m && method === 'GET') {
    const t = tasks.get(m[1]);
    if (!t) throw new ApiError('任务不存在或已过期', 40401);
    return [...t.logs] as T;
  }
  m = path.match(/^\/api\/tasks\/([^/]+)\/continue$/);
  if (m && method === 'POST') {
    findTask(m[1]);
    // Mock 演示不触发等待态
    throw new ApiError('任务当前不处于等待手动操作的状态', 40901);
  }
  m = path.match(/^\/api\/tasks\/([^/]+)\/cancel$/);
  if (m && method === 'POST') {
    const t = findTask(m[1]);
    if (t.status !== 'running' && t.status !== 'pending') throw new ApiError('任务已结束，无法取消', 40901);
    t.status = 'canceled';
    t.message = '任务已取消';
    t.steps = t.steps?.map((s) => (s.status === 'running' || s.status === 'waiting' ? { ...s, status: 'skipped', detail: '任务已取消' } : s));
    log(t, '任务已取消（Mock）', 'warn');
    return { ...t, logs: [...t.logs] } as T;
  }

  throw new ApiError(`Mock 适配器未实现该接口：${method} ${path}`, 50101);
}

function findTask(id: string): TaskInfo {
  const t = tasks.get(id);
  if (!t) throw new ApiError('任务不存在或已过期', 40401);
  return t;
}
