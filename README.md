# RK AI Studio · 瑞芯微 AI 模型部署平台

面向瑞芯微（Rockchip）开发板的一站式 AI 模型部署平台：从**选模型 → 下载校验 → 一键部署 → 实时监控 → 调频 → 对话调试**，全部在浏览器中完成。

当前版本首发适配 **RK3576**，采用「前端 React SPA + 后端 Node/Express + SSH 直连开发板」的轻量架构。真实模式下所有设备操作均由后端通过 SSH/SFTP 执行，不伪造硬件数据；同时提供完整的 Mock 模式，无需开发板即可体验全部界面与交互。

---

## 功能总览

| 模块 | 能力 | 真实模式 | Mock 模式 |
| --- | --- | --- | --- |
| 设备管理 | 多设备增删改查、连接测试、SSH 探测（系统 / NPU 驱动 / RKNN Runtime / 模型 / 任务）、手动覆盖、板端目录浏览 | 支持 | 演示数据 |
| 模型工场 | 已适配 RK3576 预转换 RKLLM 模型目录、魔搭社区直链下载、SHA256 校验、自动登记产物、魔搭自动发现新模型 | 支持 | 演示流程 |
| 一键部署 | 选择设备与产物、8 项部署前检查、五步自动部署（推送模型 → 安装运行时 → 写入配置 → 启动服务 → 健康检查） | 支持 | 演示流程 |
| 运行监控 | 每 2 秒 SSH 采样 CPU / NPU / 内存 / 温度 / 频率并经 WebSocket 推送；CPU0 / CPU4 / NPU / GPU / DDR 五域性能调频与回读校验 | 支持 | 演示动画 |
| 对话调试 | 多会话管理、会话绑定模型、发送前自动切模、板端 `rkllm_server_demo` 文本对话、耗时与 tok/s 展示 | 文本对话支持；VL 图片 / 语音待接入 | 演示回复 |

---

## 支持设备

### 开发板适配状态

| 板型 | 阶段 | 状态 | NPU 算力 | CPU | GPU | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| **RK3576** | 首发 | 已适配 | 6 TOPS（INT8） | 4×Cortex-A72 + 4×Cortex-A53 | Mali-G52 | 下载 → 部署 → 探测 → 监控 → 调频 → 文本对话全链路可用 |
| RK3588 | 后续 | 待适配 | 6 TOPS | 4×Cortex-A76 + 4×Cortex-A55 | — | 预留扩展，当前 UI 置灰展示 |
| RK3568 / RK3566 | 后续 | 待适配 | 1 TOPS | — | — | 预留扩展 |
| RK3562 | 后续 | 待适配 | 入门级 | — | — | 预留扩展 |
| RV1106 / RV1103 | 后续 | 待适配 | 0.5 TOPS | — | — | 视觉类芯片，预留扩展 |

### RK3576 板端环境要求

| 项目 | 要求 |
| --- | --- |
| 系统架构 | `aarch64`，Ubuntu / Debian 类 Linux |
| SSH 账号 | 仅支持 `root` + 密码认证（不支持 sudo 提权） |
| NPU 驱动 | 正常加载，可读取 `/sys/module/rknpu/version` 或 `/sys/kernel/debug/rknpu/version` |
| RKLLM Runtime | 板端已安装 `librkllmrt.so`（如 `/root/rkllm-runtime/Linux/librkllm_api/aarch64/`、`/usr/lib/` 或 `/usr/local/lib/`） |
| Python 环境 | `python3` 可用；缺少 `pip3` / Flask 2.2.2 时部署流程会尝试自动安装（需板端可访问 apt 源与 pip 源） |
| 存储与内存 | 部署前检查要求：可用存储 ≥ 模型大小 × 1.5 + 200 MB；可用内存 ≥ 模型运行需求 + 512 MB |
| 网络 | 运行平台的主机需能访问 `modelscope.cn`（下载模型）以及开发板的 SSH 端口（默认 22） |

