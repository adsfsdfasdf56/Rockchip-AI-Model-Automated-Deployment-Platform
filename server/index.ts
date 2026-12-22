import express, { Request, Response, NextFunction } from 'express';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { config } from './config.js';
import { ApiError, Errors } from './errors.js';
import { encryptSecret } from './crypto.js';
import {
  StoredDevice, DeviceOverrides, PublicDevice,
  deviceStore, artifactStore,
} from './store.js';
import {
  connectDevice, assertRootOnly, probeDevice, parseRuntimeVersion, compareVersion, SshSession,
  isPseudoPath, normalizeRemotePath,
} from './ssh.js';
import { taskManager, TaskInfo, TaskStep } from './tasks.js';
import { resolveSafe, ensureDirWritable, listDirs, makeSubDir, toRelative } from './fsSafe.js';
import { MonitorManager, MonitorSample } from './monitor.js';
import { chatManager } from './chat.js';
import { getCatalogModels, getCatalogModel, mergeDiscoveredModels } from './catalog.js';
import { discoverModels } from './discovery.js';
import { sessionStore, ChatSession } from './sessions.js';

const app = express();
app.use(express.json({ limit: '2mb' }));

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function sha256File(filePath: string): Promise<{ sizeBytes: number; sha256: string }> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    let size = 0;
    const rs = fs.createReadStream(filePath);
    rs.on('data', (chunk) => {
      size += chunk.length;
      hash.update(chunk);
    });
    rs.on('error', (err) => reject(new Error(`读取本地文件失败：${err.message}`)));
    rs.on('end', () => resolve({ sizeBytes: size, sha256: hash.digest('hex') }));
  });
}

/** 从魔搭社区流式下载文件到 dest（跟随 3xx 重定向），边写边计算 SHA256 */
function downloadModelScopeFile(
  url: string,
  dest: string,
  onProgress?: (received: number, total: number) => void,
  redirects = 0,
): Promise<{ sizeBytes: number; sha256: string }> {
  return new Promise((resolve, reject) => {
    if (redirects > 5) {
      reject(new Error('魔搭下载重定向次数过多，已中止'));
      return;
    }
    let settled = false;
    let ws: fs.WriteStream | null = null;
    let resRef: http.IncomingMessage | null = null;
    const fail = (msg: string) => {
      if (settled) return;
      settled = true;
      try { resRef?.destroy(); } catch {}
      try { ws?.destroy(); } catch {}
      try { fs.unlinkSync(dest); } catch {}
      reject(new Error(msg));
    };
    const req = https.get(url, { headers: { 'User-Agent': 'RK-AI-Studio/0.2' } }, (res) => {
      resRef = res;
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        settled = true;
        res.resume();
        const next = new URL(res.headers.location, url).toString();
        downloadModelScopeFile(next, dest, onProgress, redirects + 1).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => { if (chunks.length < 4) chunks.push(c); });
        res.on('end', () => fail(`魔搭下载失败：HTTP ${status} ${Buffer.concat(chunks).toString('utf8').slice(0, 200)}`));
        res.on('error', (err) => fail(`魔搭下载响应读取失败：${err.message}`));
        return;
      }
      const total = Number(res.headers['content-length'] || 0);
      const hash = crypto.createHash('sha256');
      let received = 0;
      let lastReport = 0;
      ws = fs.createWriteStream(dest);
      res.on('data', (chunk: Buffer) => {
        received += chunk.length;
        hash.update(chunk);
        if (onProgress && (received - lastReport >= 4 * 1024 * 1024 || (total > 0 && received >= total))) {
          lastReport = received;
          onProgress(received, total);
        }
      });
      res.on('aborted', () => fail('魔搭下载连接被中断，请重试'));
      res.on('error', (err) => fail(`魔搭下载失败：${err.message}`));
      ws.on('error', (err) => fail(`写入下载文件失败：${err.message}`));
      ws.on('finish', () => {
        if (settled) return;
        settled = true;
        if (onProgress) onProgress(received, total || received);
        resolve({ sizeBytes: received, sha256: hash.digest('hex') });
      });
      res.pipe(ws);
    });
    req.setTimeout(60000, () => {
      req.destroy(new Error('连接魔搭社区超时（60 秒无响应）'));
    });
    req.on('error', (err) => fail(`连接魔搭社区失败：${err.message}`));
  });
}

function ok(res: Response, data: unknown, message = '成功') {
  res.json({
    code: 0,
    message,
    data,
    requestId: `req_${crypto.randomBytes(4).toString('hex')}`,
    timestamp: new Date().toISOString(),
  });
}

function getDeviceOrThrow(id: string): StoredDevice {
  const d = deviceStore.get(id);
  if (!d) throw Errors.notFound('设备不存在，可能已被删除');
  return d;
}

const asyncRoute = (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res)).catch(next);
  };

/* ---------------- Meta ---------------- */
app.get('/api/meta', (_req, res) => {
  ok(res, {
    mode: config.mode,
    version: '0.2.0',
    modelsRoot: config.modelsRoot,
    artifactsDir: config.artifactsDir,
    defaultModelsDir: config.commands.modelsDirDefault,
  });
});

/* ---------------- Devices ---------------- */
function parseDeviceInput(body: Record<string, unknown>, isCreate: boolean) {
  const name = String(body.name ?? '').trim();
  const ip = String(body.ip ?? '').trim();
  const port = body.port === undefined || body.port === '' ? 22 : Number(body.port);
  const username = String(body.username ?? 'root').trim() || 'root';
  const password = typeof body.password === 'string' ? body.password : '';
  const note = typeof body.note === 'string' ? body.note.trim() : undefined;
  const modelsDir = String(body.modelsDir ?? '').trim() || config.commands.modelsDirDefault;

  if (!name) throw Errors.validation('设备名称不能为空');
  if (!ip) throw Errors.validation('设备 IP 地址不能为空');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Errors.validation('SSH 端口必须在 1-65535 之间');
  assertRootOnly(username);
  if (isCreate && !password) throw Errors.validation('请填写 SSH 密码（仅支持密码认证）');
  if (!modelsDir.startsWith('/')) throw Errors.validation('板端模型目录必须为绝对路径');
  return { name, ip, port, username, password, note, modelsDir };
}

app.get('/api/devices', (_req, res) => {
  ok(res, deviceStore.listPublic());
});

app.post('/api/devices', asyncRoute(async (req, res) => {
  const input = parseDeviceInput(req.body || {}, true);
  const dev = deviceStore.create({
    name: input.name,
    ip: input.ip,
    port: input.port,
    username: input.username,
    passwordEnc: encryptSecret(input.password),
    note: input.note,
    modelsDir: input.modelsDir,
  });
  ok(res, deviceStore.getPublic(dev.id)!, '设备已创建');
}));

app.put('/api/devices/:id', asyncRoute(async (req, res) => {
  const existing = getDeviceOrThrow(req.params.id);
  const input = parseDeviceInput({ ...req.body, name: req.body?.name ?? existing.name, ip: req.body?.ip ?? existing.ip }, false);
  const patch: Partial<StoredDevice> = {
    name: input.name,
    ip: input.ip,
    port: input.port,
    username: input.username,
    note: input.note,
    modelsDir: input.modelsDir,
  };
  if (input.password) patch.passwordEnc = encryptSecret(input.password);
  const updated = deviceStore.update(existing.id, patch)!;
  ok(res, deviceStore.getPublic(updated.id)!, '设备已更新');
}));

app.delete('/api/devices/:id', (req, res) => {
  const okDel = deviceStore.remove(req.params.id);
  if (!okDel) throw Errors.notFound('设备不存在');
  void chatManager.reset(req.params.id);
  ok(res, { id: req.params.id }, '设备已删除');
});

app.post('/api/devices/:id/test', asyncRoute(async (req, res) => {
  const device = getDeviceOrThrow(req.params.id);
  const started = Date.now();
  const session = await connectDevice(device);
  session.close();
  ok(res, {
    reachable: true,
    latencyMs: Date.now() - started,
    message: `已连接到 ${device.ip}:${device.port}（root）`,
  }, '连接测试成功');
}));

app.post('/api/devices/:id/probe', asyncRoute(async (req, res) => {
  const device = getDeviceOrThrow(req.params.id);
  const session = await connectDevice(device);
  try {
    const result = await probeDevice(session, device);
    const probedAt = new Date().toISOString();
    deviceStore.update(device.id, {
      cache: { probedAt, reachable: true, ...result },
    });
    ok(res, deviceStore.getPublic(device.id)!, '设备探测完成');
  } finally {
    session.close();
  }
}));

