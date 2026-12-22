# 瑞芯微 AI 模型部署平台 · 需求与设计规范

> 状态：Phase 1 — 真实轻量后端 + 前端联调阶段  
> 更新日期：2026-12-22  
> 本文档是本项目后续开发的**单一需求来源**（Single Source of Truth），任何新开发前请先阅读本文档；每完成一个功能模块须同步更新对应章节的「功能适配状态」与文首总览。

---

## 0. 开发原则（强制约束）

1. **Mock 与真实模式必须能够平滑切换**：当前阶段允许使用 Mock 数据/演示流程，但所有 Mock 功能必须按未来真实接口设计，共用同一套数据结构与业务分层，不得建立与真实实现完全独立的业务逻辑。
2. **所有真实设备操作必须经过后端**：前端只负责交互与展示；SSH 连接、文件读写、Shell 命令、部署、调频、模型推理全部由后端执行，前端不得直接操作设备。
3. **所有功能必须围绕 RK3576 实际运行环境设计**：不得为让 UI 显示成功而虚构硬件信息、驱动版本、NPU 使用率或模型运行结果；无法获取的数据必须明确标记为「未知」。
4. **真实模式失败不得降级伪装**：真实模式下的接口/任务失败必须向用户展示真实错误（中文），**绝不允许**自动伪装成 Mock 成功。

---

## 功能适配总览

| 模块 | 功能点总数 | ✅ 已完成 | 🟡 部分完成 | 🔵 进行中 | ⏳ 未开始 | ❌ 阻塞 |
| --- | --- | --- | --- | --- | --- | --- |
| 全局框架与模式切换 | 5 | 5 | 0 | 0 | 0 | 0 |
| 设备管理（新增） | 6 | 6 | 0 | 0 | 0 | 0 |
| 模型工场 | 6 | 5 | 1 | 0 | 0 | 0 |
| 一键部署 | 6 | 6 | 0 | 0 | 0 | 0 |
| 运行监控与性能调频 | 6 | 6 | 0 | 0 | 0 | 0 |
| 对话调试 | 5 | 4 | 1 | 0 | 0 | 0 |
| 视觉与主题 | 4 | 4 | 0 | 0 | 0 | 0 |
| 后端 API 与任务系统 | 6 | 6 | 0 | 0 | 0 | 0 |

> 状态图例：✅ 已完成（绿） · 🟡 部分完成（黄） · 🔵 进行中（蓝） · ⏳ 未开始（灰） · ❌ 阻塞（红）
>
> 说明：🟡 仅用于「真实模式下超出当前阶段范围、已明确给出未接入提示而非伪造」的功能点。

---

## 1. 产品定位与核心需求

面向瑞芯微（Rockchip）开发板的 AI 模型一站式开发平台，帮助开发者快速完成
「选模型 → 转 RKNN → 部署上板 → 监控运行 → 对话调试」全流程。

五大核心能力（用户原始需求 + 本轮补充）：

1. **模型工场**：提供面板下载魔搭社区（ModelScope）模型，并针对不同开发板型号提供参考选择的模型，提供一键转换到 RK 平台可部署模型文件（RKNN）的面板；下载时用户可自定义服务端保存路径。
2. **一键部署**：一键把 AI 模型部署到瑞芯微开发板；部署前必须通过 8 项自动检查。
3. **实时监控**：可视化展示开发板运行状态与 CPU、NPU、内存等关键资源占用指标，并提供 CPU / NPU / GPU / DDR 性能调频能力。
4. **对话调试**：自动化部署完成后，可通过对话框与模型实时交流；不同模型支持的格式不同——VL 模型支持一键上传图片，语音模型支持音频输入。
5. **设备管理**：支持多设备独立管理（设备 ID、IP、SSH 配置、系统版本、NPU 驱动版本、RKNN Runtime 版本、已部署模型列表、当前运行任务）。

### 1.1 功能适配状态

| 功能点 | 实现方式 | 状态 | 备注与验收依据 |
| --- | --- | --- | --- |
| 五大核心模块信息架构 | 真实 | ✅ 已完成 | 侧边栏 5 个一级模块 + 顶栏全局设备切换 |
| 单一需求来源文档与状态表 | 真实 | ✅ 已完成 | 本文件各章节含状态表，完成一项更新一项 |
| 真实轻量后端（Node + Express + ssh2） | 真实 | ✅ 已完成 | `server/` 与前端同仓库，默认端口 3001 |
| 真实模式不降级 Mock | 真实 | ✅ 已完成 | `API_MODE=real` 时任何失败返回真实中文错误，不自动切换 |
| 架构方案文档化 | 文档 | ✅ 已完成 | 第 5 章新增架构总览、前后端联动、运行形态与架构边界 |

---

## 2. 已确认的关键决策（2026-12-21 需求对齐结果）

| 编号 | 决策项 | 结论 |
| --- | --- | --- |
| Q1 | 后端形态 | 真实轻量后端 **Node.js + Express + ssh2**；纯静态预览可用 Mock 模式构建 |
| Q2 | 文档状态表 | 各模块标题下加状态表：`功能点｜实现方式(真实/Mock)｜状态｜备注与验收依据`；状态：✅已完成 / 🟡部分完成 / 🔵进行中 / ⏳未开始 / ❌阻塞；文首总览 |
| Q3 | 设备管理入口 | 侧边栏新增第 5 个一级模块「设备管理」，支持增删改查、连接测试、完整字段、手动覆盖；顶栏保留当前设备切换 |
| Q4 | 设备 ID 与 SSH 认证 | 自动生成 `rk3576-xxxx`（备注名可改）；**SSH 仅支持密码认证**；Q21：**仅允许 root 账号登录**，非 root 直接返回中文权限不足错误（不做 sudo 提权） |
| Q5 | 模型保存路径 | 服务端落盘；默认根目录 `<项目>/data/models/`；单次下载可自定义子路径；自动创建目录、校验可写、防路径穿越；同名冲突弹窗选择覆盖或重命名 |
| Q6 | 性能调频 | 监控页新增「性能调频」卡片；覆盖 CPU policy0 / policy4、NPU、GPU、DDR 五域；选项动态读取 `available_frequencies`；保留 cpuidle state1 关闭；提供「最高性能」预设；仅运行时生效（重启失效）；改造 `fix_freq_rk3576.sh` 增加可选参数并保留无参默认行为；确认后上传执行、回读 `cur_freq` 校验、逐项返回成功/失败 |
| Q7 | 部署前检查 | 部署页新增独立「部署前检查」卡片，8 项全部通过才启用「开始部署」，不可跳过、可重检；默认阈值见 3.3；失败时网页右下角弹出中文 Toast |
| Q8 | 后端部署形态 | 同仓库 `server/`（TypeScript + Express + ssh2），端口 3001；开发时 Vite proxy `/api` 与 `/ws`；生产 `npm start` 同进程托管 `dist` + API；纯静态以 Mock 模式构建；真实失败绝不降级 Mock |
| Q9 | 下载真实边界 | 下载保持演示流程，但后端真实按所选路径创建目录并写入占位文件与元数据清单（含 SHA256、大小）；真实魔搭下载留待 P2 |
| Q10 | 路径选择器 | 限定在配置根目录内；提供目录浏览弹窗 + 路径输入框 + 新建子目录；拒绝越界路径；冲突弹窗 |
| Q11 | 设备探测项 | 系统版本 `uname -srm` + `/etc/os-release`；NPU 驱动 `/sys/module/rknpu/version` 或 `/sys/kernel/debug/rknpu/version`；RKNN Runtime 探测板端 `librknnrt.so` / `rknn_server` 版本；模型列表扫描板端目录（默认 `/userdata/models`，可配置）；当前任务匹配 `rkllm_server` / `llm_demo` 等进程；Runtime 匹配 = 板端版本 ≥ 模型产物要求版本，探测不到判失败；探测命令后端可配置 |
| Q12 | 当前设备语义 | 顶栏全局当前设备并记忆；所有模块作用于当前设备；同设备操作单锁互斥，不同设备可并行 |
| Q13 | 转换产物列表 | 全局维护「已转换模型产物列表」（产物路径 / 大小 / SHA256 / 目标板型 / 所需 Runtime 版本）；模型工场转换完成写入；部署页选择产物；完整性校验针对该产物 |
| Q14 | API 契约与原则 | 见第 0 章与第 6 章：统一请求/响应结构、统一错误码与中文错误消息、异步任务返回 taskId、任务状态/进度/日志查询、Mock 与真实结构一致、不返回 SSH 明文密码等敏感凭据、监控与日志使用 WebSocket 实时推送 |
| Q15 | 运行模式 | 由配置决定：`API_MODE=real|mock`，默认 `real`；纯静态以 `VITE_API_MODE=mock` 构建；顶栏显示模式徽章；无页面即时切换；真实模式不自动降级 |
| Q16 | 真实监控采集 | 本次实现：后端 SSH 定时采样 `/proc/stat`、`/proc/meminfo`、`/sys/kernel/debug/rknpu/load`、thermal、cpufreq/devfreq 当前频率，WebSocket 推送，周期 2s；读不到标「未知」；Mock 模式保留演示动画 |
| Q17 | 真实部署边界 | 真实模式部署仅真实执行「推送模型文件到板端并校验 SHA256」，后续步骤显示「未接入（待 P3 实现）」并结束任务，不伪造成功/延迟数据 |
| Q18 | 真实聊天接入（2026-12-22 更新） | 真实模式通过 SSH 常驻运行板端 `multimodal_model_demo` 进程实现真实推理：文本对话直接输入；VL 图片上传到板端后以图片模式重启进程并携带 `<image>`；语音暂未接入并给出中文提示；Mock 模式保持可交互演示。原「禁用发送」边界作废 |
| Q19 | 设备持久化与密钥 | 设备保存于 `server/data/devices.json`；SSH 密码 AES-256-GCM 加密；密钥来自 `APP_SECRET` 或自动生成 `0600` 权限密钥文件；API 只返回 `hasPassword` |
| Q20 | 异步任务 | 下载 / 调频 / 部署前检查 / 部署均为异步任务（taskId）；WebSocket（`ws` 库，路径 `/ws`）推送 + 断线重连 + REST 轮询兜底；任务内存保留最近 50 条，重启清空 |
| Q21 | SSH 账号限制 | 仅支持 root 账号 SSH 登录；非 root 返回中文权限不足错误 |