> 提示：板端推理服务由部署流程后台启动，**开发板重启后需要重新执行一次部署**（模型未变化时会跳过重复上传，速度较快）。

---

## 已适配模型（种子目录）

以下为 `server/catalog.json` 内置的 RK3576 预转换 RKLLM 文本模型；平台还会从魔搭社区自动发现更多已适配模型（模型工场「刷新目录」、后端启动 15 秒后及每 6 小时自动刷新）。

| 模型 | 参数 | 量化 | 上下文 | 文件大小 | 要求 Runtime | 内存需求 | 适配度 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Qwen2.5-1.5B-Instruct | 1.5B | w4a16 | 4096 | 1.32 GB | ≥ 1.3.1 | 2048 MB | 推荐（已实机验证） |
| Qwen3-0.6B | 0.6B | w4a16 | 1024 | 0.67 GB | ≥ 1.2.4 | 1536 MB | 推荐 |
| Qwen3-1.7B | 1.7B | w4a16 | 4096 | 1.57 GB | ≥ 1.2.4 | 2304 MB | 推荐 |
| Qwen3.5-2B | 2B | w4a16 | 4096 | 2.12 GB | ≥ 1.2.4 | 3072 MB | 可运行 |
| Qwen3-4B-Instruct-2507 | 4B | w4a16 | 4096 | 2.84 GB | ≥ 1.2.4 | 4096 MB | 较吃力（8 GB 内存需关闭其他服务） |
| DeepSeek-R1-Distill-Qwen-1.5B | 1.5B | w4a16 | 未标注 | 1.29 GB | ≥ 1.2.4 | 2048 MB | 可运行（待实测） |

---

## 项目结构

```text
.
├── src/                        # 前端：React 18 + TypeScript + Vite
│   ├── pages/                  # 五大模块页面
│   │   ├── ModelFactory.tsx    # 模型工场
│   │   ├── Deploy.tsx          # 一键部署（预检 + 部署）
│   │   ├── Monitor.tsx         # 运行监控 + 性能调频
│   │   ├── Chat.tsx            # 对话调试
│   │   └── Devices.tsx         # 设备管理
│   ├── components/             # 布局、弹窗、目录选择器、图标等通用组件
│   ├── api/
│   │   ├── client.ts           # 统一请求封装，按模式分流真实 / Mock
│   │   ├── mockAdapter.ts      # 纯静态 Mock 适配器（内存模拟）
│   │   └── types.ts            # 真实与 Mock 共用的数据类型
│   ├── store/AppContext.tsx    # 全局状态：模式、设备、当前设备、任务、WS、Toast
│   ├── styles/                 # 设计系统：tokens.css / base.css / animations.css
│   ├── data/mock.ts            # Mock 模型目录与演示数据
│   └── hooks/useParallax.ts    # 背景视差
├── server/                     # 后端：Node.js + Express + ssh2 + ws
│   ├── index.ts                # REST 路由、任务编排、静态托管、WebSocket
│   ├── ssh.ts                  # SSH 连接、root 校验、设备探测、SFTP 上传、目录浏览
│   ├── monitor.ts              # 2 秒定时采样与推送
│   ├── chat.ts                 # 板端 rkllm_server_demo OpenAI 兼容接口代理与切模
│   ├── tasks.ts                # 异步任务状态机与同设备互斥锁
│   ├── store.ts                # 设备 / 产物 JSON 持久化
│   ├── sessions.ts             # 对话会话持久化
│   ├── crypto.ts               # SSH 密码 AES-256-GCM 加密
│   ├── fsSafe.ts               # 模型根目录内路径校验与目录操作
│   ├── catalog.ts              # 模型目录（种子 + 自动发现合并）
│   ├── discovery.ts            # 魔搭社区自动发现已适配 RK3576 模型
│   ├── catalog.json            # 已适配模型种子清单
│   └── data/                   # 运行时数据：设备、会话、产物、密钥（不提交）
├── rkllm/                      # 瑞芯微 RKLLM 示例与定频脚本（不提交，见下文准备）
├── data/                       # 模型与产物落盘目录（不提交）
├── .env.example                # 环境变量示例
├── REQUIREMENTS.md             # 需求与设计规范（单一需求来源）
├── package.json
└── vite.config.ts              # 开发代理 /api、/ws 到 127.0.0.1:3001
```