app.put('/api/devices/:id/overrides', (req, res) => {
  const device = getDeviceOrThrow(req.params.id);
  const body = (req.body || {}) as DeviceOverrides;
  const overrides: DeviceOverrides = {};
  if (body.os) overrides.os = String(body.os).trim();
  if (body.npuDriver) overrides.npuDriver = String(body.npuDriver).trim();
  if (body.rknnRuntime) {
    const v = String(body.rknnRuntime).trim();
    if (v && !/^\d+\.\d+\.\d+/.test(v)) throw Errors.validation('RKNN Runtime 版本格式应类似 1.6.0');
    overrides.rknnRuntime = v;
  }
  if (Array.isArray(body.models)) overrides.models = body.models.map((x) => String(x).trim()).filter(Boolean);
  if (Array.isArray(body.currentTasks)) overrides.currentTasks = body.currentTasks.map((x) => String(x).trim()).filter(Boolean);
  deviceStore.update(device.id, { overrides: Object.keys(overrides).length ? overrides : undefined });
  ok(res, deviceStore.getPublic(device.id)!, '手动覆盖已更新');
});

/* ---------------- File system (models root) ---------------- */
app.get('/api/fs/list', (req, res) => {
  const rel = String(req.query.path ?? '');
  ok(res, listDirs(rel));
});

app.post('/api/fs/mkdir', (req, res) => {
  const parent = String(req.body?.parent ?? '');
  const name = String(req.body?.name ?? '');
  ok(res, makeSubDir(parent, name), '目录已创建');
});

/* ---------------- Board-side file system (SSH) ---------------- */
/** 浏览板端目录：SFTP 优先，失败降级 exec；屏蔽 /proc /sys /dev /run 等伪文件系统 */
app.get('/api/devices/:id/fs/list', asyncRoute(async (req, res) => {
  const device = getDeviceOrThrow(req.params.id);
  const raw = String(req.query.path ?? '').trim();
  const target = raw || device.modelsDir || config.commands.modelsDirDefault;
  const abs = normalizeRemotePath(target);
  if (isPseudoPath(abs)) throw Errors.validation('该路径属于系统伪文件系统，不支持浏览');
  const session = await connectDevice(device);
  try {
    const listing = await session.listRemoteDir(abs);
    ok(res, listing);
  } finally {
    session.close();
  }
}));

/** 在板端创建目录（用于指定部署位置） */
app.post('/api/devices/:id/fs/mkdir', asyncRoute(async (req, res) => {
  const device = getDeviceOrThrow(req.params.id);
  const raw = String(req.body?.path ?? '').trim();
  if (!raw) throw Errors.validation('请填写要创建的板端目录路径');
  const abs = normalizeRemotePath(raw);
  if (isPseudoPath(abs)) throw Errors.validation('该路径属于系统伪文件系统，不支持创建目录');
  const session = await connectDevice(device);
  try {
    await session.makeRemoteDir(abs);
    ok(res, { path: abs }, '板端目录已创建');
  } finally {
    session.close();
  }
}));

/** 检查板端目录是否可写 */
app.get('/api/devices/:id/fs/writable', asyncRoute(async (req, res) => {
  const device = getDeviceOrThrow(req.params.id);
  const raw = String(req.query.path ?? '').trim();
  if (!raw) throw Errors.validation('请填写要检查的板端目录路径');
  const abs = normalizeRemotePath(raw);
  const session = await connectDevice(device);
  try {
    const writable = await session.checkWritable(abs);
    ok(res, { path: abs, writable });
  } finally {
    session.close();
  }
}));

/* ---------------- Models catalog ---------------- */
app.get('/api/models/catalog', (_req, res) => {
  ok(res, getCatalogModels());
});

/** 手动刷新：自动到魔搭社区发现已适配 RK3576 的预转换 RKLLM 模型 */
app.post('/api/models/catalog/refresh', asyncRoute(async (_req, res) => {
  const existing = getCatalogModels();
  const result = await discoverModels(existing);
  const { added } = mergeDiscoveredModels(result.added.map((c) => c.model));
  ok(res, {
    added,
    addedCount: added.length,
    unchangedCount: result.unchanged.length,
    skipped: result.skipped,
    errors: result.errors,
    total: getCatalogModels().length,
  }, added.length > 0 ? `已发现 ${added.length} 个新模型` : '未发现新的已适配模型');
}));

/* ---------------- Models download ---------------- */
app.post('/api/models/download', asyncRoute(async (req, res) => {
  const b = req.body || {};
  const modelId = String(b.modelId || '').trim();
  const cat = getCatalogModel(modelId);
  if (!modelId || !cat) throw Errors.validation('该模型不在已适配目录中，请先刷新模型目录');
  const modelName = cat.name;
  const subPath = String(b.subPath ?? '').trim();
  const dirAbs = resolveSafe(subPath);
  ensureDirWritable(dirAbs);
  const repo = cat.repo;
  const repoFile = cat.repoFile;
  const overwrite = Boolean(b.overwrite);

  if (!/^[A-Za-z0-9_.\-]+\/[A-Za-z0-9_.\-]+$/.test(repo)) {
    throw Errors.validation('魔搭仓库 ID 格式应为 owner/repo，例如 RKNNAI/RK3576-LLM-Qwen2.5-1.5B-Instruct');
  }
  if (!repoFile || repoFile.startsWith('/') || repoFile.includes('..') || /\\/.test(repoFile)) {
    throw Errors.validation('魔搭仓库内文件路径非法');
  }
  const fileName = String(b.renameTo || b.fileName || path.basename(repoFile)).trim();
  if (!fileName || /[\\/]/.test(fileName) || fileName.includes('..')) throw Errors.validation('文件名非法');
  const fileAbs = path.resolve(dirAbs, fileName);
  if (!fileAbs.startsWith(config.modelsRoot + path.sep)) throw Errors.validation('保存路径越界');
  if (fs.existsSync(fileAbs) && !overwrite) {
    throw Errors.conflict('目标路径已存在同名模型文件', {
      fileName,
      path: toRelative(fileAbs),
      canOverwrite: true,
      canRename: true,
    });
  }
  const declaredSizeBytes = Number(cat.sizeBytes || b.sizeBytes || 0);
  const revision = cat.revision;
  if (!/^[A-Za-z0-9_.\-/]+$/.test(revision)) throw Errors.validation('魔搭 revision 非法');
  const declaredSha = String(cat.sha256 || '').trim().toLowerCase();
  const targetBoard = String(cat.targetBoard || 'RK3576').trim().toUpperCase();
  const requiredRuntime = String(cat.requiredRuntime || '1.3.1').trim();
  const memoryRequirementMb = Number(cat.memoryRequirementMb || 2048);
  const contextLength = cat.contextLength;
  const encodedPath = repoFile.split('/').map((s) => encodeURIComponent(s)).join('/');
  const url = `https://www.modelscope.cn/models/${repo}/resolve/${encodeURIComponent(revision)}/${encodedPath}`;
  const task = taskManager.create('download', { message: `准备从魔搭社区下载 ${modelName}` });
  taskManager.run(task.id, async (t) => {
    const partAbs = `${fileAbs}.part`;
    taskManager.progress(t.id, 3, `解析魔搭模型地址：${repo}/${repoFile}`);
    taskManager.log(t.id, `来源：魔搭社区 ${repo}（revision ${revision}）`);
    taskManager.log(t.id, `文件：${repoFile}`);
    taskManager.log(t.id, `下载地址：${url}`);
    try { if (fs.existsSync(partAbs)) fs.unlinkSync(partAbs); } catch {}
    const startedAt = Date.now();
    let lastBucket = -1;
    let result: { sizeBytes: number; sha256: string };
    try {
      result = await downloadModelScopeFile(url, partAbs, (received, total) => {
        const ratio = total > 0 ? received / total : Math.min(1, received / (declaredSizeBytes || 1024 * 1024 * 1024));
        const pct = Math.min(92, Math.max(5, Math.round(5 + ratio * 87)));
        const mb = (received / 1048576).toFixed(1);
        const totalMb = total > 0 ? (total / 1048576).toFixed(1) : (declaredSizeBytes > 0 ? (declaredSizeBytes / 1048576).toFixed(1) : '?');
        const elapsed = Math.max(0.1, (Date.now() - startedAt) / 1000);
        const speed = (received / 1048576 / elapsed).toFixed(1);
        taskManager.progress(t.id, pct, `正在从魔搭下载 ${fileName}：${mb}/${totalMb} MB（${speed} MB/s）`);
        const bucket = Math.floor(pct / 10);
        if (bucket !== lastBucket) {
          lastBucket = bucket;
          taskManager.log(t.id, `下载进度 ${pct}%：${mb}/${totalMb} MB（${speed} MB/s）`);
        }
      });
    } catch (e) {
      try { if (fs.existsSync(partAbs)) fs.unlinkSync(partAbs); } catch {}
      const msg = e instanceof Error ? e.message : '魔搭下载失败';
      taskManager.fail(t.id, 50202, msg, { source: 'modelscope', repo, repoFile, url });
      return;
    }
    taskManager.progress(t.id, 94, '校验文件大小与 SHA256');
    if (declaredSizeBytes > 0 && result.sizeBytes !== declaredSizeBytes) {
      try { fs.unlinkSync(partAbs); } catch {}
      taskManager.fail(t.id, 50203,
        `下载文件大小不一致：实际 ${result.sizeBytes} 字节，预期 ${declaredSizeBytes} 字节`,
        { source: 'modelscope', repo, repoFile, url, actualSizeBytes: result.sizeBytes, declaredSizeBytes });
      return;
    }
    if (declaredSha && result.sha256 !== declaredSha) {
      try { fs.unlinkSync(partAbs); } catch {}
      taskManager.fail(t.id, 50204,
        `下载文件 SHA256 校验不一致：实际 ${result.sha256}，预期 ${declaredSha}`,
        { source: 'modelscope', repo, repoFile, url, actualSizeBytes: result.sizeBytes, sha256: result.sha256, expectedSha256: declaredSha });
      return;
    }
    taskManager.log(t.id, `SHA256 校验通过：${result.sha256}（${result.sizeBytes} 字节）`, 'success');
    try { if (fs.existsSync(fileAbs)) fs.unlinkSync(fileAbs); } catch {}
    fs.renameSync(partAbs, fileAbs);
    taskManager.progress(t.id, 98, '登记 RKLLM 产物（免转换）');
    const existing = artifactStore.list().find(
      (a) => a.modelId === modelId && a.filePath === fileAbs && a.sha256 === result.sha256,
    );
    let artifact = existing;
    if (!artifact) {
      artifact = {
        id: `art_${crypto.randomBytes(4).toString('hex')}`,
        modelId,
        name: modelName,
        fileName,
        filePath: fileAbs,
        sizeBytes: result.sizeBytes,
        sha256: result.sha256,
        targetBoard,
        requiredRuntime,
        memoryRequirementMb,
        ...(contextLength ? { contextLength } : {}),
        createdAt: new Date().toISOString(),
        demo: false,
        sourceRepo: repo,
        sourceFile: repoFile,
      };
      artifactStore.add(artifact);
    }
    taskManager.log(t.id, `已登记 RKLLM 产物 ${artifact.id}（仓库内已转换，免转换可直接部署）`, 'success');
    taskManager.complete(t.id, {
      source: 'modelscope',
      demo: false,
      modelId,
      modelName,
      fileName,
      filePath: toRelative(fileAbs),
      absPath: fileAbs,
      actualSizeBytes: result.sizeBytes,
      declaredSizeBytes: declaredSizeBytes || null,
      sha256: result.sha256,
      artifact,
      repo,
      repoFile,
      revision,
      url,
    }, `已从魔搭社区下载并校验完成（${(result.sizeBytes / 1048576).toFixed(1)} MB），已自动登记 RKLLM 产物`);
  });
  ok(res, { taskId: task.id }, '魔搭模型下载任务已创建');
}));

