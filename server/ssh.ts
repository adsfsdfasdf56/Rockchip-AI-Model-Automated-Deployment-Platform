import { Client, ClientChannel, SFTPWrapper } from 'ssh2';
import fs from 'node:fs';
import { config } from './config.js';
import { decryptSecret } from './crypto.js';
import { ApiError, Errors } from './errors.js';
import { StoredDevice } from './store.js';

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface RemoteDirEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  sizeBytes: number;
  /** 是否可写（目录写权限），用于前端禁选只读目录 */
  writable: boolean;
  modifiedAt: number | null;
}

export interface RemoteDirListing {
  path: string;
  parent: string | null;
  entries: RemoteDirEntry[];
  /** 本次使用的读取方式 */
  via: 'sftp' | 'exec';
}

/** 伪文件系统目录，不展示也不可作为部署目标 */
const PSEUDO_FS = new Set(['/proc', '/sys', '/dev', '/run']);

export function isPseudoPath(p: string): boolean {
  const normalized = p.replace(/\/+$/, '');
  for (const pseudo of PSEUDO_FS) {
    if (normalized === pseudo || normalized.startsWith(`${pseudo}/`)) return true;
  }
  return false;
}

export function normalizeRemotePath(input: string): string {
  const trimmed = (input || '').trim();
  if (!trimmed.startsWith('/')) throw Errors.validation('板端目录必须是绝对路径（以 / 开头）');
  const segments: string[] = [];
  for (const seg of trimmed.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      segments.pop();
      continue;
    }
    segments.push(seg);
  }
  return `/${segments.join('/')}` || '/';
}

export interface SshSession {
  client: Client;
  exec(cmd: string, timeoutMs?: number): Promise<ExecResult>;
  execStream(cmd: string): Promise<ClientChannel>;
  uploadFile(localPath: string, remotePath: string): Promise<void>;
  uploadFileStreaming(
    localPath: string,
    remotePath: string,
    onProgress?: (transferred: number, total: number) => void,
  ): Promise<void>;
  uploadBuffer(buf: Buffer, remotePath: string): Promise<void>;
  downloadBuffer(remotePath: string): Promise<Buffer>;
  /** 列出板端目录内容；SFTP 不可用时自动降级为 exec ls */
  listRemoteDir(path: string): Promise<RemoteDirListing>;
  /** 在板端创建目录（等价于 mkdir -p） */
  makeRemoteDir(path: string): Promise<void>;
  /** 判断板端路径是否为可写目录 */
  checkWritable(path: string): Promise<boolean>;
  close(): void;
}

const CONNECT_TIMEOUT = 8000;

export function assertRootOnly(username: string) {
  if (username !== 'root') {
    throw Errors.forbidden('权限不足：仅支持 root 账号 SSH 登录（不做 sudo 提权）');
  }
}

