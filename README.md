# dsh-hindsight-global

给 DeepSeek Harness 加一层**跨仓库的全局记忆**。

Hindsight 官方的 coding agent 插件按仓库分 bank（`coding-agent::<repo>`），所以在 A 仓库学到的偏好、习惯、环境事实，到了 B 仓库就检索不到。这个插件补上缺的那一块：一个**全局 bank**（默认 `coding-agent::global`），在会话第一步把它的心智模型和相关记忆注入上下文，并提供写入工具和设置面板。

```
会话开始 ──► agent/pre-step ──► 两个核心页 + 其它心智模型 + 相关记忆 ──► 追加一条注入消息
                     │
                     └─ 同一会话只注入一次；子代理不注入；无 token 不注入

核心页缺失 ──► POST /mental-models（固定 id，409 = 已存在）──► 后台创建，本会话先用内置初始内容
bank 不存在 ──► POST /memories 写一条引导记忆 ──► 服务端隐式建 bank ──► 重试创建

需要时 ────► hindsight_global_remember ──► POST /memories（异步沉淀）
           hindsight_global_recall   ──► POST /memories/recall
           hindsight_global_status   ──► 一眼看 bank 状态

设置面板 ──► 服务器 / Key / bank 名称 / 核心页开关 / 注入开关 / bank 内容与心智模型
```

## 两个核心页

每次会话都要先知道的，是两件**跨仓库不变**的事。它们做成两张固定 id 的心智模型，注入时排在最前、且不参与裁剪（各 1800 字上限）：

| id | 名称 | 作用 |
| --- | --- | --- |
| `core:user-preferences` | 用户偏好与对话风格 | 语言、结论优先还是过程优先、详细程度、协作方式、禁忌 |
| `core:editing-standards` | 编辑与编码规范 | 先读后改、最小改动、沿用既有风格、交付前跑校验、引用原文 |

- **固定 id**：Hindsight 对重复 id 返回 409，所以 `POST /mental-models` 天然是"没有才建"，不存在读-写竞态。
- **内容为空时用内置初始内容**：模型刚创建时服务端还没生成正文，注入先把内置的几条顶上去，生成后自动切换。
- **bank 不存在时**：先 `POST /memories` 写一条引导记忆（服务端隐式建 bank），再重试创建；面板刷新也会触发这件事。
- **冷却 60 秒**：连续刷新面板不会反复打服务端。
- **不带标签**：Hindsight 里"心智模型的 tags"不是分类用的，而是**刷新时筛选记忆的条件**（有 tags 时默认 `all_strict`，即记忆必须同时带这些标签）。早期版本给核心页打了 `core`/`preferences` 标签，结果刷新永远读不到任何记忆，返回 `content_preserved_no_new_facts`、正文一直为空。现在创建时不带标签，已存在的旧模型会自动 PATCH 成空标签。
- **提示词只在建页时写入**：`source_query` 是创建时一次性发给服务端的归纳提示，改 `CORE_PAGES` 不会影响已经存在的页。`ensureCore` 每次启动比对服务端存的 query，不一致就 PATCH 一次（进程内只做一次），下一次刷新才按新提示词归纳；要让注入块立刻变，改完后在面板点一次"重建"——此时刷新用的已经是新 query。


## 安装

从 GitHub 装：克隆仓库，然后在 DSH 里 **设置 → 插件 → 添加插件**，选中这个目录；也可以用 `plugin_manager` 的 `install_bundle`，目标填包目录的绝对路径。仓库本身就是一个完整 bundle，不需要 `npm install`，也没有构建步骤。

```bash
# 1) 先跑门禁：DSH 是"全有或全无"启动，坏插件会直接让整个树起不来
node scripts/preflight.mjs
node --test --test-isolation=none test/

# 2) 把应急脚本放到插件树之外（插件挂了它还得能用）
mkdir -p ~/.dsh/hindsight-global
cp scripts/recover.mjs ~/.dsh/hindsight-global/recover.mjs

# 3) 装进 profile（在 DSH 会话里用 plugin_manager，动作 install_bundle，目标为包目录绝对路径）
```

