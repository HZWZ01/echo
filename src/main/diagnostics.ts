import type { ConsiderationRecord, Interaction, Report } from '../shared/types';
import { lenses, thinkers } from '../shared/roles';

const filters: Record<string, string> = {
  'addressed-writer': '称呼写作者', 'too-long': '过长', 'forming-guard': '未完成段落保护',
  duplicate: '重复回声', 'near-duplicate': '近似重复', restatement: '复述正文', 'near-restatement': '疑似复述',
  'missing or inactive perspective': '无效视角', 'unresolved anchor': '锚点失效',
  'invalid quotation': '引文格式', 'unsupported reply': '不支持的回复',
};
const quotes = {
  'catalog-error': '目录不可用', 'title-missing': '书名未匹配', 'book-error': '版本下载失败',
  'passage-missing': '版本或原文未匹配', timeout: '核对超时', verified: '核对成功',
  disabled: '未授权', invalid: '候选无效', cancelled: '已取消',
};
const actions = { kept: '留下', released: '取消留下', dismissed: '拂去', faded: '自然褪去', rewritten: '改写后褪去' };

// Persist fixed vocabulary and totals only. Never use arbitrary model/user strings as keys.
export function count(report: Report, entry: ConsiderationRecord | Interaction) {
  const add = (group: string, name: string, n = 1) => {
    const row = report[group] ??= {};
    row[name] = (row[name] ?? 0) + n;
  };
  if (typeof entry === 'string') return add('页边操作与消退', actions[entry]);
  const prefix = entry.provider === 'mock' ? '模拟 · ' : '远程 · ';
  const { outcome, trigger, quote, role, kind } = entry;
  add(prefix + '考虑结果', { echo: '已发出', filtered: '被过滤', silence: '主动沉默', error: '出错', skipped: '跳过' }[outcome]);
  add(prefix + '触发原因', { fresh: '新段落', forming: '停笔实验', revisit: '重读', linger: '静默后回望' }[trigger]);
  if (quote) add(prefix + '引文候选', quotes[quote]);
  if (outcome === 'filtered') {
    const key = entry.detail ?? '';
    add(prefix + '过滤原因', Object.hasOwn(filters, key) ? filters[key] : quote ? '引文未展示' : '格式或内容无效');
  }
  if (outcome === 'echo') {
    if (role) add(prefix + '出场视角', [...lenses, ...thinkers].find(r => r.id === role)?.name ?? '自定义');
    if (kind) add(prefix + '回声类型', kind);
  }
  for (const [name, time] of [['模型', entry.modelMs], ['核对', entry.verifyMs],
    ['延迟', entry.revealMs], ['总计', entry.totalMs]] as const) {
    if (time === undefined) continue;
    add(prefix + '耗时', name + '次数');
    add(prefix + '耗时', name + '毫秒', Math.max(0, Math.round(time)));
  }
}

export function summarize(data: Report): Report {
  const result = structuredClone(data);
  for (const [group, row] of Object.entries(data)) {
    if (!group.endsWith('耗时')) continue;
    result[group + '均值 (ms)'] = {};
    for (const key of Object.keys(row).filter(k => k.endsWith('次数'))) {
      const name = key.slice(0, -2);
      result[group + '均值 (ms)'][name] = Math.round(row[name + '毫秒'] / row[key]);
    }
    delete result[group];
  }
  return result;
}
