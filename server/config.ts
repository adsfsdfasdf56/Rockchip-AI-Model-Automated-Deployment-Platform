import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

function loadDotEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const text = fs.readFileSync(envPath, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const key = m[1];
    let val = m[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}
loadDotEnv();

export type ApiMode = 'real' | 'mock';

export const config = {
  port: Number(process.env.PORT || 3001),
  mode: (process.env.API_MODE === 'mock' ? 'mock' : 'real') as ApiMode,
  dataDir: path.resolve(process.env.DATA_DIR || path.join(ROOT_DIR, 'server', 'data')),
  modelsRoot: path.resolve(process.env.MODELS_ROOT || path.join(ROOT_DIR, 'data', 'models')),
  artifactsDir: path.resolve(process.env.ARTIFACTS_DIR || path.join(ROOT_DIR, 'data', 'artifacts')),
  appSecret: process.env.APP_SECRET || '',
  scriptPath: path.resolve(process.env.FREQ_SCRIPT || path.join(ROOT_DIR, 'rkllm', 'scripts', 'fix_freq_rk3576.sh')),
  distDir: path.join(ROOT_DIR, 'dist'),
  // 转换工具链：项目内独立 venv（无需 sudo），toolkit 版本与产物 requiredRuntime 一致
  toolchainDir: path.resolve(process.env.TOOLCHAIN_DIR || path.join(ROOT_DIR, 'server', 'python')),
  rkllmToolkitVersion: process.env.RKLLM_TOOLKIT_VERSION || '1.3.1',
  // 转换资源保护：Swap 不足时进入等待态引导手动开启；参数量超限直接拒绝
  swapRequiredGb: Number(process.env.SWAP_REQUIRED_GB || 20),
  maxConvertParamsB: Number(process.env.MAX_CONVERT_PARAMS_B || 3),
  // 设备探测命令（可通过环境变量覆盖）
  commands: {
    modelsDirDefault: process.env.DEFAULT_MODELS_DIR || '/userdata/models',
    // 注意：rknn_server -v 在板端会常驻运行，不能直接调用，否则探测命令挂起超时
    runtimeVersion: process.env.CMD_RUNTIME_VERSION ||
      "timeout 3 sh -c \"(strings /usr/lib/librknnrt.so 2>/dev/null || strings /usr/lib/aarch64-linux-gnu/librknnrt.so 2>/dev/null || true) | grep -oE 'librknnrt version[: ]+[0-9]+\\.[0-9]+\\.[0-9]+' | head -1\" || true",
    taskMatch: process.env.CMD_TASK_MATCH || 'flask_server|rkllm_server|llm_demo|rknn_server',
  },
  // 板端 rkllm_server_demo（Flask OpenAI 兼容服务）对话参数
  chat: {
    port: Number(process.env.CHAT_SERVER_PORT || 8080),
    timeoutMs: Number(process.env.CHAT_TIMEOUT_MS || 180000),
    maxTokens: Number(process.env.CHAT_MAX_NEW_TOKENS || 512),
    temperature: Number(process.env.CHAT_TEMPERATURE || 0.8),
    topP: Number(process.env.CHAT_TOP_P || 0.9),
  },
  // 自动部署 rkllm_server_demo 到板端（SSH，非 adb）
  deploy: {
    serviceDir: process.env.DEPLOY_SERVICE_DIR || '/root/rkllm_server_demo',
    demoRoot: path.resolve(process.env.RKLLM_SERVER_DEMO_DIR || path.join(ROOT_DIR, 'rkllm', 'rkllm_server_demo')),
    port: Number(process.env.DEPLOY_SERVER_PORT || 8080),
    platform: process.env.DEPLOY_PLATFORM || 'rk3576',
    pipIndex: process.env.PIP_INDEX || 'https://pypi.tuna.tsinghua.edu.cn/simple',
    healthTimeoutMs: Number(process.env.DEPLOY_HEALTH_TIMEOUT_MS || 240000),
    uploadConcurrency: Number(process.env.DEPLOY_UPLOAD_CONCURRENCY || 16),
    chunkSize: Number(process.env.DEPLOY_UPLOAD_CHUNK_SIZE || 32768),
  },
};

for (const dir of [config.dataDir, config.modelsRoot, config.artifactsDir]) {
  fs.mkdirSync(dir, { recursive: true });
}
