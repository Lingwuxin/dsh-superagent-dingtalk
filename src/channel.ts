/** DingTalk outbound Channel: owner-only secret files, cached access tokens, and group/direct OpenAPI replies. */
import { createHash } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import { open } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import type { OutboundMessage } from './host.ts'
import { checkedImText } from './text.ts'
import { dingTalkAddressAllowed, type DingTalkConfig } from './config.ts'
import { dingTalkTriggerId } from './trigger.ts'
import type { ChannelLink, SourceChannel } from './host.ts'

type Fetcher = typeof fetch
type Token = { value: string; expiresAt: number }
const TokenResponse = z.looseObject({ accessToken: z.string().min(1), expireIn: z.number().positive().optional() })
const TIMEOUT_MS = 30000
const MAX_MARKDOWN_BYTES = 5000

/** Reads an AppSecret from an absolute file path, requiring owner-only permissions on POSIX systems. */
export async function readDingTalkSecret(path: string): Promise<string> {
  if (!path || !isAbsolute(path)) throw new Error('DingTalk clientSecretFile must be an absolute path')
  const noFollow = process.platform === 'win32' ? 0 : fsConstants.O_NOFOLLOW
  const file = await open(path, fsConstants.O_RDONLY | noFollow)
  try {
    const info = await file.stat()
    if (!info.isFile()) throw new Error('DingTalk clientSecretFile is not a regular file')
    if (info.size > 16384) throw new Error('DingTalk clientSecretFile is too large')
    // POSIX permission check; Windows deployments must apply an equivalent owner-only ACL.
    if (process.platform !== 'win32' && (info.mode & 0o077) !== 0) {
      throw new Error('DingTalk clientSecretFile must be owner-only; use chmod 600')
    }
    const secret = (await file.readFile({ encoding: 'utf8' })).trim()
    if (!secret) throw new Error('DingTalk clientSecretFile is empty')
    return secret
  } finally {
    await file.close()
  }
}

async function request(fetcher: Fetcher, url: string, body: Record<string, unknown>): Promise<{ status: number; value: unknown }> {
  const response = await fetcher(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const text = await response.text()
  let value: unknown = {}
  if (text) {
    try { value = JSON.parse(text) }
    catch { throw new Error('DingTalk returned a non-JSON response (HTTP ' + response.status + ')') }
  }
  return { status: response.status, value }
}

async function accessToken(fetcher: Fetcher, clientId: string, clientSecret: string): Promise<Token> {
  const { status, value } = await request(fetcher, 'https://api.dingtalk.com/v1.0/oauth2/accessToken', {
    appKey: clientId,
    appSecret: clientSecret,
  })
  if (status !== 200) throw new Error('DingTalk token request failed (HTTP ' + status + ')')
  const result = TokenResponse.parse(value)
  const seconds = result.expireIn ?? 7200
  return { value: result.accessToken, expiresAt: Date.now() + Math.max(1, seconds - 120) * 1000 }
}

function apiError(value: unknown): void {
  if (!value || typeof value !== 'object') return
  const code = 'errcode' in value ? value.errcode : undefined
  if ((typeof code === 'number' || typeof code === 'string') && Number(code) !== 0) {
    throw new Error('DingTalk rejected the message (code ' + String(code) + ')')
  }
}

/** Adds the bearer token to an OpenAPI request while retaining a small injectable fetch surface for tests. */
async function deliverWithToken(fetcher: Fetcher, address: Record<string, string>, token: string, text: string): Promise<'sent' | 'gone'> {
  const direct = address.direct === 'true'
  const conversationId = address.conversationId ?? ''
  const sender = address.senderStaffId ?? ''
  if (!conversationId || (direct && !sender)) throw new Error('Missing DingTalk reply target')
  const path = direct ? 'oToMessages/batchSend' : 'groupMessages/send'
  const body = direct
    ? { robotCode: address.robotCode, userIds: [sender], msgKey: 'sampleMarkdown',
      msgParam: JSON.stringify({ title: 'Superagent', text }) }
    : { robotCode: address.robotCode, openConversationId: conversationId, msgKey: 'sampleMarkdown',
      msgParam: JSON.stringify({ title: 'Superagent', text }) }
  const response = await fetcher('https://api.dingtalk.com/v1.0/robot/' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-acs-dingtalk-access-token': token },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const raw = await response.text()
  let value: unknown = {}
  if (raw) {
    try { value = JSON.parse(raw) }
    catch { throw new Error('DingTalk returned a non-JSON response (HTTP ' + response.status + ')') }
  }
  if (response.status === 404) return 'gone'
  if (response.status < 200 || response.status >= 300) {
    throw new Error('DingTalk message request failed (HTTP ' + response.status + ')')
  }
  apiError(value)
  return 'sent'
}

/** Builds the Channel with an in-memory token cache; every send rereads the secret file so rotation takes effect. */
export function createDingTalkChannel(fetcher: Fetcher = fetch): SourceChannel<DingTalkConfig> {
  let cached: { fingerprint: string; token: Token } | undefined
  return {
    allowed: dingTalkAddressAllowed,
    async send(_host, message: OutboundMessage) {
      const address = message.channel.address
      const text = checkedImText(message.text)
      if (Buffer.byteLength(text, 'utf8') > MAX_MARKDOWN_BYTES) throw new Error('DingTalk Markdown exceeds 5000 bytes')
      const secret = await readDingTalkSecret(address.clientSecretFile ?? '')
      const fingerprint = createHash('sha256').update(address.clientId + '\0' + secret).digest('hex')
      if (!cached || cached.fingerprint !== fingerprint || cached.token.expiresAt <= Date.now()) {
        cached = { fingerprint, token: await accessToken(fetcher, address.clientId ?? '', secret) }
      }
      return deliverWithToken(fetcher, address, cached.token.value, text)
    },
    link(address: Record<string, string>, _links: Record<string, unknown>): ChannelLink {
      return {
        url: '',
        label: { zh: '钉钉消息', en: 'DingTalk message' },
        ...address.messageId ? { triggerId: dingTalkTriggerId(address.messageId) } : {},
      }
    },
  }
}

export const dingTalkChannel = createDingTalkChannel()