### 2.1 P2 决策（2026-12-22 · RK3576 模型自动化适配）

| 编号 | 决策项 | 结论 |
| --- | --- | --- |
| Q22 | 自动化边界 | 只覆盖「已预转换为 RKLLM 且适配 RK3576」的模型；点一下即全自动闭环（拉取 → SHA256 校验 → 解析元数据 → 登记产物 → 可立即部署），不做本地转换 |
| Q23 | 模型目录来源 | `server/catalog.json` 种子 + 魔搭社区自动发现；发现结果落到 `server/data/catalog-discovered.json`，与种子合并（同 id 保留种子） |
| Q24 | 转换入口 | 下线：`server/convert.ts` 与 `POST /api/artifacts/convert` 删除，`TaskType` 去掉 `convert` |
| Q25 | 下载约束 | `POST /api/models/download` 仅接受目录内模型，未命中返回 `42201`（提示先刷新目录） |
| Q26 | 目录刷新 | 模型工场提供「刷新目录」按钮手动触发；后端另有 6 小时定时刷新与启动 15 秒后首次刷新兜底 |
| Q27 | 目录判定 | 仓库名含 `rk3576`；配置子目录只接受**单个** `.rkllm`；含 `.rknn` 跳过；`Model Type` 非 LLM 跳过；`Supported Chips` 不含 rk3576 跳过；`RKLLM Runtime Version` 须为 `x.y.z`；元数据取自仓库 README 表格 |
| Q28 | 会话持久化 | 会话存 `server/data/sessions.json`（原子写），字段含绑定模型、模型文件名、消息数；「新建会话」真正落库，「清空当前对话」仅重置消息 |
| Q29 | 会话模型信息更新 | 会话列表模型信息来自后端 `modelName` / `modelFile`，发送后回写；不再是前端静态常量 |
| Q30 | 会话切模 | 会话绑定模型与板端运行模型不一致时，发送前自动 SSH 切模（`pkill` → `setsid bash <modelDir>/start.sh` → 轮询 `/v1/models` 比对模型 id）；健康检查通过才放行，失败即停并返回中文错误 |
| Q31 | 板端部署位置 | UI 提供板端目录浏览器（SFTP `readdir` 优先，`exec ls` 降级），支持上级/刷新/新建目录；`path` 必须绝对路径，屏蔽 `/proc` `/sys` `/dev` `/run` 伪文件系统，标注只读目录 |
| Q32 | 传输方式 | 沿用 `ssh2` SFTP `fastPut` 流式上传，不引入 scp 类外部工具 |
| Q33 | 部署落盘结构 | 每个模型落到 `<目标目录>/<模型名>/` 独立子目录，内含模型文件、`start.sh`、`deploy.json`；同时同步 `${serviceDir}/start_server.sh` 便于人工排查 |
| Q34 | 默认目录记忆 | 部署成功后把本次目标目录写回设备 `modelsDir`，下次部署默认沿用 |
| Q35 | 会话接口 | `GET/POST /api/devices/:id/sessions`、`PATCH/DELETE /api/sessions/:id`、`GET /api/devices/:id/deployments` |
| Q36 | 前端联动范围 | 模型工场、一键部署、对话调试三模块全量改造；Mock 与真实共用同一数据结构 |

---

## 3. 信息架构与页面需求

### 3.1 全局布局

```
┌──────────────────────────────────────────────────────────────┐
│ 顶栏：Logo · 全局搜索 · 当前设备切换 · 模式徽章(真实/Mock) · 设备在线 · 主题切换 │
├────────┬─────────────────────────────────────────────────────┤
│ 侧边栏  │                                                     │
│ ① 模型工场                                                  │
│ ② 一键部署          页面内容区（玻璃卡片 + 视差背景）              │
│ ③ 运行监控                                                  │
│ ④ 对话调试                                                  │
│ ⑤ 设备管理                                                  │
└────────┴─────────────────────────────────────────────────────┘
```

**本模块功能适配状态**

| 功能点 | 实现方式 | 状态 | 备注与验收依据 |
| --- | --- | --- | --- |
| 5 个一级模块侧边栏与 HashRouter 路由 | 真实 | ✅ 已完成 | `#/factory` `#/deploy` `#/monitor` `#/chat` `#/devices` |
| 顶栏当前设备切换与 localStorage 记忆 | 真实 | ✅ 已完成 | 所有模块读取全局当前设备；无设备时引导去设备管理 |
| 模式徽章（真实 / Mock） | 真实 | ✅ 已完成 | 来自 `/api/meta` 或构建变量，不允许页面内即时切换 |
| 全局 Toast（右下角中文提示） | 真实 | ✅ 已完成 | 预检失败、真实错误、任务结果统一使用 |

### 3.2 模块一：模型工场（Model Factory）

- **模型浏览区**：魔搭社区模型卡片列表（模型名、任务类型、参数量、量化精度、下载量、适配标记），支持搜索与筛选（LLM / VL / 语音 / 检测 / 分类）。
- **板型推荐面板**：针对当前板型 RK3576 展示推荐模型与推荐理由（依据 NPU 算力 6 TOPS 与内存约束），可一键应用推荐筛选。
- **模型详情抽屉**：选中模型展示详细信息与「下载」按钮。
- **下载与保存路径（新增）**：
  - 服务端根目录默认 `<项目>/data/models/`，可在 `.env` 通过 `MODELS_ROOT` 覆盖。
  - 下载面板提供「保存路径」输入框与「浏览目录」按钮；目录浏览弹窗仅展示根目录内目录，可进入子目录、新建子目录、选定当前目录。
  - 路径前后端双重校验：拒绝绝对路径越界、`..`、符号链接逃逸；不可写时返回中文错误。
  - 文件名冲突时后端返回 `40901`，前端弹窗选择「覆盖」或「重命名」后重试。
  - 下载为异步任务：仅支持「已适配目录」内的模型（未命中返回 `42201` 并提示先刷新目录）。下载参数全部取自目录元数据（`repo` / `repoFile` / `revision` / `sha256` / `sizeBytes` / `targetBoard` / `requiredRuntime` / `memoryRequirementMb`），后端按魔搭直链真实下载到 `<file>.part`，边写边计算 SHA256，完成后校验大小与 SHA256 并重命名为正式模型文件，同时自动登记为 RKLLM 预转换产物（`demo: false`，含 `sourceRepo` / `sourceFile`）；失败删除临时文件并返回中文错误。
- **已适配模型目录（新增）**：目录来源为 `server/catalog.json` 种子 + 魔搭社区自动发现（`POST /api/models/catalog/refresh`，另有 6 小时定时与启动 15 秒后首次刷新兜底）。只展示已适配 RK3576 的预转换 RKLLM 模型，判定依据全部取自仓库自身 README 表格（`Supported Chips` 含 rk3576、`Model Type` 为 LLM、配置子目录内单个 `.rkllm`、`RKLLM Runtime Version` 为 `x.y.z`）。
- **一键转换 RKNN 面板**：已下线（见 2.1 Q24），本地原始模型自动转换暂不在本轮范围。

**本模块功能适配状态**

| 功能点 | 实现方式 | 状态 | 备注与验收依据 |
| --- | --- | --- | --- |
| 模型浏览、筛选、详情抽屉 | 真实（后端目录：种子 + 魔搭自动发现） | ✅ 已完成 | `GET /api/models/catalog` 真实返回；「刷新目录」触发 `POST /api/models/catalog/refresh`，实测返回「未发现新的已适配模型」并列出跳过原因 |
| 下载自定义保存路径 + 目录浏览弹窗 | 真实 | ✅ 已完成 | 后端真实建目录并落盘，防路径穿越 |
| 同名冲突弹窗（覆盖 / 重命名） | 真实 | ✅ 已完成 | 后端 40901 返回冲突信息，前端弹窗确认后重试 |
| 下载异步任务与进度 | 真实 | ✅ 已完成 | taskId + WS 推送 + REST 轮询兜底 |
| 真实魔搭社区下载 | 真实 | ✅ 已完成 | 2026-12-22 实机：下载 `RKNNAI/RK3576-LLM-Qwen2.5-1.5B-Instruct` 预转换 RKLLM（1.35 GB），直链流式下载 + SHA256 校验通过并自动入库产物 `art_17bade3e` |
| 一键转换 RKNN 与产物入库 | 已下线 | ❌ 已下线 | 转换入口删除（`server/convert.ts` 与 `POST /api/artifacts/convert`），改为只使用已预转换 RKLLM 模型 |
| 已适配目录自动刷新 | 真实 | ✅ 已完成 | 手动按钮 + 后端 6 小时定时 + 启动 15 秒后首次刷新 |

### 3.3 模块二：一键部署（Deploy）

- **设备连接状态卡片**：展示当前设备的 ID、名称、IP、SSH 端口/账号、系统版本、NPU 驱动、RKNN Runtime、已部署模型、当前任务、探测时间；提供「测试连接」「重新探测」；离线展示带时间戳缓存，支持在设备管理中手动覆盖。
- **部署产物选择**：从全局「已转换模型产物列表」选择产物；显示产物大小、SHA256、目标板型、所需 Runtime 版本；无产物时提示先去模型工场转换。
- **部署前检查卡片（新增，独立）**：8 项检查全部通过才启用「开始部署」，不可跳过，可重新检查：
  1. 设备是否在线（SSH 连通）
  2. 开发板型号是否匹配（`/proc/device-tree/compatible` 含 `rk3576`）
  3. 系统架构是否兼容（`uname -m` 为 `aarch64`）
  4. NPU 驱动是否正常（驱动版本节点存在且非空）
  5. RKNN Runtime 是否匹配（板端 Runtime 版本 ≥ 产物所需版本；探测不到判失败）
  6. 剩余存储空间是否足够（目标目录可用空间 ≥ 产物大小 × 1.5 + 200 MB）
  7. 内存是否满足运行要求（MemAvailable ≥ 模型运行内存需求 + 512 MB，默认需求 1024 MB）
  8. 模型文件是否完整（产物本地存在，大小与 SHA256 与产物记录一致）
  - 失败项在网页右下角弹出中文 Toast，同时在卡片内展示每项证据与失败原因。
