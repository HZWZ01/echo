# Changelog

## 0.3.1 · Public preview

- ChatGPT sign-in validates the response before saving background consent.
- If an open Markdown file is moved or deleted, the next save recreates it at its original path. Other save errors still block closing.
- Switching pages keeps late echoes on their original page. Packaged builds no longer allow the development WebSocket.
- Echo requests at most 2,048 output tokens per generation. Some reasoning models may reach the limit and return no echo. Compatible services may enforce limits differently.

**Windows x64** — Close Echo, extract the ZIP into a new folder and run Echo.exe. The executable is unsigned. Your existing profile stays in place. Use the attached SHA-256 file to verify the ZIP.

## 0.3.1 · 公开预览版

- ChatGPT 登录验证成功后才记录后台使用授权。
- 编辑中的 Markdown 文件被移动或删除后，下次保存会在原路径重建。其他保存错误仍会阻止关窗。
- 切页后，迟到的回声不会出现在新页。发行包已移除开发用的 WebSocket 权限。
- 每次生成请求最多 2,048 个输出 token。推理模型可能耗尽额度而没有回声，兼容服务的实际限制可能不同。

**Windows x64** — 关闭旧版，将 ZIP 解压到新文件夹，运行 Echo.exe。程序未签名，沿用现有数据目录。可用随附的 SHA-256 文件核对压缩包。

## 0.3.0 · Public preview

The first public preview brings together the writing experience and stability work from the private previews. Write on a ruled page, keep or dismiss a thought in the margin, and revisit earlier pages. The interface supports English and Simplified Chinese. The offline example needs no account.

- Windows x64 ZIP with a separate SHA-256 checksum. The executable is unsigned.
- Writing stays in local Markdown files. Remote providers receive excerpts automatically while observation is enabled. Rereading and online quotation checks are opt-in.
- Existing 0.2.4 profiles use the same data folder. Close older copies before starting Echo. A hard stop can still lose the most recent unsaved edits.
- The occasional long-page error reported in 0.2.3 remains unexplained. Live provider availability depends on your account and endpoint.

首个公开预览版汇集了此前的写作体验和稳定性改进。可先离线试写，再自行决定是否接入模型。Windows x64 免安装包未签名。旧版文稿和设置沿用原目录，启动前请关闭旧版。上版记录的长文偶发异常尚未确认根因。

## 0.2.4 · Stability preview

- Autosave runs during continuous typing. A failed write leaves the editor open with a retry option. Closing checks for unsaved changes.
- A complete interrupted replacement is recovered as a separate Markdown page on the next launch. An unreadable page is never treated as empty.
- Editor teardown now runs before DOM removal. The intermittent long-page exception from 0.2.3 has not been reproduced, so its cause remains open.
- Model requests have time limits. Truncated or refused replies are rejected. A token refresh cannot restore a signed-out ChatGPT session.
- Windows checks cover long documents, the archive checksum, notices, startup, language switching and recovery in a temporary profile.

持续输入时也会自动保存。保存失败时可重试，未保存的页面会阻止正常关窗。写完但未能替换原稿的版本会在重启后另存为恢复稿。上版偶发的长文异常尚未复现。

## 0.2.3 · Private preview

- Echo follows the system language with English and Simplified Chinese overrides in General. Changing language preserves the current editor and undo history.
- The empty home page shows a replayable offline example. No sample pages are added to your files.
- Windows x64 builds include an Echo icon, dependency notices and a separate SHA-256 checksum. Extract the entire unsigned archive before starting Echo.exe.
- The bilingual guides now include an editor recording, margin quotations and a source view.

升级提示：在「常规 → 界面语言」切换中英文。空白首页可重播离线示例。Windows 免安装版仍使用本机应用数据目录，首次试用前请关闭其他 Echo 实例。

## 0.2.2 · Private preview

- Confirm the destination before saving a compatible API key. Previously saved compatible keys must be entered again because their destination was never recorded. Fixed OpenAI and Anthropic keys keep working.
- Remote compatible services require HTTPS and a key. Custom loopback endpoints still support HTTP without a key. Model and generation requests reject HTTP redirects.
- ChatGPT model discovery waits for consent. Linux uses memory-only credentials when the keyring is unavailable or unrecognized.
- Live tests use a fresh profile and a dedicated test key. Windows CI uses a loopback fixture and the offline writing workflow.
- The inherited release-preparation changes turn rereading off for fresh profiles. Existing saved preferences are preserved.

升级提示：兼容接口需确认地址并重新填写一次 key。固定的 OpenAI 和 Anthropic 接口无需重新设置。新用户默认关闭重读回声，已有偏好保持不变。
