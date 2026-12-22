export type ApiMode = 'real' | 'mock';

export interface ApiEnvelope<T> {
  code: number;
  message: string;
  data: T;
  requestId: string;
  timestamp: string;
}

export type TaskType = 'download' | 'freq-apply' | 'precheck' | 'deploy';
/** waiting = 需要用户在终端手动执行命令后继续；canceled = 用户主动取消 */
export type TaskStatus = 'pending' | 'running' | 'waiting' | 'completed' | 'failed' | 'canceled';
export type TaskStepStatus = 'pending' | 'running' | 'waiting' | 'success' | 'failed' | 'skipped' | 'not_implemented';

export interface TaskLog {
  time: string;
  level: 'info' | 'success' | 'warn' | 'error';
  text: string;
}

export interface TaskStep {
  key: string;
  label: string;
  status: TaskStepStatus;
  detail?: string;
}

/** 需要用户手动介入的操作（root 命令只在终端执行，网页不收集密码） */
export interface TaskActionRequired {
  kind: 'swap';
  commands: string[];
  note: string;
  canSkip: boolean;
}

export interface TaskInfo {
  id: string;
  type: TaskType;
  deviceId?: string;
  status: TaskStatus;
  progress: number;
  message: string;
  logs: TaskLog[];
  result?: unknown;
  error?: { code: number; message: string };
  steps?: TaskStep[];
  progressDetail?: string;
  actionRequired?: TaskActionRequired;
  cancelable?: boolean;
  createdAt: string;
  updatedAt: string;
}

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

export interface DeviceOverrides {
  os?: string;
  npuDriver?: string;
  rknnRuntime?: string;
  models?: string[];
  currentTasks?: string[];
}

export interface PrecheckItem {
  key: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface LastPrecheck {
  taskId: string;
  artifactId: string;
  at: string;
  passed: boolean;
  checks: PrecheckItem[];
}

export interface DeviceDisplay {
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
}

export interface Device {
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
  display: DeviceDisplay;
}

export interface DeviceInput {
  name: string;
  ip: string;
  port: number;
  username: string;
  password?: string;
  note?: string;
  modelsDir?: string;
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
  contextLength?: number;
  createdAt: string;
  demo: boolean;
  sourceRepo?: string;
  sourceFile?: string;
}

export interface FreqDomain {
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

export interface FreqResultItem {
  key: string;
  label: string;
  requested: number;
  actual: number | null;
  success: boolean;
  message: string;
}

export interface MonitorSample {
  time: string;
  cpu: number | null;
  cores: (number | null)[];
  npu: number | null;
  mem: number | null;
  memUsedMb: number | null;
  memTotalMb: number | null;
  temp: number | null;
  power: number | null;
  freqs: { cpu0: number | null; cpu4: number | null; npu: number | null; gpu: number | null; ddr: number | null };
  uptimeSec: number | null;
}

export interface DirList {
  path: string;
  root: string;
  writable: boolean;
  dirs: { name: string; path: string }[];
}

export interface MetaInfo {
  mode: ApiMode;
  version: string;
  modelsRoot: string;
  artifactsDir: string;
  defaultModelsDir: string;
}

export interface PrecheckResult {
  passed: boolean;
  checks: PrecheckItem[];
  artifactId: string;
  remoteDir: string;
}

export interface DeployStep {
  key: string;
  label: string;
  status: TaskStepStatus;
  detail: string;
}

export interface DeployResult {
  upload: { ok: boolean; remotePath?: string; expectedSha256?: string; remoteSha256?: string | null };
  service?: {
    serviceDir: string;
    srvDir: string;
    script: string;
    logFile: string;
    port: number;
    modelId: string;
    url: string;
  };
  steps: DeployStep[];
  note?: string;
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

export interface DownloadResult {
  demo: boolean;
  modelId: string;
  modelName: string;
  fileName?: string;
  filePath: string;
  absPath?: string;
  manifestPath?: string | null;
  actualSizeBytes: number;
  declaredSizeBytes: number | null;
  sha256: string;
  source?: string;
  artifact?: Artifact;
  repo?: string;
  repoFile?: string;
  revision?: string;
  url?: string;
}

export type CatalogTask = 'LLM' | 'VL' | '语音' | '检测' | '分类';

/** 已适配 RK3576 的模型条目（后端目录：种子 + 魔搭自动发现） */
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
  origin?: 'seed' | 'discovered';
  discoveredAt?: string;
}

export interface CatalogRefreshResult {
  added: CatalogModel[];
  addedCount: number;
  unchangedCount: number;
  skipped: { repo: string; reason: string }[];
  errors: { repo: string; message: string }[];
  total: number;
}

/** 板端目录条目（SSH 浏览） */
export interface RemoteDirEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  sizeBytes: number;
  writable: boolean;
  modifiedAt: number | null;
}

export interface RemoteDirListing {
  path: string;
  parent: string | null;
  entries: RemoteDirEntry[];
  via: 'sftp' | 'exec';
}

/** 板端已部署模型 */
export interface Deployment {
  artifactId: string;
  modelId: string;
  name: string;
  modelDir: string;
  modelPath: string;
  startScript: string;
  deployedAt: string;
}

/** 对话会话（后端持久化） */
export interface ChatSession {
  id: string;
  deviceId: string;
  title: string;
  modelId: string;
  modelName: string;
  modelType: 'llm' | 'vl' | 'voice';
  modelFile: string | null;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}
