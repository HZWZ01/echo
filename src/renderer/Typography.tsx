import { translator } from './locale';
import { useState, type CSSProperties } from 'react';
import { DEFAULT_SETTINGS, type Settings } from '../shared/types';

const fonts = {
  hand: ['手写 · 霞鹜文楷 + Caveat', "Caveat, 'LXGW WenKai', KaiTi, serif"],
  wenkai: ['霞鹜文楷', "'LXGW WenKai', KaiTi, serif"],
  serif: ['宋体 / 衬线', "Georgia, 'Songti SC', SimSun, serif"],
  sans: ['黑体 / 无衬线', "'Microsoft YaHei', 'PingFang SC', sans-serif"],
  mono: ['等宽', "Consolas, Menlo, 'LXGW WenKai', monospace"],
};
const min = 14, max = 40;

function size(s: Settings) {
  return Number.isInteger(s.writingSize) ? Math.min(max, Math.max(min, s.writingSize)) : DEFAULT_SETTINGS.writingSize;
}

export function writingStyle(s: Settings) {
  const font = s.writingFont;
  const family = Object.hasOwn(fonts, font) ? fonts[font as keyof typeof fonts][1] :
    font?.startsWith('local:') ? JSON.stringify(font.slice(6)) + ", 'LXGW WenKai', serif" : fonts.hand[1];
  return {
    '--writing-font': family,
    '--writing-size': size(s) + 'px',
    '--step': Math.round(size(s) * 1.8) + 'px',
  } as CSSProperties;
}

type LocalFonts = { queryLocalFonts?: () => Promise<{ family: string }[]> };

export function Typography({ settings: s, patch, lang }: {
  lang: 'zh' | 'en';
  settings: Settings;
  patch: (p: Partial<Settings>) => Promise<void>;
}) {
  const tr = translator(lang);
  const [families, setFamilies] = useState<string[]>([]);
  const [manual, setManual] = useState(false);
  const [name, setName] = useState('');
  const current = s.writingFont.startsWith('local:') ? s.writingFont.slice(6) : '';
  const px = size(s);
  const load = async () => {
    try {
      const list = await (window as LocalFonts).queryLocalFonts?.();
      const names = [...new Set(list?.map(f => f.family))].sort((a,b) => a.localeCompare(b, lang));
      setFamilies(names);
      setManual(!names.length);
    } catch {
      setManual(true);
    }
  };
  return <div className="typography" style={writingStyle(s)}>
    <h4>{tr("正文字体", "Writing font")}</h4>
    <div className="row">
      <select aria-label={tr("正文字体", "Writing font")} value={s.writingFont} onChange={e => patch({ writingFont: e.target.value })}>
        {Object.entries(fonts).map(([id, [label]]) => <option key={id} value={id}>{tr(label)}</option>)}
        {current && !families.includes(current) && <option value={s.writingFont}>{current}</option>}
        {!!families.length && <optgroup label={tr("本机字体", "System fonts")}>
          {families.map(f => <option key={f} value={'local:' + f}>{f}</option>)}
        </optgroup>}
      </select>
      {!families.length && !manual && <button onClick={load}>{tr("载入本机字体", "Load system fonts")}</button>}
    </div>
    {manual && <div className="row">
      <input className="role-name" value={name} maxLength={90} placeholder={tr("输入已安装的字体名称", "Installed font name")}
        onChange={e => setName(e.target.value)}/>
      <button disabled={!name.trim()} onClick={() => patch({ writingFont: 'local:' + name.trim() })}>{tr("应用", "Apply")}</button>
    </div>}
    <div className="row">
      <label>{tr("字号", "Size")} <select aria-label={tr("正文字号", "Writing size")} value={px} onChange={e => patch({ writingSize: Number(e.target.value) })}>
        {Array.from({ length: max - min + 1 }, (_, i) => <option key={i} value={min+i}>{min+i} px</option>)}
      </select></label>
      <button disabled={px <= min} aria-label={tr("减小字号", "Decrease size")} onClick={() => patch({ writingSize: px - 1 })}>−</button>
      <button disabled={px >= max} aria-label={tr("增大字号", "Increase size")} onClick={() => patch({ writingSize: px + 1 })}>＋</button>
      <button className="link quiet" onClick={() => patch({
        writingFont: DEFAULT_SETTINGS.writingFont, writingSize: DEFAULT_SETTINGS.writingSize,
      })}>{tr("恢复默认字体和字号", "Reset font and size")}</button>
    </div>
    <div className="type-sample">{tr("窗外的光，落在纸上。", "Light through the window.")}<br/>The light falls on the page.</div>
  </div>;
}
