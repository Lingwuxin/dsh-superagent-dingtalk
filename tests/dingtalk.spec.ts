import { afterEach, describe, expect, it, vi } from 'vitest'
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { key, threadKey, type OutboundMessage, type Trigger } from '../src/host.ts'
import type { SourceContext, SourceHost } from '../src/host.ts'
import {
  DingTalkRobotMessageSchema,
  DingTalkConfigSchema,
  acceptDingTalkFrame,
  apply,
  inject as pluginInject,
  name as pluginName,
  createDingTalkChannel,
  dingTalkKind,
  dingTalkThreadContext,
  dingTalkTrigger,
  discoveredDingTalkLabels,
  readDingTalkSecret,
  runDingTalk,
  type DingTalkStreamClient,
} from '../src/index.ts'
import type { DWClientDownStream } from 'dingtalk-stream'

const tempDirs: string[] = []
afterEach(() => { for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const config = DingTalkConfigSchema.parse({
  clientId: 'app-key', clientSecretFile: '/tmp/dingtalk-secret', robotCode: 'robot-1',
  chats: [{ id: 'cid-team', name: '研发群' }], directMessages: true,
})

const robotMessage = (fields: Record<string, unknown> = {}) => ({
  msgId: 'msg-1', conversationId: 'cid-team', conversationType: '2', senderStaffId: 'staff-alice',
  senderNick: 'Alice', conversationTitle: '研发群', robotCode: 'robot-1', createAt: 1757376000000, msgtype: 'text',
  text: { content: '请补充 README' }, ...fields,
})

function trigger(fields: Record<string, unknown> = {}): Trigger {
  return dingTalkTrigger(DingTalkRobotMessageSchema.parse(robotMessage(fields)), config)!
}

function outbound(triggerValue: Trigger): OutboundMessage {
  return { id: 'out-1', kind: 'reply', text: '已完成', channel: triggerValue.channel! }
}

describe('DingTalk Source', () => {
  it('maps group and direct text callbacks to stable Triggers without embedding secrets', () => {
    const group = trigger()
    expect(group).toMatchObject({
      id: key('dingtalk', 'msg-1'), source: 'dingtalk', actor: { source: 'dingtalk', id: 'staff-alice' },
      human: true, addressed: 'mention', text: '请补充 README',
      threads: [{ source: 'dingtalk', id: 'cid-team' }],
      channel: { thread: 'dingtalk:cid-team', address: { conversationId: 'cid-team', senderStaffId: 'staff-alice' } },
    })
    expect(group.at).toBe(new Date(1757376000000).toISOString())
    expect(trigger({ conversationType: '1' }).addressed).toBe('direct')
    expect(trigger({ msgId: 'msg-2' }).id).toBe(key('dingtalk', 'msg-2'))
    expect(JSON.stringify(group)).not.toContain('secret-value')
    expect(dingTalkTrigger(DingTalkRobotMessageSchema.parse(robotMessage({ robotCode: 'other-bot' })), config)).toBeUndefined()
    expect(dingTalkTrigger(DingTalkRobotMessageSchema.parse(robotMessage({ msgtype: 'image' })), config)).toBeUndefined()
    expect(dingTalkTrigger(DingTalkRobotMessageSchema.parse(robotMessage({ text: { content: ' ' } })), config)).toBeUndefined()
    expect(dingTalkTrigger(DingTalkRobotMessageSchema.parse(robotMessage({ createAt: 9e15 })), config)).toBeUndefined()
  })

  it('filters conversations, applies the staff allowlist, and exposes matching admission rows', () => {
    expect(dingTalkKind.scope!({ meta: { conversationId: 'cid-team', direct: false } }, config)).toEqual({
      listened: true, observed: false, row: 'cid-team',
    })
    expect(dingTalkKind.scope!({ meta: { conversationId: 'cid-other', direct: false } }, config)).toEqual({
      listened: false, reason: 'chat_not_allowed',
    })
    expect(dingTalkKind.scope!({ meta: { direct: true } }, config).listened).toBe(true)
    const noDirect = { ...config, directMessages: false }
    expect(dingTalkKind.scope!({ meta: { direct: true } }, noDirect).listened).toBe(false)
    expect(dingTalkKind.policy!.rows!(config).map(row => row.id)).toEqual(['cid-team', 'direct'])
    expect(dingTalkKind.channel!.allowed!(trigger().channel!.address, config)).toBe(true)
    expect(dingTalkKind.channel!.allowed!({ ...trigger().channel!.address, robotCode: 'other' }, config)).toBe(false)
    expect(dingTalkKind.channel!.allowed!({ ...trigger().channel!.address, clientSecretFile: '/tmp/new-secret' }, config)).toBe(true)

    const policy = dingTalkKind.policy!.schema.parse({ allowed: [{ id: 'staff-alice', name: 'Alice' }] })
    expect(policy.allowed).toEqual([{ id: 'staff-alice', name: 'Alice' }])
    expect(() => dingTalkKind.policy!.schema.parse({ allowed: [{ id: 'staff-alice' }, { id: 'STAFF-ALICE' }] })).toThrow('Duplicate staff IDs')
  })

  it('provides only the current message as thread context and links its Trigger record', async () => {
    const context = await dingTalkThreadContext.read({} as never, trigger(), 'thread', undefined, config)
    expect(context.status).toBe('current_message_only')
    expect(context.messages).toEqual([{ id: 'msg-1', from: 'Alice', at: trigger().at, text: '请补充 README' }])
    expect(dingTalkKind.channel!.link(trigger().channel!.address, {})).toEqual({
      url: '', label: { zh: '钉钉消息', en: 'DingTalk message' }, triggerId: key('dingtalk', 'msg-1'),
    })
  })

  it('sends group and direct Markdown replies with a cached token', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dingtalk-channel-'))
    tempDirs.push(dir)
    const secretFile = join(dir, 'secret')
    writeFileSync(secretFile, 'secret-value', { mode: 0o600 })
    const localConfig = { ...config, clientSecretFile: secretFile }
    const calls: { url: string; init?: RequestInit }[] = []
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input)
      calls.push({ url, init })
      if (url.endsWith('/oauth2/accessToken')) {
        return new Response(JSON.stringify({ accessToken: 'token-value', expireIn: 7200 }), { status: 200 })
      }
      return new Response(JSON.stringify({ errcode: 0 }), { status: 200 })
    })
    const channel = createDingTalkChannel(fetcher)
    const group = dingTalkTrigger(DingTalkRobotMessageSchema.parse(robotMessage()), localConfig)!
    expect(await channel.send({ commands: {} as never }, outbound(group))).toBe('sent')
    const direct = dingTalkTrigger(DingTalkRobotMessageSchema.parse(robotMessage({ conversationType: '1' })), localConfig)!
    expect(await channel.send({ commands: {} as never }, outbound(direct))).toBe('sent')
    expect(calls.filter(call => call.url.endsWith('/oauth2/accessToken'))).toHaveLength(1)
    const groupBody = JSON.parse(String(calls[1]!.init!.body))
    expect(groupBody).toMatchObject({ openConversationId: 'cid-team', msgKey: 'sampleMarkdown' })
    expect(JSON.parse(groupBody.msgParam)).toMatchObject({ text: '已完成' })
    expect(calls[1]!.init!.headers).toMatchObject({ 'x-acs-dingtalk-access-token': 'token-value' })
    const directBody = JSON.parse(String(calls[2]!.init!.body))
    expect(directBody).toMatchObject({ userIds: ['staff-alice'], msgKey: 'sampleMarkdown' })
    expect(JSON.parse(directBody.msgParam)).toMatchObject({ text: '已完成' })
  })

  it('maps a missing conversation to gone and rejects non-owner-only secret files', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dingtalk-secret-'))
    tempDirs.push(dir)
    const secretFile = join(dir, 'secret')
    writeFileSync(secretFile, 'secret-value', { mode: 0o600 })
    const localConfig = { ...config, clientSecretFile: secretFile }
    const group = dingTalkTrigger(DingTalkRobotMessageSchema.parse(robotMessage()), localConfig)!
    const fetcher = vi.fn<typeof fetch>(async input => new Response(JSON.stringify(
      String(input).endsWith('/oauth2/accessToken') ? { accessToken: 'token' } : {},
    ), { status: String(input).endsWith('/oauth2/accessToken') ? 200 : 404 }))
    expect(await createDingTalkChannel(fetcher).send({ commands: {} as never }, outbound(group))).toBe('gone')
    if (process.platform !== 'win32') {
      const link = join(dir, 'secret-link')
      symlinkSync(secretFile, link)
      await expect(readDingTalkSecret(link)).rejects.toThrow()
      chmodSync(secretFile, 0o644)
      await expect(readDingTalkSecret(secretFile)).rejects.toThrow('chmod 600')
    }
  })

  it('ACKs stored callbacks, skips malformed ones, and requests redelivery after storage failures', async () => {
    const client = fakeClient()
    const values: Record<string, unknown> = {}
    const source = {
      receive: vi.fn(async () => 'stored'), report: vi.fn(), threads: { describe: vi.fn() },
      atomic: (run: () => unknown) => {
        const result = run()
        expect(result).not.toBeInstanceOf(Promise)
        return result
      },
      state: {
        get: (key: string) => values[key],
        set: (key: string, value: unknown) => { values[key] = value },
      },
    } as unknown as SourceContext
    await acceptDingTalkFrame(source, client, frameOf(robotMessage()), config)
    expect(source.receive).toHaveBeenCalledWith(expect.objectContaining({ id: key('dingtalk', 'msg-1') }))
    expect(source.threads.describe).toHaveBeenCalledWith(threadKey({ source: 'dingtalk', id: 'cid-team' }), expect.objectContaining({ label: '研发群' }))
    expect(client.socketCallBackResponse).toHaveBeenLastCalledWith('delivery-1', { status: 'SUCCESS' })
    expect(values['dingtalk-discovered']).toEqual({
      'cid-team': { name: '研发群', lastSeen: new Date(1757376000000).toISOString() },
    })
    await expect(discoveredDingTalkLabels({ context: () => source } as unknown as SourceHost)).resolves.toEqual({ 'cid-team': '研发群' })
    expect(values['source-labels:dingtalk']).toEqual({ 'cid-team': '研发群' })

    await acceptDingTalkFrame(source, client, { headers: { messageId: 'bad' }, data: 'not-json' } as DWClientDownStream, config)
    expect(client.socketCallBackResponse).toHaveBeenLastCalledWith('bad', { status: 'SUCCESS' })
    expect(source.report).toHaveBeenLastCalledWith('dingtalk', expect.objectContaining({ state: 'error' }))
    await acceptDingTalkFrame(source, client, frameOf(robotMessage({ msgId: 'direct-1', conversationType: '1' })), config)
    expect(values['dingtalk-discovered']).toEqual({
      'cid-team': { name: '研发群', lastSeen: new Date(1757376000000).toISOString() },
    })

    vi.mocked(source.receive).mockRejectedValueOnce(new Error('store failed'))
    await expect(acceptDingTalkFrame(source, client, frameOf(robotMessage({ msgId: 'msg-retry' })), config)).rejects.toThrow('store failed')
    expect(client.socketCallBackResponse).toHaveBeenLastCalledWith('delivery-1', expect.objectContaining({ status: 'LATER' }))
  })

  it('connects with the file secret and disconnects on shutdown', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dingtalk-stream-'))
    tempDirs.push(dir)
    const secretFile = join(dir, 'secret')
    writeFileSync(secretFile, 'stream-secret', { mode: 0o600 })
    const client = fakeClient()
    const factory = vi.fn(() => client)
    const controller = new AbortController()
    const source = {
      ready: Promise.resolve(), configured: () => true,
      config: () => ({ ...config, clientSecretFile: secretFile }), report: vi.fn(),
    } as unknown as SourceContext
    await runDingTalk(source, controller.signal, {
      createClient: factory,
      pause: async () => { controller.abort() },
    })
    expect(factory).toHaveBeenCalledWith('app-key', 'stream-secret')
    expect(client.connected).toBe(false)
    expect(client.disconnect).toHaveBeenCalledTimes(1)
    expect(source.report).toHaveBeenCalledWith('dingtalk', expect.objectContaining({ state: 'ready' }))
  })

  it('reconnects an active client after a dropped connection', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dingtalk-reconnect-'))
    tempDirs.push(dir)
    const secretFile = join(dir, 'secret')
    writeFileSync(secretFile, 'stream-secret', { mode: 0o600 })
    const client = fakeClient()
    const controller = new AbortController()
    let pauses = 0
    const source = {
      ready: Promise.resolve(), configured: () => true,
      config: () => ({ ...config, clientSecretFile: secretFile }), report: vi.fn(),
    } as unknown as SourceContext
    await runDingTalk(source, controller.signal, {
      createClient: () => client,
      pause: async () => {
        pauses += 1
        if (pauses === 1) (client as { connected: boolean }).connected = false
        else controller.abort()
      },
    })
    expect(client.connect).toHaveBeenCalledTimes(2)
    expect(source.report).toHaveBeenLastCalledWith('dingtalk', expect.objectContaining({ state: 'ready' }))
  })

  it('aborts a connection that is still pending when the plugin stops', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dingtalk-abort-'))
    tempDirs.push(dir)
    const secretFile = join(dir, 'secret')
    writeFileSync(secretFile, 'stream-secret', { mode: 0o600 })
    const client = fakeClient()
    client.connect = vi.fn(() => new Promise<void>(() => {}))
    const controller = new AbortController()
    const source = {
      ready: Promise.resolve(), configured: () => true,
      config: () => ({ ...config, clientSecretFile: secretFile }), report: vi.fn(),
    } as unknown as SourceContext
    const running = runDingTalk(source, controller.signal, { createClient: () => client })
    await vi.waitFor(() => expect(client.connect).toHaveBeenCalled())
    controller.abort()
    await running
    expect(client.disconnect).toHaveBeenCalled()
  })

  it('reports setup and off states without opening a connection', async () => {
    const factory = vi.fn(() => fakeClient())
    const setupSource = {
      ready: Promise.resolve(), configured: () => false, report: vi.fn(),
    } as unknown as SourceContext
    await runDingTalk(setupSource, new AbortController().signal, { createClient: factory })
    expect(setupSource.report).toHaveBeenCalledWith('dingtalk', expect.objectContaining({ state: 'paused', code: 'setupPending' }))

    const controller = new AbortController()
    const offSource = {
      ready: Promise.resolve(), configured: () => true, config: () => undefined, report: vi.fn(),
    } as unknown as SourceContext
    await runDingTalk(offSource, controller.signal, {
      createClient: factory,
      pause: async () => { controller.abort() },
    })
    expect(offSource.report).toHaveBeenCalledWith('dingtalk', expect.objectContaining({ state: 'paused', code: 'sourceOff' }))
    expect(factory).not.toHaveBeenCalled()
  })

  it('loads and unloads through the external Cordis plugin entry', async () => {
    const disposers: (() => unknown)[] = []
    const unregister = vi.fn()
    const source = { ready: Promise.resolve(), configured: () => false, report: vi.fn() } as unknown as SourceContext
    const host = {
      sources: { register: vi.fn(() => unregister) },
      context: vi.fn(() => source),
    } as unknown as SourceHost
    const ctx = {
      orchestrator: host,
      effect: vi.fn((start: () => (() => unknown)) => {
        const dispose = start()
        disposers.push(dispose)
        return dispose
      }),
    }
    apply(ctx as never)
    expect(pluginName).toBe('dsh-superagent-dingtalk')
    expect(pluginInject).toEqual(['orchestrator'])
    expect(host.sources.register).toHaveBeenCalledWith(dingTalkKind)
    await vi.waitFor(() => expect(source.report).toHaveBeenCalledWith('dingtalk', expect.objectContaining({ code: 'setupPending' })))
    for (const dispose of disposers) await dispose()
    expect(unregister).toHaveBeenCalledOnce()
  })
})

function frameOf(message: Record<string, unknown>): DWClientDownStream {
  return { headers: { messageId: 'delivery-1' }, data: JSON.stringify(message) } as DWClientDownStream
}

function fakeClient(): DingTalkStreamClient {
  return {
    connected: false,
    registerCallbackListener: vi.fn(),
    connect: vi.fn(async function(this: { connected: boolean }) { this.connected = true }),
    disconnect: vi.fn(function(this: { connected: boolean }) { this.connected = false }),
    socketCallBackResponse: vi.fn(),
  }
}
