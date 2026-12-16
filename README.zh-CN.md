# Echo

[English](README.md) · **简体中文**

[![下载 Windows x64 免安装包](https://img.shields.io/badge/Download-Windows%20x64-31514e?style=flat)](https://github.com/HZWZ01/echo/releases/download/v0.3.0/Echo-0.3.0-win-x64.zip)
[![v0.3.0 Public Preview](https://img.shields.io/badge/preview-v0.3.0-805529)](https://github.com/HZWZ01/echo/releases/tag/v0.3.0)
[![Windows CI](https://github.com/HZWZ01/echo/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/HZWZ01/echo/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/badge/license-MIT-56677a)](LICENSE)

为自己写作，另一股思绪偶尔在页边浮现。

![书写时，回声在页边浮现又褪去](docs/media/echo.gif)

*实际编辑器录屏，时长 20 秒。文稿和回声为预设示例，演示中加快了褪去速度。*

Echo 是一个本地优先的桌面写作环境，用来试验一种“环境式”的人机共思：你写给自己，AI 不是被问的对象，而是坐在同一个房间里的另一个人。它多数时候沉默，偶尔在页边留下一句话。这句话不需要回应，过一会儿会自己褪去。

> 这是一个实验仪器，不是产品。设计思路、取舍和未决问题见 [docs/DESIGN.md](docs/DESIGN.md)（[English](docs/DESIGN.en.md)）。

界面默认跟随系统。可在「菜单 → 常规 → 界面语言」切换简体中文和英文。回声语言依然跟随正文。

![中文信纸与两侧的页边回声](docs/media/page-zh.png)

[英文信纸](docs/media/page-en.png) · [查看引文上下文](docs/media/source.png) · [示例引文出处《爱丽丝梦游仙境》](https://www.gutenberg.org/files/11/11-h/11-h.htm#chap10)

## Windows x64 免安装预览版

[下载 Windows x64 免安装包](https://github.com/HZWZ01/echo/releases/download/v0.3.0/Echo-0.3.0-win-x64.zip) · [SHA-256 校验文件](https://github.com/HZWZ01/echo/releases/download/v0.3.0/Echo-0.3.0-win-x64.zip.sha256)

程序未签名。在下载目录中打开 PowerShell，执行以下命令核对文件。

```powershell
(Get-FileHash .\Echo-0.3.0-win-x64.zip -Algorithm SHA256).Hash -eq ((Get-Content .\Echo-0.3.0-win-x64.zip.sha256 -Raw) -split '\s+')[0]
```

结果为 `True` 后，完整解压 ZIP 并打开 **Echo.exe**。无需安装 Node.js。文稿和偏好保存在本机应用数据目录，启动前请关闭其他 Echo 实例。

空白首页有可重播的离线示例。点击「写下第一页」，试着连续写几段。左下角的圆点可以暂停旁观。本地模拟使用预设规则，无需账号。

## 从源码启动

在 Windows x64 下执行 `npm run package:win` 可在 `out/` 生成免安装包与校验值。再执行 `npm run verify:win`，可在临时目录验证解压后的程序及异常退出恢复。

推荐 Node.js 24 LTS，支持范围见 `package.json`。

[0.3.0 更新记录](CHANGELOG.md) · [隐私说明](PRIVACY.md) · [安全问题反馈](SECURITY.md)

```bash
npm ci
npm run dev      # 开发模式（热更新）
npm start        # 构建后运行
```

首次启动默认使用 **本地模拟（Mock）** 来源：不联网、不发送任何文字，可以直接感受节奏、位置和褪色。

## 保存与恢复

连续输入时，首次改动约半秒后会尝试保存。写入失败时请先复制正文，检查磁盘空间和权限后点击「重试」。最后一次保存失败会阻止正常关窗。强制结束仍可能丢失最近一次成功保存之后的文字。若文件替换中断，重启后请在首页核对单独恢复的副本。恢复稿文件名以 `-recovered.md` 结尾，重名时会在扩展名前追加 `x`。

## 使用

| 操作 | 方式 |
|---|---|
| 首页 | 启动时进入首页，每一页单独一张卡片，最新的在前。点卡片打开，悬停卡片点 `×` 移到回收站（可撤销） |
| 新的一页 | `Ctrl+N`（macOS：`⌘N`），首页和页面里都能用 |
| 回到首页 | `Ctrl+H`，或点左上角的 `Echo`。什么都没写的空白页离开时会自动丢弃 |
| 写 | 直接写。没有发送按钮，每 0.5 秒自动保存 |
| 暂停 / 继续旁观 | `⌘.`（Windows/Linux：`Ctrl+.`；被输入法占用时用 `Ctrl+Shift+O`），或点左下角的小圆点 |
| 菜单（文稿、回声设置、发送记录） | `⌘,`（Windows/Linux：`Ctrl+,`；被输入法占用时用 `Ctrl+Shift+M`），或点右上角的 `···` |
| 留下一条回声（不让它褪去） | 点击它；再点一次让它继续褪去 |
| 看一条回声从哪里长出来 | 悬停：原文中对应的片段会淡淡高亮 |

## 信纸与页边

菜单 → 常规 → 外观可选择正文字体和字号（14–40 px），也可载入本机字体。偏好保存在本机，对所有文稿生效，回声大小不变。正文默认以霞鹜文楷和 Caveat 显示，字体随应用离线提供。右上角显示文稿文件名中的创建日期，日期和横线不会写入 Markdown。宽窗口根据原句附近的空位选择左右页边，窗口宽度不超过 960 CSS 像素时合并到右侧。缩放会相应调整布局。

## v0.2.1 回声与诊断

- 悬停联想到前文的回声时，如果模型提供了可定位的早期原句，两处原文会同时高亮。右键拂去回声。打开「回声 → 回看已褪去或拂去的回声」后，点击可重新留下。拂去只隐藏，不删除历史。
- 「回声 → 回声偏好 → 实验 · 延迟浮现」默认关闭。开启后随机延迟 4–12 秒，与停笔无关。等待中暂停或切换文稿会取消本次显示。
- 「发送了什么 → 本地诊断 · 累计」可检查主动沉默、被过滤、跳过、出错及已发出的次数。模拟和远程分开统计，包含触发原因、出场视角、引文核对结果及各阶段平均耗时。自定义视角合并统计，耗时截至主进程完成处理，不含渲染和淡入。
- 本地诊断只保存汇总，不另存正文、回复、角色描述、书名或文稿标识。留下和拂去按操作次数统计，褪去只计页面打开且未回看时观察到的变化。它们不能直接衡量回声价值。
- 长文优先保留新文字，并尽量保留开篇及近期上下文。模型会被要求避开格言套话与重复观点。本地只检查可识别的文字重复和直接称呼，不能准确识别所有同义改写。

## v0.2 自然模式

默认直接写。远程模型每次只收到一次共用的视角选择任务，可以沉默，也可以从多个视角中选一个。人物视角生成的文字属于 AI。悬停查看视角，点击回声保留。离线 Mock 只演示节奏与排版。

- **回声 → 回声偏好 → 自定义**。选择角色、添加自己的视角、调节语气和节奏。切回自然仍保存这些偏好。旧版调过语气、频率、停留时间或实验开关的用户会保留自定义模式。
- **重读时允许新的回声**默认关闭（0.2.1 及更早版本默认开启，已经保存过设置的用户保持原值）。开启后，打开旧稿并保持未编辑约一分钟，窗口在前台时可能获得一次新解读。即使没有打字，已保存文字也可能发给所选模型，包括光标所在段。开关在回声页。
- **允许联网核对书中原句**默认关闭。开启并接入远程模型后，模型可自由提出候选书名和原句。第一次核对下载 Project Gutenberg 目录（约 21 MB，保存在本机，重启后可复用），本地按书名查找，按书号获取文本。书站会看到连接和书号，不接收文稿或搜索词。单条引文等待上限为 20 秒，超时后公共目录可以继续下载，最长 10 分钟。暂停旁观、关闭联网核对或切换来源会终止下载。
- 引文只有在对应版本中逐字匹配才展示（中文排版空白合并去除，英文保留词间空格，标点须匹配。纯汉字引文去掉标点后至少 6 字，其他引文至少 10 个有效字符）。作者、作品名和可用的译者信息取自版本头。点击作品名查看附近原文，另可在浏览器中打开全文。这里核实的是版本中出现过这段文字，叙述者、对白、序言或书中转引不一定代表作者的观点。目录外作品、译本差异、未匹配或超时均保持沉默。

## 接入真实模型

在菜单 → 回声 → 来源 中选择：

1. **ChatGPT 账号（Plus / Pro）**：使用 OpenAI 官方的 *Sign in with ChatGPT*（面向开源应用的 token sharing 路线）。登录前 Echo 会说明它会在后台发送文字，你点“同意并用 ChatGPT 登录”后才会打开系统浏览器授权。未同意时不会向 ChatGPT 请求模型列表或生成回声。额度计入你的 ChatGPT 套餐。只有 Plus 和 Pro 可以共享套餐额度，可以在 ChatGPT 的 Settings → Usage 里给单个应用设每周上限。
2. **API key**：用你自己的 key，按对应平台的 API 账户计费。可选：

   | 来源 | 接口 | 默认模型 |
   |---|---|---|
   | OpenAI | 官方 Responses API | `gpt-5-mini` |
   | Anthropic Claude | 官方 Anthropic SDK | `claude-opus-5-5` |
   | Google Gemini | Gemini 的 OpenAI 兼容接口 | 账户模型列表里的第一个 |
   | 通义千问 Qwen（阿里云百炼） | DashScope 兼容模式，可切换国际站 | `qwen-plus` |
   | MiniMax | OpenAI 兼容接口，可切换国际站 | `MiniMax-M4` |
   | DeepSeek | OpenAI 兼容接口 | `deepseek-chat` |
   | Kimi（月之暗面） | OpenAI 兼容接口，可切换国际站 | 账户模型列表里的第一个 |
   | 智谱 GLM | OpenAI 兼容接口，可切换 Z.ai | 账户模型列表里的第一个 |
   | OpenRouter | OpenAI 兼容接口 | 账户模型列表里的第一个 |
   | 其他 OpenAI 兼容接口 | 自填地址，例如本地 Ollama `http://127.0.0.1:11434/v1`（可不填 key） | 账户模型列表里的第一个 |

   先核对目标，点击「应用地址」后再填写 key。远程地址必须使用 HTTPS，只有自定义本机回环服务可以免 key。每个来源按协议、主机和端口分别保存 key，同一站点的不同路径共用 key。升级到 0.2.2 后，兼容接口的旧 key 需要重新输入一次。固定的 OpenAI 和 Anthropic 接口不受影响。

模型可以从账户列表里选（`GET /models`），也可以直接填写模型名。ChatGPT 路线的“默认”是账户列表里的第一个模型。推理模型输出的 `<think>…</think>` 会被去掉，只保留回声本身。

凭据通过 Electron `safeStorage` 加密，在支持的系统上请求文件权限 0600。如果系统加密不可用，凭据只保存在内存里，本次运行有效，不会写入明文。

## 数据在哪里

以下文件保存在本机。使用远程模型并开启旁观时，Echo 会自动发送文稿片段及上下文。详见[隐私说明](PRIVACY.md)。

```
macOS:   ~/Library/Application Support/echo/
Windows: %APPDATA%\echo\
Linux:   ~/.config/echo/

  writing/<时间戳>.md     你写的东西，纯文本，可以用任何编辑器打开
  echoes/<时间戳>.jsonl   回声记录
  trash/                 移到回收站的页面（手动放回 writing/ 即可恢复）
  gutenberg-catalog-v1.cache   可选的公共书目缓存，不含私人文稿
  diagnostics.json          本地累计计数和耗时
  settings.json
  credentials/           加密后的凭据
```

没有遥测，没有云同步。菜单 → **发送了什么** 列出最近 20 次考虑的模型输入和核对地址。写作时默认排除正在形成的段落，长段落的前半部分可能进入上下文。自定义实验开关允许在停笔时发送未完成文字。暂停会停止新的推理，恢复后暂停期间写下的内容仍可能作为上下文。

## 许可

Echo 以 [MIT 许可](LICENSE) 发布。界面目前只有中文。随应用附带的字体：霞鹜文楷（LXGW WenKai）和 Caveat 使用 SIL Open Font License 1.1，lxgw-wenkai-webfont 打包使用 MIT 许可，原文见 `src/renderer/public/licenses/`。

## 开发

```bash
npm test           # 单元测试：调度器、解析、存储、异步行为
npm run typecheck
npm run build && node tests/paper.mjs  # 隔离文稿，检查中英文字体、横线和两侧回声
node tests/long.mjs  # 构建后检查长文中段连续输入和保存
npm run smoke      # 端到端冒烟测试（Linux 无显示器时：xvfb-run -a npm run smoke）
node tests/live.mjs --fixture  # 构建后用本机模拟服务检查接口
```

结构：

```
src/shared/scheduler.ts   注意力调度：什么时候“考虑”（纯函数，可测）
src/shared/prompt.ts      给模型的指令，以及对回复的严格解析
src/shared/providers.ts   API key 来源列表和默认接口地址
src/main/companion.ts     主进程中的循环：快照 → 调度 → 推理 → 回声
src/main/providers/       mock / chatgpt (Sign in with ChatGPT) / openaiKey / anthropic / compat（OpenAI 兼容接口）
src/main/store.ts         本地存储（.md + .jsonl，原子写入）
src/renderer/             React + CodeMirror 6 界面
```

CodeMirror 独立管理正文。桌面端测试会记录连续输入时的按键延迟。
