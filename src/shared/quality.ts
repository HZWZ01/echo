import { similarity } from './paragraphs';
import type { Echo } from './types';

const words = (s: string) => s.toLowerCase().replace(/[\p{P}\s]/gu, '');
const contrast = (s: string) => s.toLowerCase().match(/不|未|没|非|无|别|更|少|多|[0-9]+|\b(?:no|not|never|less|more|without)\b/g)?.join('|');

// A conservative lexical guard. Novelty of ideas is left to the model.
export function repetition(text: string, recent: Pick<Echo, 'text'>[], paragraph: string, quotation: boolean) {
  const value = words(text);
  if (!value) return 'empty';
  if (recent.some(e => words(e.text) === value)) return 'duplicate';
  if (quotation) return;
  if (words(paragraph) === value || (value.length >= 10 && words(paragraph).includes(value))) return 'restatement';
  if (value.length < 18) return;
  const near = (other: string) => Math.abs(words(other).length - value.length) <= value.length * .12 &&
    contrast(text) === contrast(other) && similarity(value, words(other)) >= .93;
  if (recent.some(e => near(e.text))) return 'near-duplicate';
  if (near(paragraph)) return 'near-restatement';
}
