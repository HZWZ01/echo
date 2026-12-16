import type { Settings } from '../shared/types';

export function language(setting: Settings['language'], system: string) {
  if (setting === 'zh' || setting === 'en') return setting;
  return /^zh(?:-|$)/i.test(system) ? 'zh' : 'en';
}

// Only translate built-in labels. Manuscripts, custom roles and model text stay untouched.
const labels: Record<string, string> = {
  '手写 · 霞鹜文楷 + Caveat': 'Handwriting · WenKai + Caveat', 霞鹜文楷: 'LXGW WenKai',
  '宋体 / 衬线': 'Serif', '黑体 / 无衬线': 'Sans serif', 等宽: 'Monospace',
  稀疏: 'Sparse', 大多数时候沉默: 'Mostly silent', 在场: 'Present', 偶尔说一句: 'Occasional thoughts',
  活跃: 'Lively', '更常出现，适合试验': 'More frequent, for testing', 默认: 'Default', 不额外调整语气: 'No change in tone',
  更安静: 'Quieter', '更常沉默，出现时更短更平': 'Shorter, less frequent', 更诗意: 'Poetic',
  更多意象和隐喻: 'More imagery and metaphor', 更锐利: 'Sharper', '更具体、更有张力': 'More concrete, more tension',
  '通义千问 Qwen（阿里云百炼）': 'Qwen (DashScope)', 'Kimi（月之暗面）': 'Kimi (Moonshot)',
  '智谱 GLM': 'GLM (Zhipu)', '其他 OpenAI 兼容接口': 'Other OpenAI-compatible service',
  '可留空（本地服务）': 'Optional on loopback', '国际站（新加坡）': 'International (Singapore)', 国际站: 'International',
  读者: 'Reader', 哲学家: 'Philosopher', 科学家: 'Scientist', 小说家: 'Novelist', 诗人: 'Poet', 怀疑者: 'Skeptic',
  朋友: 'Friend', 历史学家: 'Historian', 庄子: 'Zhuangzi', 鲁迅: 'Lu Xun', 加缪: 'Camus', 尼采: 'Nietzsche',
  博尔赫斯: 'Borges', 费曼: 'Feynman', 卡夫卡: 'Kafka',
  只引用书中的原句: 'Only verbatim book passages', 概念的边界和隐含前提: 'Definitions and assumptions',
  可区分两种解释的观察: 'Observations that distinguish explanations', 人物的处境和没有说出口的话: 'Circumstances and unspoken words',
  具体的感官细节与意象: 'Sensory details and images', 反例和被忽略的可能性: 'Counterexamples and overlooked possibilities',
  朴素的日常经验: 'Ordinary experience', 时代差异与历史的相似处: 'Historical parallels and differences',
  '立场的转换，有用与无用': 'Shifting perspectives, usefulness and futility', 习以为常的矛盾与群体的目光: 'Familiar contradictions and the crowd',
  '荒诞、反抗与日常快乐': 'Absurdity, revolt and everyday joys', 价值判断的来历: 'The origins of values',
  '记忆、分岔的时间与镜像': 'Memory, branching time and mirrors', 用简单的思想实验检验直觉: 'Testing intuition with thought experiments',
  规则下的陌生感: 'Estrangement under rules',
  称呼写作者: 'Addressed writer', 过长: 'Too long', 未完成段落保护: 'Unfinished paragraph', 重复回声: 'Duplicate',
  近似重复: 'Near duplicate', 复述正文: 'Restatement', 疑似复述: 'Possible restatement', 无效视角: 'Invalid perspective',
  锚点失效: 'Lost anchor', 引文格式: 'Quote format', 不支持的回复: 'Unsupported response', 目录不可用: 'Catalog unavailable',
  书名未匹配: 'Unknown title', 版本下载失败: 'Download failed', 版本或原文未匹配: 'No match', 核对超时: 'Timeout',
  核对成功: 'Verified', 未授权: 'No permission', 候选无效: 'Invalid', 已取消: 'Cancelled', 留下: 'Kept', 取消留下: 'Released',
  拂去: 'Dismissed', 自然褪去: 'Faded', 改写后褪去: 'Faded after edit', 页边操作与消退: 'Margin interactions',
  模拟: 'Demo', 远程: 'Remote', 考虑结果: 'Outcomes', 已发出: 'Shown', 被过滤: 'Filtered', 主动沉默: 'Silence',
  出错: 'Errors', 跳过: 'Skipped', 触发原因: 'Triggers', 新段落: 'New paragraph', 停笔实验: 'Pause experiment',
  重读: 'Rereading', 静默后回望: 'Reflection', 引文候选: 'Quotation checks', 过滤原因: 'Filters', 引文未展示: 'Quote hidden',
  格式或内容无效: 'Invalid content', 出场视角: 'Perspectives', 自定义: 'Custom', 回声类型: 'Echo types',
  耗时均值: 'Average duration', 模型: 'Model', 核对: 'Verification', 延迟: 'Delay', 总计: 'Total',
  '还没有 key': 'No key yet', '未设置 key': 'No key set', '还没有接口地址': 'Missing or invalid endpoint',
  '仅本次运行': 'this session only', 等待你同意后台使用: 'waiting for background consent',
};

export function translator(lang: string) {
  return (zh: string, en?: string) => lang === 'zh' ? zh : en ?? zh.split(' · ').map(part =>
    labels[part] ?? part.replace(/[一-鿿]+/g, word => labels[word] ?? word)
  ).join(' · ');
}