- **板端部署位置选择（新增）**：部署卡片内提供「浏览板端目录」弹窗，通过 SSH 浏览开发板文件系统（SFTP `readdir` 优先，失败降级 `exec ls -la`），支持上级目录、刷新、在当前目录新建子目录；路径必须为绝对路径，`/proc`、`/sys`、`/dev`、`/run` 等系统伪文件系统被屏蔽，只读目录标注「只读」。
- **部署流水线（真实全流程，2026-12-22）**：`推送模型 → 安装运行时 → 写入配置 → 启动服务 → 健康检查`，五步均由后端经 SSH 自动完成并逐项回传状态：
  1. 推送模型：模型落在 `<目标目录>/<模型名>/` 独立子目录；目标目录已存在同大小文件时先 `sha256sum` 比对，一致则跳过上传；否则 SFTP 流式上传并再次远端 `sha256sum` 校验。
  2. 安装运行时：检测板端 Flask（缺失时自动安装 `flask==2.2.2` / `Werkzeug==2.2.2`，兼容 pip 不支持 `--break-system-packages` 的情况）；上传本地 `rkllm/rkllm_server_demo/rkllm_server/flask_server.py` 与调频脚本到 `/root/rkllm_server_demo/rkllm_server/`；查找板端 `librkllmrt.so` 并复制到 `rkllm_server/lib/librkllmrt.so`。
  3. 写入配置：在模型子目录生成专属 `start.sh` 与 `deploy.json`，并同步 `/root/rkllm_server_demo/start_server.sh`（`--rkllm_model_path <远端模型> --target_platform rk3576`）。
  4. 启动服务：结束旧 `flask_server.py` 进程后以 `setsid` 后台启动，日志写入 `/root/rkllm_server_demo/server.log`，确认进程存活。
  5. 健康检查：最长 240 秒轮询板端 `http://127.0.0.1:8080/v1/models`，解析模型 ID；进程退出或超时均附日志尾部并返回中文错误。成功后更新设备 `modelsDir`（记住本次目标目录）、探测缓存并登记 `deployments`。
  - 不再使用板端旧部署的 `/root/Qwen/qwen3-vl-2b-rk3576` 模型与 `/root/Qwen/demo_Linux_aarch64` 多模态 demo。
- **部署日志面板**：终端风格日志滚动输出，来自后端任务日志（WS 实时 + REST 查询）。
- **完成态**：展示实际完成情况；Mock 模式可跳转对话调试。

**本模块功能适配状态**

| 功能点 | 实现方式 | 状态 | 备注与验收依据 |
| --- | --- | --- | --- |
| 当前设备信息与连接测试 / 探测 | 真实 | ✅ 已完成 | 复用设备管理探测结果；离线展示带时间戳缓存 |
| 部署产物选择与校验 | 真实 | ✅ 已完成 | 来自 `/api/artifacts`，完整性检查针对产物 SHA256 |
| 部署前检查 8 项（异步任务） | 真实 | ✅ 已完成 | 全通过才允许部署；失败中文 Toast，逐项证据可见；2026-12-22 实机 8 项全通过（task_0352e5c98fa1） |
| 部署推送模型并远端校验 SHA256 | 真实 | ✅ 已完成 | 真实 SFTP 流式上传 1.35 GB 模型 + 远端 `sha256sum` 比对；已存在同大小文件时校验后跳过上传；2026-12-22 实机通过 |
| 安装运行时 / 写入配置 / 启动服务 / 健康检查 | 真实 | ✅ 已完成 | 2026-12-22 实机 5 步流水线全部成功：Flask 就绪、Runtime 部署、启动脚本写入、服务后台启动、`/v1/models` 返回 `Qwen2.5-1.5B-Instruct_w4a16_rk3576` |
| 部署日志与任务进度 | 真实 | ✅ 已完成 | 后端任务系统 + WS 推送 + 轮询兜底 |
| 板端部署目录自定义（目录浏览器 + 新建目录） | 真实 | ✅ 已完成 | 2026-12-22：新增 `GET/POST /api/devices/:id/fs/*`；前端「浏览板端目录」弹窗可进入子目录、上级、刷新、新建目录；绝对路径校验与伪文件系统屏蔽生效（`/proc` 返回 42201） |
| 每模型独立子目录与专属 start.sh | 真实 | ✅ 已完成 | 模型落在 `<目标目录>/<模型名>/`，含 `start.sh` 与 `deploy.json`，供对话调试按模型切换 |
| 部署后记住目标目录为默认 | 真实 | ✅ 已完成 | 部署成功写回设备 `modelsDir`，下次部署默认沿用 |

### 3.4 模块三：运行监控（Monitor）

- **关键指标卡**：CPU / NPU / 内存 / 温度 / 功耗（功耗无法获取时显示「未知」）；每卡含当前值 + 趋势线。
- **真实监控采集**：后端通过 SSH 每 2 秒采样 `/proc/stat`、`/proc/meminfo`、`/sys/kernel/debug/rknpu/load`、thermal、cpufreq/devfreq 当前频率，经 WebSocket `/ws` 推送；某项读取失败该字段为 `null`，前端显示「未知」。Mock 模式保留演示动画并明确标注 Mock。
- **主图表区**：实时折线 / 面积图；真实模式下由采样数据驱动。
- **NPU 详情 / 设备信息侧栏**：展示真实探测信息与当前频率；未知项显示「未知」。
- **性能调频卡片（新增）**：
  - 覆盖 5 个域：CPU policy0（小核簇）、CPU policy4（大核簇）、NPU（`/sys/class/devfreq/27700000.npu`）、GPU（`/sys/class/devfreq/27800000.gpu`）、DDR（`/sys/class/devfreq/dmc`）。
  - 选项动态读取各节点 `available_frequencies`；节点缺失或读取失败时该域显示不可用/未知，不伪造选项。
  - 保留 `cpuidle state1` 关闭逻辑（与原 `fix_freq_rk3576.sh` 一致）。
  - 提供「最高性能」预设（各域选择最高可用频率）。
  - 说明「仅运行时生效，重启后失效」。
  - 点击确认后创建异步任务：后端上传改造后的 `fix_freq_rk3576.sh` 到板端执行，随后逐域回读 `cur_freq` / `scaling_cur_freq` 校验，逐项返回成功/失败与原因，右下角中文 Toast 汇总。
  - `fix_freq_rk3576.sh` 支持可选参数（`--cpu0= --cpu4= --npu= --gpu= --ddr=`），无参数时保持原有默认行为。

**本模块功能适配状态**

| 功能点 | 实现方式 | 状态 | 备注与验收依据 |
| --- | --- | --- | --- |
| 真实指标采集与 WebSocket 推送（2s） | 真实 | ✅ 已完成 | 读不到字段为 null 并显示「未知」；2026-12-22 实机验证 CPU/NPU/内存/温度推送正常 |
| Mock 演示监控动画 | Mock | ✅ 已完成 | 仅 Mock 模式启用，页面标注 |
| 性能调频选项动态读取 | 真实 | ✅ 已完成 | SSH 读取 5 域 available_frequencies，不可用不伪造；2026-12-22 实机验证 5 域选项正常 |
| 最高性能预设与 cpuidle 保留 | 真实 | ✅ 已完成 | 预设取各域最高频率；脚本保留 state1 disable |
| 上传执行定频脚本 + 回读校验 | 真实 | ✅ 已完成 | 异步任务，逐域回读 cur_freq 判定成功/失败；2026-12-22 实机最高性能预设执行并逐项回读通过 |
| 调频脚本可选参数改造 | 真实 | ✅ 已完成 | 兼容无参默认行为，支持五域可选参数 |

### 3.5 模块四：对话调试（Chat）

- **左侧**：会话列表 + 当前模型信息卡（模型类型徽章：LLM / VL / 语音）。
- **中部**：对话消息流（用户 / 模型气泡），模型回复使用打字机效果（Mock 预设回复）。
- **输入区**：文本输入框 + 随模型类型变化的能力按钮（VL → 图片；语音 → 录音/音频上传；LLM → 纯文本）。
- **参数面板**：temperature / top_p / max_tokens 滑块。
- **模型切换器**：右上角可切换已部署模型，输入区能力随类型联动。
- **真实模式实现（2026-12-22 更新）**：后端通过 HTTP 代理板端 `rkllm_server_demo` 的 OpenAI 兼容服务（`http://<设备IP>:8080/v1/chat/completions` 与 `/v1/models`），不再使用旧的多模态 demo 与旧模型。`POST /api/devices/:id/chat` 透传 `prompt`、`maxTokens`、`temperature`、`topP`（板端 `keep_history=0`，每条消息独立推理），返回回复与耗时。真实模式锁定纯文本 LLM 模型：VL / 语音模型入口置灰并中文提示，隐藏图片上传；板端服务未就绪（进程缺失、连接失败、超时）时返回真实中文错误，不降级 Mock。语音输入未接入：点击麦克风/音频上传给出中文提示，不伪造结果。
- **左侧会话列表（2026-12-22 更新）**：会话由后端持久化（`server/data/sessions.json`），每条会话记录标题、绑定模型、模型文件名与消息数；「新建会话」真正创建后端会话，「清空当前对话」仅重置当前消息流。会话列表中的模型信息来自后端记录并随发送/绑定实时更新（修复原先模型信息无法更新的问题）。
- **板端模型绑定与自动切模（新增）**：对话区展示板端已部署模型（`GET /api/devices/:id/deployments`），点击即可把当前会话绑定到该模型；发送消息时若会话绑定模型与板端运行模型不一致，后端先经 SSH 自动切模（结束旧服务 → `setsid bash <模型目录>/start.sh` → 轮询 `/v1/models` 比对模型 ID），健康检查通过才继续推理，失败即停止服务并返回中文错误。
- **真实模式运行状态**：右侧展示会话模型、板端模型文件名（来自 `/v1/models`）、服务状态、会话状态；视觉模型显示「不支持（纯文本 LLM）」。`Temperature` / `Top P` / `Max Tokens` 透传给板端 `/v1/chat/completions`。
- **Mock 模式**：保持可交互演示，Mock 适配器按类型返回预设回复并标注「Mock 演示」，会话与部署记录同样走同一套数据结构。