/* ---------------- Artifacts ---------------- */
app.get('/api/artifacts', (_req, res) => {
  ok(res, artifactStore.list());
});

/** 删除已登记的模型产物；deleteFile=1 时同时删除服务器上的模型文件 */
app.delete('/api/artifacts/:id', (req, res) => {
  const artifact = artifactStore.get(req.params.id);
  if (!artifact) throw Errors.notFound('产物不存在或已被删除');
  const deleteFile = String(req.query.deleteFile || '') === '1';
  let fileDeleted = false;
  if (deleteFile && artifact.filePath) {
    try {
      const abs = path.resolve(artifact.filePath);
      if (abs.startsWith(config.modelsRoot + path.sep) && fs.existsSync(abs)) {
        fs.unlinkSync(abs);
        fileDeleted = true;
      }
    } catch (e) {
      throw Errors.internal(e instanceof Error ? e.message : '删除模型文件失败');
    }
  }
  artifactStore.remove(artifact.id);
  ok(res, { id: artifact.id, fileDeleted }, '产物已删除');
});

/* ---------------- Frequency ---------------- */
interface FreqDomain {
  key: 'cpu0' | 'cpu4' | 'npu' | 'gpu' | 'ddr';
  label: string;
  node: string;
  kind: 'cpufreq' | 'devfreq';
  unit: 'kHz' | 'Hz';
  available: number[];
  current: number | null;
  supported: boolean;
  reason?: string;
}

const FREQ_DEFS: Omit<FreqDomain, 'available' | 'current' | 'supported' | 'reason'>[] = [
  { key: 'cpu0', label: 'CPU 小核簇 (policy0)', node: '/sys/devices/system/cpu/cpufreq/policy0', kind: 'cpufreq', unit: 'kHz' },
  { key: 'cpu4', label: 'CPU 大核簇 (policy4)', node: '/sys/devices/system/cpu/cpufreq/policy4', kind: 'cpufreq', unit: 'kHz' },
  { key: 'npu', label: 'NPU', node: '/sys/class/devfreq/27700000.npu', kind: 'devfreq', unit: 'Hz' },
  { key: 'gpu', label: 'GPU', node: '/sys/class/devfreq/27800000.gpu', kind: 'devfreq', unit: 'Hz' },
  { key: 'ddr', label: 'DDR', node: '/sys/class/devfreq/dmc', kind: 'devfreq', unit: 'Hz' },
];

const FREQ_OPTIONS_CMD = FREQ_DEFS.map((d) => [
  `echo '===${d.key}==='`,
  d.kind === 'cpufreq'
    ? `echo "avail:$(cat ${d.node}/scaling_available_frequencies 2>/dev/null || echo UNKNOWN)"`
    : `echo "avail:$(cat ${d.node}/available_frequencies 2>/dev/null || echo UNKNOWN)"`,
  d.kind === 'cpufreq'
    ? `echo "cur:$(cat ${d.node}/scaling_cur_freq 2>/dev/null || echo UNKNOWN)"`
    : `echo "cur:$(cat ${d.node}/cur_freq 2>/dev/null || echo UNKNOWN)"`,
].join('\n')).join('\n');

