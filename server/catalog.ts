import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';

export type CatalogTask = 'LLM' | 'VL' | '语音' | '检测' | '分类';

export interface CatalogModel {
  id: string;
  name: string;
  task: CatalogTask;
  params: string;
  quant: string;
  npuCores?: number;
  contextLength?: number;
  sizeBytes: number;
  fit: '推荐' | '可运行' | '较吃力';
  recommended?: boolean;
  verified?: boolean;
  desc: string;
  tags: string[];
  source: 'modelscope';
  repo: string;
  repoFile: string;
  revision: string;
  sha256: string;
  targetBoard: string;
  requiredRuntime: string;
  memoryRequirementMb: number;
  preConverted: boolean;
  /** 记录该条目来源：seed=内置已验证清单，discovered=魔搭自动发现 */
  origin?: 'seed' | 'discovered';
  discoveredAt?: string;
}

interface CatalogFile {
  version: string;
  board: string;
  source: string;
  note?: string;
  models: CatalogModel[];
}

const catalogFile = fileURLToPath(new URL('./catalog.json', import.meta.url));
const discoveredFile = path.join(config.dataDir, 'catalog-discovered.json');

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`模型目录配置非法：${msg}`);
}

function validateModel(m: CatalogModel, idx: number, seen: Set<string>) {
  const tag = `models[${idx}]${m?.id ? `（${m.id}）` : ''}`;
  assert(m && typeof m === 'object', `${tag} 不是对象`);
  assert(typeof m.id === 'string' && m.id.trim(), `${tag} 缺少 id`);
  assert(!seen.has(m.id), `${tag} id 重复`);
  seen.add(m.id);
  assert(typeof m.name === 'string' && m.name.trim(), `${tag} 缺少 name`);
  assert(['LLM', 'VL', '语音', '检测', '分类'].includes(m.task), `${tag} task 非法`);
  assert(typeof m.params === 'string' && m.params.trim(), `${tag} 缺少 params`);
  assert(typeof m.quant === 'string' && m.quant.trim(), `${tag} 缺少 quant`);
  assert(Number.isInteger(m.sizeBytes) && m.sizeBytes > 0, `${tag} sizeBytes 必须为正整数`);
  assert(['推荐', '可运行', '较吃力'].includes(m.fit), `${tag} fit 非法`);
  assert(typeof m.desc === 'string' && m.desc.trim(), `${tag} 缺少 desc`);
  assert(Array.isArray(m.tags) && m.tags.every((t) => typeof t === 'string'), `${tag} tags 必须为字符串数组`);
  assert(m.source === 'modelscope', `${tag} source 必须为 modelscope`);
  assert(/^[A-Za-z0-9_.\-]+\/[A-Za-z0-9_.\-]+$/.test(m.repo), `${tag} repo 格式应为 owner/repo`);
  assert(typeof m.repoFile === 'string' && m.repoFile && !m.repoFile.startsWith('/') && !m.repoFile.includes('..') && !/\\/.test(m.repoFile), `${tag} repoFile 非法`);
  assert(/^[A-Za-z0-9_.\-/]+$/.test(m.revision), `${tag} revision 非法`);
  assert(/^[0-9a-f]{64}$/.test(m.sha256), `${tag} sha256 必须为 64 位小写十六进制`);
  assert(typeof m.targetBoard === 'string' && m.targetBoard.trim(), `${tag} 缺少 targetBoard`);
  assert(typeof m.requiredRuntime === 'string' && m.requiredRuntime.trim(), `${tag} 缺少 requiredRuntime`);
  assert(Number.isInteger(m.memoryRequirementMb) && m.memoryRequirementMb > 0, `${tag} memoryRequirementMb 必须为正整数`);
  assert(typeof m.preConverted === 'boolean', `${tag} preConverted 必须为布尔值`);
  if (m.contextLength !== undefined) {
    assert(Number.isInteger(m.contextLength) && m.contextLength > 0, `${tag} contextLength 必须为正整数`);
  }
  if (m.npuCores !== undefined) {
    assert(Number.isInteger(m.npuCores) && m.npuCores > 0, `${tag} npuCores 必须为正整数`);
  }
}

function loadCatalog(): CatalogFile {
  let raw: string;
  try {
    raw = fs.readFileSync(catalogFile, 'utf8');
  } catch (e) {
    throw new Error(`读取模型目录 ${catalogFile} 失败：${e instanceof Error ? e.message : String(e)}`);
  }
  let parsed: CatalogFile;
  try {
    parsed = JSON.parse(raw) as CatalogFile;
  } catch (e) {
    throw new Error(`解析模型目录 ${catalogFile} 失败：${e instanceof Error ? e.message : String(e)}`);
  }
  assert(parsed && Array.isArray(parsed.models) && parsed.models.length > 0, 'models 必须为非空数组');
  const seen = new Set<string>();
  parsed.models.forEach((m, i) => validateModel(m, i, seen));
  return parsed;
}

function loadDiscovered(): CatalogModel[] {
  try {
    if (!fs.existsSync(discoveredFile)) return [];
    const parsed = JSON.parse(fs.readFileSync(discoveredFile, 'utf8')) as { models?: CatalogModel[] };
    if (!Array.isArray(parsed.models)) return [];
    const seen = new Set<string>();
    for (const m of parsed.models) {
      try {
        validateModel(m, seen.size, seen);
      } catch {
        // 单条脏数据不影响其余条目
      }
    }
    return parsed.models;
  } catch {
    return [];
  }
}

function saveDiscovered(models: CatalogModel[]) {
  const tmp = `${discoveredFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 'discovered', models }, null, 2), 'utf8');
  fs.renameSync(tmp, discoveredFile);
}

const seed = loadCatalog();

/** 内置已验证清单（种子） */
export const seedModels: CatalogModel[] = seed.models.map((m) => ({ ...m, origin: 'seed' as const }));

/** 魔搭自动发现的模型（持久化） */
let discoveredModels: CatalogModel[] = loadDiscovered();

export const catalogVersion = seed.version;
export const catalogBoard = seed.board;

function mergeModels(): CatalogModel[] {
  const merged = new Map<string, CatalogModel>();
  for (const m of seedModels) merged.set(m.id, m);
  for (const m of discoveredModels) {
    // 同 id 时保留种子条目（已实测，元数据更准确）
    if (!merged.has(m.id)) merged.set(m.id, m);
  }
  return [...merged.values()].sort((a, b) => {
    if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
    return a.sizeBytes - b.sizeBytes;
  });
}

export function getCatalogModels(): CatalogModel[] {
  return mergeModels();
}

const byId = new Map<string, CatalogModel>();
function reindex() {
  byId.clear();
  for (const m of mergeModels()) byId.set(m.id, m);
}
reindex();

export function getCatalogModel(id: string): CatalogModel | undefined {
  return byId.get(id);
}

/** 合并自动发现的新条目并落盘；已存在的条目保持不变 */
export function mergeDiscoveredModels(incoming: CatalogModel[]): { added: CatalogModel[] } {
  const existing = new Map(discoveredModels.map((m) => [m.id, m]));
  const added: CatalogModel[] = [];
  const stamp = new Date().toISOString();
  for (const m of incoming) {
    if (existing.has(m.id)) continue;
    const record: CatalogModel = { ...m, origin: 'discovered', discoveredAt: stamp };
    existing.set(record.id, record);
    added.push(record);
  }
  if (added.length > 0) {
    discoveredModels = [...existing.values()];
    saveDiscovered(discoveredModels);
    reindex();
  }
  return { added };
}