**本模块功能适配状态**

| 功能点 | 实现方式 | 状态 | 备注与验收依据 |
| --- | --- | --- | --- |
| 会话列表、消息流、参数面板、模型切换 | 真实（交互） | ✅ 已完成 | 界面功能完整 |
| 真实板端文本对话（rkllm_server_demo `/v1/chat/completions`） | 真实 | ✅ 已完成 | 2026-12-22 实机：网页真实模式发送「用一句话介绍你自己」返回 Qwen 中文回复；接口耗时约 3.5 s；`temperature` / `topP` / `maxTokens` 透传 |
| 真实板端 VL 图片对话 | Mock（真实模式已屏蔽） | 🟡 部分完成 | 当前使用纯文本 Qwen2.5-1.5B（`rkllm_server_demo`），真实模式 VL 入口置灰并提示「不支持（纯文本 LLM）」；后续接入视觉 RKLLM 模型再启用 |
| 语音输入（录音 / 音频） | Mock（真实模式中文提示） | 🟡 部分完成 | 真实模式未接入语音模型，点击时提示不支持；Mock 模式保留演示 |
| Mock 预设回复与打字机效果 | Mock | ✅ 已完成 | 仅 Mock 模式可用 |
| 真实错误中文展示 | 真实 | ✅ 已完成 | 超时、模型缺失、推理进程退出均返回中文错误并在气泡与 Toast 展示 |
| 会话列表后端持久化与模型信息更新 | 真实 | ✅ 已完成 | 2026-12-22：`server/data/sessions.json` 原子写；实测创建/更新/删除会话接口正常，列表模型名与消息数随发送更新 |
| 会话绑定板端模型并自动切模 | 真实 | ✅ 已完成 | 2026-12-22：会话绑定模型与板端运行模型不一致时自动切模，健康检查通过才放行，失败即停 |

### 3.6 模块五：设备管理（Devices · 新增）

- **设备列表**：每个设备独立维护：
  - 设备 ID（自动生成 `rk3576-xxxx`，不可手改，可改备注名）
  - IP 地址、SSH 端口、SSH 用户名（仅 `root` 允许）、SSH 密码（加密存储，列表只显示 `hasPassword`）
  - 系统版本、NPU 驱动版本、RKNN Runtime 版本（SSH 探测缓存 + 手动覆盖）
  - 已部署模型列表（扫描板端目录，默认 `/userdata/models`，可配置）
  - 当前运行任务（匹配 `rkllm_server` / `llm_demo` 等进程）
- **操作**：新增、编辑、删除、测试连接、重新探测；探测失败展示真实中文错误并保留上次缓存（带时间戳）。
- **安全**：API 永不返回 SSH 明文密码；密码 AES-256-GCM 加密存储；仅 root 登录，非 root 返回中文权限不足错误。
- **手动覆盖**：对探测不到的字段允许手动填写覆盖值，界面标注「手动覆盖」；清除覆盖后恢复探测值。

**本模块功能适配状态**

| 功能点 | 实现方式 | 状态 | 备注与验收依据 |
| --- | --- | --- | --- |
| 设备 CRUD 与持久化 | 真实 | ✅ 已完成 | `server/data/devices.json`，ID 自动生成 |
| SSH 密码 AES-256-GCM 加密存储 | 真实 | ✅ 已完成 | 密钥来自 `APP_SECRET` 或 0600 密钥文件，API 仅返回 `hasPassword` |
| 仅 root 登录与中文权限错误 | 真实 | ✅ 已完成 | 非 root 直接拒绝，不做 sudo 提权 |
| 连接测试 | 真实 | ✅ 已完成 | ssh2 真实握手与认证，区分网络/认证/权限错误；2026-12-22 实机验证通过（约 557 ms） |
| SSH 探测系统/NPU/Runtime/模型/任务 | 真实 | ✅ 已完成 | 命令可配置；失败项标记未知并保留时间戳缓存；2026-12-22 实机验证通过（见 5.6 V1–V3） |
| 手动覆盖字段 | 真实 | ✅ 已完成 | 覆盖值优先展示并标注，可清除 |

---

## 4. 视觉设计规范

### 4.1 设计关键词

**红橙高级感 · 暖黑科技底 · 毛玻璃材质 · 渐变网格 · 弹性动效 · 视差层次**

### 4.2 色彩系统（深色主题 · 默认）

| Token | 值 | 用途 |
| --- | --- | --- |
| `--bg-base` | `#0B0908` | 页面底色（暖黑） |
| `--bg-elevated` | `#141110` | 浮层 / 卡片底 |
| `--primary` | `#FF4A2D` | 主色（瑞芯微红橙） |
| `--primary-hover` | `#FF6A47` | 主色悬停 |
| `--primary-gradient` | `linear-gradient(135deg, #FF3B30, #FF7A2F 60%, #FFB454)` | 主 CTA / 强调渐变 |
| `--glow` | 红橙径向光晕 + 少量深紫 `#2A1535` / 深蓝 `#101A3A` 辅助光 | 背景渐变网格 |
| `--text-1` | `#F5F1EC` | 主文本 |
| `--text-2` | `#A69E96` | 次级文本 |
| `--text-3` | `#6B645E` | 弱化文本 |
| `--border` | `rgba(255,255,255,0.08)` | 描边 |
| `--glass-bg` | `rgba(255,255,255,0.05)` | 毛玻璃卡片底 |
| `--success` | `#3DDC97` | 成功 / 在线 |
| `--warning` | `#FFB020` | 警告 / 转换中 |
| `--error` | `#FF5C5C` | 失败 / 异常 |
| `--info` | `#4DA3FF` | 信息 / 进行中 |

> 状态色（success / warning / error / info）在**所有组件中保持一致**：徽章、进度条、图表、日志、按钮反馈统一引用上述 token，不允许页面内另造颜色。

### 4.3 浅色主题

- 底色：暖白雾面 `#F6F2ED`（非纯白，与毛玻璃更协调）
- 卡片：`rgba(255,255,255,0.65)` + 模糊
- 主色降饱和：`#E63A1F`，渐变相应调暖
- 文本：`#1C1512` / `#6B5F58`；描边 `rgba(28,21,18,0.08)`

### 4.4 材质与背景

- **毛玻璃**：`backdrop-filter: blur(20px) saturate(140%)`，1px 半透明描边 + 顶部高光内描边，多层柔和阴影。
- **CSS 材质打底**：暖黑底 + 大面积低透明度径向渐变光晕（红橙为主，深紫/深蓝点缀）。
- **渐变网格**：`repeating-linear-gradient` 细网格线（低透明度）叠加渐变光晕，突出专业感；可再加 SVG 噪点纹理（feTurbulence）增加质感。
- **视差背景**：大型不可交互装饰元素（对话框轮廓、性能图形、面板菜单、芯片线稿）以 2–3 层不同深度随鼠标轻微位移（`translate3d`，幅度 ≤12px），突出层次。

### 4.5 字体与图标

- 中文：系统字体栈（PingFang SC / MiSans / 思源黑体），数字使用 `tabular-nums` 等宽数字。
- 图标：自绘 SVG，线性描边 1.5px，统一圆角端点，红橙/中性色两套着色。

### 4.6 组件与动效规范

- **按钮**：悬停上浮 `translateY(-1px)`，按下 `scale(0.97)`，释放弹性回弹 `cubic-bezier(0.34, 1.56, 0.64, 1)`；主 CTA 带红橙辉光。
- **卡片**：16px 圆角，毛玻璃；悬停时描边提亮 + 阴影加深。
- **页面切换**：淡入 + 轻微上移，约 240ms。
- **图表**：曲线平滑过渡，数字滚动动画；mock 定时刷新不打断动画。
- **徽章 / 状态点**：统一状态色 + 呼吸/脉冲动画（在线状态）。
- **圆角**：卡片 16px / 按钮 10px / 胶囊 999px。
- 所有动画遵循 `prefers-reduced-motion`：用户系统开启减弱动效时，关闭视差与弹性动画，仅保留必要过渡。

### 4.7 主题切换实现要求（防卡顿 / 防闪烁）

1. 主题通过 `<html data-theme="dark|light">` + CSS 变量切换，组件只引用变量。
2. 过渡仅作用于**颜色类属性**（`background-color / color / border-color / box-shadow / fill`，约 300ms），**禁止** `* { transition: all }`，避免布局属性过渡引起卡顿。
3. 首屏在 `index.html` 内联脚本根据 `localStorage` 提前设置主题，避免深色刷新闪白。
4. 切换按钮图标做交叉淡入 / 旋转小动画（约 300ms），与全局颜色过渡同步。
5. 切换过程不得出现布局跳动、滚动位置重置、图表重绘闪烁。

**本模块功能适配状态**

| 功能点 | 实现方式 | 状态 | 备注与验收依据 |
| --- | --- | --- | --- |
| 设计令牌与深浅主题 | 真实 | ✅ 已完成 | `tokens.css` 唯一颜色来源 |
| 毛玻璃、视差、动效与 reduced-motion | 真实 | ✅ 已完成 | 沿用现有动效系统 |
| 全局 Toast / 弹窗 / 抽屉组件风格统一 | 真实 | ✅ 已完成 | 新组件复用现有 token 与圆角规范 |
| 新增页面响应式（≥1280px 完整） | 真实 | ✅ 已完成 | 设备管理、调频、预检卡片布局不溢出 |

