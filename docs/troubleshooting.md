# 排查手册

## 常见问题

| 症状 | 原因 | 处理 |
| --- | --- | --- |
| 新会话里完全看不到注入 | `inject` 关了、没配 Key、或者是子代理会话 | 看 boot.log 有没有 `inject:` 开头的行；子代理按设计不注入 |
| 只看到 `## 相关记忆`，没有核心页 | 正常。核心页在系统提示词里，不占消息 | 往上翻本轮 system prompt，或看 `prompt:section-ok` |
| 核心页正文一直是内置的初始内容 | 服务端归纳还没跑完（异步），或 bank 里还没有相关记忆 | 等下一次刷新；日志里的 `refresh:queued id=core:…` 表示已排队 |
| 调了 `remember`，面板里的记忆数没变 | 写入是**入队**（`POST /memories` 带 `async: true`），抽取在服务端异步做 | 过几分钟再刷；长期不动就是服务端队列在失败，见下一条 |
| 记忆一直写不进去，`failed_operations` 只增不减 | 服务端 LLM 鉴权或额度失败（`ProviderAuthError`），插件这边只看到 200 | 看 Hindsight 容器日志；修完重启服务即可，积压会自动消费 |
| 想换归纳口径，改了 `CORE_PAGES` 却没变化 | `source_query` 只在建页时写入 | 重启后插件会 PATCH 一次，再在面板点「重建」 |
| 会话归档一次都没触发 | 开关默认关、轮数没超过 7、或本场已写过记忆 | 见 [configuration.md](configuration.md#记录约定与会话归档) 的三条件 |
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