**运行形态**

- 开发联调（真实）：`npm run server` + `npm run dev`，Vite 将 `/api`、`/ws` 代理到后端 `3001` 端口。
- 生产单进程（真实）：`npm run build` + `npm start`，Express 同时托管 `dist/`、API 与 WebSocket，访问 `http://127.0.0.1:3001`。
- 纯静态 Mock：`npm run dev:mock` 或 `npm run build:mock`，不依赖后端，可直接静态托管。

---

## 快速开始

### 1. 环境准备

- Node.js 18+（推荐 20 LTS）与 npm
- 一台可 SSH 访问的 RK3576 开发板（仅 Mock 模式不需要）

```bash
git clone https://github.com/adsfsdfasdf56/--.git rk-ai-studio
cd rk-ai-studio
npm install
cp .env.example .env
```

### 2. 先体验 Mock 模式（无需开发板）

```bash
npm run dev:mock
```

打开终端提示的地址（默认 `http://localhost:5173`）即可体验全部页面与演示流程。

### 3. 准备 `rkllm/` 目录（真实模式必需）

`rkllm/` 因体积与许可原因未纳入版本库（已在 `.gitignore` 中排除），真实模式部署与调频依赖以下文件：

```text
rkllm/
├── rkllm_server_demo/
│   └── rkllm_server/
│       └── flask_server.py        # 板端 OpenAI 兼容推理服务，部署时上传到开发板
└── scripts/
    └── fix_freq_rk3576.sh         # RK3576 五域定频脚本
```

请从瑞芯微 RKLLM SDK / 官方示例包中获取上述文件并按此结构放置；也可以将它们放在任意位置，然后在 `.env` 中通过 `RKLLM_SERVER_DEMO_DIR` 和 `FREQ_SCRIPT` 指定路径。

### 4. 启动真实模式（开发联调）

需要同时启动后端与前端两个进程：

```bash
# 终端 1：启动后端（默认 3001 端口，tsx 热重载）
npm run server

# 终端 2：启动前端（Vite 将 /api 与 /ws 代理到后端）
npm run dev
```

打开 `http://localhost:5173`。顶栏会显示当前模式徽章；若后端未启动，真实模式会直接报「无法连接后端服务」，不会自动降级为 Mock。

### 5. 生产构建与启动

```bash
# 真实模式：构建前端 + 启动单进程服务
npm run build
npm start
# 访问 http://127.0.0.1:3001

# Mock 模式：构建纯静态站点
npm run build:mock
npm run preview
```

> 生产部署时请务必在 `.env` 中显式设置 `APP_SECRET`（用于加密设备 SSH 密码）。未设置时会自动生成 `server/data/.secret`，更换或丢失该密钥会导致已保存的密码无法解密。

---

## 基础功能使用流程

### 1. 添加并探测设备

进入「设备管理」→「添加设备」：

- 填写设备名称、IP、SSH 端口（默认 22）、`root` 密码、板端默认模型目录（默认 `/userdata/models`）。
- 保存后点击「测试连接」，再点击「探测」读取系统版本、NPU 驱动、RKNN Runtime、板端模型列表与当前运行任务。
- 探测不到的字段会如实显示「未知」，支持在设备详情中手动覆盖。

### 2. 在模型工场获取模型

进入「模型工场」：