---

## 5. 工程结构与架构设计

### 5.1 工程目录结构

```
网站/
├── REQUIREMENTS.md          # 本文档
├── index.html
├── package.json
├── vite.config.ts           # dev 代理 /api 与 /ws 至 127.0.0.1:3001
├── .env.example             # API_MODE / PORT / MODELS_ROOT / APP_SECRET 等
├── public/assets/           # SVG 图标与装饰素材
├── server/                  # 真实轻量后端（TypeScript ESM，tsx 运行）
│   ├── index.ts             # Express + WebSocket + 静态托管 dist
│   ├── config.ts            # 环境配置
│   ├── crypto.ts            # AES-256-GCM 加密与密钥管理
│   ├── store.ts             # 设备 / 产物持久化
│   ├── ssh.ts               # ssh2 连接、执行、SFTP、探测
│   ├── tasks.ts             # 异步任务系统（保留最近 50 条）与广播
│   ├── monitor.ts           # 2s SSH 采样与订阅推送
│   ├── fsSafe.ts            # 根目录内路径校验与目录浏览
│   └── data/                # 运行时数据（devices.json、密钥、产物列表）
├── rkllm/                   # 供应商脚本与示例
└── src/
    ├── main.tsx
    ├── App.tsx              # 路由、全局 Provider、Toast、布局
    ├── styles/
    │   ├── tokens.css       # 设计变量（深/浅主题，唯一颜色来源）
    │   ├── base.css         # 重置与全局基础样式
    │   └── animations.css   # 动效与视差
    ├── components/          # GlassCard、Button、Badge、Sidebar、TopBar、Toast、Modal、DirPicker…
    ├── layouts/
    ├── pages/
    │   ├── ModelFactory/    # 模型工场
    │   ├── Deploy/          # 一键部署（含部署前检查）
    │   ├── Monitor/         # 运行监控（含性能调频）
    │   ├── Chat/            # 对话调试
    │   └── Devices/         # 设备管理（新增）
    ├── api/                 # API 类型、真实客户端、静态 Mock 适配器（结构一致）
    ├── store/               # 全局当前设备、模式、Toast、任务/WS 订阅
    ├── data/mock/           # 演示目录数据与 Mock 预设
    └── hooks/
```

- **路由**：HashRouter（静态部署友好，无需服务器重写规则）。
- **图表**：自绘 SVG + CSS 动画（轻量、风格统一），后续接真实数据可评估换 ECharts。
- **颜色纪律**：所有颜色必须引用 `tokens.css` 变量，禁止组件内硬编码色值。
- **模式切换**：`API_MODE` / `VITE_API_MODE` 决定真实或 Mock；前端 API 层对两种模式暴露完全一致的类型与函数签名。
- **真实模式错误**：统一抛出 `ApiError`（含中文 message 与错误码），由页面展示或进入右下角 Toast，不吞错、不降级。

### 5.2 系统架构总览

**分层与组件职责**

```
┌──────────────────────────── 浏览器（前端 SPA） ──────────────────────────────┐
│ src/pages/*   模型工场 / 一键部署 / 运行监控 / 对话调试 / 设备管理            │
│      │  useApp() 全局状态：模式 / 设备列表 / 当前设备 / Toast / 任务 / WS     │
│      ▼                                                                       │
│ src/api/client.ts  ── mode=real ──► fetch /api/* + WebSocket /ws             │
│                    └─ mode=mock ──► src/api/mockAdapter.ts（本地内存模拟）   │
│ src/api/types.ts   （真实与 Mock 共用同一套数据结构与函数签名）               │
└───────────────┬───────────────────────────────────┬──────────────────────────┘
                │ HTTP /api/*（统一 JSON 信封）      │ WebSocket /ws（任务 + 监控）
                ▼                                   ▼
┌──────────────────────────── 后端 Node 进程（server/） ───────────────────────┐
│ index.ts     Express 路由 / 统一错误处理 / 静态托管 dist / WS upgrade        │
│ tasks.ts     异步任务状态机 / 同设备互斥锁 / 取消 / 等待态 / 更新广播         │
│ monitor.ts   订阅驱动的 2s SSH 采样（仅对有人订阅的设备采样）                 │
│ ssh.ts       SSH 连接、仅 root 校验、探测、SFTP 与远程命令                    │
│ fsSafe.ts    模型根目录内路径校验与目录浏览    crypto.ts AES-256-GCM 密钥管理 │
│ store.ts     设备 / 产物 JSON 持久化           convert.ts 转换流水线          │
└───────────────┬───────────────────────────────────┬──────────────────────────┘
                │ ssh2 / SFTP                       │ 本地文件系统
                ▼                                   ▼
        RK3576 开发板（SSH root）          server/data/、data/models/、data/artifacts/
        /proc、/sys/class/devfreq 等        （设备配置、加密密码、模型与产物清单）
```

| 组件 | 职责 | 关键文件 |
| --- | --- | --- |
| 页面层 | 5 个业务模块的交互与展示，只调用 `api.*`，不直接访问设备 | `src/pages/*` |
| 全局状态层 | 模式初始化、设备列表与当前设备（localStorage 记忆）、WS 连接与重连、任务缓存、Toast、监控订阅分发 | `src/store/AppContext.tsx` |
| API 适配层 | 按运行模式在真实 `fetch` 与 Mock 适配器之间分流；统一 `ApiError`；`useTask` 提供任务订阅 | `src/api/client.ts`、`mockAdapter.ts`、`types.ts` |
| 接口与编排层 | REST 路由、统一响应/错误码、异步任务创建与互斥锁、WebSocket 广播 | `server/index.ts`、`tasks.ts` |
| 设备执行层 | SSH 握手、root 限制、探测命令、SFTP 上传、定频脚本执行与回读、2s 采样 | `server/ssh.ts`、`monitor.ts` |
| 数据与安全层 | 设备/产物落盘、密码 AES-256-GCM 加密、根目录内路径防穿越 | `server/store.ts`、`crypto.ts`、`fsSafe.ts` |

### 5.3 前后端联动机制

**（1）模式协商（启动时一次）**

- 静态 Mock 构建：`VITE_API_MODE=mock` 时前端直接判定为 `mock`，不发任何后端请求。
- 其他构建：调用 `GET /api/meta`，读取后端 `mode`（`API_MODE=real|mock`）决定走真实接口还是 Mock 适配器；真实构建连接后端失败时直接报 `50201` 中文错误并保持 `real`，**不自动降级 Mock**。
- 模式一经确定页面内不可切换；顶栏仅展示模式徽章。

**（2）REST 请求链路**

```
页面事件 → api.xxx() → call(method, url, body)
                          ├─ mode=real → fetch(url) → 后端路由 → ok()/Errors.* → JSON 信封
                          └─ mode=mock → mockRequest()（内存模拟，返回同结构信封）
                        → code !== 0 抛 ApiError（中文 message / code / data / detail）
                        → 页面渲染结果或 toast 提示
```

- 所有响应统一 `{ code, message, data, requestId, timestamp }`；错误码与中文消息见第 6 章。
- 真实与 Mock 共用 `src/api/types.ts`，页面不感知当前模式。

**（3）异步任务链路（下载 / 转换 / 调频 / 预检 / 部署）**

```
POST /api/...（创建任务）──► 立即返回 { taskId }，任务在后台执行
页面 useTask(taskId) ──┬─► WebSocket 推送 { type:'task', task }（主通道，实时进度/步骤/日志）
                       └─► GET /api/tasks/:id 轮询（1.1s 兜底；终态后停止）
                     → 展示步骤条、日志、结果；失败展示 error.message（中文）
```

- 任务状态：`pending / running / waiting / completed / failed / canceled`；`waiting` 表示需用户在终端手动执行命令后调用 `/api/tasks/:id/continue`。
- 同一设备的写操作（调频 / 预检 / 部署 / 转换等）由后端互斥锁保护，冲突返回 `40901`；不同设备可并行。
- 任务保留最近 50 条于内存，重启清空；前端同时订阅任务广播，页面刷新后可通过 `GET /api/tasks` 找回。

**（4）实时监控链路**

```
前端 subscribeMonitor(deviceId) → WS 发送 { type:'subscribe', monitorDeviceId }
  → 后端 MonitorManager 为该设备启动 2s 定时采样（SSH 长连接）
  → 仅向订阅了该设备的 WS 连接推送 { type:'monitor', deviceId, data: MonitorSample }
  → 最后一个订阅者取消/断开后停止该设备采样
```

- 读不到的指标字段返回 `null`，前端统一显示「未知」；Mock 模式不建立 WS，由页面本地动画演示。
- 断线重连采用指数退避（1s 起，上限 10s），重连成功后自动恢复监控订阅。

**（5）全局状态与当前设备**

- `AppProvider` 启动时依次完成模式协商、设备列表加载、当前设备校验（不存在则回退到第一台）并记忆到 localStorage。
- 所有模块读取同一「当前设备」；设备增删改、探测、覆盖后通过 `refreshDevices()` 同步全局。

### 5.4 运行与部署形态

| 形态 | 启动方式 | 数据流 |
| --- | --- | --- |
| 开发联调（真实） | `npm run server` + `npm run dev` | Vite 将 `/api` 与 `/ws` 代理到 `127.0.0.1:3001` |
| 生产单进程（真实） | `npm run build` + `npm start` | 同一 Express 进程托管 `dist/` 静态资源、`/api` 与 `/ws`；SPA 路由回退 `index.html` |
| 纯静态 Mock 预览 | `npm run build:mock` | 前端仅加载本地 Mock 适配器，无后端、无 WS |
| 后端声明 Mock | `API_MODE=mock npm start` | 后端 `/api/meta` 返回 `mode: "mock"`，前端切换到 Mock 适配器，不连接真实设备 |

