import https from 'node:https';
import { CatalogModel } from './catalog.js';

const API_HOST = 'www.modelscope.cn';
const UA = 'RK-AI-Studio/0.3';
const TARGET_BOARD = 'RK3576';

/** 板端只支持纯文本 LLM（rkllm_server_demo），需要视觉 rknn 配套的多模态仓库一律排除 */
const EXCLUDED_EXT = ['.rknn'];

export interface DiscoveredCandidate {
  repo: string;
  repoName: string;
  owner: string;
  revision: string;
  model: CatalogModel;
}

export interface DiscoveryResult {
  added: DiscoveredCandidate[];
  unchanged: DiscoveredCandidate[];
  skipped: { repo: string; reason: string }[];
  errors: { repo: string; message: string }[];
}

function requestJson<T>(method: 'GET' | 'PUT', urlPath: string, body?: unknown, timeoutMs = 20000): Promise<T> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body), 'utf8');
    const req = https.request(
      {
        host: API_HOST,
        path: urlPath,
        method,
        headers: {
          'User-Agent': UA,
          Accept: 'application/json',
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if ((res.statusCode || 0) !== 200) {
            reject(new Error(`魔搭接口 HTTP ${res.statusCode}：${text.slice(0, 160)}`));
            return;
          }
          try {
            resolve(JSON.parse(text) as T);
          } catch {
            reject(new Error('魔搭接口返回了无法解析的响应'));
          }
        });
      },
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error('魔搭接口请求超时')));
    req.on('error', (err) => reject(err));
    if (payload) req.write(payload);
    req.end();
  });
}

interface SearchItem { Path?: string; Name?: string; Revision?: string }
interface SearchResponse { Data?: { Model?: { Models?: SearchItem[]; TotalCount?: number } } }
interface RepoFile { Type?: string; Name?: string; Path?: string; Size?: number; Sha256?: string }
interface FilesResponse { Data?: { Files?: RepoFile[] } }
interface RawResponse { Data?: { Content?: string } }

async function searchRepos(keyword: string): Promise<{ owner: string; name: string }[]> {
  const out: { owner: string; name: string }[] = [];
  for (let page = 1; page <= 3; page++) {
    const res = await requestJson<SearchResponse>('PUT', '/api/v1/dolphin/models', {
      PageNumber: page,
      PageSize: 50,
      Name: keyword,
      SortBy: 'Default',
      Target: '',
      SingleCriterion: [],
    });
    const models = res.Data?.Model?.Models || [];
    for (const m of models) {
      const owner = String(m.Path || '').trim();
      const name = String(m.Name || '').trim();
      if (owner && name) out.push({ owner, name });
    }
    if (models.length < 50) break;
  }
  return out;
}

async function listFiles(repo: string, root: string, revision: string): Promise<RepoFile[]> {
  const path = `/api/v1/models/${repo}/repo/files?Revision=${encodeURIComponent(revision)}&Root=${encodeURIComponent(root)}`;
  const res = await requestJson<FilesResponse>('GET', path);
  return res.Data?.Files || [];
}

async function readRaw(repo: string, filePath: string, revision: string): Promise<string> {
  const path = `/api/v1/models/${repo}/repo/raw?Revision=${encodeURIComponent(revision)}&FilePath=${encodeURIComponent(filePath)}`;
  const res = await requestJson<RawResponse>('GET', path);
  return res.Data?.Content || '';
}

/** 解析形如 `| Field | Value |` 的 Markdown 两列表格 */
function parseFieldTable(markdown: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of markdown.split(/\r?\n/)) {
    const m = line.match(/^\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$/);
    if (!m) continue;
    const key = m[1].trim().toLowerCase();
    const val = m[2].trim().replace(/^`|`$/g, '').trim();
    if (!key || key === 'field' || /^-+$/.test(key)) continue;
    if (!map.has(key)) map.set(key, val);
  }
  return map;
}

