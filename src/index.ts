/** DingTalk Source kind, robot Stream lifecycle, and Cordis plugin entry. */
import type { Context } from '@deepseek-ai/cordis'
import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { DWClient, TOPIC_ROBOT, type DWClientDownStream } from 'dingtalk-stream'
import { z } from 'zod'
import { threadKey } from './host.ts'
import { dingTalkChannel, readDingTalkSecret } from './channel.ts'
import {
  DingTalkConfigSchema,
  SOURCE,
  dingTalkReady,
  dingTalkScope,
  type DingTalkConfig,
} from './config.ts'
import { discoverDingTalkConversation, discoveredDingTalkLabels } from './discovery.ts'
import { DingTalkRobotMessageSchema, dingTalkThreadContext, dingTalkTrigger, type DingTalkRobotMessage } from './trigger.ts'
import { health, sourceContext, type SourceContext } from './host.ts'
import type { SourceHost, SourceKind } from './host.ts'

export { DingTalkConfigSchema, SOURCE } from './config.ts'
export { DingTalkRobotMessageSchema, dingTalkThreadContext, dingTalkTrigger, dingTalkTriggerId } from './trigger.ts'
export { createDingTalkChannel, readDingTalkSecret } from './channel.ts'
export { discoverDingTalkConversation, discoveredDingTalkLabels } from './discovery.ts'

export const DingTalkPolicySchema = z.object({
  allowed: z.array(z.object({
    id: z.string().trim().min(1).max(128),
    name: z.string().trim().max(100).optional(),
  }).strict()).refine(users => new Set(users.map(user => user.id.toLowerCase())).size === users.length, 'Duplicate staff IDs').default([]),
}).strict()

const mentions = { zh: '仅 @', en: '@ only' }
const directNote = { zh: '私聊', en: 'Direct messages' }

export const dingTalkKind: SourceKind<DingTalkConfig> = {
  kind: SOURCE,
  title: { zh: '钉钉', en: 'DingTalk' },
  description: {
    zh: '通过 Stream 长连接接收配置群内 @ 机器人的消息或私聊，并按策略评估、执行和回复。',
    en: 'Receives group mentions and direct messages over a robot Stream, then evaluates, executes and replies under the Policy.',
  },
  schema: DingTalkConfigSchema,
  refreshLabels: host => discoveredDingTalkLabels(host),
  fields: [
    { key: 'clientId', type: 'text', label: { zh: 'Client ID（AppKey）', en: 'Client ID (AppKey)' } },
    { key: 'clientSecretFile', type: 'text', label: { zh: 'Client Secret 文件', en: 'Client Secret file' },
      hint: { zh: '包含 AppSecret 的绝对路径；文件必须只有当前用户可读写（通常为 chmod 600）。密钥不会写入工单或日志。', en: 'Absolute path of an owner-only file containing the AppSecret (usually chmod 600). The secret is never written to Tickets or logs.' } },
    { key: 'robotCode', type: 'text', label: { zh: 'Robot Code', en: 'Robot Code' } },
    { key: 'chats', type: 'rows', label: { zh: '接收的群', en: 'Chats' },
      hint: { zh: '在目标群里 @ 机器人一次，点“刷新已发现的群”，再从下拉框选择；不需要手填 conversationId。', en: 'Mention the bot once in each target chat, choose Refresh discovered chats, then select the conversation from the dropdown; no manual conversationId entry is needed.' },
      columns: [
        { key: 'id', type: 'text', label: { zh: 'conversationId', en: 'conversationId' },
          choose: { zh: '选择已发现的群', en: 'Choose a discovered chat' },
          refresh: { zh: '刷新已发现的群', en: 'Refresh discovered chats' } },
        { key: 'name', type: 'text', label: { zh: '名字', en: 'Name' }, optional: true },
      ] },
    { key: 'directMessages', type: 'switch', label: { zh: '接收私聊', en: 'Direct messages' } },
  ],
  health: [SOURCE],
  scope: ({ meta }, config) => dingTalkScope(meta, config),
  channel: dingTalkChannel,
  threadContext: dingTalkThreadContext,
  policy: {
    schema: DingTalkPolicySchema,
    unnamed: { person: { zh: '钉钉用户', en: 'DingTalk user' }, bot: { zh: '钉钉机器人', en: 'DingTalk bot' } },
    fields: [
      { key: 'allowed', type: 'rows', label: { zh: '能发起工作的钉钉用户', en: 'DingTalk users who may originate work' },
        columns: [
          { key: 'id', type: 'text', label: { zh: 'staffId', en: 'staffId' } },
          { key: 'name', type: 'text', label: { zh: '名字', en: 'Name' }, optional: true },
        ] },
    ],
    explicit: { zh: '名单内的人在配置群里 @ 机器人，或直接私聊机器人。', en: 'Someone on the list mentions the bot in a configured chat or sends it a direct message.' },
    rows(stored) {
      const config = DingTalkConfigSchema.parse(stored)
      return [
        ...config.chats.map(chat => ({
          id: chat.id,
          label: chat.name || chat.id,
          note: mentions,
          cells: { listedUnaddressed: false, unlistedAddressed: true, unlistedUnaddressed: false },
        })),
        { id: 'direct', label: directNote, note: config.directMessages ? { zh: '接收', en: 'Received' } : { zh: '不接收', en: 'Not received' },
          cells: { listedUnaddressed: false, unlistedAddressed: config.directMessages, unlistedUnaddressed: false } },
      ]
    },
  },
  environment: {
    variables: [
      { key: 'DSH_SUPERAGENT_DINGTALK_BOT', description: { zh: '钉钉机器人的 Robot Code', en: 'Robot Code of the DingTalk bot' } },
      { key: 'DSH_SUPERAGENT_DINGTALK_CONVERSATION', description: { zh: '接下工单的钉钉会话；其他来源的工单为空', en: 'DingTalk conversation that started the ticket; empty for other Sources' } },
    ],
    values: ({ config, trigger }) => ({
      DSH_SUPERAGENT_DINGTALK_BOT: config.robotCode,
      DSH_SUPERAGENT_DINGTALK_CONVERSATION: trigger?.source === SOURCE ? String(trigger.meta.conversationId ?? '') : '',
    }),
  },
}