- 后端配置全部来自 `.env`（`PORT`、`API_MODE`、`MODELS_ROOT`、`ARTIFACTS_DIR`、`DATA_DIR`、`APP_SECRET`、`DEFAULT_MODELS_DIR`、探测命令、定频脚本路径、对话服务 `CHAT_SERVER_PORT` / `CHAT_TIMEOUT_MS` / `CHAT_MAX_NEW_TOKENS` / `CHAT_TEMPERATURE` / `CHAT_TOP_P`、自动部署 `DEPLOY_SERVICE_DIR` / `RKLLM_SERVER_DEMO_DIR` / `DEPLOY_SERVER_PORT` / `DEPLOY_PLATFORM` / `PIP_INDEX` / `DEPLOY_HEALTH_TIMEOUT_MS` 等），见 `.env.example`。
- 运行时数据：`server/data/`（设备、密钥、产物列表）、`data/models/`（模型落盘根目录）、`data/artifacts/`（转换产物）；均不提交版本库。

### 5.5 已知架构边界与演进方向

| 边界 | 当前实现 | 影响 / 后续方向 |
| --- | --- | --- |
| 单进程内存态 | 任务、互斥锁、WS 连接表、监控订阅均在进程内存 | 重启后任务清空；不支持多实例横向扩展；后续如多实例需引入任务持久化与消息总线 |
| 无用户鉴权 / HTTPS | 默认部署在可信内网，API 无登录鉴权 | 生产暴露公网前需增加鉴权与 TLS 终止 |
| 本地 JSON 存储 | 设备与产物以 JSON 文件落盘，无数据库事务 | 单进程串行写入满足当前规模；后续可迁移 SQLite 等 |
| Mock 仅内存态 | Mock 适配器数据不落盘、不建立 WS | 仅用于演示与纯静态预览；真实模式失败绝不切换到 Mock |
| 设备连接模型 | 监控使用 SSH 长连接，任务按需建连 | 未做连接池复用；同设备高并发操作由互斥锁限制 |
| 真实能力边界 | 真实魔搭预转换 RKLLM 下载、8 项预检、5 步自动部署（rkllm_server_demo）、真实文本对话已接入；本地模型自动转换、VL/语音对话、断点续传尚未接入 | 按第 8 章 P2–P5 分阶段接入，界面明确提示「未接入」，不伪造结果 |
| 真实对话会话 | 后端经 HTTP 调用板端 `rkllm_server_demo`（Flask，`threaded=False`，`keep_history=0`），单设备串行推理；板端服务由部署流水线启动并常驻，重启设备后需重新部署启动 | 每条消息独立推理，不保留多轮上下文；后续可扩展历史拼接或改用持久化推理服务 |
| 密钥管理 | `APP_SECRET` 未配置时自动生成本地 `0600` 密钥文件 | 生产部署必须显式配置 `APP_SECRET` 并做好备份，否则重置密钥后已存密码不可解密 |

**本模块功能适配状态**

| 功能点 | 实现方式 | 状态 | 备注与验收依据 |
| --- | --- | --- | --- |
| 前端 API 层统一封装与错误类型 | 真实 | ✅ 已完成 | `src/api/client.ts`、`types.ts` |
| 静态 Mock 适配器（结构一致） | Mock | ✅ 已完成 | `src/api/mockAdapter.ts`，仅 `VITE_API_MODE=mock` 构建启用 |
| 后端目录与 tsx 启动 | 真实 | ✅ 已完成 | `npm run server` / `npm start` |
| 环境变量示例与忽略规则 | 真实 | ✅ 已完成 | `.env.example`、`.gitignore` 排除运行时数据与密钥 |
| 架构总览与前后端联动文档 | 文档 | ✅ 已完成 | 5.2–5.5：分层职责、REST/任务/监控链路、运行形态、架构边界 |
| 真实板端对话代理（`server/chat.ts`） | 真实 | ✅ 已完成 | HTTP 代理板端 rkllm_server_demo（`/v1/models`、`/v1/chat/completions`），透传采样参数，失败返回中文错误；见 5.6 实机验证记录 |

### 5.6 实机验证与问题修复记录（2026-12-22）

实机环境：RK3576 开发板（`172.20.10.5`，SSH `root`），Ubuntu 22.04.5 / Linux 6.1.99-rk3576 aarch64，NPU 驱动 0.9.8，librknnrt 2.1.0，板端已部署 Qwen3-VL-2B RKLLM 模型（`/root/Qwen/qwen3-vl-2b-rk3576`）与 `multimodal_model_demo`。

**发现的问题与修复（已解决）**

| 编号 | 现象 | 根因 | 修复 | 回归结果 |
| --- | --- | --- | --- | --- |
| V1 | 设备探测请求约 20 s 超时 | `CMD_RUNTIME_VERSION` 调用 `rknn_server -v`，该命令在板端常驻不退出 | `server/config.ts` 改为 `timeout 3` 内用 `strings librknnrt.so` 解析版本，避免常驻进程 | 探测恢复正常，Runtime 解析为 2.1.0 |
| V2 | 板端模型目录不存在时，模型列表把下一段标记吞入 | 探测输出分段正则对空段处理错误 | `server/ssh.ts` 与 `server/monitor.ts` 改为逐行按 `===SECTION===` 标记解析 | 空目录/正常目录均解析正确 |
| V3 | 当前任务显示 `-v` 而非完整命令 | 取 `ps -ef` 行最后一个 token | 改为取第 8 列起的完整命令行 | 当前任务显示 `rknn_server -v` |
| V4 | 真实模式对话完全禁用，无法调用板端模型 | 原 Phase 1 仅预留 Mock，未接入推理 | 新增 `server/chat.ts` 常驻 SSH demo 会话、`POST /api/devices/:id/chat` 等接口与前端接线；`stdbuf` 行缓冲保证流式输出可解析 | 网页文本与 VL 图片均成功返回真实回复与性能指标 |

**实机验证通过项**

- 设备管理：RK3576 在线探测成功（OS / NPU 驱动 0.9.8 / RKNN Runtime 2.1.0 / 3 个模型文件 / 当前任务），测试连接成功（约 557 ms）。
- 运行监控：2 s 实时推送正常，CPU / NPU / 内存 / 温度均为真实数值；功耗、推理帧率等无数据来源项显示「未知」。
- 性能调频：5 域选项动态读取正常；最高性能预设执行成功，逐项回读一致（CPU0 2016 / CPU4 2208 / NPU 950 / GPU 900 / DDR 2736 MHz）。
- 对话调试：网页发送文本「请用一句话介绍你自己」返回中文回复并展示 decode 延迟与 tok/s；接口实测 VL 图片回复与指标正常；会话复用二次请求约 1.1 s。
- 一键部署：设备状态卡与 8 项预检卡片渲染正常，「重新探测」成功；因当前无转换产物，预检 8 项全通过路径与部署推送未在本轮执行（待有产物后复核）。

**本轮新增边界**

- 真实对话每条消息独立推理，不保留多轮上下文；模型加载一次后复用，图片模式按图片哈希重启进程（约 10–30 s）。
- 语音输入未接入；板端 demo 未暴露 temperature / top_p；图片仅支持单张。
- 对话会话为内存态，后端重启或设备删除后自动失效。

**2026-12-22 第二轮：魔搭预转换 RKLLM 全链路（屏蔽板端旧模型）**

- 目标：屏蔽板端已手动部署的旧模型 `/root/Qwen/qwen3-vl-2b-rk3576` 与旧多模态 demo `/root/Qwen/demo_Linux_aarch64`，改为魔搭社区预转换 RKLLM 模型（免转换）+ 本地 `rkllm/rkllm_server_demo`（Flask OpenAI 兼容服务），验证无人工介入的一键「下载 → 部署 → 探测 → 对话」。
- 目标模型：`RKNNAI/RK3576-LLM-Qwen2.5-1.5B-Instruct` 的 `Qwen2.5-1.5B-Instruct-w4a16-2-4096/Qwen2.5-1.5B-Instruct_w4a16_rk3576.rkllm`（1,413,050,828 bytes，SHA256 `3d4703e9…fcb44f`）。
- 实机通过链路：
  1. 魔搭直链流式下载（约 14–19 MB/s，70 s 完成，SHA256 校验通过）→ 自动登记 artifact `art_17bade3e`（`demo: false`）。
  2. 预检 8 项全部通过（task_0352e5c98fa1）。
  3. 一键部署 task_41a8851a7365 五步全部成功：SFTP 推送 1.35 GB 并远端 SHA256 一致 → Flask 2.2.2 就绪并部署 Runtime → 写入 `start_server.sh` / `deploy.json` → 后台启动 `flask_server.py` → 健康检查 `/v1/models` 返回 `Qwen2.5-1.5B-Instruct_w4a16_rk3576`。
  4. 重新探测：设备模型列表为 `Qwen2.5-1.5B-Instruct_w4a16_rk3576.rkllm`，当前任务为 `python3 -u flask_server.py --rkllm_model_path /root/models/Qwen2.5-1.5B-Instruct/…`。
  5. 真实对话：接口 `POST /api/devices/:id/chat` 返回 Qwen 中文回复（约 3.5 s）；浏览器真实模式发送「用一句话介绍你自己」收到真实回复，无 Mock 降级。

