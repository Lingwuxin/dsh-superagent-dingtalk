/** Converts DingTalk robot Stream callbacks into stable Superagent Triggers and bounded current-message context. */
import { z } from 'zod'
import { key, threadKey, type Trigger } from './host.ts'
import { SOURCE, type DingTalkConfig } from './config.ts'
import type { ThreadContext } from './host.ts'

export const DingTalkRobotMessageSchema = z.looseObject({
  msgId: z.string().min(1),
  conversationId: z.string().min(1),
  conversationType: z.enum(['1', '2']),
  senderStaffId: z.string().trim().min(1),
  senderNick: z.string().optional(),
  conversationTitle: z.string().optional(),
  robotCode: z.string().min(1),
  createAt: z.number().int().positive(),
  msgtype: z.string(),
  text: z.looseObject({ content: z.string().optional() }).optional(),
})

export type DingTalkRobotMessage = z.infer<typeof DingTalkRobotMessageSchema>
export type DingTalkBotConfig = Pick<DingTalkConfig, 'clientId' | 'clientSecretFile' | 'robotCode'>

export const dingTalkTriggerId = (messageId: string): string => key(SOURCE, messageId)

/** Text callbacks only: a group callback is mention-addressed by platform contract; conversationType 1 is direct and 2 is a group. */
export function dingTalkTrigger(message: DingTalkRobotMessage, config: DingTalkBotConfig): Trigger | undefined {
  if (message.robotCode !== config.robotCode || message.msgtype !== 'text') return undefined
  const text = message.text?.content?.trim()
  if (!text) return undefined
  const direct = message.conversationType === '1'
  const date = new Date(message.createAt)
  if (!Number.isFinite(date.getTime())) return undefined
  const ref = { source: SOURCE, id: message.conversationId }
  return {
    id: dingTalkTriggerId(message.msgId),
    source: SOURCE,
    threads: [ref],
    actor: { source: SOURCE, id: message.senderStaffId },
    human: true,
    addressed: direct ? 'direct' : 'mention',
    at: date.toISOString(),
    text,
    channel: {
      source: SOURCE,
      thread: threadKey(ref),
      address: {
        conversationId: message.conversationId,
        direct: String(direct),
        messageId: message.msgId,
        senderStaffId: message.senderStaffId,
        clientId: config.clientId,
        robotCode: config.robotCode,
        clientSecretFile: config.clientSecretFile,
      },
    },
    meta: {
      conversationId: message.conversationId,
      direct,
      messageId: message.msgId,
      senderNick: message.senderNick ?? '',
      conversationTitle: message.conversationTitle ?? '',
      robotCode: message.robotCode,
    },
  }
}

/** Stream callbacks carry no history or deep link; expose exactly the current message instead of claiming otherwise. */
export const dingTalkThreadContext: ThreadContext<DingTalkConfig> = {
  messageId: trigger => String(trigger.meta.messageId ?? trigger.id),
  async read(_commands, trigger) {
    const message = {
      id: String(trigger.meta.messageId ?? trigger.id),
      from: String(trigger.meta.senderNick ?? trigger.actor.id),
      at: trigger.at,
      text: trigger.text,
    }
    return { messages: [message], body: { messages: [message] }, status: 'current_message_only' }
  },
}
