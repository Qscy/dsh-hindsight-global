# 开发与项目结构

## 环境

需要 Node ≥ 22。测试用 `node --test test/*.test.js`（传目录在 ESM 下会 `ERR_UNSUPPORTED_DIR_IMPORT`）。

```bash
npm run check      # node --check 全部文件
npm test           # 单元测试：config / core / inject / hindsight / digest / autorefresh / prompt-section
npm run preflight  # 安装门禁：模块加载、client bundle 形态、apply 接线、注入冒烟、系统提示词 section、密钥卫生
```

`scripts/preflight.mjs` 不 spawn 子进程（沙箱里 `spawn` 可能 EPERM），改用 `import()` 证明模块可解析、`vm` 执行 client bundle 证明形态，再拿假 ctx 跑一遍 `apply()` 和一次 pre-step。配置文件不可写时（沙箱或只读挂载），它会跳过归档阈值那组验证并说明原因，而不是报失败。

## 测试要求

改动请附测试：注入相关的断言在 `test/inject.test.js`，系统提示词 section 在 `test/prompt-section.test.js`，核心页与 `source_query` 同步在 `test/core.test.js`。GitHub Actions 跑 `npm run check` 与 `npm test`。

## 项目结构

```text
index.js              host 入口：系统提示词 section 注册、pre-step 注入、三个工具、路由接线
client.js             设置面板（__ModuleLoader__ bundle，零构建）
lib/config.js         配置读写、规范化、停用开关、boot.log、日志脱敏
lib/core.js           两个核心页：固定 id、初始内容、创建/冷却/单飞/去标签迁移、source_query 同步
lib/autorefresh.js    后台检查：按刷新策略（新增/更新/定时）排队刷新心智模型（带最短间隔冷却）
lib/hindsight.js      Hindsight HTTP 客户端（普通 fetch，符合 DSH 代理规则）
lib/inject.js         注入文本渲染（预算、截断、标题、core/recall 拆分）
lib/routes.js         /api/hindsight-global/* 路由
lib/service.js        配置 / 凭据 / 日志的薄服务层
lib/digest.js         会话归档：从 turn 里挑用户原话，拼成一条记忆
cordis.patch.yml      bundle 对 profile 的配置层：插入 id: hindsight-global 这一行
locale/{zh,en}.json   插件行的标题与说明（插件管理页读取）
icon.svg              插件图标（导出为 ./icon）
docs/                 本目录（README 里引用的截图与文档）
scripts/recover.mjs   外部应急 CLI（复制到 ~/.dsh/hindsight-global/）
scripts/preflight.mjs 安装门禁
test/                 单元测试
.github/workflows/    CI（push/PR：check + test）与发布（tag 触发 npm publish）
```