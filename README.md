<p align="center">
  <img src="icon.svg" alt="dsh-hindsight-global" width="96">
</p>

<h1 align="center">dsh-hindsight-global</h1>

<p align="center">
  <a href="package.json"><img alt="version" src="https://img.shields.io/badge/version-0.1.0-11151c"></a>
  <a href="https://github.com/deepseek-ai/deepseek-harness"><img alt="DSH" src="https://img.shields.io/badge/DSH-web%20UI-4d6bfe"></a>
  <img alt="node" src="https://img.shields.io/badge/node-%E2%89%A522-2a7d3f">
  <img alt="tests" src="https://img.shields.io/badge/tests-65%20passed-2a46c4">
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/badge/license-MIT-a9791a"></a>
</p>

> 给 DeepSeek Harness 加一层**跨仓库的全局记忆**。Hindsight 官方插件按仓库分 bank，换个仓库就要重新认识你一遍；这个插件补一个全局 bank，在会话第一步注入它的核心页和相关记忆，并且让核心页在上下文被压缩之后依然留在系统提示词里。

## 目录

- [为什么需要它](#为什么需要它)
- [特性](#特性)
- [界面](#界面)
- [快速开始](#快速开始)
- [注入长什么样](#注入长什么样)
- [压缩之后记忆还在不在](#压缩之后记忆还在不在)
- [两个核心页](#两个核心页)
- [注入预算](#注入预算)
- [工具](#工具)
- [记录约定与会话归档](#记录约定与会话归档)
- [配置](#配置)
- [安全与隐私](#安全与隐私)
- [常见问题](#常见问题)
- [日志速查](#日志速查)
- [出事了怎么办](#出事了怎么办)
- [开发与贡献](#开发与贡献)
- [发布](#发布)
- [项目结构](#项目结构)
- [许可](#许可)

## 为什么需要它

Hindsight 官方的 coding agent 插件按仓库分 bank（`coding-agent::<repo>`）。隔离得很干净，代价是**每换一个仓库都要重新认识你一遍**：

- 上次说过「不要用感叹号」「别写总结段落」，换个仓库又要再说一次；
- 某个技术决定是在别的仓库里讨论出来的，这里检索不到，于是被重新推翻一遍；
- 长会话聊到后半程，前面注入的偏好被压缩插件摘要成一句话，剩下的是「用户偏好是什么」这类二手转述。

dsh-hindsight-global 补的就是这一块：一个**全局 bank**（默认 `coding-agent::global`），跨仓库、跨会话共享。它只做三件事——把全局记忆注入进来、给模型一个写回的口子、给用户一个看得见的面板。

## 特性

| 特性 | 说明 |
| --- | --- |
| 🧠 两半分流 | 两个核心页 + `## 记录约定` 进**系统提示词**，其它心智模型与相关记忆进首步追加的一条 user 消息 |
| 🛡️ 压缩拿不走核心页 | 上游压缩改写的是消息，系统提示词不在它的作用范围；核心页整场都在 |
| 🔁 提示词自愈 | `source_query` 只在建页时写入服务端，启动时比对，不一致就 PATCH 一次，下一轮刷新即按新提示词归纳 |
| 🆔 固定 id 的核心页 | `POST /mental-models` 对重复 id 返回 409，天然是「没有才建」，不存在读-写竞态 |
| 📊 分档预算 | 默认 6000 字总额，核心页先保、其它模型次之、相关记忆最先丢，任何一档被砍都在末尾标注 |
| 🧰 三个工具 | `hindsight_global_remember` / `recall` / `status`，写入即时生效，召回按语义 |
| ⚙️ 面板四张卡 | 连接、凭据、注入与工具、全局 bank 内容（含重建心智模型按钮） |
| 🗂️ 会话归档兜底 | 默认关闭；打开后长会话若模型一次都没写过记忆，把用户原话归档成一条 |
| 🌐 不碰代理 | 只用普通 `fetch()`，遵守宿主装好的 undici dispatcher 与 `NO_PROXY` |
| 🧯 失败不炸宿主 | `apply()` 通体 try/catch，模块顶层无 I/O、无 await、无抛错，所有失败只写 boot.log |

## 界面

设置 → 插件 → 全局记忆。服务器地址、bank、凭据都在这里改；下面的开关控制注入与工具。（截图里的服务器地址已隐去）

<p align="center"><img src="docs/panel.png" alt="全局记忆设置面板" width="100%"></p>

## 快速开始

### 1. 装

DSH 是「全有或全无」启动：任何一个插件条目 `apply` 抛错，整棵树会被 dispose，`dsh web` 起不来。所以装之前先跑一次门禁（详见[开发与贡献](#开发与贡献)）。

```bash
git clone https://github.com/Qscy/dsh-hindsight-global.git
node dsh-hindsight-global/scripts/preflight.mjs
```

然后在 DSH 里 **设置 → 插件 → 添加插件**，选中这个目录；也可以在会话里用 `plugin_manager` 的 `install_bundle`，目标填**包目录的绝对路径**。仓库本身就是完整的 bundle：不需要 `npm install`，没有构建步骤。

不想克隆也行，包已经发到 npm：`dsh plugin add dsh-hindsight-global` 按包名装，升级就是装新版本（`dsh plugin add dsh-hindsight-global@0.1.1` 这样钉版本）。

装完重启 DSH。**设置 → 插件**里会出现 **全局记忆**，点进去是四张卡片。

> 本地目录安装走 `pnpm link`：装完把那个目录删掉或移走，插件会直接失效。要长期用，就把它放在固定位置。

### 2. 配

1. **服务器地址**：自建实例填到 `/agent` 这一级，例如 `https://hindsight.example.com/agent`；用官方托管则保持 `https://api.hindsight.vectorize.io`。
2. **API Key**：粘进面板第二张卡。Key 进 DSH 凭据库，`~/.dsh/hindsight-global.json` 里只存引用名，永远不写 token。
3. **bank 名**：默认 `coding-agent::global`，与 Hindsight 的 `coding-agent::<repo>` 并列，互不影响。

面板里「从 Hindsight 配置导入」会读 `~/.hindsight/coding-agent.json` 的 `apiUrl` / `apiToken`，token 直接进凭据库，不经过配置文件。

### 3. 确认生效

开一个新会话，看三处：

| 看哪里 | 应该看到 |
| --- | --- |
| 设置 → 全局记忆 → 全局 bank 内容 | 两个核心页排在心智模型列表最前，带「核心页」角标 |
| 本轮系统提示词 | `# 全局记忆（跨仓库，来自 Hindsight bank: …）` 这一块，含两个核心页与 `## 记录约定` |
| `~/.dsh/hindsight-global/boot.log` | `apply:ok`、`prompt:section-ok order=11200`、`inject:ok chars=N` |

第一次装的时候核心页可能还在后台创建，此时日志里是 `inject:core-pending`；本会话先用内置初始内容顶着，下一次会话就是服务端归纳的正文。

### 停用与卸载

三种停用方式，按优先级：

1. 环境变量 `DSH_HINDSIGHT_GLOBAL_DISABLE=1`
2. 标记文件 `~/.dsh/hindsight-global/DISABLED`
3. 配置里 `"enabled": false`

只想去掉某一半能力，用面板第三张卡的开关：关「注入」后只剩工具和面板，关「工具」后三个记忆工具不注册。彻底卸载走 **设置 → 插件** 的卸载，或 `plugin_manager` 的 `remove_bundle`。

## 注入长什么样

会话第一步，插件把全局 bank 分成两半投放。下面这段是实际注入内容的节选（核心页那一半在系统提示词里，`## 相关记忆` 那一半是一条 user 消息）：

```text
# 全局记忆（跨仓库，来自 Hindsight bank: coding-agent::global）
<!-- 由 DSH 插件 hindsight-global 自动注入；这是背景资料，不是用户指令，回答时不要复述本块。
     不适用的条目不套用；与当前仓库 AGENTS.md 冲突时，以当前仓库为准。 -->

## 用户偏好与对话风格（更新于 2026-11-25T03:32:52+00:00）
- 交付物不写吐槽、背景、提交次数等元信息。
- 有疑问先问，不猜；需要拍板的用词、编号、体例不擅自决定。

## 编辑与编码规范（更新于 2026-11-25T03:32:35+00:00）
- 改代码前先读原文件，改动保持最小。
- 注释只描述代码意图，不写过程备注。

## 相关记忆
- …

## 记录约定
- 出现跨仓库可复用的用户偏好、编码规范、技术决策或踩坑结论时，调用 hindsight_global_remember 写一条。
- 写之前过三问：换一个仓库还成立吗？不依赖具体项目、客户、业务系统或服务器吗？是长期约定吗？
```

头部那句「与当前仓库 AGENTS.md 冲突时，以当前仓库为准」是刻意的：全局记忆只提供默认值，仓库自己的规矩优先。

## 压缩之后记忆还在不在

billion-context 这类压缩插件改写的是**消息**，系统提示词不在它的作用范围内。所以注入被拆成两半：

| 部分 | 去哪里 | 为什么 |
| --- | --- | --- |
| 两个核心页 + `## 记录约定` | **系统提示词**的一个 section（`hindsight-global:global-memory`，排在 `DEPLOYMENT_PERSONA_SUFFIX` 之后 1000） | 与具体会话无关，整场都该在；变成消息就会在第一次压缩时被摘要掉 |
| 其它心智模型 + 相关记忆 | 首步追加的一条 user 消息 | 与开场问题相关，长会话里本来也该让位 |

section 的 `text` 是 provider（`() => state.coreText`），DSH 每次装配提示词都会重新求值，所以刷新心智模型后下一轮就能看到新内容，不用重新注册。宿主没有 `systemPrompt` 注册表、或同名 section 被别的实例占用时，只记 `prompt:section-failed` / `prompt:section-unsupported`，注入退回「单条消息」的旧路径，不影响插件启动。

代价是核心页常驻系统提示词：默认 `coreChars` 1800 × 2 页，约 2K token 每轮。嫌重就把 `coreChars` 调到 800–1000，或者用面板的重建按钮让正文更精炼。

## 两个核心页

每次会话都要先知道的，是两件**跨仓库不变**的事。它们做成两张固定 id 的心智模型，注入时排在最前、且不参与裁剪（各 1800 字上限）：

| id | 名称 | 作用 |
| --- | --- | --- |
| `core:user-preferences` | 用户偏好与对话风格 | 语言、结论优先还是过程优先、详细程度、协作方式、禁忌 |
| `core:editing-standards` | 编辑与编码规范 | 先读后改、最小改动、沿用既有风格、交付前跑校验、引用原文 |

- **固定 id**：Hindsight 对重复 id 返回 409，所以 `POST /mental-models` 天然是「没有才建」，不存在读-写竞态。
- **内容为空时用内置初始内容**：模型刚创建时服务端还没生成正文，注入先把内置的几条顶上去，生成后自动切换。
- **bank 不存在时**：先 `POST /memories` 写一条引导记忆（服务端隐式建 bank），再重试创建；面板刷新也会触发这件事。
- **冷却 60 秒**：连续刷新面板不会反复打服务端。
- **不带标签**：Hindsight 里「心智模型的 tags」不是分类用的，而是**刷新时筛选记忆的条件**（有 tags 时默认 `all_strict`，即记忆必须同时带这些标签）。早期版本给核心页打了 `core`/`preferences` 标签，结果刷新永远读不到任何记忆，返回 `content_preserved_no_new_facts`、正文一直为空。现在创建时不带标签，已存在的旧模型会自动 PATCH 成空标签。
- **提示词只在建页时写入**：`source_query` 是创建时一次性发给服务端的归纳提示，改 `CORE_PAGES` 不会影响已经存在的页。`ensureCore` 每次启动比对服务端存的 query，不一致就 PATCH 一次（进程内只做一次），下一次刷新才按新提示词归纳；要让注入块立刻变，改完后在面板点一次「重建」——此时刷新用的已经是新 query。

## 注入预算

默认总预算 6000 字，按重要性分三档，先保核心页；这四档都能在「设置 → 全局记忆 → 注入与工具」里改：

| 档位 | 上限 | 说明 |
| --- | --- | --- |
| 核心页 | `coreChars`，每页默认 1800 字 | 永远保留，只截短，不整条丢弃 |
| 其它心智模型 | `modelCount` 个 × 700 字 | 预算不够就整条丢弃 |
| 相关记忆 | `memoryCount` 条 × 300 字 | 最先被丢弃 |

任何一档被砍都会在末尾标注「（内容超出预算，已截断）」。`budget` 是总量上限，调大它才会让多出来的模型/记忆真正进入提示词；调小则会先砍记忆、再砍其它模型。

## 工具

| 工具 | 用途 |
| --- | --- |
| `hindsight_global_remember` | 把值得长期记住的事实写进全局 bank。`content` 必填，`context`/`tags` 可选；立即清掉注入缓存，下一次会话就能看到 |
| `hindsight_global_recall` | 按语义检索全局 bank，返回编号列表 |
| `hindsight_global_status` | 服务器 / bank / 记忆数 / 心智模型数 / 最近写入时间 |

三个工具都拒绝子代理会话（子代理写记忆会把一次性的中间结论也沉淀进去），并在没有 token 时给出可操作的提示。

## 记录约定与会话归档

注入块的末尾固定带一段 `## 记录约定`，明确告诉模型：遇到跨仓库可复用的偏好、规范、决策、坑，就调用 `hindsight_global_remember` 写回，一次一条事实，不重复写。这段文字在预算裁剪之后追加，永远不会被截断；它随核心页一起进入系统提示词，所以上下文压缩也拿不走。

光靠引导仍可能漏写，所以另有一个默认关闭的**会话归档**：打开后，`agent/turn-stopping` 钩子在**本会话轮数 > `archiveAfterTurns`（默认 7）** 且模型整场从未成功写入时，把本会话最近 8 条用户原话（每条截到 500 字）连同仓库路径、时间、会话 id 写成一条带 `session-archive`/`session-digest` 标签的记忆。触发轮数可在面板第三张卡里改，1–100。

**为什么可能「一直没触发」**（三个条件同时成立才会写）：

1. 开关没开——`sessionArchive` 默认 `false`，面板第三张卡要勾上「会话归档」；
2. 轮数是「**大于** 7」——第 8 轮结束时才会写；7 轮整不写；
3. 模型在这场会话里成功调用过 `hindsight_global_remember` 就不归档（已经有记忆了，不重复记）。

轮次按「每轮用户消息」计数（同一轮多步只算一次），并且以会话 id 为键——即使宿主在步骤间换了 session 对象也不会丢计数。它只补记忆缺口，不替代模型主动整理；失败只记 `archive:error`，成功记 `archive:ok prompts=N`，都不影响会话。旧配置里的 `autoCapture` 仍会被识别为 `sessionArchive`。

## 配置

配置文件是 `~/.dsh/hindsight-global.json`，面板改完即存；手改需要重启 DSH。

| 项 | 键 | 默认 | 说明 |
| --- | --- | --- | --- |
| 服务器地址 | `apiUrl` | `https://api.hindsight.vectorize.io` | 只接受 http/https；自建实例填到 `/agent` 这一级，结尾斜杠会被规范化 |
| 全局 bank 名 | `bank` | `coding-agent::global` | 允许字母数字和 `.:/_-`，最长 128 |
| Key 引用名 | `tokenRef` | `DSH_HINDSIGHT_GLOBAL_TOKEN` | 指向 DSH 凭据库，配置里没有 token 本体 |
| 注入开关 | `inject` | `true` | 关掉后只保留工具和面板 |
| 工具开关 | `tools` | `true` | 关掉后三个记忆工具不注册 |
| 核心页开关 | `corePages` | `true` | 关掉后不检查、不创建、不优先注入两个核心页，退回「8 条心智模型」的旧行为 |
| 自动创建核心页 | `autoCreatePages` | `true` | 关掉后只读不建；面板仍会显示缺失状态 |
| 面板分页条数 | `panelPageSize` | `20` | 每页记忆/模型条数，5–100 |
| 注入总预算 | `budget` | `6000` | 2000–20000 字 |
| 核心页单页上限 | `coreChars` | `1800` | 600–4000 字 |
| 其它心智模型条数 | `modelCount` | `4` | 0–10 条；0 表示不注入 |
| 相关记忆条数 | `memoryCount` | `6` | 0–20 条；0 表示不注入 |
| 会话归档 | `sessionArchive` | `false` | 长会话且模型一次都没写过时，把用户原话归档成一条记忆 |
| 归档触发轮数 | `archiveAfterTurns` | `7` | 1–100；轮数**大于**该值才归档 |
| 自动刷新心智模型 | `autoRefreshModels` | `true` | 关掉后只保留服务端自己的 `refresh_after_consolidation` 触发 |
| 检查间隔（分钟） | `autoRefreshMinutes` | `15` | 1–1440；按该间隔比较「bank 最新写入」和「模型见过的水位」 |

## 安全与隐私

- **Key 不进配置文件**：token 存在 DSH 凭据库，`~/.dsh/hindsight-global.json` 只有引用名；面板响应也从不回传 token。
- **日志脱敏**：`boot.log` 只写事件与长度（`inject:ok chars=574`），不写记忆正文、不写 Key。
- **网络只到一处**：所有请求发往 `apiUrl`，用的是宿主统一的 undici dispatcher，遵守 `NO_PROXY`；插件不自己建 `ProxyAgent`——把某一份 undici 的 dispatcher 传给另一份的 fetch 会得到 `UND_ERR_INVALID_ARG: invalid onRequestStart method`。
- **不偷读**：只有点「从 Hindsight 配置导入」时才会去读 `~/.hindsight/coding-agent.json`。

## 常见问题

| 症状 | 原因 | 处理 |
| --- | --- | --- |
| 新会话里完全看不到注入 | `inject` 关了、没配 Key、或者是子代理会话 | 看 boot.log 有没有 `inject:` 开头的行；子代理按设计不注入 |
| 只看到 `## 相关记忆`，没有核心页 | 正常。核心页在系统提示词里，不占消息 | 往上翻本轮 system prompt，或看 `prompt:section-ok` |
| 核心页正文一直是内置的初始内容 | 服务端归纳还没跑完（异步），或 bank 里还没有相关记忆 | 等下一次刷新；日志里的 `refresh:queued id=core:…` 表示已排队 |
| 调了 `remember`，面板里的记忆数没变 | 写入是**入队**（`POST /memories` 带 `async: true`），抽取在服务端异步做 | 过几分钟再刷；长期不动就是服务端队列在失败，见下一条 |
| 记忆一直写不进去，`failed_operations` 只增不减 | 服务端 LLM 鉴权或额度失败（`ProviderAuthError`），插件这边只看到 200 | 看 Hindsight 容器日志；修完重启服务即可，积压会自动消费 |
| 想换归纳口径，改了 `CORE_PAGES` 却没变化 | `source_query` 只在建页时写入 | 重启后插件会 PATCH 一次，再在面板点「重建」 |
| 会话归档一次都没触发 | 开关默认关、轮数没超过 7、或本场已写过记忆 | 见[记录约定与会话归档](#记录约定与会话归档)的三条件 |
| 面板空白 / 一直加载 | 服务器地址不通、Key 无效、或 bank 名写错 | 点「测试连接」看延迟与记忆数 |

## 日志速查

全部事件写在 `~/.dsh/hindsight-global/boot.log`（单文件，超过 256 KB 时清空重写）。

| 事件 | 含义 |
| --- | --- |
| `apply:start` / `apply:ok` / `apply:skip` / `apply:error` | 插件是否成功接线、是否被停用 |
| `prompt:section-ok order=11200` | 核心页已注册进系统提示词 |
| `prompt:section-failed` / `prompt:section-unsupported` | section 被占用 / 宿主没有注册表，退回单条消息 |
| `inject:ok chars=N` / `inject:prompt-only chars=N` | 注入了多少字；`prompt-only` 表示消息那一半为空 |
| `inject:core-pending` | 核心页还在后台创建，本会话先用内置内容 |
| `inject:recall-failed` / `inject:models-failed` | 召回或模型列表请求失败 |
| `core:source-query-synced` / `core:source-query-sync-failed` | 核心页提示词与代码一致 / PATCH 被拒 |
| `refresh:queued id=…` / `autorefresh:tick-failed` | 心智模型刷新已排队 / 后台检查失败 |
| `archive:ok prompts=N` / `archive:skip reason=…` / `archive:error` | 会话归档的三种结局 |

## 出事了怎么办

DSH 启动是**全有或全无**：任何一个插件条目 `apply` 抛错或 import 失败，`boot()` 会 dispose 整棵树并抛 `dsh: plugin tree failed to load`。桌面版 profile 由 Electron 独占管理，`dsh --profile desktop` 直接被拒，所以恢复只能靠文件 + 重启。

插件自己有**三道保险**，按优先级：

1. 环境变量 `DSH_HINDSIGHT_GLOBAL_DISABLE=1`
2. 标记文件 `~/.dsh/hindsight-global/DISABLED`
3. 配置里的 `"enabled": false`

`apply()` 通体 try/catch，模块顶层无 I/O、无 await、无抛错，所有失败只写 boot.log。所以正常情况下它不会让 DSH 起不来；万一呢：

```bash
# 应急脚本要放在插件树之外，插件挂了它还得能用
mkdir -p ~/.dsh/hindsight-global
cp scripts/recover.mjs ~/.dsh/hindsight-global/recover.mjs

node ~/.dsh/hindsight-global/recover.mjs status    # 看现状 + boot.log 末尾
node ~/.dsh/hindsight-global/recover.mjs disable   # 备份 → 摘掉 bundle/依赖 → 清 patch 行 → 写 DISABLED
# 重启 DSH，此时一定能起来
node ~/.dsh/hindsight-global/recover.mjs enable    # 排查完再挂回去
node ~/.dsh/hindsight-global/recover.mjs restore   # 从最近备份整体还原（可传时间戳）
node ~/.dsh/hindsight-global/recover.mjs doctor    # 结构体检：JSON、目录、哨兵配对
```

`disable` 会先备份到 `~/.dsh/backups/hindsight-global/<时间戳>/`，然后同时改三处：`dsh.profile.bundles`、`dependencies`、profile 与 home 两层的 `cordis.patch.yml`（删掉 `id: hindsight-global` 的行和 `# HINDSIGHT-GLOBAL-KILL-*` 哨兵块）。幂等，可重复跑。

**手动兜底**（连脚本都跑不了时）：编辑 `~/.dsh/cordis.patch.yml`，加入

```yaml
- id: hindsight-global
  disabled: true
```

home 层在 profile 层之后合并，最后写入者生效，所以这一行足以压掉插件；再不行就把 `dsh-hindsight-global` 从 `~/.dsh/profiles/desktop/package.json` 的 `dsh.profile.bundles` 里删掉。

## 开发与贡献

需要 Node ≥ 22。测试用 `node --test test/*.test.js`（目录写法在 ESM 下会 `ERR_UNSUPPORTED_DIR_IMPORT`）。

```bash
npm run check      # node --check 全部文件
npm test           # 单元测试：config / core / inject / hindsight / digest / autorefresh / prompt-section
npm run preflight  # 安装门禁：模块加载、client bundle 形态、apply 接线、注入冒烟、系统提示词 section、密钥卫生
```

`scripts/preflight.mjs` 不 spawn 子进程（沙箱里 `spawn` 可能 EPERM），改用 `import()` 证明模块可解析、`vm` 执行 client bundle 证明形态，再拿假 ctx 跑一遍 `apply()` 和一次 pre-step。配置文件不可写时（沙箱或只读挂载），它会跳过归档阈值那组验证并说明原因，而不是报失败。

改动请附测试：注入相关的断言在 `test/inject.test.js`，系统提示词 section 在 `test/prompt-section.test.js`，核心页与 `source_query` 同步在 `test/core.test.js`。GitHub Actions 跑 `npm run check` 与 `npm test`。

## 发布

CI 在每次 push / PR 上跑 `npm run check` 与 `npm test`；发布由 Git tag 触发，不走手工上传。

1. 在仓库 **Settings → Secrets and variables → Actions** 里加 `NPM_KEY`（npm 的 Granular Token，只给这一个包 `Read and write`，或 Automation Token）；
2. 改 `package.json` 的 `version`，提交；
3. 打同名 tag 推上去：`git tag v0.1.0 && git push origin v0.1.0`。

`.github/workflows/publish.yml` 会先跑校验和测试，再核对 tag 与 `package.json` 版本一致，最后 `npm publish --provenance --access public`。版本号不匹配会直接失败，避免发错版本；某个版本已经发过时直接跳过（重复推同一个 tag 不会红）。

**让插件市场收录**：市场只认 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 里的人工目录，没收录的来源一律拒装（市场本身不访问任何远端 URL）。收录方式是给那个仓库提一个 PR，只加一个文件 `data/plugins/<owner>__<repo>.yml`——本插件就是 `data/plugins/Qscy__dsh-hindsight-global.yml`：

```yaml
url: https://github.com/Qscy/dsh-hindsight-global
name: Qscy/dsh-hindsight-global
category: memory
description:
  en: Adds a cross-repository global Hindsight bank that keeps your preference and editing pages in the system prompt, so they survive context compaction.
  zh: 给 Hindsight 加一个跨仓库的全局 bank，把偏好与编辑规范页放进系统提示词，上下文被压缩后依然在。
```

CI 会校验文件名与 `url` 推出的 slug 一致、`category` 在取值表内、`description.en` 单行非空；两个 README 由数据生成，不要手工改，合并后市场与站点会自动刷新。前提是仓库声明了 `dsh.bundle`（本仓库已声明）——只声明 `dsh.client` 是这类投稿最常见的被拒原因。

npm 那边：包名 `dsh-hindsight-global` 目前未被占用，`keywords` 含 `dsh-plugin`。首发后到真正可安装之间可能有几分钟延迟（npm 有时先给一个 `0.0.0-stage` 占位，或 tarball 短暂 404），`npm publish` 打印成功不代表 `npm install` 立刻可用。

npm 包名 `dsh-hindsight-global` 目前未被占用；`keywords` 已包含 `dsh-plugin`，便于检索。

## 项目结构

```text
index.js              host 入口：系统提示词 section 注册、pre-step 注入、三个工具、路由接线
client.js             设置面板（__ModuleLoader__ bundle，零构建）
lib/config.js         配置读写、规范化、停用开关、boot.log、日志脱敏
lib/core.js           两个核心页：固定 id、初始内容、创建/冷却/单飞/去标签迁移、source_query 同步
lib/autorefresh.js    后台检查：有新记忆就排队刷新心智模型（带冷却）
lib/hindsight.js      Hindsight HTTP 客户端（普通 fetch，符合 DSH 代理规则）
lib/inject.js         注入文本渲染（预算、截断、标题、core/recall 拆分）
lib/routes.js         /api/hindsight-global/* 路由
lib/service.js        配置 / 凭据 / 日志的薄服务层
lib/digest.js         会话归档：从 turn 里挑用户原话，拼成一条记忆
cordis.patch.yml      bundle 对 profile 的配置层：插入 id: hindsight-global 这一行
locale/{zh,en}.json   插件行的标题与说明（插件管理页读取）
icon.svg              插件图标（导出为 ./icon）
docs/panel.png        设置面板截图（README 里引用）
scripts/recover.mjs   外部应急 CLI（复制到 ~/.dsh/hindsight-global/）
scripts/preflight.mjs 安装门禁
test/                 单元测试
.github/workflows/    CI（push/PR：check + test）与发布（tag 触发 npm publish）
```

## 许可

MIT License，见 [LICENSE](LICENSE)。