- 从已适配目录中选择模型，点击「获取」，选择服务端保存子目录（位于 `data/models/` 内）。
- 后端从魔搭社区流式下载并校验文件大小与 SHA256，完成后自动登记为「可部署产物」，无需本地转换。
- 若魔搭社区出现新的 RK3576 预转换模型，可点击「刷新目录」手动发现，后端也会定时自动刷新。

### 3. 一键部署到开发板

进入「一键部署」：

- 选择当前设备、部署产物与板端目标目录（支持板端目录浏览器与新建目录）。
- 点击「部署前检查」，等待 8 项检查全部通过：设备在线、板卡型号、系统架构、NPU 驱动、RKNN Runtime 版本、剩余存储、可用内存、模型文件完整性。
- 点击「开始部署」，自动执行五步流程：推送模型（含远端 SHA256 校验）→ 准备 Flask 与 RKLLM Runtime → 写入 `start.sh` / `deploy.json` → 启动 `flask_server.py` → 健康检查 `/v1/models`。
- 每个模型独立落盘到 `<目标目录>/<模型名>/`，板端服务目录默认 `/root/rkllm_server_demo`，服务端口默认 `8080`。

### 4. 运行监控与性能调频

进入「运行监控」：

- 选择设备后，后端每 2 秒通过 SSH 采样一次，经 WebSocket 推送 CPU 各核占用、NPU 占用、内存、温度与各域当前频率；无数据来源的指标（如功耗）显示「未知」。
- 「性能调频」卡片动态读取可用频率，支持 CPU0 / CPU4 / NPU / GPU / DDR 五域分别选择或一键「最高性能」预设，上传脚本执行后逐项回读校验。
- 调频仅运行时生效，开发板重启后恢复默认策略。

### 5. 对话调试

进入「对话调试」：

- 新建会话并绑定一个板端已部署模型，输入消息即可调用板端 `rkllm_server_demo` 的 `/v1/chat/completions` 进行真实推理，页面展示回复耗时、decode 延迟与 tok/s。
- 会话绑定模型与板端当前运行模型不一致时，发送前会自动切模并等待健康检查通过。
- 当前边界：每条消息独立推理，不保留多轮上下文；VL 图片与语音输入暂未接入；会话数据保存在 `server/data/sessions.json`。

---

## 环境变量

