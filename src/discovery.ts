/** DingTalk conversation discovery: remember real callback targets without widening the receiving Policy. */
import { record, sourceLabelsKey, sourceContext, type SourceContext, type SourceHost, type Trigger } from './host.ts'
import type { DingTalkConfig } from './config.ts'

const discoveredKey = record<Record<string, { name: string; lastSeen: string }>>('dingtalk-discovered')
const labelsKey = sourceLabelsKey('dingtalk')

/** Stores one discovered group conversation atomically; direct messages are not listed as groups. */
export async function discoverDingTalkConversation(source: SourceContext, trigger: Trigger, config: DingTalkConfig): Promise<void> {
  if (trigger.source !== 'dingtalk' || trigger.meta.direct === true) return
  const conversationId = String(trigger.meta.conversationId ?? '')
  if (!conversationId) return
  const configured = config.chats.find(chat => chat.id === conversationId)
  const callbackTitle = String(trigger.meta.conversationTitle ?? '')
  const name = configured?.name || callbackTitle || conversationId
  source.atomic(() => {
    const current = source.state.get(discoveredKey) ?? {}
    source.state.set(discoveredKey, {
      ...current,
      [conversationId]: { name, lastSeen: trigger.at },
    })
  })
}

/** Merges discovered names into the settings label map, which renders the rows field as a dropdown after Refresh. */
export async function discoveredDingTalkLabels(host: SourceHost): Promise<Record<string, string>> {
  const source = sourceContext(host, { kind: 'dingtalk', health: ['dingtalk'] })
  const discovered = source.state.get(discoveredKey) ?? {}
  const labels = Object.fromEntries(Object.entries(discovered).map(([id, item]) => [id, item.name || id]))
  return source.atomic(() => {
    const current = source.state.get(labelsKey) ?? {}
    const merged = { ...current, ...labels }
    source.state.set(labelsKey, merged)
    return merged
  })
}