/** Minimal client surface used by the watcher, allowing tests to provide an in-memory Stream. */
export interface DingTalkStreamClient {
  readonly connected: boolean
  readonly reconnecting?: boolean
  registerCallbackListener(topic: string, callback: (frame: DWClientDownStream) => void): unknown
  connect(): Promise<void>
  disconnect(): void
  socketCallBackResponse(messageId: string, result: { status: string; message?: string }): void
}

export type DingTalkClientFactory = (clientId: string, clientSecret: string) => DingTalkStreamClient
export interface DingTalkRunOptions {
  createClient?: DingTalkClientFactory
  intervalMs?: number
  pause?: (ms: number, signal: AbortSignal) => Promise<void>
}

const errorText = (error: unknown): string => error instanceof Error ? error.message : String(error)
const defaultFactory: DingTalkClientFactory = (clientId, clientSecret) =>
  new DWClient({ clientId, clientSecret, keepAlive: true, debug: false })

/** Waits for a connection without letting a stalled endpoint hold up plugin disposal. */
async function connectDingTalk(client: DingTalkStreamClient, signal: AbortSignal): Promise<'connected' | 'aborted'> {
  if (signal.aborted) return 'aborted'
  let onAbort!: () => void
  const cancelled = new Promise<'aborted'>(resolve => {
    onAbort = () => resolve('aborted')
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
  })
  try {
    return await Promise.race([client.connect().then(() => 'connected' as const), cancelled])
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

/** Parses, stores and acknowledges one callback. Invalid/unsupported callbacks are ACKed; storage failures may be redelivered. */
export async function acceptDingTalkFrame(source: SourceContext, client: DingTalkStreamClient, frame: DWClientDownStream,
  config: DingTalkConfig): Promise<void> {
  let message: DingTalkRobotMessage
  try {
    message = DingTalkRobotMessageSchema.parse(JSON.parse(frame.data))
  } catch (error) {
    client.socketCallBackResponse(frame.headers.messageId, { status: 'SUCCESS' })
    source.report(SOURCE, { state: 'error', detail: 'Invalid DingTalk robot callback: ' + errorText(error) })
    return
  }
  const trigger = dingTalkTrigger(message, config)
  if (!trigger) {
    client.socketCallBackResponse(frame.headers.messageId, { status: 'SUCCESS' })
    return
  }
  try {
    await source.receive(trigger)
    await discoverDingTalkConversation(source, trigger, config)
    const conversationId = String(trigger.meta.conversationId)
    const chat = config.chats.find(item => item.id === conversationId)
    source.threads.describe(threadKey(trigger.threads[0]!), {
      label: trigger.meta.direct ? String(trigger.meta.senderNick || trigger.actor.id) : chat?.name || conversationId,
      facts: { conversation: { label: { zh: '会话', en: 'Conversation' }, value: conversationId } },
    })
    client.socketCallBackResponse(frame.headers.messageId, { status: 'SUCCESS' })
    source.report(SOURCE, { state: 'ready', detail: 'Connected to the DingTalk robot Stream', at: new Date().toISOString() })
  } catch (error) {
    client.socketCallBackResponse(frame.headers.messageId, { status: 'LATER', message: 'Superagent could not store the message' })
    throw error
  }
}

/** Runs one bot Stream, rebuilding it when credentials change and disconnecting on disable or disposal. */
export async function runDingTalk(source: SourceContext, signal: AbortSignal, options: DingTalkRunOptions = {}): Promise<void> {
  await source.ready
  if (!source.configured()) {
    source.report(SOURCE, health('paused', 'setupPending'))
    return
  }
  const factory = options.createClient ?? defaultFactory
  const interval = options.intervalMs ?? 5000
  const pause = options.pause ?? ((ms: number, stop: AbortSignal) => delay(ms, undefined, { signal: stop }).catch(() => {}))
  let active: { fingerprint: string; client: DingTalkStreamClient; config: DingTalkConfig } | undefined
  const stop = () => { active?.client.disconnect(); active = undefined }
  try {
    while (!signal.aborted) {
      const config = source.config<DingTalkConfig>(SOURCE)
      if (!config) {
        stop()
        source.report(SOURCE, health('paused', 'sourceOff'))
        await pause(interval, signal)
        continue
      }
      if (!dingTalkReady(config)) {
        stop()
        source.report(SOURCE, { state: 'error', detail: 'Set DingTalk Client ID, Client Secret file and Robot Code' })
        await pause(interval, signal)
        continue
      }
      let secret: string
      try {
        secret = await readDingTalkSecret(config.clientSecretFile)
      } catch (error) {
        stop()
        source.report(SOURCE, { state: 'error', detail: errorText(error) })
        await pause(interval, signal)
        continue
      }
      const fingerprint = createHash('sha256').update(JSON.stringify([config.clientId, config.robotCode, config.clientSecretFile, secret])).digest('hex')
      if (active?.fingerprint !== fingerprint) {
        stop()
        const client = factory(config.clientId, secret)
        active = { fingerprint, client, config }
        client.registerCallbackListener(TOPIC_ROBOT, frame => {
          const current = active
          if (!current || current.client !== client) return
          void acceptDingTalkFrame(source, client, frame, current.config).catch(error => {
            source.report(SOURCE, { state: 'error', detail: errorText(error) })
          })
        })
        source.report(SOURCE, { state: 'starting', detail: 'Connecting to the DingTalk robot Stream' })
        try {
          const outcome = await connectDingTalk(client, signal)
          if (outcome === 'aborted') { stop(); break }
          source.report(SOURCE, client.connected
            ? { state: 'ready', detail: 'Connected to the DingTalk robot Stream', at: new Date().toISOString() }
            : { state: 'error', detail: 'DingTalk Stream is not connected' })
        } catch (error) {
          stop()
          source.report(SOURCE, { state: 'error', detail: errorText(error) })
        }
      } else {
        const current = active
        current.config = config
        if (!current.client.connected && !current.client.reconnecting) {
          source.report(SOURCE, { state: 'starting', detail: 'Reconnecting to the DingTalk robot Stream' })
          const outcome = await connectDingTalk(current.client, signal)
          if (outcome === 'aborted') { stop(); break }
        }
        source.report(SOURCE, current.client.connected
          ? { state: 'ready', detail: 'Connected to the DingTalk robot Stream', at: new Date().toISOString() }
          : current.client.reconnecting
            ? { state: 'starting', detail: 'Waiting for the DingTalk robot Stream to reconnect' }
            : { state: 'error', detail: 'DingTalk Stream is not connected' })
      }
      await pause(interval, signal)
    }
  } finally {
    stop()
  }
}

export const name = 'dsh-superagent-dingtalk'
export const inject = ['orchestrator']
export function apply(ctx: Context): void {
  const host = (ctx as unknown as { orchestrator: SourceHost }).orchestrator
  ctx.effect(() => host.sources.register(dingTalkKind), 'dingtalk: source kind')
  ctx.effect(() => {
    const source = sourceContext(host, dingTalkKind)
    const controller = new AbortController()
    const running = runDingTalk(source, controller.signal).catch((error: unknown) => {
      source.report(SOURCE, { state: 'error', detail: errorText(error) })
    })
    return async () => { controller.abort(); await running }
  })
}