| 编号 | 现象 | 根因 | 修复 | 回归结果 |
| --- | --- | --- | --- | --- |
| V5 | 预检存储项失败「无法读取目标目录可用空间」 | 目标目录尚未创建，直接 `df -k <目标目录>` 失败 | 改为沿父目录向上找到已存在目录再 `df -k` | 预检 8 项全通过 |
| V6 | 部署「启动服务」步骤报「设备命令执行超时」 | `pkill -f 'flask_server.py'` 命中执行该命令的 SSH shell 自身，连接被杀 | 改为 `pkill -f '[f]lask_server.py'` / `pgrep -f '[f]lask_server.py'` 避免自匹配 | 停止旧服务命令正常返回 |
| V7 | 启动命令返回超时，但板端服务实际已启动 | 后台子 shell 继承 SSH 通道文件描述符并保持存活，通道不关闭 | 启动命令改为 `(setsid bash start_server.sh > log 2>&1 < /dev/null &) ; echo STARTED` 完全脱离会话 | 部署五步全部成功，通道正常关闭 |
| V8 | 首次启动报 Flask `Address already in use`（端口 8080 被占） | 两次部署任务间隔过近，前一次残留进程/启动竞态占用端口 | 部署前先结束旧 `flask_server.py` 并等待 1 s；同时避免并发触发部署任务 | 重跑部署健康检查通过 |
| V9 | 板端 Runtime 候选路径仍包含旧 demo 目录 | 旧部署路径未清理 | 移除 `/root/Qwen/demo_Linux_aarch64/lib/librkllmrt.so` 候选，仅保留 `/root/rkllm-runtime/...`、系统库与 `find` 兜底 | 部署取用 `/root/rkllm-runtime/.../librkllmrt.so` |

- 本轮新增边界：`rkllm_server_demo` 使用 Flask 开发服务器（`threaded=False`）串行推理，`keep_history=0` 不保留多轮上下文；板端服务常驻但重启开发板后需重新执行部署；下载暂不支持断点续传。

---

## 6. REST API 接口契约

### 6.1 统一响应结构

成功：

```json
{
  "code": 0,
  "message": "成功",
  "data": {},
  "requestId": "req_xxx",
  "timestamp": "2026-12-21T12:00:00.000Z"
}
```

失败：

```json
{
  "code": 40901,
  "message": "目标路径已存在同名模型文件",
  "data": { "path": "qwen/model.rknn" },
  "requestId": "req_xxx",
  "timestamp": "2026-12-21T12:00:00.000Z"
}
```

- HTTP 状态码与业务码同时给出（4xx/5xx 对应失败）；前端以 `code !== 0` 判定失败。
- **面向用户的 `message` 必须为中文**；禁止把底层英文异常直接作为唯一提示（可附带 `detail` 供排查）。
- API **不得返回** SSH 明文密码、密钥、加密密文等敏感凭据；设备对象仅含 `hasPassword`。

### 6.2 统一错误码

| 错误码 | HTTP | 含义 |
| --- | --- | --- |
| 0 | 200 | 成功 |
| 40001 | 400 | 请求参数错误 |
| 40101 | 403 | 权限不足（如非 root SSH 账号） |
| 40401 | 404 | 资源不存在 |
| 40901 | 409 | 资源冲突（路径同名、设备忙） |
| 42201 | 422 | 业务校验失败（路径越界、字段非法） |
| 50101 | 501 | 功能未接入（如真实推理等） |
| 50201 | 502 | 设备连接失败（网络/SSH 握手） |
| 50202 | 502 | SSH 认证失败（用户名或密码错误） |
| 50000 | 500 | 服务器内部错误 |

### 6.3 异步任务契约

长耗时操作（下载、调频、部署前检查、部署）立即返回 `taskId`，任务结构：

```ts
interface TaskInfo {
  id: string;
  type: 'download' | 'convert' | 'freq-apply' | 'precheck' | 'deploy';
  deviceId?: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  progress: number;          // 0-100
  message: string;           // 中文当前状态
  logs: TaskLog[];           // { time, level, text }
  result?: unknown;          // 各任务结果（如预检逐项结果）
  error?: { code: number; message: string };
  createdAt: string;
  updatedAt: string;
}
```

- `GET /api/tasks` 最近任务（内存保留最近 50 条，重启清空）。
- `GET /api/tasks/:id` 查询任务状态、进度、结果。
- `GET /api/tasks/:id/logs` 查询任务日志。
- WebSocket `/ws`：连接后客户端可发送 `{ "type": "subscribe", "deviceIds": ["..."], "monitorDeviceId": "..." }`；服务端推送：
  - `{ "type": "task", "task": TaskInfo }`（任务创建/进度/日志/完成均推送）
  - `{ "type": "monitor", "deviceId": "...", "data": MonitorSample }`（2s 周期）
  - `{ "type": "hello", "mode": "real" }`
- 前端断线重连（指数退避，上限 10s），并对进行中的任务同时轮询兜底。
- 同一设备的写操作（调频、预检、部署）互斥，重复请求返回 `40901`；不同设备可并行。