function parseFreqOptions(out: string): FreqDomain[] {
  return FREQ_DEFS.map((def) => {
    const m = out.match(new RegExp(`===${def.key}===\\n([\\s\\S]*?)(?=\\n===|$)`));
    const body = m ? m[1] : '';
    const availRaw = (body.match(/avail:(.*)/) || [])[1] ?? '';
    const curRaw = (body.match(/cur:(.*)/) || [])[1] ?? '';
    const available = /UNKNOWN/i.test(availRaw)
      ? []
      : availRaw.trim().split(/\s+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
    const cur = /UNKNOWN/i.test(curRaw) ? null : Number(curRaw.trim()) || null;
    const supported = available.length > 0;
    return {
      ...def,
      available: [...new Set(available)].sort((a, b) => a - b),
      current: cur,
      supported,
      reason: supported ? undefined : `无法读取 ${def.node} 的频率列表`,
    };
  });
}

// 频率选项读取需要 SSH 连接设备，缓存一段时间避免每次进入监控页重复等待
const freqOptionsCache = new Map<string, { domains: unknown; sampledAt: string }>();
const FREQ_OPTIONS_TTL_MS = 60_000;

app.get('/api/devices/:id/freq/options', asyncRoute(async (req, res) => {
  const device = getDeviceOrThrow(req.params.id);
  const cached = freqOptionsCache.get(device.id);
  if (cached && Date.now() - new Date(cached.sampledAt).getTime() < FREQ_OPTIONS_TTL_MS) {
    ok(res, { domains: cached.domains, sampledAt: cached.sampledAt, cached: true });
    return;
  }
  const session = await connectDevice(device);
  try {
    const out = (await session.exec(FREQ_OPTIONS_CMD, 15000)).stdout;
    const domains = parseFreqOptions(out);
    const sampledAt = new Date().toISOString();
    freqOptionsCache.set(device.id, { domains, sampledAt });
    ok(res, { domains, sampledAt, cached: false });
  } finally {
    session.close();
  }
}));

app.post('/api/devices/:id/freq/apply', asyncRoute(async (req, res) => {
  const device = getDeviceOrThrow(req.params.id);
  const body = (req.body || {}) as Record<string, unknown>;
  const requested: Record<string, number> = {};
  for (const def of FREQ_DEFS) {
    const v = Number(body[def.key]);
    if (!Number.isFinite(v) || v <= 0) {
      throw Errors.validation(`请为「${def.label}」选择有效频率`);
    }
    requested[def.key] = v;
  }
  const release = taskManager.acquireLock(device.id, '调频');
  const task = taskManager.create('freq-apply', { deviceId: device.id, message: '准备执行性能调频' });
  taskManager.run(task.id, async (t) => {
    let session: SshSession | null = null;
    try {
      taskManager.progress(t.id, 10, '正在连接设备');
      taskManager.log(t.id, `连接 ${device.ip}:${device.port}（root）`);
      session = await connectDevice(device);
      taskManager.progress(t.id, 30, '读取可用频率并校验目标值');
      const optOut = (await session.exec(FREQ_OPTIONS_CMD, 15000)).stdout;
      const domains = parseFreqOptions(optOut);
      const rejected: string[] = [];
      for (const d of domains) {
        if (d.supported && !d.available.includes(requested[d.key])) {
          rejected.push(`${d.label} 不支持 ${requested[d.key]}${d.unit}`);
        }
      }
      if (rejected.length) {
        taskManager.log(t.id, `频率校验失败：${rejected.join('；')}`, 'error');
        taskManager.fail(t.id, 42201, `频率参数不被设备支持：${rejected.join('；')}`);
        return;
      }

      taskManager.progress(t.id, 50, '上传定频脚本到设备');
      let scriptBuf: Buffer;
      try {
        scriptBuf = fs.readFileSync(config.scriptPath);
      } catch {
        taskManager.fail(t.id, 50000, '服务端缺少定频脚本 rkllm/scripts/fix_freq_rk3576.sh');
        return;
      }
      const remoteScript = `/tmp/fix_freq_rk3576_${Date.now()}.sh`;
      await session.uploadBuffer(scriptBuf, remoteScript);
      taskManager.log(t.id, `已上传定频脚本至 ${remoteScript}`, 'success');

      taskManager.progress(t.id, 65, '执行定频脚本');
      const args = FREQ_DEFS.map((d) => `--${d.key}=${requested[d.key]}`).join(' ');
      const execRes = await session.exec(`sh ${remoteScript} ${args} 2>&1`, 30000);
      const execText = execRes.stdout.trim();
      if (execText) {
        for (const line of execText.split('\n').slice(0, 80)) taskManager.log(t.id, line);
      }
      if (execRes.code !== 0) {
        taskManager.log(t.id, `脚本返回码 ${execRes.code}，可能存在节点写入失败`, 'warn');
      }

      taskManager.progress(t.id, 85, '回读当前频率进行校验');
      const items: { key: string; label: string; requested: number; actual: number | null; success: boolean; message: string }[] = [];
      for (const def of FREQ_DEFS) {
        const curCmd = def.kind === 'cpufreq'
          ? `cat ${def.node}/scaling_cur_freq 2>/dev/null || echo UNKNOWN`
          : `cat ${def.node}/cur_freq 2>/dev/null || echo UNKNOWN`;
        const r = await session.exec(curCmd, 8000);
        const raw = r.stdout.trim();
        const actual = /UNKNOWN/i.test(raw) || !raw ? null : Number(raw) || null;
        const success = actual === requested[def.key];
        const msg = success
          ? `回读频率 ${actual}${def.unit} 与目标一致`
          : actual === null
            ? `无法回读 ${def.label} 当前频率`
            : `回读频率 ${actual}${def.unit} 与目标 ${requested[def.key]}${def.unit} 不一致`;
        items.push({ key: def.key, label: def.label, requested: requested[def.key], actual, success, message: msg });
        taskManager.log(t.id, `${success ? '✔' : '✘'} ${def.label}：${msg}`, success ? 'success' : 'error');
      }
      await session.exec(`rm -f ${remoteScript} 2>/dev/null || true`, 5000);
      const allSuccess = items.every((i) => i.success);
      const result = { items, allSuccess, note: '调频仅在运行时生效，开发板重启后恢复默认策略' };
      taskManager.progress(t.id, 100, allSuccess ? '调频完成' : '部分调频项校验未通过');
      if (allSuccess) {
        taskManager.complete(t.id, result, '性能调频成功，所有频率项已回读校验通过');
      } else {
        taskManager.fail(t.id, 50201, '部分调频项校验未通过，请查看逐项结果', result);
      }
    } finally {
      try { session?.close(); } catch {}
      release();
    }
  });
  ok(res, { taskId: task.id }, '调频任务已创建');
}));

/* ---------------- Precheck ---------------- */
interface PrecheckItem { key: string; label: string; passed: boolean; detail: string }

app.post('/api/devices/:id/precheck', asyncRoute(async (req, res) => {
  const device = getDeviceOrThrow(req.params.id);
  const artifactId = String(req.body?.artifactId || '').trim();
  if (!artifactId) throw Errors.validation('请先在模型工场转换并选择部署产物');
  const artifact = artifactStore.get(artifactId);
  if (!artifact) throw Errors.notFound('部署产物不存在或已被删除');
  const remoteDir = String(req.body?.remoteDir || device.modelsDir || config.commands.modelsDirDefault).trim();
  if (!remoteDir.startsWith('/')) throw Errors.validation('板端部署目录必须为绝对路径');
  const release = taskManager.acquireLock(device.id, '执行部署前检查');
  const task = taskManager.create('precheck', { deviceId: device.id, message: '准备执行部署前检查' });
  taskManager.run(task.id, async (t) => {
    const checks: PrecheckItem[] = [];
    let session: SshSession | null = null;
    let online = false;
    const add = (key: string, label: string, passed: boolean, detail: string) => {
      checks.push({ key, label, passed, detail });
      taskManager.log(t.id, `${passed ? '✔' : '✘'} ${label}：${detail}`, passed ? 'success' : 'error');
    };
    try {
      taskManager.progress(t.id, 5, '检查设备是否在线');
      try {
        session = await connectDevice(device, 8000);
        online = true;
        add('online', '设备是否在线', true, `SSH 已连接 ${device.ip}:${device.port}`);
      } catch (e) {
        const msg = e instanceof ApiError ? e.message : '设备连接失败';
        add('online', '设备是否在线', false, msg);
      }

      taskManager.progress(t.id, 20, '检查板卡型号');
      if (online && session) {
        try {
          const r = await session.exec("cat /proc/device-tree/compatible 2>/dev/null || cat /proc/device-tree/model 2>/dev/null || echo UNKNOWN", 8000);
          const v = r.stdout.replace(/\0/g, ' ').trim();
          const matched = /rk3576/i.test(v);
          add('board', '开发板型号是否匹配', matched, matched ? `检测到 RK3576（${v.slice(0, 80)}）` : `未检测到 rk3576 标识，实际：${v || '未知'}`);
        } catch (e) {
          add('board', '开发板型号是否匹配', false, `读取板型失败：${(e as Error).message}`);
        }
      } else add('board', '开发板型号是否匹配', false, '设备离线，无法检查');

      taskManager.progress(t.id, 35, '检查系统架构');
      if (online && session) {
        try {
          const r = await session.exec('uname -m 2>/dev/null || echo UNKNOWN', 8000);
          const arch = r.stdout.trim();
          const matched = arch === 'aarch64';
          add('arch', '系统架构是否兼容', matched, matched ? '系统架构为 aarch64' : `系统架构为 ${arch || '未知'}，需要 aarch64`);
        } catch (e) {
          add('arch', '系统架构是否兼容', false, `读取架构失败：${(e as Error).message}`);
        }
      } else add('arch', '系统架构是否兼容', false, '设备离线，无法检查');

      taskManager.progress(t.id, 50, '检查 NPU 驱动');
      if (online && session) {
        try {
          const r = await session.exec('cat /sys/module/rknpu/version 2>/dev/null || cat /sys/kernel/debug/rknpu/version 2>/dev/null || echo UNKNOWN', 8000);
          const v = r.stdout.trim();
          const okNpu = Boolean(v) && !/UNKNOWN/i.test(v);
          add('npu', 'NPU 驱动是否正常', okNpu, okNpu ? `NPU 驱动版本 ${v}` : '无法读取 NPU 驱动版本节点');
        } catch (e) {
          add('npu', 'NPU 驱动是否正常', false, `读取 NPU 驱动失败：${(e as Error).message}`);
        }
      } else add('npu', 'NPU 驱动是否正常', false, '设备离线，无法检查');

      taskManager.progress(t.id, 65, '检查 RKNN Runtime 版本');
      if (online && session) {
        try {
          const r = await session.exec(config.commands.runtimeVersion, 12000);
          const runtime = parseRuntimeVersion(r.stdout);
          if (!runtime) {
            add('runtime', 'RKNN Runtime 是否匹配', false, `无法探测板端 RKNN Runtime 版本（要求 ≥ ${artifact.requiredRuntime}）`);
          } else {
            const cmp = compareVersion(runtime, artifact.requiredRuntime);
            const matched = cmp >= 0;
            add('runtime', 'RKNN Runtime 是否匹配', matched,
              matched ? `板端 Runtime ${runtime} ≥ 模型要求 ${artifact.requiredRuntime}` : `板端 Runtime ${runtime} 低于模型要求 ${artifact.requiredRuntime}`);
          }
        } catch (e) {
          add('runtime', 'RKNN Runtime 是否匹配', false, `读取 Runtime 版本失败：${(e as Error).message}`);
        }
      } else add('runtime', 'RKNN Runtime 是否匹配', false, '设备离线，无法检查');

      taskManager.progress(t.id, 75, '检查剩余存储空间');
      if (online && session) {
        try {
          const dfCmd = `t=${shellQuote(remoteDir)}; while [ ! -d "$t" ] && [ "$t" != "/" ]; do t=$(dirname "$t"); done; df -k "$t" 2>/dev/null | tail -1`;
          const r = await session.exec(dfCmd, 8000);
          const parts = r.stdout.trim().split(/\s+/);
          const availKb = Number(parts[3]);
          const need = Math.ceil(artifact.sizeBytes * 1.5) + 200 * 1024 * 1024;
          if (!Number.isFinite(availKb)) {
            add('storage', '剩余存储空间是否足够', false, '无法读取目标目录可用空间');
          } else {
            const avail = availKb * 1024;
            const passed = avail >= need;
            add('storage', '剩余存储空间是否足够', passed,
              passed ? `可用 ${(avail / 1048576).toFixed(1)} MB ≥ 需求 ${(need / 1048576).toFixed(1)} MB（模型×1.5 + 200MB）`
                : `可用 ${(avail / 1048576).toFixed(1)} MB < 需求 ${(need / 1048576).toFixed(1)} MB（模型×1.5 + 200MB）`);
          }
        } catch (e) {
          add('storage', '剩余存储空间是否足够', false, `读取存储空间失败：${(e as Error).message}`);
        }
      } else add('storage', '剩余存储空间是否足够', false, '设备离线，无法检查');

      taskManager.progress(t.id, 85, '检查可用内存');
      if (online && session) {
        try {
          const r = await session.exec("grep -E '^MemAvailable:' /proc/meminfo 2>/dev/null | head -1 || echo UNKNOWN", 8000);
          const kb = Number((r.stdout.match(/(\d+)/) || [])[1]);
          const need = artifact.memoryRequirementMb * 1024 * 1024 + 512 * 1024 * 1024;
          if (!Number.isFinite(kb) || kb <= 0) {
            add('memory', '内存是否满足运行要求', false, '无法读取 MemAvailable');
          } else {
            const avail = kb * 1024;
            const passed = avail >= need;
            add('memory', '内存是否满足运行要求', passed,
              passed ? `可用内存 ${(avail / 1048576).toFixed(0)} MB ≥ 需求 ${(need / 1048576).toFixed(0)} MB（运行需求 + 512MB）`
                : `可用内存 ${(avail / 1048576).toFixed(0)} MB < 需求 ${(need / 1048576).toFixed(0)} MB（运行需求 + 512MB）`);
          }
        } catch (e) {
          add('memory', '内存是否满足运行要求', false, `读取内存失败：${(e as Error).message}`);
        }
      } else add('memory', '内存是否满足运行要求', false, '设备离线，无法检查');

      taskManager.progress(t.id, 95, '检查模型文件完整性');
      try {
        if (!fs.existsSync(artifact.filePath)) {
          add('file', '模型文件是否完整', false, `产物文件不存在：${artifact.fileName}`);
        } else {
          const info = await sha256File(artifact.filePath);
          const sizeOk = info.sizeBytes === artifact.sizeBytes;
          const shaOk = info.sha256 === artifact.sha256.toLowerCase();
          const passed = sizeOk && shaOk;
          add('file', '模型文件是否完整', passed,
            passed ? `${artifact.fileName} 大小与 SHA256 校验一致`
              : `校验不一致（大小 ${info.sizeBytes}/${artifact.sizeBytes}，SHA256 ${shaOk ? '一致' : '不一致'}）`);
        }
      } catch (e) {
        add('file', '模型文件是否完整', false, `读取产物文件失败：${(e as Error).message}`);
      }

      const passed = checks.every((c) => c.passed);
      const precheck = { taskId: t.id, artifactId: artifact.id, at: new Date().toISOString(), passed, checks };
      deviceStore.update(device.id, { lastPrecheck: precheck });
      taskManager.progress(t.id, 100, passed ? '全部检查通过' : '存在未通过项');
      if (passed) {
        taskManager.complete(t.id, { passed, checks, artifactId: artifact.id, remoteDir }, '部署前检查全部通过');
      } else {
        taskManager.fail(t.id, 42201, `部署前检查未通过（${checks.filter((c) => !c.passed).length} 项失败）`, { passed, checks, artifactId: artifact.id, remoteDir });
      }
    } finally {
      try { session?.close(); } catch {}
      release();
    }
  });
  ok(res, { taskId: task.id }, '部署前检查任务已创建');
}));

/* ---------------- Deploy ---------------- */
app.post('/api/devices/:id/deploy', asyncRoute(async (req, res) => {
  const device = getDeviceOrThrow(req.params.id);
  const artifactId = String(req.body?.artifactId || '').trim();
  const artifact = artifactStore.get(artifactId);
  if (!artifact) throw Errors.notFound('部署产物不存在，请先在模型工场重新转换');
  const remoteDir = String(req.body?.remoteDir || device.modelsDir || config.commands.modelsDirDefault).trim();
  if (!remoteDir.startsWith('/')) throw Errors.validation('板端部署目录必须为绝对路径');
  const pre = device.lastPrecheck;
  if (!pre || !pre.passed || pre.artifactId !== artifactId) {
    throw Errors.validation('请先完成并通过部署前检查（全部 8 项）后再开始部署');
  }
  const release = taskManager.acquireLock(device.id, '开始部署');
  const task = taskManager.create('deploy', { deviceId: device.id, message: '准备部署' });
  taskManager.run(task.id, async (t) => {
    let session: SshSession | null = null;
    const steps: TaskStep[] = [
      { key: 'push', label: '推送模型', status: 'pending', detail: '' },
      { key: 'runtime', label: '安装运行时', status: 'pending', detail: '' },
      { key: 'config', label: '写入配置', status: 'pending', detail: '' },
      { key: 'start', label: '启动服务', status: 'pending', detail: '' },
      { key: 'health', label: '健康检查', status: 'pending', detail: '' },
    ];
    taskManager.setSteps(t.id, steps);
    const step = (key: string, patch: Partial<Omit<TaskStep, 'key' | 'label'>>) => {
      taskManager.updateStep(t.id, key, patch);
    };
    try {
      taskManager.progress(t.id, 5, '连接设备');
      session = await connectDevice(device);
      taskManager.log(t.id, `已连接 ${device.ip}:${device.port}`);

      const serviceDir = config.deploy.serviceDir.replace(/\/+$/, '');
      const srvDir = `${serviceDir}/rkllm_server`;
      // 每个模型落到独立子目录，便于对话调试时按模型切换
      const modelSlug = (artifact.name || artifact.fileName.replace(/\.rkllm$/i, ''))
        .replace(/[^\w.\-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'model';
      const modelDir = `${remoteDir.replace(/\/+$/, '')}/${modelSlug}`;
      const remotePath = `${modelDir}/${artifact.fileName}`;
      const startScriptPath = `${modelDir}/start.sh`;
      const logFile = `${serviceDir}/server.log`;
      const localFlask = path.join(config.deploy.demoRoot, 'rkllm_server', 'flask_server.py');
      if (!fs.existsSync(localFlask)) throw Errors.notFound(`本机缺少 rkllm_server_demo 源文件：${localFlask}`);
      if (!fs.existsSync(config.scriptPath)) throw Errors.notFound(`本机缺少调频脚本：${config.scriptPath}`);

      /* 1. 推送模型 */
      step('push', { status: 'running', detail: '准备远端目录' });
      await session.exec(`mkdir -p ${shellQuote(modelDir)}`, 8000);
      taskManager.progress(t.id, 8, '检查板端是否已有同大小模型文件');
      let remoteSha = '';
      const statRes = await session.exec(
        `if [ -f ${shellQuote(remotePath)} ]; then stat -c %s ${shellQuote(remotePath)}; fi`,
        15000,
      );
      const remoteSize = Number(statRes.stdout.trim() || 0);
      if (remoteSize === artifact.sizeBytes) {
        taskManager.log(t.id, '板端已存在同大小模型文件，校验 SHA256 中…');
        const shaRes = await session.exec(
          `sha256sum ${shellQuote(remotePath)} 2>/dev/null | awk '{print $1}'`,
          180000,
        );
        remoteSha = shaRes.stdout.trim().toLowerCase();
      }
      if (remoteSha !== artifact.sha256.toLowerCase()) {
        taskManager.log(t.id, `SFTP 上传 ${artifact.fileName} → ${remotePath}（${(artifact.sizeBytes / 1048576).toFixed(1)} MB）`);
        let lastPct = -1;
        let lastLogBucket = -1;
        await session.uploadFileStreaming(artifact.filePath, remotePath, (transferred, total) => {
          const ratio = total > 0 ? transferred / total : 0;
          const pct = Math.min(60, Math.max(8, Math.round(8 + ratio * 52)));
          if (pct === lastPct) return;
          lastPct = pct;
          const mb = (transferred / 1048576).toFixed(1);
          const totalMb = total > 0 ? (total / 1048576).toFixed(1) : (artifact.sizeBytes / 1048576).toFixed(1);
          taskManager.progress(t.id, pct, `推送模型到板端：${mb}/${totalMb} MB`);
          step('push', { detail: `上传中 ${mb}/${totalMb} MB` });
          const bucket = Math.floor(pct / 10);
          if (bucket !== lastLogBucket) {
            lastLogBucket = bucket;
            taskManager.log(t.id, `上传进度 ${pct}%：${mb}/${totalMb} MB`);
          }
        });
        taskManager.progress(t.id, 62, '校验板端模型 SHA256');
        const shaRes = await session.exec(
          `sha256sum ${shellQuote(remotePath)} 2>/dev/null | awk '{print $1}'`,
          180000,
        );
        remoteSha = shaRes.stdout.trim().toLowerCase();
      } else {
        taskManager.log(t.id, '板端已有校验一致的模型文件，跳过重复上传', 'success');
      }
      if (remoteSha !== artifact.sha256.toLowerCase()) {
        step('push', { status: 'failed', detail: `SHA256 校验不一致（板端 ${remoteSha || '未获取'}）` });
        taskManager.log(t.id, `推送校验失败：板端 SHA256 ${remoteSha || '未获取'} 与产物不一致`, 'error');
        taskManager.fail(t.id, 50201, '模型推送后 SHA256 校验不一致，部署已终止', {
          upload: { ok: false, remotePath, expectedSha256: artifact.sha256, remoteSha256: remoteSha || null },
          steps: t.steps,
        });
        return;
      }
      step('push', { status: 'success', detail: `已就位 ${remotePath}，SHA256 校验一致` });
      taskManager.log(t.id, `✔ 推送模型 — ${remotePath}，SHA256 校验一致`, 'success');

      /* 2. 运行时与 rkllm_server_demo */
      step('runtime', { status: 'running', detail: '检查板端 Python/Flask 环境' });
      taskManager.progress(t.id, 64, '检查板端 Flask 运行环境');
      const flaskCheck = await session.exec("python3 -c 'import flask; print(flask.__version__)' 2>&1", 15000);
      if (flaskCheck.code !== 0) {
        taskManager.log(t.id, '板端缺少 Flask，准备安装 flask==2.2.2 / Werkzeug==2.2.2');
        const pipCheck = await session.exec('command -v pip3 >/dev/null 2>&1 && echo HAS_PIP || echo NO_PIP', 10000);
        if (!/HAS_PIP/.test(pipCheck.stdout)) {
          taskManager.log(t.id, '板端缺少 pip3，尝试通过 apt 安装 python3-pip');
          const apt = await session.exec(
            'apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3-pip',
            240000,
          );
          if (apt.code !== 0) {
            throw Errors.connectFailed(`板端安装 python3-pip 失败：${(apt.stderr || apt.stdout).trim().slice(-300)}`);
          }
        }
        const installCmd = `pip3 install flask==2.2.2 Werkzeug==2.2.2 -i ${shellQuote(config.deploy.pipIndex)}`;
        let pip = await session.exec(installCmd, 240000);
        if (pip.code !== 0 && /externally-managed|break-system-packages/i.test(`${pip.stdout}\n${pip.stderr}`)) {
          taskManager.log(t.id, '检测到 PEP 668 externally-managed 环境，追加 --break-system-packages 重试');
          pip = await session.exec(`${installCmd} --break-system-packages`, 240000);
        }
        if (pip.code !== 0) {
          throw Errors.connectFailed(`板端安装 Flask 失败：${(pip.stderr || pip.stdout).trim().slice(-400)}`);
        }
        taskManager.log(t.id, '板端 Flask 依赖安装完成', 'success');
      } else {
        taskManager.log(t.id, `板端已安装 Flask ${flaskCheck.stdout.trim()}`);
      }
      taskManager.progress(t.id, 70, '上传 rkllm_server_demo 与调频脚本');
      await session.exec(`mkdir -p ${shellQuote(`${srvDir}/lib`)}`, 10000);
      await session.uploadFile(localFlask, `${srvDir}/flask_server.py`);
      const freqRemote = `${srvDir}/fix_freq_${config.deploy.platform}.sh`;
      await session.uploadFile(config.scriptPath, freqRemote);
      taskManager.log(t.id, '已上传 flask_server.py 与调频脚本');
      taskManager.progress(t.id, 74, '查找并部署 librkllmrt.so');
      const libSearch = await session.exec(
        'for p in /root/rkllm-runtime/Linux/librkllm_api/aarch64/librkllmrt.so /usr/lib/librkllmrt.so /usr/local/lib/librkllmrt.so; do [ -f "$p" ] && { echo "$p"; exit 0; }; done; find / -name librkllmrt.so -type f 2>/dev/null | head -1',
        30000,
      );
      const libPath = libSearch.stdout.trim().split(/\r?\n/).filter(Boolean).pop() || '';
      if (!libPath) {
        throw Errors.connectFailed('板端未找到 librkllmrt.so（RKLLM Runtime），请先在板端安装 RKLLM Runtime 后再部署');
      }
      const cpRes = await session.exec(`cp -f ${shellQuote(libPath)} ${shellQuote(`${srvDir}/lib/librkllmrt.so`)}`, 15000);
      if (cpRes.code !== 0) {
        throw Errors.connectFailed(`复制 librkllmrt.so 失败：${(cpRes.stderr || cpRes.stdout).trim().slice(-200)}`);
      }
      taskManager.log(t.id, `已部署 RKLLM Runtime：${libPath} → ${srvDir}/lib/librkllmrt.so`, 'success');
      step('runtime', { status: 'success', detail: `Flask 就绪，Runtime 取自 ${libPath}` });

      /* 3. 写入配置与启动脚本（每个模型一份 start.sh） */
      step('config', { status: 'running', detail: '写入模型专属启动脚本与部署元数据' });
      taskManager.progress(t.id, 77, '写入启动脚本与配置');
      const startScript = [
        '#!/bin/bash',
        `cd ${shellQuote(srvDir)}`,
        `exec python3 -u flask_server.py --rkllm_model_path ${shellQuote(remotePath)} --target_platform ${shellQuote(config.deploy.platform)}`,
        '',
      ].join('\n');
      await session.uploadBuffer(Buffer.from(startScript, 'utf8'), startScriptPath);
      const meta = {
        modelName: artifact.name,
        modelFile: remotePath,
        modelSha256: artifact.sha256,
        platform: config.deploy.platform,
        port: config.deploy.port,
        artifactId: artifact.id,
        serviceDir,
        modelDir,
        startScript: startScriptPath,
        deployedAt: new Date().toISOString(),
      };
      await session.uploadBuffer(Buffer.from(JSON.stringify(meta, null, 2), 'utf8'), `${modelDir}/deploy.json`);
      // 同步当前生效模型到服务目录，便于人工排查
      await session.uploadBuffer(Buffer.from(startScript, 'utf8'), `${serviceDir}/start_server.sh`);
      await session.exec(`chmod +x ${shellQuote(startScriptPath)} ${shellQuote(`${serviceDir}/start_server.sh`)} ${shellQuote(freqRemote)}`, 10000);
      step('config', { status: 'success', detail: `启动脚本 ${startScriptPath}` });
      taskManager.log(t.id, `✔ 写入配置 — ${startScriptPath}`, 'success');

      /* 4. 启动服务 */
      step('start', { status: 'running', detail: '重启板端推理服务' });
      taskManager.progress(t.id, 80, '停止旧推理服务并启动新服务');
      await session.exec("pkill -f '[f]lask_server.py' >/dev/null 2>&1 || true; sleep 1", 15000);
      const startRes = await session.exec(
        `cd ${shellQuote(srvDir)} && (setsid bash ${shellQuote(startScriptPath)} > ${shellQuote(logFile)} 2>&1 < /dev/null &) ; echo STARTED`,
        15000,
      );
      if (!/STARTED/.test(startRes.stdout)) {
        throw Errors.connectFailed(`启动板端推理服务失败：${(startRes.stderr || startRes.stdout).trim().slice(-300)}`);
      }
      await sleep(1500);
      const procCheck = await session.exec("pgrep -f '[f]lask_server.py' >/dev/null 2>&1 && echo RUN || echo DEAD", 10000);
      if (/DEAD/.test(procCheck.stdout)) {
        const tail = await session.exec(`tail -30 ${shellQuote(logFile)} 2>/dev/null || true`, 10000);
        throw Errors.connectFailed('板端推理服务启动后立即退出', tail.stdout.trim().slice(-800));
      }
      step('start', { status: 'success', detail: '已启动 flask_server.py（日志 server.log）' });
      taskManager.log(t.id, `✔ 启动服务 — 已后台启动，日志 ${logFile}`, 'success');

      /* 5. 健康检查 */
      step('health', { status: 'running', detail: '等待模型加载完成并检查 /v1/models' });
      taskManager.progress(t.id, 82, '等待板端服务加载模型（首次加载需要一定时间）');
      const healthStarted = Date.now();
      let boardModelId: string | null = null;
      while (Date.now() - healthStarted < config.deploy.healthTimeoutMs) {
        const probe = await session.exec(
          "if pgrep -f '[f]lask_server.py' >/dev/null 2>&1; then echo PROC_OK; curl -s -m 3 http://127.0.0.1:8080/v1/models || echo CURL_FAIL; else echo PROC_DEAD; fi",
          12000,
        );
        const out = probe.stdout || '';
        if (/PROC_DEAD/.test(out)) {
          const tail = await session.exec(`tail -30 ${shellQuote(logFile)} 2>/dev/null || true`, 10000);
          throw Errors.connectFailed('板端推理服务进程已退出（模型加载失败）', tail.stdout.trim().slice(-800));
        }
        const m = out.match(/"id"\s*:\s*"([^"]+)"/);
        if (m) {
          boardModelId = m[1];
          break;
        }
        const waited = Math.round((Date.now() - healthStarted) / 1000);
        const pct = Math.min(98, 82 + Math.round(((Date.now() - healthStarted) / config.deploy.healthTimeoutMs) * 16));
        taskManager.progress(t.id, pct, `等待模型加载与健康检查（已等待 ${waited} 秒）`);
        step('health', { detail: `等待 /v1/models 就绪（${waited} 秒）` });
        await sleep(2500);
      }
      if (!boardModelId) {
        const tail = await session.exec(`tail -30 ${shellQuote(logFile)} 2>/dev/null || true`, 10000);
        throw Errors.connectFailed(
          `板端推理服务健康检查超时（${Math.round(config.deploy.healthTimeoutMs / 1000)} 秒）`,
          tail.stdout.trim().slice(-800),
        );
      }
      taskManager.log(t.id, `✔ 健康检查 — 板端 /v1/models 返回模型 ${boardModelId}`, 'success');
      step('health', { status: 'success', detail: `模型 ${boardModelId} 已就绪（端口 ${config.deploy.port}）` });

      const cache = device.cache || { probedAt: new Date().toISOString(), reachable: true };
      const models = new Set(cache.models || []);
      models.add(artifact.fileName);
      models.add('flask_server.py');
      // 记住本次目标目录为设备默认目录，并登记已部署模型（供对话调试切模）
      const deployments = (device.deployments || []).filter((d) => d.artifactId !== artifact.id);
      deployments.push({
        artifactId: artifact.id,
        modelId: artifact.modelId,
        name: artifact.name,
        modelDir,
        modelPath: remotePath,
        startScript: startScriptPath,
        deployedAt: new Date().toISOString(),
      });
      deviceStore.update(device.id, {
        modelsDir: remoteDir,
        cache: { ...cache, reachable: true, models: [...models] },
        deployments,
      });

      taskManager.progress(t.id, 100, '部署完成，板端推理服务已就绪');
      taskManager.complete(t.id, {
        upload: { ok: true, remotePath, expectedSha256: artifact.sha256, remoteSha256: remoteSha },
        service: {
          serviceDir,
          srvDir,
          modelDir,
          script: startScriptPath,
          logFile,
          port: config.deploy.port,
          modelId: boardModelId,
          url: `http://${device.ip}:${config.deploy.port}`,
        },
        steps: t.steps,
        note: '已通过 SSH 完成模型推送、Flask 运行时准备、rkllm_server_demo 配置与启动、健康检查；对话由板端 /v1/chat/completions 提供',
      }, '部署完成，板端 rkllm_server_demo 已就绪');
    } finally {
      try { session?.close(); } catch {}
      release();
    }
  });
  ok(res, { taskId: task.id }, '部署任务已创建');
}));

/* ---------------- Chat (真实板端推理) ---------------- */
app.get('/api/devices/:id/chat/status', asyncRoute(async (req, res) => {
  const device = getDeviceOrThrow(req.params.id);
  ok(res, await chatManager.status(device));
}));

/** 板端已部署模型列表（供对话调试选择与切模） */
app.get('/api/devices/:id/deployments', (req, res) => {
  const device = getDeviceOrThrow(req.params.id);
  ok(res, device.deployments || []);
});

/* ---------------- Sessions ---------------- */
app.get('/api/devices/:id/sessions', (req, res) => {
  const device = getDeviceOrThrow(req.params.id);
  ok(res, sessionStore.list(device.id));
});

app.post('/api/devices/:id/sessions', (req, res) => {
  const device = getDeviceOrThrow(req.params.id);
  const b = req.body || {};
  const title = String(b.title || '').trim() || '新会话';
  const modelId = String(b.modelId || '').trim();
  const deployments = device.deployments || [];
  const dep = deployments.find((d) => d.artifactId === modelId || d.modelId === modelId);
  const modelName = dep ? dep.name : String(b.modelName || '').trim() || '未绑定模型';
  const modelType = (b.modelType === 'vl' || b.modelType === 'voice' ? b.modelType : 'llm');
  const session = sessionStore.create({
    deviceId: device.id,
    title,
    modelId: modelId || modelName,
    modelName,
    modelType,
    modelFile: dep ? dep.modelPath.split('/').pop() || null : null,
  });
  ok(res, session, '会话已创建');
});

app.patch('/api/sessions/:id', (req, res) => {
  const b = req.body || {};
  const patch: Partial<ChatSession> = {};
  if (typeof b.title === 'string' && b.title.trim()) patch.title = b.title.trim();
  if (typeof b.modelName === 'string' && b.modelName.trim()) patch.modelName = b.modelName.trim();
  if (b.modelType === 'llm' || b.modelType === 'vl' || b.modelType === 'voice') patch.modelType = b.modelType;
  if (typeof b.modelId === 'string' && b.modelId.trim()) patch.modelId = b.modelId.trim();
  const updated = sessionStore.update(req.params.id, patch);
  if (!updated) throw Errors.notFound('会话不存在');
  ok(res, updated, '会话已更新');
});

app.delete('/api/sessions/:id', (req, res) => {
  const removed = sessionStore.remove(req.params.id);
  if (!removed) throw Errors.notFound('会话不存在');
  ok(res, { id: req.params.id }, '会话已删除');
});

app.post('/api/devices/:id/chat', asyncRoute(async (req, res) => {
  const device = getDeviceOrThrow(req.params.id);
  const prompt = String(req.body?.prompt ?? '');
  const image = typeof req.body?.image === 'string' && req.body.image ? req.body.image : undefined;
  const maxTokens = req.body?.maxTokens !== undefined ? Number(req.body.maxTokens) : undefined;
  const temperature = req.body?.temperature !== undefined ? Number(req.body.temperature) : undefined;
  const topP = req.body?.topP !== undefined ? Number(req.body.topP) : undefined;
  const sessionId = String(req.body?.sessionId || '').trim();
  const session = sessionId ? sessionStore.get(sessionId) : undefined;

  // 会话绑定的模型若与板端当前运行的模型不一致，自动切模
  let switched = null;
  if (session) {
    const deployments = device.deployments || [];
    const dep = deployments.find((d) => d.artifactId === session.modelId || d.modelId === session.modelId);
    if (dep) {
      const status = await chatManager.status(device);
      const target = (dep.modelPath.split('/').pop() || '').replace(/\.[^.]+$/, '');
      if (!status.active || status.llmFile !== target) {
        switched = await chatManager.switchModel(device, dep);
      }
    }
  }

  const result = await chatManager.chat(device, { prompt, image, maxTokens, temperature, topP });
  if (session) {
    const status = await chatManager.status(device);
    sessionStore.update(session.id, {
      modelFile: status.llmFile || session.modelFile,
      modelName: session.modelName,
      messageCount: (session.messageCount || 0) + 1,
    });
  }
  ok(res, { ...result, switched }, '模型回复成功');
}));

app.post('/api/devices/:id/chat/reset', asyncRoute(async (req, res) => {
  const device = getDeviceOrThrow(req.params.id);
  await chatManager.reset(device.id);
  ok(res, { deviceId: device.id }, '已重置板端推理会话');
}));

/* ---------------- Tasks ---------------- */
app.get('/api/tasks', (_req, res) => {
  ok(res, taskManager.list());
});
app.get('/api/tasks/:id', (req, res) => {
  const t = taskManager.get(req.params.id);
  if (!t) throw Errors.notFound('任务不存在或已过期');
  ok(res, t);
});
app.get('/api/tasks/:id/logs', (req, res) => {
  const t = taskManager.get(req.params.id);
  if (!t) throw Errors.notFound('任务不存在或已过期');
  ok(res, t.logs);
});
// 等待态继续：recheck = 用户已在终端执行命令，重新检测；skip = 跳过检查（仅后端判定允许时）
app.post('/api/tasks/:id/continue', (req, res) => {
  const choice = req.body?.choice === 'skip' ? 'skip' : 'recheck';
  ok(res, taskManager.continue(req.params.id, choice), choice === 'skip' ? '已跳过检查，继续执行' : '正在重新检测');
});
app.post('/api/tasks/:id/cancel', (req, res) => {
  ok(res, taskManager.cancel(req.params.id), '已发送取消请求');
});

/* ---------------- HTTP server + WebSocket ---------------- */
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });
const clients = new Map<WebSocket, { monitorDeviceId: string | null }>();

