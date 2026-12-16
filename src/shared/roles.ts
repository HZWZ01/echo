import type { Perspective, Settings } from './types';

export const lenses: Perspective[] = [
  { id: 'reader', name: '读者', lens: '只引用书中的原句' },
  { id: 'philosopher', name: '哲学家', lens: '概念的边界和隐含前提' },
  { id: 'scientist', name: '科学家', lens: '可区分两种解释的观察' },
  { id: 'novelist', name: '小说家', lens: '人物的处境和没有说出口的话' },
  { id: 'poet', name: '诗人', lens: '具体的感官细节与意象' },
  { id: 'skeptic', name: '怀疑者', lens: '反例和被忽略的可能性' },
  { id: 'friend', name: '朋友', lens: '朴素的日常经验' },
  { id: 'historian', name: '历史学家', lens: '时代差异与历史的相似处' },
];
export const thinkers: Perspective[] = [
  { id: 'zhuangzi', name: '庄子', lens: '立场的转换，有用与无用' },
  { id: 'luxun', name: '鲁迅', lens: '习以为常的矛盾与群体的目光' },
  { id: 'camus', name: '加缪', lens: '荒诞、反抗与日常快乐' },
  { id: 'nietzsche', name: '尼采', lens: '价值判断的来历' },
  { id: 'borges', name: '博尔赫斯', lens: '记忆、分岔的时间与镜像' },
  { id: 'feynman', name: '费曼', lens: '用简单的思想实验检验直觉' },
  { id: 'kafka', name: '卡夫卡', lens: '规则下的陌生感' },
];

export function activeRoles(s: Settings): Perspective[] {
  const all = [...lenses, ...thinkers].filter(r =>
    r.id !== 'reader' || (s.onlineQuotes && s.provider !== 'mock'));
  return s.mode === 'natural' ? all :
    [...all, ...s.customRoles].filter(r => !s.disabledRoles.includes(r.id));
}

export function effective(s: Settings): Settings {
  return s.mode === 'custom' ? s : {
    ...s, presence: 'present', echoStyle: 'default', customVoice: '', fadeSeconds: 600,
    formingEcho: false, showRoles: false,
  };
}
