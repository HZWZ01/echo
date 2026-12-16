import { translator } from './locale';
import { Typography } from './Typography';
import { useEffect, useRef, useState } from 'react';
import type { Report, ConsiderationRecord, EchoStyle, Presence, ProviderId, ProviderStatus, Settings } from '../shared/types';
import { activeRoles, effective, lenses, thinkers } from '../shared/roles';
import { buildPrompt, MAX_CUSTOM_VOICE } from '../shared/prompt';
import { KEY_PROVIDERS, keyProvider, normalizeBaseURL } from '../shared/providers';
import type { KeyProviderId } from '../shared/providers';

interface Props {
  lang: 'zh' | 'en';
  settings: Settings;
  reviewing: boolean;
  setReviewing: (v: boolean) => void;
  onClose: () => void;
  patch: (p: Partial<Settings>) => Promise<void>;
}

const PRESENCE: { id: Presence; label: string; hint: string }[] = [
  { id: 'sparse', label: '稀疏', hint: '大多数时候沉默' },
  { id: 'present', label: '在场', hint: '偶尔说一句' },
  { id: 'lively', label: '活跃', hint: '更常出现，适合试验' },
];

const STYLES: { id: EchoStyle; label: string; hint: string }[] = [
  { id: 'default', label: '默认', hint: '不额外调整语气' },
  { id: 'quieter', label: '更安静', hint: '更常沉默，出现时更短更平' },
  { id: 'poetic', label: '更诗意', hint: '更多意象和隐喻' },
  { id: 'sharper', label: '更锐利', hint: '更具体、更有张力' },
];

const DEFAULT_MODEL: Partial<Record<ProviderId, string>> = { chatgpt: '账户列表里的第一个模型' };

function ago(t: number, lang: string) {
  const s = Math.round((Date.now() - t) / 1000);
  if (lang === 'en') return s < 60 ? `${s}s ago` : `${Math.round(s / 60)}m ago`;
  return s < 60 ? `${s} 秒前` : `${Math.round(s / 60)} 分钟前`;
}