function broadcast(payload: unknown) {
  const text = JSON.stringify(payload);
  for (const ws of clients.keys()) {
    if (ws.readyState === WebSocket.OPEN) {
      try { ws.send(text); } catch {}
    }
  }
}

taskManager.onUpdate((task: TaskInfo) => {
  broadcast({ type: 'task', task });
});

const monitorManager = new MonitorManager((deviceId: string, sample: MonitorSample) => {
  const text = JSON.stringify({ type: 'monitor', deviceId, data: sample });
  for (const [ws, meta] of clients) {
    if (meta.monitorDeviceId === deviceId && ws.readyState === WebSocket.OPEN) {
      try { ws.send(text); } catch {}
    }
  }
});

function anyClientWatching(deviceId: string) {
  for (const meta of clients.values()) if (meta.monitorDeviceId === deviceId) return true;
  return false;
}

function setMonitorSubscription(ws: WebSocket, deviceId: string | null) {
  const meta = clients.get(ws);
  if (!meta) return;
  const prev = meta.monitorDeviceId;
  if (prev === deviceId) return;
  meta.monitorDeviceId = deviceId;
  if (prev && !anyClientWatching(prev)) monitorManager.unsubscribe(prev);
  if (deviceId) monitorManager.subscribe(deviceId, (id) => deviceStore.get(id));
}