安装后重启 DSH，设置 → 插件设置里出现 **全局记忆（Hindsight）**。

## 配置

| 项 | 位置 | 说明 |
| --- | --- | --- |
| 服务器地址 | `~/.dsh/hindsight-global.json` 的 `apiUrl` | 默认 `https://api.hindsight.vectorize.io`；自建实例填到 `/agent` 这一级即可，结尾斜杠会被规范化 |
| 全局 bank 名 | 同上 `bank` | 默认 `coding-agent::global`；允许字母数字和 `.:/_-` |
| API Key | **DSH 凭据库**，配置里只有引用 | 默认引用名 `DSH_HINDSIGHT_GLOBAL_TOKEN`；`~/.dsh/hindsight-global.json` 永远不写 token |
| 注入开关 | `inject` | 关掉后只保留工具和面板 |
| 工具开关 | `tools` | 关掉后三个记忆工具不注册 |
| 核心页开关 | `corePages` | 关掉后不检查、不创建、不优先注入两个核心页，退回"8 条心智模型"的旧行为 |
| 自动创建核心页 | `autoCreatePages` | 关掉后只读不建；面板仍会显示缺失状态 |
| 面板分页条数 | `panelPageSize` | 每页记忆/模型条数，5–100，默认 20 |
| 注入总预算 | `budget` | 2000–20000 字，默认 6000 |
| 核心页单页上限 | `coreChars` | 600–4000 字，默认 1800 |
| 其它心智模型条数 | `modelCount` | 0–10 条，默认 4；0 表示不注入 |
| 相关记忆条数 | `memoryCount` | 0–20 条，默认 6；0 表示不注入 |
| 会话归档 | `sessionArchive` | 默认 `false`；打开后，长会话且模型一次都没调用 `hindsight_global_remember` 时，把本会话用户提出的要求归档成一条记忆（只含用户原话、仓库、时间，不含模型输出） |
| 归档触发轮数 | `archiveAfterTurns` | 1–100，默认 7；会话轮数**大于**该值才归档 |
| 自动刷新心智模型 | `autoRefreshModels` | 默认开；关掉后只保留服务端自己的 `refresh_after_consolidation` 触发 |
| 检查间隔（分钟） | `autoRefreshMinutes` | 1–1440，默认 15；插件按该间隔比较"bank 最新写入"和"模型见过的水位" |

## 注入预算

默认总预算 6000 字，按重要性分三档，先保核心页；这四档都能在「设置 → 全局记忆 → 注入与工具」里改：

| 档位 | 上限 | 说明 |
| --- | --- | --- |
| 核心页 | `coreChars`，每页默认 1800 字 | 永远保留，只截短，不整条丢弃 |
| 其它心智模型 | `modelCount` 个 × 700 字 | 预算不够就整条丢弃 |
| 相关记忆 | `memoryCount` 条 × 300 字 | 最先被丢弃 |

任何一档被砍都会在末尾标注"（内容超出预算，已截断）"。`budget` 是总量上限，调大它才会让多出来的模型/记忆真正进入提示词；调小则会先砍记忆、再砍其它模型。

面板里「从 Hindsight 配置导入」会读 `~/.hindsight/coding-agent.json` 的 `apiUrl`/`apiToken`，token 直接进凭据库，不经过配置文件。

**网络代理**：插件用的是**普通 `fetch()`**，不碰 `dispatcher`、不自己建 `ProxyAgent`。这是 DSH 的规则——`@deepseek-ai/dsh-http-proxy` 在插件加载前装好 undici 全局 dispatcher，普通 fetch 自动走代理并遵守 `NO_PROXY`。反例是把某一份 undici 的 dispatcher 传给另一份的 fetch，会得到 `UND_ERR_INVALID_ARG: invalid onRequestStart method`。

## 压缩之后记忆还在不在

billion-context 这类压缩插件改写的是**消息**，系统提示词不在它的作用范围内。所以注入分成两半：