### 6.4 接口清单

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/meta` | 运行模式、根目录、版本 |
| GET | `/api/devices` | 设备列表（无敏感字段） |
| POST | `/api/devices` | 新增设备 |
| PUT | `/api/devices/:id` | 编辑设备（密码留空表示不修改） |
| DELETE | `/api/devices/:id` | 删除设备 |
| POST | `/api/devices/:id/test` | 测试 SSH 连接（仅 root） |
| POST | `/api/devices/:id/probe` | SSH 探测设备信息 |
| PUT | `/api/devices/:id/overrides` | 设置/清除手动覆盖字段 |
| GET | `/api/devices/:id/freq/options` | 读取 5 域可用频率与当前频率 |
| POST | `/api/devices/:id/freq/apply` | 异步任务：上传并执行定频脚本、回读校验 |
| GET | `/api/fs/list?path=` | 浏览模型根目录内目录（本机产物目录） |
| POST | `/api/fs/mkdir` | 在根目录内新建子目录（本机产物目录） |
| GET | `/api/models/catalog` | 已适配 RK3576 的模型目录（种子 + 魔搭自动发现） |
| POST | `/api/models/catalog/refresh` | 立即从魔搭社区发现新的已适配 RK3576 预转换 RKLLM 模型并入库（后端另有 6 小时定时兜底） |
| POST | `/api/models/download` | 异步任务：仅支持目录内模型，按目录元数据全自动下载 + SHA256 校验 + 自动登记 RKLLM 产物 |
| GET | `/api/artifacts` | 已下载的 RKLLM 产物列表 |
| GET | `/api/devices/:id/fs/list?path=` | 浏览板端目录（SFTP 优先、SSH 命令降级；屏蔽 `/proc` `/sys` `/dev` `/run`） |
| POST | `/api/devices/:id/fs/mkdir` | 在板端新建目录（`mkdir -p`） |
| GET | `/api/devices/:id/fs/writable?path=` | 判断板端目录是否可写 |
| GET | `/api/devices/:id/deployments` | 板端已部署模型列表（供对话调试选择与自动切模） |
| POST | `/api/devices/:id/precheck` | 异步任务：部署前检查 8 项 |
| POST | `/api/devices/:id/deploy` | 异步任务：五步自动部署（推送模型 / 安装运行时 / 写入配置 / 启动服务 / 健康检查 rkllm_server_demo） |
| POST | `/api/devices/:id/chat` | 真实板端文本对话（代理 rkllm_server_demo `/v1/chat/completions`）；若会话绑定模型与板端运行模型不一致则先自动切模 |
| GET | `/api/devices/:id/chat/status` | 查询板端对话会话状态 |
| POST | `/api/devices/:id/chat/reset` | 重置板端对话会话（下次请求重新加载模型） |
| GET / POST | `/api/devices/:id/sessions` | 会话列表 / 新建会话（可绑定板端已部署模型） |
| PATCH / DELETE | `/api/sessions/:id` | 更新（标题、绑定模型）/ 删除会话 |
| GET | `/api/tasks` / `/api/tasks/:id` / `/api/tasks/:id/logs` | 任务查询 |

关键请求体：
- `POST /api/devices/:id/freq/apply`：`{ "cpu0": 2208000, "cpu4": 2304000, "npu": 1000000000, "gpu": 950000000, "ddr": 2112000000 }`（五域均必填且为正数；任务结果 `result.items` 含各域 `requested / actual / success / message`）。
- `POST /api/devices/:id/precheck`、`POST /api/devices/:id/deploy`：`{ "artifactId": "art_xxx", "remoteDir": "/userdata/models" }`（`remoteDir` 缺省取设备 `modelsDir`）。
- `POST /api/models/download`：`{ "modelId", "modelName", "sizeBytes", "subPath", "overwrite?", "renameTo?" }`；目录项额外携带 `{ "source": "modelscope", "repo": "owner/repo", "repoFile": "<子目录>/<文件名>", "sha256": "…", "revision?": "master", "targetBoard?": "RK3576", "requiredRuntime?": "1.3.1", "memoryRequirementMb?": 2048 }`。**仅支持目录（catalog）内模型**，未命中返回 `42201`；下载成功后 `data` 含 `source: "modelscope"`、`artifact`、`actualSizeBytes`、`sha256`、`url`。冲突时返回 `40901` 与 `data: { fileName, path, canOverwrite, canRename }`。
- `POST /api/devices/:id/chat`：`{ "prompt": "你好", "maxTokens?": 512, "temperature?": 0.8, "topP?": 0.9, "sessionId?" }`；响应 `data` 含 `reply`、`elapsedMs`、`mode: "text"`、`model`（`{ llm, vision }`）、`note`、`switched`（`{ switched, llmFile, note }`）。真实模式当前为纯文本模型；板端服务不可用时返回中文错误，不降级 Mock。
- `POST /api/devices/:id/sessions`：`{ "title?", "modelId?", "modelName?", "modelType?" }`；`modelId` 可传部署记录 `artifactId` 或 `modelId`，命中后自动回填 `modelName` / `modelFile`。
- 板端目录浏览：所有 `path` 必须为绝对路径，`..`/`.` 会被归一化；`/proc`、`/sys`、`/dev`、`/run` 下的路径返回 `42201`。
- `POST /api/devices/:id/deploy`：成功后 `data` 含 `upload`（远端路径与 SHA256 校验）、`service`（`serviceDir` / `srvDir` / `script` / `logFile` / `port: 8080` / `modelId` / `url`）、`steps`（5 步状态与详情）。
- `API_MODE=mock` 时后端 `/api/meta` 返回 `mode: "mock"`，前端据此切换到 Mock 适配器（不连接真实设备）；纯静态构建使用 `VITE_API_MODE=mock`。

### 6.5 监控数据结构

```ts
interface MonitorSample {
  time: string;
  cpu: number | null;          // 总占用 %
  cores: (number | null)[];    // 每核占用 %
  npu: number | null;          // %
  mem: number | null;          // 使用率 %
  memUsedMb: number | null;
  memTotalMb: number | null;
  temp: number | null;         // °C
  power: number | null;        // W，无法获取为 null
  freqs: { cpu0: number | null; cpu4: number | null; npu: number | null; gpu: number | null; ddr: number | null };
  uptimeSec: number | null;
}
```

`null` 一律前端渲染为「未知」。

**本模块功能适配状态**

| 功能点 | 实现方式 | 状态 | 备注与验收依据 |
| --- | --- | --- | --- |
| 统一响应结构与中文错误消息 | 真实 | ✅ 已完成 | 所有路由统一 `ok/fail` 包装 |
| 统一错误码表 | 真实 | ✅ 已完成 | 与实现中错误码一致 |
| 异步任务查询状态/进度/日志 | 真实 | ✅ 已完成 | 内存 50 条上限，带结果与错误 |
| WebSocket 任务与监控推送 | 真实 | ✅ 已完成 | `/ws`，支持订阅与心跳、前端重连 + 轮询兜底 |
| Mock 与真实数据结构一致 | 真实 | ✅ 已完成 | 共用 `src/api/types.ts` |
| 敏感凭据不返回前端 | 真实 | ✅ 已完成 | 设备脱敏输出，密码仅加密存于服务端 |

---

## 7. 开发板适配

| 阶段 | 板型 | 关键参数（以瑞芯微官网为准） | 状态 |
| --- | --- | --- | --- |
| 首发 | **RK3576** | NPU 6 TOPS（INT8），4×Cortex-A72 + 4×Cortex-A53，Mali-G52 | ✅ 本阶段适配 |
| 后续 | RK3588 | NPU 6 TOPS，4×A76 + 4×A55 | ⏳ 待适配 |
| 后续 | RK3568 / RK3566 | NPU 1 TOPS | ⏳ 待适配 |
| 后续 | RK3562 | 入门级 | ⏳ 待适配 |
| 后续 | RV1106 / RV1103 | 视觉类，NPU 0.5 TOPS | ⏳ 待适配 |

- 板型选择默认锁定 RK3576；其他板型在 UI 中展示为「即将支持」置灰态。
- 模型推荐逻辑以板型 NPU 算力与内存为依据（当前为规则化数据，接口结构与后端一致）。

---

## 8. 阶段规划

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| **P1（当前）** | UI 高保真原型 + 真实轻量后端骨架（设备管理 / 探测 / 保存路径 / 调频 / 部署前检查 / 真实监控采集 / 部署推送）+ 主题与视觉 | ✅ 已完成（真实下载、转换、后续部署步骤、真实推理见下） |
| P2 | 魔搭社区真实集成：模型搜索 / 下载 / RKLLM 转换流水线（rkllm-toolkit） | 🟡 进行中：已支持魔搭预转换 RKLLM 直链真实下载 + SHA256 校验自动入库（免转换）；转换等待态、WebUI 纵向过程线与任务取消已完成；本地原始模型自动转换、断点续传待接入 |
| P3 | 部署流水线：安装运行时 / 写入配置 / 启动服务 / 健康检查 | ✅ 已完成：2026-12-22 实机五步自动部署 `rkllm_server_demo` 全部通过（含 Flask 安装、Runtime 部署、健康检查） |
| P4 | 真实监控增强（功耗估算、推理帧率、告警） | ⏳ 未开始 |
| P5 | 对话后端（LLM / VL 图片输入 / 语音音频输入） | 🟡 部分完成：已接入板端 `rkllm_server_demo` 真实文本对话（透传 temperature / topP / maxTokens，显示耗时）；VL 图片与语音输入暂未接入（真实模式置灰并提示），多轮上下文待接入 |
| P6 | 多板型适配 + 移动端 / 平板深度适配 | ⏳ 未开始 |

---

## 9. 待定事项与风险

### 9.1 本轮验证记录（2026-12-21）

- 已验证：`npm run build`（tsc + vite）与 `npm run build:mock` 均通过；后端 `npm start` 启动正常；静态 Mock 构建在浏览器中验证了设备管理 / 模型工场 / 一键部署 / 运行监控 / 对话调试五个页面均正常渲染且无控制台错误。
- 已验证接口：`/api/meta`、设备创建 / 非 root 拒绝（40101）、`/api/fs/mkdir` / 越界拒绝（42201）、演示下载落盘与冲突（40901）、转换产物入库、离线连接真实中文错误（50201）且进程不崩溃、离线预检 8 项逐项结果（7 项失败 / 文件完整项通过）并写入 `lastPrecheck`、未通过预检部署拦截（42201）、同设备互斥锁（40901）、`/ws` 连接 `hello` 帧与订阅。
- **未实机验证**：当前环境未连接真实 RK3576 开发板，故 SSH 探测、8 项预检通过路径、模型 SFTP 推送与远端 SHA256 比对、真实监控采样、定频脚本上传执行与回读校验仅完成了错误分支与代码级实现验证，需在实机联调时最终确认。

### 9.1.1 实机验证记录（2026-12-22）

- 实机环境：RK3576（`172.20.10.5`，SSH `root`），Ubuntu 22.04.5 / Linux 6.1.99-rk3576 aarch64，NPU 驱动 0.9.8，librknnrt 2.1.0。第一轮使用板端旧模型目录 `/root/Qwen/qwen3-vl-2b-rk3576`；第二轮已屏蔽旧模型，改用 `/root/models/Qwen2.5-1.5B-Instruct`（魔搭预转换 RKLLM）与 `/root/rkllm_server_demo`。
- 第一轮已验证：设备管理探测与测试连接；运行监控 2 s 实时采样与五域调频最高性能预设回读；旧多模态 demo 文本 / VL 图片对话；部署页设备状态、8 项预检卡片与重新探测。
- 第二轮已验证（无人工介入全链路）：
  - 魔搭直链真实下载 1.35 GB 并 SHA256 校验通过，自动登记 artifact `art_17bade3e`；
  - 预检 8 项全部通过（task_0352e5c98fa1）；
  - 一键部署 task_41a8851a7365 五步全部成功，健康检查返回 `Qwen2.5-1.5B-Instruct_w4a16_rk3576`；
  - 重新探测模型列表与当前任务更新为新模型 / `flask_server.py`；
  - 接口与浏览器真实模式对话均返回真实中文回复（约 3.5 s），无 Mock 降级；`/chat/status` 与 `/chat/reset` 正常。
- 已修复问题（V1–V9）见 5.6。
- 待复核：浏览器端从模型工场点击下载到部署页一键部署的完整 UI 点击链路（各环节接口已实测通过）；开发板重启后重新部署启动服务。

### 9.2 待定事项

- [x] 真实魔搭社区下载与 SHA256 校验、已适配 RK3576 的模型自动发现（2026-12-22 完成，见 2.1 Q22–Q27）。
- [x] 板端自定义部署目录：目录浏览器 + 独立子目录落盘 + 每模型 `start.sh`（2026-12-22 完成，见 2.1 Q31–Q34）。
- [x] 会话列表模型信息实时更新 + 会话切模（2026-12-22 完成，见 2.1 Q28–Q30）。
- [ ] 本地 RKLLM 转换环境（工具链自动初始化）——本轮按 Q24 下线转换入口，需要时再评估恢复。
- [ ] 板端 `rkllm_server_demo` 多轮上下文（`keep_history`）与视觉模型接入（P5）。
- [ ] 转换前 Swap 门禁命令生成仅验证了 ext4 分支与磁盘不足分支，btrfs / 其他文件系统分支需在对应环境实测。
- [ ] 设备探测命令在不同 RK3576 固件上的差异需实机校准（`/sys/kernel/debug/rknpu/version` 可能需 root 调试权限）。
- [ ] RKNN Runtime 版本号解析规则需按板端实际 `librknnrt.so` 输出校准。
- [ ] 调频脚本上传依赖板端 shell 与 `/tmp` 可写；cpuidle 节点路径若缺失需在回读结果中如实报错。
- [ ] 功耗指标当前无稳定读取来源，统一标记「未知」。
- [ ] 其他板型（RK3588 等）适配优先级待排期。
- [ ] 生产部署时 `APP_SECRET` 必须显式配置，否则使用自动生成的本地密钥文件。
- [ ] 瑞芯微官方宣传物料如需直接使用，需确认版权与素材来源。

---

## 10. Phase 1 验收清单

- [x] 五大模块可通过侧边栏导航切换，页面切换动画流畅。
- [x] 深浅模式一键切换：无闪烁、无卡顿、无布局跳动，刷新后记忆主题。
- [x] 毛玻璃卡片、渐变网格背景、红橙主色调与材质打底呈现高级感。
- [x] 按钮弹性动画反馈自然，所有组件状态色一致。
- [x] 监控页真实模式由后端 2s 采集推送、未知字段显示「未知」；Mock 模式保留动画并标注。
- [x] 视差效果在 `prefers-reduced-motion` 下自动禁用。
- [x] 桌面 1440px 宽度下无横向滚动，1280px 以上布局完整。
- [x] 设备管理支持多设备 CRUD、连接测试、SSH 探测、手动覆盖，密码加密且不回传。
- [x] 模型下载支持自定义保存路径、目录浏览、冲突弹窗与异步任务。
- [x] 监控页性能调频支持五域动态频率、最高性能预设、上传执行与回读校验。
- [x] 部署页部署前检查 8 项全部通过才允许部署，失败右下角中文 Toast。
- [x] 真实模式失败展示真实错误，不自动伪装 Mock 成功。
- [x] 真实 RK3576 实机：设备探测 / 测试连接 / 实时监控 / 五域调频回读 / 板端 Qwen 文本与 VL 图片对话在网页端可用。
- [x] 静态站点可成功部署并提供预览链接（Mock 构建）。