export function Drawer(p: Props) {
  const [status, setStatus] = useState<ProviderStatus[]>([]);
  const [models, setModels] = useState<{ id: string; label: string }[]>([]);
  const [report, setReport] = useState<Report>({});
  const [log, setLog] = useState<ConsiderationRecord[]>([]);
  const [key, setKey] = useState('');
  const [model, setModel] = useState(p.settings.model);
  useEffect(() => setModel(p.settings.model), [p.settings.model, p.settings.provider]);
  const keyed = keyProvider(p.settings.provider);
  const [lastKeyed, setLastKeyed] = useState<KeyProviderId>(keyed?.id ?? 'openai-key');
  const [endpoint, setEndpoint] = useState('');
  useEffect(() => {
    setEndpoint(keyed ? p.settings.endpoints?.[keyed.id] ?? '' : '');
    setKey('');
  }, [p.settings.provider]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'writing' | 'echo' | 'sent'>('echo');
  const [name, setName] = useState('');
  const [lens, setLens] = useState('');
  const [editing, setEditing] = useState('');
  const s = p.settings;
  const lang = p.lang;
  const tr = translator(lang);
  const base = keyed?.kind === 'compat' ? normalizeBaseURL(endpoint.trim() || keyed.baseURL || '') : undefined;
  const changed = keyed && endpoint.trim() !== (s.endpoints?.[keyed.id] ?? '');
  const prefs = effective(s);
  const clearRole = () => { setName(''); setLens(''); setEditing(''); };
  const [voice, setVoice] = useState(p.settings.customVoice);
  // the custom voice is saved shortly after typing stops, and when the drawer closes
  const pending = useRef<{ voice: string; saved: string; patch: Props['patch'] }>({ voice, saved: voice, patch: p.patch });
  pending.current = { voice, saved: p.settings.customVoice, patch: p.patch };
  useEffect(() => {
    if (voice === p.settings.customVoice) return;
    const t = setTimeout(() => void p.patch({ customVoice: voice }), 700);
    return () => clearTimeout(t);
  }, [voice]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      const x = pending.current;
      if (x.voice !== x.saved) void x.patch({ customVoice: x.voice });
    },
    [],
  );

  const refresh = async () => {
    setStatus(await window.echo.providerStatus());
    setLog(await window.echo.lastConsiderations());
  };
  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    let active = true;
    setModels([]);
    void window.echo.listModels(p.settings.provider).then(list => { if (active) setModels(list); });
    return () => { active = false; };
  }, [p.settings.provider, status]);

  const st = (id: ProviderId) => status.find((s) => s.id === id);

  return (
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && p.onClose()}>
      <div className="drawer" role="dialog" aria-label="Echo settings">
        <nav className="tabs">
          <button className={tab === 'writing' ? 'on' : ''} onClick={() => setTab('writing')}>{tr("常规", "General")}</button>
          <button className={tab === 'echo' ? 'on' : ''} onClick={() => setTab('echo')}>{tr("回声", "Echoes")}</button>
          <button className={tab === 'sent' ? 'on' : ''} onClick={() => { setTab('sent'); void refresh(); }}>{tr("发送了什么", "What was sent")}</button>
          <span className="spacer" />
          <button className="ghost" onClick={p.onClose} aria-label="Close">×</button>
        </nav>

        {tab === 'writing' && (
          <section>
            <label className="row">
              {tr('界面语言', 'Language')}
              <select aria-label="Language / 界面语言" value={s.language}
                onChange={e => p.patch({ language: e.target.value as Settings['language'] })}>
                <option value="system">{tr('跟随系统', 'System')}</option>
                <option value="zh">简体中文</option>
                <option value="en">English</option>
              </select>
            </label>
            <h4>{tr("快捷键", "Keyboard shortcuts")}</h4>
            <p className="note">
              {tr("新的一页", "New page")} <kbd>Ctrl N</kbd>　{tr("首页", "Home")} <kbd>Ctrl H</kbd>　{tr("菜单", "Menu")} <kbd>Ctrl ,</kbd> {tr("或", "or")} <kbd>Ctrl Shift M</kbd>
              <br />
              {tr("暂停 / 继续旁观", "Pause / resume")} <kbd>Ctrl .</kbd> {tr("或", "or")} <kbd>Ctrl Shift O</kbd>{tr("（macOS 上用 ⌘）", "(use ⌘ on macOS)")}
              <br />
              {tr("缩放页面 按住", "Zoom with")} <kbd>Ctrl</kbd> {tr("滚动鼠标滚轮，或", "and the mouse wheel, or")} <kbd>Ctrl +</kbd> <kbd>Ctrl -</kbd>{tr("；恢复", "Reset with")} <kbd>Ctrl 0</kbd>
            </p>
            <h4>{tr("文件", "Files")}</h4>
            <button className="link quiet" onClick={() => window.echo.revealDocsFolder()}>{tr("在文件夹中打开（纯文本 .md）", "Show Markdown files in folder")}</button>
            <h4>{tr("外观", "Appearance")}</h4>
            <div className="row">
              {(['system', 'light', 'dark'] as const).map((t) => (
                <label key={t} className="pill">
                  <input type="radio" checked={p.settings.theme === t} onChange={() => p.patch({ theme: t })} />
                  {t === 'system' ? tr("跟随系统", "System") : t === 'light' ? tr("浅色", "Light") : tr("深色", "Dark")}
                </label>
              ))}
            </div>
            <Typography lang={lang} settings={s} patch={p.patch}/>
          </section>
        )}

        {tab === 'echo' && (
          <section>
            <label className="toggle">
              <input type="checkbox" checked={p.settings.observing} onChange={(e) => p.patch({ observing: e.target.checked })} />
              {tr("允许旁观", "Allow observation")} <kbd>{navigator.platform.startsWith('Mac') ? '⌘.' : 'Ctrl .'}</kbd>
            </label>
            <p className="note">{tr("暂停期间不向模型发送文字。恢复旁观后，期间写下的内容也可能成为上下文。", "When paused, Echo sends no text to the model. After you resume, writing from the pause can become context.")}</p>

            <label className="toggle">
              <input type="checkbox" checked={s.revisit} onChange={e => p.patch({ revisit: e.target.checked })}/>
              {tr("重读时允许新的回声", "Allow new echoes on rereading")}
            </label>
            <p className="note">{tr("打开旧稿约一分钟后，即使没有打字，已保存的文字也可能发送给所选模型，包括光标所在段。", "After about a minute on an old page, saved text including the current paragraph may be sent to the selected model even without typing.")}</p>
            <label className="toggle">
              <input type="checkbox" checked={p.reviewing} onChange={(e) => p.setReviewing(e.target.checked)} />
              {tr("回看已褪去或拂去的回声", "Show faded and dismissed echoes")}
            </label>
            <label className="toggle">
              <input type="checkbox" checked={s.onlineQuotes} onChange={e => p.patch({ onlineQuotes: e.target.checked })}/>
              {tr("允许联网核对书中原句", "Verify quotations online")}
            </label>
            <p className="note">{tr("使用远程模型时，首次核对下载 Project Gutenberg 目录（约 21 MB），按书号获取原文。书站能看到书号，不接收文稿和搜索词。本地模拟不联网。", "With a remote model, the first check downloads the Project Gutenberg catalog (about 21 MB). The site receives book IDs only. The local demo stays offline.")}</p>
            <details className="preferences">
              <summary>{tr("回声偏好 ·", "Echo preferences ·")} {s.mode === 'natural' ? tr("自然", "Natural") : tr("自定义", "Custom")}</summary>
              <div className="row">
                {(['natural', 'custom'] as const).map(mode =>
                  <label className="pill" key={mode}>
                    <input type="radio" checked={s.mode === mode} onChange={() => p.patch({ mode })}/>
                    {mode === 'natural' ? tr("自然", "Natural") : tr("自定义", "Custom")}
                  </label>)}
              </div>
              {s.mode === 'natural' ? <p className="note">{tr("让文字决定语气和视角。所有角色共享同一份出场频率，悬停可看视角。自定义偏好仍会保留。", "The writing guides tone and perspective. All perspectives share one rhythm. Hover to see the perspective. Your custom settings are saved.")}</p> : <>
              <h4>{tr("参与角色", "Perspectives")}</h4>
              <p className="note">{tr("人物仅提供思考视角，生成内容不代表本人。自定义描述会发给所选模型。本地模拟仅演示排版和节奏。", "These are imagined perspectives. Custom descriptions go to the selected model. The local demo illustrates timing and layout.")}</p>
              {[lenses, thinkers, s.customRoles].map((group, i) =>
                <div className="row" key={i}>{group.map(r =>
                  <span key={r.id}>
                    <label className="pill" title={i === 2 ? r.lens : tr(r.lens)}>
                      <input type="checkbox" disabled={r.id === 'reader' && (!s.onlineQuotes || s.provider === 'mock')}
                        checked={!s.disabledRoles.includes(r.id) && (r.id !== 'reader' || (s.onlineQuotes && s.provider !== 'mock'))}
                        onChange={e => p.patch({ disabledRoles: e.target.checked ?
                          s.disabledRoles.filter(id => id !== r.id) : [...s.disabledRoles, r.id] })}/>
                      {i === 2 ? r.name : tr(r.name)}
                    </label>
                    {i === 2 && <button className="link quiet" onClick={() => {
                      setEditing(r.id); setName(r.name); setLens(r.lens);
                    }}> {tr("编辑", "Edit")}</button>}
                  </span>)}</div>)}
              {!activeRoles(s).length && <p className="note">{tr("没有选中角色，回声将保持沉默。", "No perspectives selected. Echo will stay silent.")}</p>}
              <input className="role-name" placeholder={tr("角色名", "Name")} maxLength={24} value={name} onChange={e => setName(e.target.value)}/>
              <textarea className="voice" placeholder={tr("这个角色会注意到什么？", "What would this reader notice?")} rows={2} maxLength={320}
                value={lens} onChange={e => setLens(e.target.value)}/>
              <div className="row">
                <button disabled={!name.trim() || !lens.trim() || (!editing && s.customRoles.length >= 12)}
                  onClick={() => {
                    const r = { id: editing || crypto.randomUUID(), name: name.trim(), lens: lens.trim() };
                    void p.patch({ customRoles: editing ? s.customRoles.map(x => x.id === editing ? r : x) : [...s.customRoles, r] });
                    clearRole();
                  }}>{editing ? tr("保存角色", "Save perspective") : tr("添加角色", "Add perspective")}</button>
                {editing && <>
                  <button onClick={clearRole}>{tr("取消", "Cancel")}</button>
                  <button className="link quiet" onClick={() => {
                    void p.patch({ customRoles: s.customRoles.filter(x => x.id !== editing),
                      disabledRoles: s.disabledRoles.filter(id => id !== editing) });
                    clearRole();
                  }}>{tr("删除角色", "Delete perspective")}</button>
                </>}
              </div>
              <label className="toggle"><input type="checkbox" checked={s.showRoles}
                onChange={e => p.patch({ showRoles: e.target.checked })}/>{tr("始终显示视角", "Always show perspectives")}</label>
            <h4>{tr("在场程度", "Frequency")}</h4>
            <div className="row">
              {PRESENCE.map((x) => (
                <label key={x.id} className="pill" title={tr(x.hint)}>
                  <input type="radio" checked={p.settings.presence === x.id} onChange={() => p.patch({ presence: x.id })} />
                  {tr(x.label)}
                </label>
              ))}
            </div>

            <h4>{tr("回声停留", "Time in margin")}</h4>
            <div className="row">
              {[180, 600, 1800].map((s) => (
                <label key={s} className="pill">
                  <input type="radio" checked={p.settings.fadeSeconds === s} onChange={() => p.patch({ fadeSeconds: s })} />
                  {s / 60} {tr("分钟", "min")}
                </label>
              ))}
            </div>


            <h4>{tr("回声风格", "Style")}</h4>
            <div className="row">
              {STYLES.map((x) => (
                <label key={x.id} className="pill" title={tr(x.hint)}>
                  <input type="radio" checked={p.settings.echoStyle === x.id} onChange={() => p.patch({ echoStyle: x.id })} />
                  {tr(x.label)}
                </label>
              ))}
            </div>
            <textarea
              className="voice"
              rows={3}
              maxLength={MAX_CUSTOM_VOICE}
              placeholder={tr("自定义语气（可选），例如：多用自然意象，少用抽象词；像一个安静的植物学家。", "Optional voice, e.g. a quiet botanist who notices details in nature.")}
              value={voice}
              onChange={(e) => setVoice(e.target.value)}
              onBlur={() => voice !== p.settings.customVoice && p.patch({ customVoice: voice })}
            />
            <p className="note">
              {tr("风格和自定义语气只调整“怎么说”。不称呼你、不给建议、不替你补完句子这些基本规则不会被改变。", "Style changes the voice. Echo still avoids addressing you, giving advice or completing sentences.")}
            </p>
            </>}
            <label className="toggle">
              <input type="checkbox" checked={s.delayedReveal} onChange={e => p.patch({ delayedReveal: e.target.checked })}/>
              {tr("实验 · 延迟浮现", "Experiment · delayed appearance")}
            </label>
            <p className="note">{tr("生成后随机等 4–12 秒再显示，不依赖停笔。右键拂去回声，回看时点击可重新留下。", "Wait 4–12 seconds after generation, independent of typing. Right-click to dismiss. Click a past echo to keep it again.")}</p>
            <details className="log">
              <summary>{tr("预览新段落的模型说明", "Preview model instructions for new paragraphs")}</summary>
              <pre>
                {
                  buildPrompt({
                    settled: '',
                    recentEchoes: [],
                    presence: prefs.presence,
                    natural: s.mode === 'natural',
                    roles: activeRoles(s),
                    quotes: s.onlineQuotes && s.provider !== 'mock',
                    mode: 'fresh',
                    style: prefs.echoStyle,
                    customVoice: s.mode === 'natural' ? '' : voice,
                  }).instructions
                }
              </pre>
            </details>

            {s.mode === 'custom' && <>
            <h4>{tr("实验", "Experiments")}</h4>
            <label className="toggle">
              <input type="checkbox" checked={p.settings.formingEcho} onChange={(e) => p.patch({ formingEcho: e.target.checked })} />
              {tr("停顿时也回应正在写的这一段", "Include unfinished paragraphs during pauses")}
            </label>
            <p className="note">
              {tr("默认关闭。打开后，在一段写到一定长度、并停笔几秒时，偶尔会在页边浮现一条更淡、更慢的联想或折射；它不会替你补完句子。这时正在写的这一段也会被发送，左下角的圆点会变成蓝灰色。", "Off by default. After you pause for several seconds in a longer paragraph, Echo may send that paragraph and show a fainter, slower association. The status dot turns blue-gray.")}
            </p>

            </>}
            </details>
            <h4>{tr("来源", "Source")}</h4>
            <div className="provider">
              <label>
                <input type="radio" checked={p.settings.provider === 'mock'} onChange={() => p.patch({ provider: 'mock', model: '' })} />
                {tr("本地模拟（离线，不发送任何文字）", "Local demo (offline, no text sent)")}
              </label>
            </div>
            <div className="provider">
              <label>
                <input type="radio" checked={p.settings.provider === 'chatgpt'} onChange={() => p.patch({ provider: 'chatgpt', model: '' })} />
                {tr("ChatGPT 账号（Plus / Pro 套餐额度）", "ChatGPT account (Plus / Pro)")}
              </label>
              <small className={st('chatgpt')?.ready ? 'ok' : ''}>
                {st('chatgpt')?.account ? `${st('chatgpt')?.account} · ` : ''}
                {tr(st('chatgpt')?.detail ?? '')}
              </small>
              {p.settings.provider === 'chatgpt' && (
                <>
                  {!s.chatgptConsentAt && (
                    <p className="note consent">
                      {tr("Echo 会在你写作时于后台把文字发给 ChatGPT（不需要你每次点发送），用量计入你的 ChatGPT 套餐。\n                      打开旧稿时如开启了“重读时允许新的回声”，即使没有打字也可能发送。随时可以暂停旁观或退出登录。", "Echo sends writing to ChatGPT in the background and uses your plan allowance. With rereading enabled, saved text may be sent without typing. Pause or sign out at any time.")}
                    </p>
                  )}
                  <div className="row">
                    {st('chatgpt')?.account ? (
                      <>
                        {!s.chatgptConsentAt && <button onClick={async () => { await p.patch({ chatgptConsentAt: Date.now() }); await refresh(); }}>{tr("同意后台使用", "Allow background use")}</button>}
                        <button onClick={async () => { await window.echo.chatgptSignOut(); await p.patch({ chatgptConsentAt: 0 }); await refresh(); }}>{tr("退出登录", "Sign out")}</button>
                      </>
                    ) : (
                      <button disabled={busy} onClick={async () => {
                        setBusy(true);
                        try {
                          const result = await window.echo.chatgptSignIn(true);
                          if (result.ok) {
                            await p.patch({ chatgptConsentAt: Date.now() });
                            await refresh();
                          } else setStatus(rows => rows.map(row => row.id === 'chatgpt' ? result.status : row));
                        } finally { setBusy(false); }
                      }}>
                        {busy ? tr("在浏览器中完成登录…", "Finish signing in via your browser…") : s.chatgptConsentAt ? tr("用 ChatGPT 登录", "Sign in with ChatGPT") : tr("同意并用 ChatGPT 登录", "Agree and sign in with ChatGPT")}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
            <div className="provider">
              <label>
                <input type="radio" checked={!!keyed} onChange={() => p.patch({ provider: lastKeyed, model: '' })} />
                API key
                <select value={keyed?.id ?? lastKeyed} onChange={e => {
                  const id = e.target.value as KeyProviderId;
                  setLastKeyed(id);
                  void p.patch({ provider: id, model: '' });
                }}>
                  {KEY_PROVIDERS.map(k => <option key={k.id} value={k.id}>{tr(k.label)}</option>)}
                </select>
              </label>
              {keyed && (
                <>
                  <small className={st(keyed.id)?.ready ? 'ok' : ''}>{tr(st(keyed.id)?.detail ?? '')}</small>
                  <div className="row">
                    <input type="password" placeholder={tr(keyed.keyHint)} value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" />
                    <button disabled={busy || changed || base === ''} onClick={async () => {
                      await window.echo.setApiKey(key, keyed.id, base);
                      setKey('');
                      await refresh();
                    }}>{key.trim() ? tr("保存", "Save") : tr("清除 key", "Clear key")}</button>
                  </div>
                  {keyed.kind === 'compat' && (
                    <div className="row">
                      <input className="endpoint" list={`endpoints-${keyed.id}`} placeholder={keyed.baseURL ?? 'https://…/v1'} value={endpoint}
                        onChange={e => { setEndpoint(e.target.value); setKey(''); }} />
                      <button disabled={busy || !changed || (!!endpoint.trim() && !base)} onClick={async () => {
                        const url = endpoint.trim() ? base! : '';
                        setBusy(true);
                        try {
                          await p.patch({ endpoints: { ...s.endpoints, [keyed.id]: url } });
                          setEndpoint(url);
                          setKey('');
                          await refresh();
                        } finally { setBusy(false); }
                      }}>{tr("应用地址", "Apply address")}</button>
                      <datalist id={`endpoints-${keyed.id}`}>
                        {keyed.baseURL && <option value={keyed.baseURL}>{tr("默认", "Default")}</option>}
                        {keyed.altBaseURLs?.map(a => <option key={a.url} value={a.url}>{tr(a.label)}</option>)}
                      </datalist>
                    </div>
                  )}
                  {keyed.kind === 'compat' && (
                    <p className="note">
                      {tr("接口地址", "Endpoint ")}{keyed.baseURL ? tr("留空即用官方默认地址", "uses the official default if blank") : tr("必填，例如本地 Ollama 的 http://127.0.0.1:11434/v1", "required, e.g. http://127.0.0.1:11434/v1 for local Ollama")}
                      {keyed.altBaseURLs?.length ? tr('；也可以选', ', or choose ') + keyed.altBaseURLs.map(a => tr(a.label)).join(', ') : ''}{tr("。仅本机回环地址允许 HTTP。更换站点后需为新站点单独填写 key。", ". HTTP is allowed only on loopback. Each new site needs its own key.")}
                      <br />{base ? (changed ? tr("待应用，当前连接不变", "Pending · current connection unchanged") : tr("发送至", "Destination")) + ' · ' + base : tr("请输入有效地址，不含账号、密码、查询参数或片段。", "Enter a valid URL without credentials, query parameters or fragments.")}
                    </p>
                  )}
                </>
              )}
            </div>
            {p.settings.provider !== 'mock' && (
              <>
                <h4>{tr("模型", "Model")}</h4>
                <div className="row">
                  <input className="model" list="model-list" value={model}
                    placeholder={tr('默认（', 'Default (') + (keyed?.defaultModel ?? tr(DEFAULT_MODEL[p.settings.provider] ?? '列表里的第一个模型', 'first available model')) + tr('）', ')')}
                    onChange={e => setModel(e.target.value)}
                    onBlur={() => { if (model.trim() !== p.settings.model) void p.patch({ model: model.trim() }); }}
                    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                  <datalist id="model-list">
                    {models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </datalist>
                </div>
                <p className="note">{tr("留空用默认模型。可以从列表里选，也可以直接填写模型名。", "Leave blank for the default, choose a listed model or enter its name.")}</p>
              </>
            )}
          </section>
        )}

        {tab === 'sent' && (
          <section>
            <p className="note">
              {tr("这里列出最近 20 次考虑的模型输入和结果。写作时默认跳过正在形成的文字，长段落的前半部分可能已沉淀。重读可包含已保存的整段，实验模式可包含未完成文字。", "Inputs and outcomes for the last 20 checks. The current paragraph is normally excluded, though the start of a long paragraph can be included. Rereading can include saved paragraphs. Experimental mode can include unfinished text.")}
            </p>
            <details className="log" onToggle={e => {
              if (e.currentTarget.open) void window.echo.diagnosticReport().then(setReport);
            }}>
              <summary>{tr("本地诊断 · 累计", "Local diagnostics · totals")}</summary>
              <p className="note">{tr("仅存汇总数字。操作按次数统计，褪去仅计打开页面时观察到的变化。耗时截至主进程发出回声或结束本次考虑。", "Only aggregate counts are stored. Fades are counted while the page is open. Timing ends when the main process sends an echo or completes a check.")}</p>
              {Object.keys(report).length === 0 && <p className="note">{tr("还没有记录。", "No records yet.")}</p>}
              {Object.entries(report).map(([group, values]) => <div key={tr(group)}>
                <h4>{tr(group)}</h4>
                <p className="note">{Object.entries(values).map(([label, n]) => tr(label) + ' ' + n).join('　')}</p>
              </div>)}
            </details>
            {log.length === 0 && <p className="note">{tr("还没有进行过考虑。", "No checks yet.")}</p>}
            {log.map((r) => (
              <details key={r.at} className="log">
                <summary>
                  {ago(r.at, lang)} · {r.provider} · {r.outcome === 'filtered' ? tr("被过滤", "Filtered") : r.outcome === 'silence' ? tr("主动沉默", "Silence") : r.outcome === 'echo' ? tr("回声", "Echo") : r.outcome === 'error' ? tr("出错", "Error") : tr("跳过", "Skipped")}
                  {r.detail ? ` · ${r.detail}` : ''}
                </summary>
                <p className="note">{r.trigger} · {r.totalMs} ms {r.quote && '· ' + r.quote}</p>
                <pre>{r.sentPreview}</pre>
              </details>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