| 部分 | 去哪里 | 为什么 |
| --- | --- | --- |
| 两个核心页 + `## 记录约定` | **系统提示词**的一个 section（`hindsight-global:global-memory`，排在 `DEPLOYMENT_PERSONA_SUFFIX` 之后 1000） | 与具体会话无关，整场都该在；变成消息就会在第一次压缩时被摘要掉 |
| 其它心智模型 + 相关记忆 | 首步追加的一条 user 消息 | 与开场问题相关，长会话里本来也该让位 |

section 的 `text` 是 provider（`() => state.coreText`），DSH 每次装配提示词都会重新求值，所以刷新心智模型后下一轮就能看到新内容，不用重新注册。宿主没有 `systemPrompt` 注册表、或同名 section 被别的实例占用时，只记 `prompt:section-failed` / `prompt:section-unsupported`，注入退回"单条消息"的旧路径，不影响插件启动。

## 记录约定与会话归档

注入块的末尾固定带一段 `## 记录约定`，明确告诉模型：遇到跨仓库可复用的偏好、规范、决策、坑，就调用 `hindsight_global_remember` 写回，一次一条事实，不重复写。这段文字在预算裁剪之后追加，永远不会被截断；它随核心页一起进入系统提示词，所以上下文压缩也拿不走。

光靠引导仍可能漏写，所以另有一个默认关闭的**会话归档**：打开后，`agent/turn-stopping` 钩子在**本会话轮数 > `archiveAfterTurns`（默认 7）** 且模型整场从未成功写入时，把本会话最近 8 条用户原话（每条截到 500 字）连同仓库路径、时间、会话 id 写成一条带 `session-archive`/`session-digest` 标签的记忆。触发轮数可在面板第三张卡里改，1–100。

**为什么可能"一直没触发"**（三个条件同时成立才会写）：

1. 开关没开——`sessionArchive` 默认 `false`，面板第三张卡要勾上「会话归档」；
2. 轮数是"**大于** 7"——第 8 轮结束时才会写；7 轮整不写；
3. 模型在这场会话里成功调用过 `hindsight_global_remember` 就不归档（已经有记忆了，不重复记）。

排查时看 `~/.dsh/hindsight-global/boot.log`：触发会写 `archive:ok prompts=N`，跳过会写一次 `archive:skip reason=disabled|already-written|untracked`。轮次按"每轮用户消息"计数（同一轮多步只算一次），并且以会话 id 为键——即使宿主在步骤间换了 session 对象也不会丢计数。

它只补记忆缺口，不替代模型主动整理；失败只记 `archive:error`，成功记 `archive:ok prompts=N`，都不影响会话。旧配置里的 `autoCapture` 仍会被识别为 `sessionArchive`。

## 工具

| 工具 | 用途 |
| --- | --- |
| `hindsight_global_remember` | 把值得长期记住的事实写进全局 bank。`content` 必填，`context`/`tags` 可选；立即清掉注入缓存，下一次会话就能看到 |
| `hindsight_global_recall` | 按语义检索全局 bank，返回编号列表 |
| `hindsight_global_status` | 服务器 / bank / 记忆数 / 心智模型数 / 最近写入时间 |

三个工具都拒绝子代理会话（子代理写记忆会把一次性的中间结论也沉淀进去），并在没有 token 时给出可操作的提示。

## 面板

设置 → 全局记忆（Hindsight）：

1. **连接** — 服务器地址、测试连接（延迟 + 记忆数）、bank 名称
2. **凭据** — Key 状态点、`type="password"` 输入（已配置时只显示占位提示，不回显）、保存 / 清除、从 Hindsight 配置导入
3. **注入与工具** — 注入、工具、核心页、自动创建、会话归档、自动刷新六个开关 + 归档轮数、刷新间隔，改完即存
4. **全局 bank 内容** — 统计行、心智模型卡片（核心页排最前 + 角标、过期标记、重建按钮、超 400 字折叠）、记忆列表、"加载更多"

两个列表都有固定高度（320 px）和内部滚动，记忆再多也不会把页面撑长。

面板走插件自建的 `POST /api/hindsight-global/*` 路由：DSH 的 settings wire 只服务硬编码白名单，第三方页面必须自带路由。所有响应都不含 token。