function parseContext(raw: string): number | undefined {
  const m = raw.match(/(\d{3,6})/);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

function parseParamsB(name: string): number | null {
  const m = name.match(/(\d+(?:\.\d+)?)\s*B\b/i);
  return m ? Number(m[1]) : null;
}

function estimateMemoryMb(sizeBytes: number): number {
  const sizeMb = sizeBytes / 1048576;
  return Math.max(1536, Math.ceil((sizeMb * 1.2 + 512) / 256) * 256);
}

function judgeFit(paramsB: number | null, sizeBytes: number): CatalogModel['fit'] {
  const sizeGb = sizeBytes / 1073741824;
  if (paramsB !== null) {
    if (paramsB <= 1.5 && sizeGb <= 1.8) return '推荐';
    if (paramsB <= 2.5 && sizeGb <= 2.6) return '可运行';
    return '较吃力';
  }
  if (sizeGb <= 1.8) return '推荐';
  if (sizeGb <= 2.6) return '可运行';
  return '较吃力';
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/^rk3576-(llm-)?/, '')
    .replace(/-rk3576(-w4a16)?$/, '')
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** 判定仓库是否为「RK3576 + 纯文本 LLM」的预转换 RKLLM 仓库 */
async function inspectRepo(owner: string, name: string): Promise<DiscoveredCandidate[] | { skip: string }> {
  const repo = `${owner}/${name}`;
  const revision = 'master';
  const rootFiles = await listFiles(repo, '', revision);

  const configDirs = rootFiles
    .filter((f) => f.Type === 'tree' && f.Path)
    .map((f) => String(f.Path));

  const roots = configDirs.length > 0 ? configDirs : [''];
  const out: DiscoveredCandidate[] = [];

  for (const root of roots) {
    const files = root ? await listFiles(repo, root, revision) : rootFiles;
    const rkllmFiles = files.filter((f) => f.Type === 'blob' && String(f.Path || '').toLowerCase().endsWith('.rkllm'));
    if (rkllmFiles.length === 0) continue;
    if (rkllmFiles.length > 1) continue; // 一个配置目录只接受单个 LLM 权重，避免歧义
    const hasExcluded = files.some((f) => EXCLUDED_EXT.some((ext) => String(f.Path || '').toLowerCase().endsWith(ext)));
    if (hasExcluded) continue; // 需要视觉/音频 rknn 配套 → 当前平台不支持

    const modelFile = rkllmFiles[0];
    const filePath = String(modelFile.Path);
    const sizeBytes = Number(modelFile.Size || 0);
    const sha256 = String(modelFile.Sha256 || '').toLowerCase();
    if (!sizeBytes || !/^[0-9a-f]{64}$/.test(sha256)) continue;

    const readmeName = files.find((f) => /(^|\/)readme\.md$/i.test(String(f.Path || '')));
    let fields = new Map<string, string>();
    if (readmeName?.Path) {
      try {
        fields = parseFieldTable(await readRaw(repo, String(readmeName.Path), revision));
      } catch { /* README 缺失时用文件名兜底 */ }
    }
    if (fields.size === 0) {
      try {
        fields = parseFieldTable(await readRaw(repo, 'README.md', revision));
      } catch { /* ignore */ }
    }

    const modelType = (fields.get('model type') || '').toUpperCase();
    if (modelType && modelType !== 'LLM') continue;

    const chips = fields.get('supported chips') || fields.get('chip label') || '';
    if (chips && !/rk3576/i.test(chips)) continue;
    if (!chips && !/rk3576/i.test(repo)) continue;

    const runtime = (fields.get('rkllm runtime version') || '').replace(/^v/i, '').trim();
    if (!/^\d+\.\d+\.\d+$/.test(runtime)) continue; // 没有明确 Runtime 版本要求的仓库不自动接入

    const quant = (fields.get('quantization') || '').toLowerCase();
    const contextLength = parseContext(fields.get('context') || '');
    const npuCores = Number(fields.get('npu cores') || 0) || undefined;
    const displayName = (fields.get('display name') || name).replace(/^RK3576-LLM-/i, '');
    const sourceModel = fields.get('source model') || '';
    const paramsB = parseParamsB(displayName) ?? parseParamsB(name);

    const model: CatalogModel = {
      id: slugify(name),
      name: displayName,
      task: 'LLM',
      params: paramsB !== null ? `${paramsB}B` : '未知',
      quant: quant || '未知',
      ...(npuCores ? { npuCores } : {}),
      ...(contextLength ? { contextLength } : {}),
      sizeBytes,
      fit: judgeFit(paramsB, sizeBytes),
      recommended: false,
      verified: false,
      desc: [
        `自动发现：魔搭社区 ${repo} 预转换 RKLLM 模型`,
        `（${fields.get('quantization') || '未知量化'}、${npuCores ? `${npuCores} NPU 核` : 'NPU 核数未标注'}`,
        contextLength ? `、${contextLength} 上下文` : '',
        `、RKLLM Runtime v${runtime}）`,
        sourceModel ? `，源模型 ${sourceModel}。` : '。',
        '文件名与仓库元数据均指向 RK3576，下载后免转换可直接部署。',
      ].join(''),
      tags: ['RKLLM 预转换', '免转换', '自动发现', ...(quant ? [quant] : [])],
      source: 'modelscope',
      repo,
      repoFile: filePath,
      revision,
      sha256,
      targetBoard: TARGET_BOARD,
      requiredRuntime: runtime,
      memoryRequirementMb: estimateMemoryMb(sizeBytes),
      preConverted: true,
    };
    out.push({ repo, repoName: name, owner, revision, model });
  }

  if (out.length === 0) return { skip: '未找到符合条件的 RK3576 纯文本 LLM 预转换配置' };
  return out;
}

/**
 * 从魔搭社区自动发现「已适配 RK3576 的预转换 RKLLM 文本模型」。
 * 判定依据全部来自仓库自身元数据（Supported Chips / Model Type / Runtime 版本 / 文件扩展名），
 * 不依赖人工维护，也不调用任何 AI 推理。
 */
export async function discoverModels(
  existing: CatalogModel[],
  keywords: string[] = ['RK3576'],
): Promise<DiscoveryResult> {
  const result: DiscoveryResult = { added: [], unchanged: [], skipped: [], errors: [] };
  const seen = new Set<string>();
  const repos: { owner: string; name: string }[] = [];
  for (const kw of keywords) {
    try {
      for (const r of await searchRepos(kw)) {
        const key = `${r.owner}/${r.name}`.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        repos.push(r);
      }
    } catch (e) {
      result.errors.push({ repo: `搜索关键词 ${kw}`, message: e instanceof Error ? e.message : '搜索失败' });
    }
  }

  const byRepoFile = new Map(existing.map((m) => [`${m.repo}::${m.repoFile}`.toLowerCase(), m]));

  for (const r of repos) {
    const repo = `${r.owner}/${r.name}`;
    // 仓库名不含 RK3576 的一律不看：魔搭全文检索会命中大量无关模型
    if (!/rk3576/i.test(r.name)) {
      result.skipped.push({ repo, reason: '仓库名不含 RK3576 标识' });
      continue;
    }
    try {
      const found = await inspectRepo(r.owner, r.name);
      if (!Array.isArray(found)) {
        result.skipped.push({ repo, reason: found.skip });
        continue;
      }
      for (const cand of found) {
        const key = `${cand.repo}::${cand.model.repoFile}`.toLowerCase();
        const prev = byRepoFile.get(key);
        if (prev) {
          result.unchanged.push(cand);
          continue;
        }
        result.added.push(cand);
      }
    } catch (e) {
      result.errors.push({ repo, message: e instanceof Error ? e.message : '仓库探测失败' });
    }
  }

  return result;
}
