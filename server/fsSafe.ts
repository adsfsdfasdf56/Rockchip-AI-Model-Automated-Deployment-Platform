import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { Errors } from './errors.js';

export function resolveSafe(relPath: string): string {
  const root = config.modelsRoot;
  const raw = (relPath || '').trim();
  if (raw.includes('\0')) throw Errors.validation('路径包含非法字符');
  if (path.isAbsolute(raw)) throw Errors.validation('保存路径必须为相对根目录的路径，不允许使用绝对路径');
  const normalized = path.normalize(raw === '.' ? '' : raw);
  const resolved = path.resolve(root, normalized);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw Errors.validation('保存路径越界：只能保存在配置的模型根目录内');
  }
  return resolved;
}

export function ensureDirWritable(dir: string) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    throw Errors.validation(`目录不可写：${err.message || '权限不足'}`);
  }
}

export function toRelative(abs: string): string {
  const root = config.modelsRoot;
  const rel = path.relative(root, abs);
  return rel === '' ? '.' : rel.split(path.sep).join('/');
}

export function listDirs(relPath: string) {
  const abs = resolveSafe(relPath);
  if (!fs.existsSync(abs)) throw Errors.notFound('目录不存在');
  const stat = fs.statSync(abs);
  if (!stat.isDirectory()) throw Errors.validation('目标路径不是目录');
  let writable = true;
  try {
    fs.accessSync(abs, fs.constants.W_OK);
  } catch {
    writable = false;
  }
  const dirs = fs
    .readdirSync(abs, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => ({ name: e.name, path: toRelative(path.join(abs, e.name)) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { path: toRelative(abs), root: config.modelsRoot, writable, dirs };
}

export function makeSubDir(parentRel: string, name: string) {
  const clean = (name || '').trim();
  if (!clean || clean === '.' || clean === '..' || /[\\/]/.test(clean) || clean.includes('\0')) {
    throw Errors.validation('目录名非法：不能为空，且不能包含 / 或 ..');
  }
  const parentAbs = resolveSafe(parentRel);
  const target = path.resolve(parentAbs, clean);
  if (target !== config.modelsRoot && !target.startsWith(config.modelsRoot + path.sep)) {
    throw Errors.validation('目录越界：只能创建在配置的模型根目录内');
  }
  ensureDirWritable(target);
  return { path: toRelative(target) };
}
