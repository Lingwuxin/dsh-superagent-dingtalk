/** DingTalk Source configuration and receiving-scope rules; secrets stay in an owner-only file, never in Trigger payloads. */
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import type { ScopeResult } from './host.ts'

export const SOURCE = 'dingtalk'

export const DingTalkConfigSchema = z.object({
  clientId: z.string().trim().max(200).default(''),
  clientSecretFile: z.string().trim().max(1000).refine(value => !value || isAbsolute(value), 'Use an absolute path').default(''),
  robotCode: z.string().trim().max(200).default(''),
  chats: z.array(z.object({
    id: z.string().trim().min(1).max(256),
    name: z.string().trim().max(100).optional(),
  }).strict()).refine(chats => new Set(chats.map(chat => chat.id)).size === chats.length, 'Duplicate conversation IDs').default([]),
  directMessages: z.boolean().default(false),
}).strict()

export type DingTalkConfig = z.infer<typeof DingTalkConfigSchema>

/** Whether the three fields needed to open a Stream and call the OpenAPI are present. */
export const dingTalkReady = (config: DingTalkConfig): boolean =>
  !!(config.clientId && config.clientSecretFile && config.robotCode)

/** Receives only configured chats and enabled direct messages; DingTalk's robot Stream delivers group messages only when mentioned. */
export function dingTalkScope(meta: Record<string, unknown>, config: DingTalkConfig): ScopeResult {
  if (meta.direct === true) {
    return config.directMessages
      ? { listened: true, observed: false, row: 'direct' }
      : { listened: false, reason: 'direct_messages_not_allowed' }
  }
  const chat = config.chats.find(item => item.id === meta.conversationId)
  return chat
    ? { listened: true, observed: false, row: chat.id }
    : { listened: false, reason: 'chat_not_allowed' }
}

/** Replies may use only the current bot identity and a conversation the Source still receives. */
export function dingTalkAddressAllowed(address: Record<string, string>, config: DingTalkConfig): boolean {
  if (address.clientId !== config.clientId || address.robotCode !== config.robotCode) return false
  return dingTalkScope({ conversationId: address.conversationId ?? '', direct: address.direct === 'true' }, config).listened
}
