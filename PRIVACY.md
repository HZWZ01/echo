# Echo privacy

## What leaves this computer

The default mock source works offline. Echo has no telemetry or built-in cloud sync. Selecting a network service changes what it can see.

- While observing, the selected model can receive writing excerpts, recent echoes, role descriptions and style instructions automatically. A long unfinished paragraph can contribute earlier text. With rereading enabled, saved writing can be sent without edits. Pausing stops new inference. After resuming, earlier writing may become context.
- Opening settings can request a model list. ChatGPT model listing and generation require background consent. Sign-in and sign-out use auth.openai.com. Echo requests up to 2,048 output tokens per generation. Provider billing and enforcement vary. An API provider receives authentication and requests at the configured destination. Its own retention policy applies. A local proxy may forward requests elsewhere.
- Optional quotation checking requests a public catalog and books by ID from Project Gutenberg. Matching happens locally. Opening a source link in your browser may include the quoted passage in a text fragment.

## What stays on disk

[Data locations](README.md#where-your-data-lives) include plain text, echoes, trash, preferences, aggregate diagnostics and a public catalog cache. Protect the profile and backups like the writing itself. The last 20 consideration previews are held in memory and may contain private writing. Check them in **What was sent**.

Echo uses [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) for credentials. Without usable encryption, including Linux basic_text or an unknown backend, new credentials last only for the process. The app does not encrypt your manuscripts. Compatible keys are scoped by provider and origin. Clearing a key affects the selected origin only. Older unbound keys remain unused on disk. Revoke obsolete keys at the provider.

### Interrupted saves

Echo writes plaintext drafts beside the Markdown file. A complete `.md.pending` file is moved to a separate `-recovered.md` page at startup. A hard stop can also leave an incomplete `.tmp` file. Echo never imports partial files automatically. Protect these files and any backups as carefully as the original.

## 中文摘要

默认模拟来源离线运行。接入远程服务后，旁观期间可能自动发送正文片段、近期回声、角色及风格设置。长段落的前半部分可能进入上下文。开启重读后，未编辑的旧稿也可能发送。暂停会阻止新的推理，恢复后仍可能使用暂停期间写下的内容。

打开设置可能请求模型列表。ChatGPT 的模型列表和生成请求需要后台使用授权。登录和退出使用 auth.openai.com。Echo 在每次生成时请求最多 2,048 个输出 token。实际限制和计费取决于服务商。服务商的数据保留规则各自适用，本机代理也可能转发请求。联网核对引文只向书站请求公共目录及指定编号的书，浏览器打开出处时链接可能带有引文片段。

中断保存时可能留下明文临时文件。完整的 `.md.pending` 在重启后会另存为 `-recovered.md`，可能不完整的 `.tmp` 不会自动导入。文稿、回声和回收站未加密。最近 20 次考虑的预览保存在内存里，可在「发送了什么」查看。系统加密不可用或 Linux 密钥后端不受支持时，新凭据仅本次运行有效。清除兼容接口的 key 只影响当前站点。旧版未绑定站点的凭据文件仍在磁盘上，Echo 不再使用。废弃的 key 可在服务商处撤销。
