<p align="center"><img src="icon.svg" width="72" height="72" alt=""></p>

<h1 align="center">dsh-hindsight-global</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-hindsight-global"><img alt="npm" src="https://img.shields.io/npm/v/dsh-hindsight-global"></a>
  <img alt="node" src="https://img.shields.io/badge/node-%E2%89%A522-339933">
  <img alt="license" src="https://img.shields.io/badge/license-MIT-blue">
</p>

> 给 DeepSeek Harness 补一个**跨仓库的全局记忆**：换个仓库它还记得你是谁，上下文被压缩它也还在。

## 它解决什么

Hindsight 官方的 coding agent 插件按仓库分 bank，隔离得很干净，代价是每换一个仓库都要重新认识你一遍：

- 上次说过「不要用感叹号」「别写总结段落」，换个仓库又要再说一次；
- 某个技术决定是在别的仓库里讨论出来的，这里检索不到，又被重新推翻一遍；
- 长会话聊到后半程，注入的偏好被压缩插件摘要成一句「用户偏好是什么」的二手转述。

这个插件补的就是这一块：一个全局 bank（默认 `coding-agent::global`），跨仓库、跨会话共享。它只做三件事——把全局记忆注入进来、给模型一个写回的口子、给用户一个看得见的面板。

## 界面

设置 → 插件 → 全局记忆。服务器地址、bank、Key 都在这里改，下面的开关控制注入与工具。（截图里的服务器地址已隐去）

<p align="center"><img src="docs/panel.png" alt="全局记忆设置面板" width="100%"></p>

## 装

1. **设置 → 插件 → 添加插件 → 安装第三方插件**，填包目录的绝对路径；或者直接按包名装：`dsh plugin add dsh-hindsight-global`。
2. 重启 DSH。**设置 → 插件**里会出现「全局记忆」。
3. 点进去配三样：**服务器地址**（自建填到 `/agent` 这一级）、**API Key**（存进 DSH 凭据库，配置文件只留引用名）、**bank 名**（默认就好）。

仓库本身就是完整的 bundle，不需要 `npm install`，也没有构建步骤。本地目录安装走 `pnpm link`：目录移走或删掉，插件就失效，长期用请放在固定位置。

第一次装的核心页由服务端异步生成，此时先显示内置初始内容，下一次会话换成归纳后的正文。

## 压缩之后，核心页还在

billion-context 这类压缩插件改写的是**消息**，系统提示词不在它的作用范围内。所以注入被拆成两半：

| 部分 | 去哪里 | 为什么 |
| --- | --- | --- |
| 两个核心页 + 记录约定 | **系统提示词** | 与具体会话无关，整场都该在；变成消息就会在第一次压缩时被摘要掉 |
| 其它心智模型 + 相关记忆 | 会话首步的**一条消息** | 与开场问题相关，长会话里本来也该让位 |

代价是核心页常驻系统提示词，约 2K token 每轮；嫌重就把 `coreChars` 调小，或让核心页正文更精炼。

## 三个工具

| 工具 | 用途 |
| --- | --- |
| `hindsight_global_remember` | 把值得长期记住的事实写进全局 bank，下一次会话就能看到 |
| `hindsight_global_recall` | 按语义检索全局 bank |
| `hindsight_global_status` | 服务器 / bank / 记忆数 / 心智模型数 / 最近写入时间 |

三个工具都拒绝子代理会话——子代理写记忆会把一次性的中间结论也沉淀进去。

## 安全

- **Key 不进配置文件**：token 存在 DSH 凭据库，配置文件里只有引用名，面板也不回显。
- **日志不写正文**：`boot.log` 只记事件与长度，不写记忆内容、不写 Key。
- **网络只到一处**：所有请求发往你填的服务器地址，使用宿主统一的代理配置。

## 文档

配置项、注入预算、两个核心页、会话归档、日志速查、插件炸了怎么救、项目结构——都在 [docs/](docs/README.md)。

## 许可

MIT License，见 [LICENSE](LICENSE)。