配置位于项目根目录 `.env`（可从 `.env.example` 复制），常用项如下：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3001` | 后端监听端口 |
| `API_MODE` | `real` | 后端模式：`real` 真实设备 / `mock` 前端走 Mock 适配器 |
| `MODELS_ROOT` | `./data/models` | 服务端模型落盘根目录（下载路径限制在此目录内） |
| `ARTIFACTS_DIR` | `./data/artifacts` | 产物目录 |
| `DATA_DIR` | `./server/data` | 设备、会话、密钥等持久化目录 |
| `APP_SECRET` | 空 | AES-256-GCM 加密密钥；生产环境必须显式设置 |
| `DEFAULT_MODELS_DIR` | `/userdata/models` | 板端默认模型目录 |
| `FREQ_SCRIPT` | `./rkllm/scripts/fix_freq_rk3576.sh` | 定频脚本路径 |
| `RKLLM_SERVER_DEMO_DIR` | `./rkllm/rkllm_server_demo` | 板端 Flask 服务源码目录 |
| `DEPLOY_PLATFORM` | `rk3576` | 部署目标平台 |
| `DEPLOY_SERVICE_DIR` | `/root/rkllm_server_demo` | 板端服务安装目录 |
| `DEPLOY_SERVER_PORT` | `8080` | 板端推理服务端口 |
| `CHAT_SERVER_PORT` | `8080` | 对话调试访问的板端端口 |
| `CHAT_TIMEOUT_MS` | `180000` | 对话请求超时（毫秒） |
| `CHAT_MAX_NEW_TOKENS` / `CHAT_TEMPERATURE` / `CHAT_TOP_P` | `512` / `0.8` / `0.9` | 默认推理参数 |
| `PIP_INDEX` | 清华源 | 板端安装 Flask 使用的 pip 源 |
| `DEPLOY_HEALTH_TIMEOUT_MS` | `240000` | 部署后等待模型加载的健康检查超时 |

---

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 启动前端开发服务器（真实模式，代理到 3001） |
| `npm run dev:mock` | 启动前端开发服务器（纯 Mock，无需后端） |
| `npm run server` | 启动后端开发服务（tsx watch） |
| `npm start` | 启动后端并托管 `dist/`（生产单进程） |
| `npm run build` | 类型检查并构建真实模式前端到 `dist/` |
| `npm run build:mock` | 构建纯静态 Mock 前端到 `dist/` |
| `npm run preview` | 预览 `dist/` 静态产物 |

---

## 核心 API 一览

所有接口统一返回 `{ code, message, data, requestId, timestamp }`，`code = 0` 表示成功；长耗时操作返回 `taskId`，通过 WebSocket `/ws` 与 `GET /api/tasks/:id` 查询进度和日志。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/meta` | 模式、版本与目录信息 |
| `GET/POST/PUT/DELETE` | `/api/devices` | 设备增删改查 |
| `POST` | `/api/devices/:id/test` / `probe` | 连接测试 / SSH 探测 |
| `GET` | `/api/models/catalog` | 已适配模型目录 |
| `POST` | `/api/models/catalog/refresh` | 从魔搭社区发现新模型 |
| `POST` | `/api/models/download` | 创建魔搭模型下载任务 |
| `GET/DELETE` | `/api/artifacts` | 查询 / 删除模型产物 |
| `GET` | `/api/devices/:id/freq/options` | 读取五域可用频率 |
| `POST` | `/api/devices/:id/freq/apply` | 创建调频任务 |
| `POST` | `/api/devices/:id/precheck` | 创建部署前检查任务 |
| `POST` | `/api/devices/:id/deploy` | 创建部署任务 |
| `GET/POST/PATCH/DELETE` | `/api/devices/:id/sessions`、`/api/sessions/:id` | 对话会话管理 |
| `POST` | `/api/devices/:id/chat` | 板端模型真实对话 |
| `GET/POST` | `/api/tasks/:id`、`/api/tasks/:id/logs`、`/api/tasks/:id/cancel` | 任务状态、日志与取消 |
| WebSocket | `/ws` | 任务进度与监控数据实时推送 |

完整接口契约、错误码与设计约束见 [REQUIREMENTS.md](./REQUIREMENTS.md)。

---

## 安全与已知边界

- **SSH 凭据**：仅支持 `root` 密码登录；密码使用 AES-256-GCM 加密存储于 `server/data/`，API 只返回 `hasPassword`，不回传明文或密文。
- **路径安全**：模型下载路径限制在 `MODELS_ROOT` 内，防路径穿越；板端目录浏览器屏蔽 `/proc`、`/sys`、`/dev`、`/run`。
- **不降级伪装**：真实模式下连接失败、检查未通过、部署失败均返回真实中文错误，不会自动切换为 Mock 成功。
- **单进程内存态**：任务、互斥锁、WebSocket 连接与监控订阅保存在进程内存中，重启后任务清空，不支持多实例横向扩展。
- **无鉴权 / 无 HTTPS**：默认面向可信内网使用，暴露公网前需自行增加登录鉴权与 TLS。
- **未接入能力**：本地模型自动转换、VL 图片输入、语音输入、多轮上下文、断点续传、功耗估算尚未接入，界面会明确提示。
- **其他板型**：当前仅适配 RK3576，RK3588 等板型待后续版本支持。

---

## 相关文档

- [REQUIREMENTS.md](./REQUIREMENTS.md)：产品需求、设计规范、架构说明、接口契约、实机验证记录与阶段规划。
- [.env.example](./.env.example)：全部环境变量示例。