## 出事了怎么办（应急预案）

DSH 启动是**全有或全无**：任何一个插件条目 `apply` 抛错或 import 失败，`boot()` 会 dispose 整棵树并抛 `dsh: plugin tree failed to load`。桌面版 profile 由 Electron 独占管理，`dsh --profile desktop` 直接被拒，所以恢复只能靠文件 + 重启。

插件自己有**三道保险**，按优先级：

1. 环境变量 `DSH_HINDSIGHT_GLOBAL_DISABLE=1`
2. 标记文件 `~/.dsh/hindsight-global/DISABLED`
3. 配置里的 `"enabled": false`

`apply()` 通体 try/catch，模块顶层无 I/O、无 await、无抛错，所有失败只写 `~/.dsh/hindsight-global/boot.log`。所以正常情况下它不会让 DSH 起不来；万一呢：

```bash
node ~/.dsh/hindsight-global/recover.mjs status    # 看现状 + boot.log 末尾
node ~/.dsh/hindsight-global/recover.mjs disable   # 备份 → 摘掉 bundle/依赖 → 清 patch 行 → 写 DISABLED
# 重启 DSH，此时一定能起来
node ~/.dsh/hindsight-global/recover.mjs enable    # 排查完再挂回去
node ~/.dsh/hindsight-global/recover.mjs restore   # 从最近备份整体还原（可传时间戳）
node ~/.dsh/hindsight-global/recover.mjs doctor     # 结构体检：JSON、目录、哨兵配对
```

`disable` 会先备份到 `~/.dsh/backups/hindsight-global/<时间戳>/`，然后同时改三处：`dsh.profile.bundles`、`dependencies`、profile 与 home 两层的 `cordis.patch.yml`（删掉 `id: hindsight-global` 的行和 `# HINDSIGHT-GLOBAL-KILL-*` 哨兵块）。幂等，可重复跑。

**手动兜底**（连脚本都跑不了时）：编辑 `~/.dsh/cordis.patch.yml`，加入

```yaml
- id: hindsight-global
  disabled: true
```

home 层在 profile 层之后合并，最后写入者生效，所以这一行足以压掉插件；再不行就把 `dsh-hindsight-global` 从 `~/.dsh/profiles/desktop/package.json` 的 `dsh.profile.bundles` 里删掉。

## 开发

```bash
npm run check      # node --check 全部文件
npm test           # 单元测试（config / core / inject / hindsight client）
npm run preflight  # 安装门禁：模块加载、client bundle 形态、apply 接线、注入冒烟、密钥卫生
```

`scripts/preflight.mjs` 不 spawn 子进程（沙箱里 `spawn` 可能 EPERM），改用 `import()` 证明模块可解析、`vm` 执行 client bundle 证明形态，再拿假 ctx 跑一遍 `apply()` 和一次 pre-step。

## 文件

```
index.js              host 入口：系统提示词 section 注册、pre-step 注入、三个工具、路由接线
client.js             设置面板（__ModuleLoader__ bundle，零构建）
lib/config.js         配置读写、规范化、停用开关、boot.log、日志脱敏
lib/core.js           两个核心页：固定 id、初始内容、创建/冷却/单飞/去标签迁移、source_query 同步
lib/autorefresh.js    后台检查：有新记忆就排队刷新心智模型（带冷却）
lib/hindsight.js      Hindsight HTTP 客户端（普通 fetch，符合 DSH 代理规则）
lib/inject.js         注入文本渲染（预算、截断、标题、core/recall 拆分）
lib/routes.js         /api/hindsight-global/* 路由
lib/service.js        配置 / 凭据 / 日志的薄服务层
scripts/recover.mjs   外部应急 CLI（复制到 ~/.dsh/hindsight-global/）
scripts/preflight.mjs 安装门禁
test/                 单元测试
locale/en.json        插件行的英文标题与说明（插件管理页读取）
locale/zh.json        同上，中文
icon.svg              插件图标（导出为 ./icon）
LICENSE               MIT
```

## 许可

MIT License，见 [LICENSE](LICENSE)。