export async function connectDevice(device: StoredDevice, timeout = CONNECT_TIMEOUT): Promise<SshSession> {
  assertRootOnly(device.username);
  if (!device.ip) throw Errors.validation('设备 IP 地址不能为空');
  if (!device.passwordEnc) throw Errors.validation('该设备尚未设置 SSH 密码');
  let password = '';
  try {
    password = decryptSecret(device.passwordEnc);
  } catch {
    throw Errors.authFailed('SSH 密码解密失败，请重新设置设备密码');
  }

  const client = new Client();
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const fail = (err: ApiError) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try { client.end(); } catch {}
      reject(err);
    };
    timer = setTimeout(() => {
      fail(Errors.connectFailed(`连接设备 ${device.ip}:${device.port} 超时（${Math.round(timeout / 1000)} 秒）`));
    }, timeout);
    client.on('ready', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    });
    client.on('error', (err: Error & { level?: string }) => {
      clearTimeout(timer);
      const level = err.level || '';
      if (level === 'client-authentication') {
        fail(Errors.authFailed('SSH 认证失败：用户名或密码错误'));
      } else if (level === 'client-timeout' || (err.message || '').includes('Timed out')) {
        fail(Errors.connectFailed(`连接设备 ${device.ip}:${device.port} 超时`));
      } else {
        fail(Errors.connectFailed(`无法连接设备 ${device.ip}:${device.port}，请检查网络与 SSH 服务`, err.message));
      }
    });
    client.on('keyboard-interactive', (_n, _i, _l, prompts, finish) => {
      finish(prompts.map(() => password));
    });
    try {
      client.connect({
        host: device.ip,
        port: device.port || 22,
        username: device.username,
        password,
        readyTimeout: timeout,
        tryKeyboard: false,
      });
    } catch (e) {
      clearTimeout(timer);
      fail(Errors.connectFailed('SSH 连接初始化失败', String(e)));
    }
  });

  const exec = (cmd: string, timeoutMs = 15000) =>
    new Promise<ExecResult>((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        reject(Errors.connectFailed('设备命令执行超时'));
      }, timeoutMs);
      client.exec(cmd, (err, stream) => {
        if (err) {
          clearTimeout(timer);
          reject(Errors.connectFailed('设备命令执行失败', err.message));
          return;
        }
        let stdout = '';
        let stderr = '';
        stream.on('data', (d: Buffer) => { stdout += d.toString('utf8'); });
        stream.stderr.on('data', (d: Buffer) => { stderr += d.toString('utf8'); });
        stream.on('close', (code: number | null) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve({ code: code ?? 0, stdout, stderr });
        });
        stream.on('error', (e: Error) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(Errors.connectFailed('设备命令输出读取失败', e.message));
        });
      });
    });

  const execStream = (cmd: string) =>
    new Promise<ClientChannel>((resolve, reject) => {
      client.exec(cmd, (err, stream) => {
        if (err) {
          reject(Errors.connectFailed('设备命令执行失败', err.message));
          return;
        }
        resolve(stream);
      });
    });

  const getSftp = () =>
    new Promise<SFTPWrapper>((resolve, reject) => {
      client.sftp((err, sftp) => (err ? reject(Errors.connectFailed('无法建立 SFTP 通道', err.message)) : resolve(sftp)));
    });

  const uploadBuffer = async (buf: Buffer, remotePath: string) => {
    const sftp = await getSftp();
    await new Promise<void>((resolve, reject) => {
      const ws = sftp.createWriteStream(remotePath);
      ws.on('close', () => { sftp.end(); resolve(); });
      ws.on('error', (e: Error) => { sftp.end(); reject(Errors.connectFailed(`上传文件到设备失败：${remotePath}`, e.message)); });
      ws.end(buf);
    });
  };

  const uploadFile = async (localPath: string, remotePath: string) => {
    const buf = fs.readFileSync(localPath);
    await uploadBuffer(buf, remotePath);
  };

  // 大文件流式上传（如 1.4GB RKLLM 模型）：不整文件读入内存，并回调上传进度
  const uploadFileStreaming = async (
    localPath: string,
    remotePath: string,
    onProgress?: (transferred: number, total: number) => void,
  ) => {
    const sftp = await getSftp();
    const total = fs.statSync(localPath).size;
    await new Promise<void>((resolve, reject) => {
      sftp.fastPut(
        localPath,
        remotePath,
        {
          concurrency: config.deploy.uploadConcurrency,
          chunkSize: config.deploy.chunkSize,
          step: (transferred: number, _chunk: number, totalBytes: number) => {
            try { onProgress?.(transferred, totalBytes || total); } catch {}
          },
        },
        (err) => {
          try { sftp.end(); } catch {}
          if (err) {
            reject(Errors.connectFailed(`上传文件到设备失败：${remotePath}`, err.message));
          } else {
            onProgress?.(total, total);
            resolve();
          }
        },
      );
    });
  };

  const downloadBuffer = async (remotePath: string) => {
    const sftp = await getSftp();
    return new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      const rs = sftp.createReadStream(remotePath);
      rs.on('data', (c: Buffer | string) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
      rs.on('end', () => { sftp.end(); resolve(Buffer.concat(chunks)); });
      rs.on('error', (e: Error) => { sftp.end(); reject(Errors.connectFailed(`读取设备文件失败：${remotePath}`, e.message)); });
    });
  };

  const listRemoteDir = async (rawPath: string): Promise<RemoteDirListing> => {
    const target = normalizeRemotePath(rawPath);
    try {
      const sftp = await getSftp();
      const listing = await new Promise<{ dirs: string[]; files: { name: string; size: number; mtime: number }[] }>((resolve, reject) => {
        sftp.readdir(target, (err, list) => {
          if (err) {
            reject(new Error(err.message));
            return;
          }
          const dirs: string[] = [];
          const files: { name: string; size: number; mtime: number }[] = [];
          for (const item of list) {
            const attrs = (item as { attrs?: { mode?: number; size?: number; mtime?: number } }).attrs;
            const isDir = typeof attrs?.mode === 'number' ? (attrs.mode & 0o040000) !== 0 : false;
            if (isDir) dirs.push(item.filename);
            else files.push({ name: item.filename, size: attrs?.size || 0, mtime: attrs?.mtime ? attrs.mtime * 1000 : 0 });
          }
          resolve({ dirs, files });
        });
      });
      sftp.end();

      const entries: RemoteDirEntry[] = [];
      for (const name of listing.dirs.sort()) {
        entries.push({
          name,
          path: target === '/' ? `/${name}` : `${target}/${name}`,
          isDirectory: true,
          sizeBytes: 0,
          writable: await checkWritable(target === '/' ? `/${name}` : `${target}/${name}`),
          modifiedAt: null,
        });
      }
      for (const f of listing.files.sort((a, b) => a.name.localeCompare(b.name))) {
        entries.push({
          name: f.name,
          path: target === '/' ? `/${f.name}` : `${target}/${f.name}`,
          isDirectory: false,
          sizeBytes: f.size,
          writable: false,
          modifiedAt: f.mtime || null,
        });
      }
      return {
        path: target,
        parent: target === '/' ? null : target.slice(0, target.lastIndexOf('/')) || '/',
        entries,
        via: 'sftp',
      };
    } catch {
      // SFTP 子系统不可用时降级为 exec ls
      return listRemoteDirViaExec(target);
    }
  };

  const listRemoteDirViaExec = async (target: string): Promise<RemoteDirListing> => {
    const quoted = target.replace(/'/g, "'\\''");
    const { code, stdout } = await exec(`ls -la --time-style=+%s '${quoted}' 2>&1 | head -200`, 15000);
    if (code !== 0) {
      const lastLine = stdout.trim().split('\n').slice(-1)[0] || '目录不存在或无权限';
      throw Errors.validation(`无法读取板端目录 ${target}：${lastLine}`);
    }
    const entries: RemoteDirEntry[] = [];
    for (const line of stdout.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const m = trimmed.match(/^([dl-])[rwxStTs-]{9}\s+\d+\s+\S+\s+\S+\s+(\d+)\s+(\S+)\s+(.*)$/);
      if (!m) continue;
      const isDirectory = m[1] === 'd';
      const name = m[4].trim();
      if (!name || name === '.' || name === '..') continue;
      const path = target === '/' ? `/${name}` : `${target}/${name}`;
      entries.push({
        name,
        path,
        isDirectory,
        sizeBytes: isDirectory ? 0 : Number(m[2] || 0),
        writable: isDirectory ? await checkWritable(path) : false,
        modifiedAt: /^\d+$/.test(m[3]) ? Number(m[3]) * 1000 : null,
      });
    }
    entries.sort((a, b) => (a.isDirectory === b.isDirectory ? a.name.localeCompare(b.name) : a.isDirectory ? -1 : 1));
    return {
      path: target,
      parent: target === '/' ? null : target.slice(0, target.lastIndexOf('/')) || '/',
      entries,
      via: 'exec',
    };
  };

  const makeRemoteDir = async (rawPath: string) => {
    const target = normalizeRemotePath(rawPath);
    const quoted = target.replace(/'/g, "'\\''");
    const { code, stderr } = await exec(`mkdir -p '${quoted}'`, 15000);
    if (code !== 0) {
      throw Errors.validation(`在板端创建目录失败：${stderr.trim() || '未知原因'}`);
    }
  };

  const checkWritable = async (rawPath: string): Promise<boolean> => {
    const target = normalizeRemotePath(rawPath);
    const quoted = target.replace(/'/g, "'\\''");
    const { code } = await exec(`test -w '${quoted}' && echo W || echo N`, 8000);
    return code === 0;
  };

  return {
    client,
    exec,
    execStream,
    uploadFile,
    uploadFileStreaming,
    uploadBuffer,
    downloadBuffer,
    listRemoteDir,
    makeRemoteDir,
    checkWritable,
    close() {
      try { client.end(); } catch {}
    },
  };
}

export interface ProbeResult {
  os: string | null;
  npuDriver: string | null;
  rknnRuntime: string | null;
  models: string[];
  currentTasks: string[];
}

export function parseRuntimeVersion(text: string): string | null {
  const m = text.match(/(\d+\.\d+\.\d+)/);
  return m ? m[1] : null;
}

export function compareVersion(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

export async function probeDevice(session: SshSession, device: StoredDevice): Promise<ProbeResult> {
  const modelsDir = (device.modelsDir || config.commands.modelsDirDefault).replace(/'/g, "'\\''");
  const cmd = [
    "echo '===OS==='",
    "uname -srm 2>/dev/null",
    "(cat /etc/os-release 2>/dev/null | grep -E '^(PRETTY_NAME|VERSION)=' | head -2) || true",
    "echo '===NPU==='",
    "cat /sys/module/rknpu/version 2>/dev/null || cat /sys/kernel/debug/rknpu/version 2>/dev/null || echo UNKNOWN",
    "echo '===RUNTIME==='",
    config.commands.runtimeVersion,
    "echo '===MODELS==='",
    `ls -1 '${modelsDir}' 2>/dev/null | head -50 || true`,
    "echo '===TASKS==='",
    `ps -ef 2>/dev/null | grep -E '${config.commands.taskMatch}' | grep -v grep | head -10 || true`,
    "echo '===END==='",
  ].join('\n');

  const { stdout } = await session.exec(cmd, 20000);
  const sections = new Map<string, string>();
  let current = '';
  for (const line of stdout.split('\n')) {
    const m = line.match(/^===([A-Z]+)===$/);
    if (m) {
      current = m[1];
      sections.set(current, '');
      continue;
    }
    if (current) sections.set(current, (sections.get(current) || '') + line + '\n');
  }
  const section = (name: string): string => (sections.get(name) || '').trim();

  const osRaw = section('OS');
  const osParts = osRaw.split('\n').map((l) => l.trim()).filter(Boolean);
  const uname = osParts[0] || '';
  const pretty = osParts.find((l) => l.startsWith('PRETTY_NAME='))?.replace(/^PRETTY_NAME=|\"/g, '');
  const os = [uname, pretty].filter(Boolean).join(' / ') || null;

  const npuRaw = section('NPU');
  const npuDriver = npuRaw && npuRaw !== 'UNKNOWN' ? npuRaw.split('\n')[0].trim() : null;

  const runtimeRaw = section('RUNTIME');
  const rknnRuntime = parseRuntimeVersion(runtimeRaw);

  const models = section('MODELS')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('total'));

  const currentTasks = section('TASKS')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const parts = l.split(/\s+/);
      // ps -ef 前 7 列为 UID PID PPID C STIME TTY TIME，之后为完整命令行
      return parts.length > 7 ? parts.slice(7).join(' ') : parts[parts.length - 1] || l;
    });

  return { os, npuDriver, rknnRuntime, models, currentTasks };
}