server.on('upgrade', (req, socket, head) => {
  let pathname = '';
  try {
    pathname = new URL(req.url || '', 'http://localhost').pathname;
  } catch {}
  if (pathname !== '/ws') {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

wss.on('connection', (ws: WebSocket) => {
  clients.set(ws, { monitorDeviceId: null });
  ws.send(JSON.stringify({ type: 'hello', mode: config.mode }));
  ws.on('message', (raw: Buffer | string) => {
    try {
      const msg = JSON.parse(raw.toString()) as { type?: string; monitorDeviceId?: string | null };
      if (msg.type === 'subscribe') {
        setMonitorSubscription(ws, msg.monitorDeviceId ?? null);
      }
    } catch {}
  });
  ws.on('close', () => {
    const meta = clients.get(ws);
    clients.delete(ws);
    if (meta?.monitorDeviceId && !anyClientWatching(meta.monitorDeviceId)) {
      monitorManager.unsubscribe(meta.monitorDeviceId);
    }
  });
  ws.on('error', () => {
    clients.delete(ws);
  });
});

/* ---------------- Static hosting (production) ---------------- */
if (fs.existsSync(config.distDir)) {
  app.use(express.static(config.distDir));
  app.get(/^(?!\/api|\/ws).*/, (_req, res) => {
    res.sendFile(path.join(config.distDir, 'index.html'));
  });
}

/* ---------------- Error handler ---------------- */
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ApiError) {
    res.status(err.http).json({
      code: err.code,
      message: err.message,
      data: err.data,
      detail: err.detail,
      requestId: `req_${crypto.randomBytes(4).toString('hex')}`,
      timestamp: new Date().toISOString(),
    });
    return;
  }
  const e = err as Error;
  console.error('[server] 未处理错误:', e);
  res.status(500).json({
    code: 50000,
    message: '服务器内部错误',
    detail: e?.message,
    requestId: `req_${crypto.randomBytes(4).toString('hex')}`,
    timestamp: new Date().toISOString(),
  });
});

/* ---------------- 定时刷新模型目录（6 小时兜底） ---------------- */
const REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;
setInterval(() => {
  discoverModels(getCatalogModels())
    .then((result) => {
      const { added } = mergeDiscoveredModels(result.added.map((c) => c.model));
      if (added.length > 0) console.log(`[catalog] 定时刷新发现 ${added.length} 个新模型`);
    })
    .catch((e) => console.error('[catalog] 定时刷新失败:', (e as Error)?.message));
}, REFRESH_INTERVAL_MS);
setTimeout(() => {
  discoverModels(getCatalogModels())
    .then((result) => {
      const { added } = mergeDiscoveredModels(result.added.map((c) => c.model));
      if (added.length > 0) console.log(`[catalog] 启动刷新发现 ${added.length} 个新模型`);
    })
    .catch(() => {});
}, 15000);

server.listen(config.port, () => {
  console.log(`[rk-ai-studio] 后端已启动: http://127.0.0.1:${config.port}  模式=${config.mode}`);
  console.log(`[rk-ai-studio] 模型根目录: ${config.modelsRoot}`);
});
