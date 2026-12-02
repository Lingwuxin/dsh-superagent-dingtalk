/** Matches dsh-superagent's concise IM update limit without importing host internals. */
const words = new Intl.Segmenter('zh', { granularity: 'word' })
export const IM_WORDS = 100
export function checkedImText(text: string): string {
  let count = 0
  for (const segment of words.segment(text)) if (segment.isWordLike) count++
  if (count > IM_WORDS) throw new Error(`IM message has ${count} words; maximum is ${IM_WORDS}. Rewrite as a short high-level update. Do not split it into multiple messages.`)
  return text
}
