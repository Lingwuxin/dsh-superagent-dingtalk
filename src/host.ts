/** Minimal structural contract between this Source and dsh-superagent. No host implementation is bundled. */
import type { z } from 'zod'

export type Localized = { zh: string; en: string }
export type Key<V> = string & { readonly __value?: V }
export const record = <V>(key: string): Key<V> => key as Key<V>
export const sourceLabelsKey = (source: string): Key<Record<string, string>> => record(`source-labels:${source}`)
export const key = (source: string, id: string): string => `${source}:${id}`
export const threadKey = (ref: ThreadRef): string => `${ref.source}:${ref.id}`

export interface ThreadRef { source: string; id: string }
export interface ChannelRef { source: string; thread: string; address: Record<string, string> }
export interface Trigger {
  id: string
  source: string
  threads: ThreadRef[]
  actor: { source: string; id: string }
  human: boolean
  addressed?: 'mention' | 'direct'
  at: string
  text: string
  channel?: ChannelRef
  url?: string
  meta: Record<string, unknown>
}
export interface OutboundMessage { id: string; channel: ChannelRef; text: string; kind: 'acknowledgement' | 'reply' | 'notice'; ticketId?: string }
export type ScopeResult = { listened: true; observed: boolean; row?: string } | { listened: false; reason: string }
export interface ContextMessage { id: string; from: string; at: string; text: string }
export interface ContextPart { messages: ContextMessage[]; next?: string; body: Record<string, unknown>; status?: string }
export interface Health { state: 'starting' | 'ready' | 'paused' | 'error'; detail: string; at?: string; code?: 'setupPending' | 'sourceOff' }

export const health = (state: Health['state'], code: NonNullable<Health['code']>): Health => ({
  state, code, detail: code === 'setupPending' ? 'Waiting for the deployment check' : 'Off',
})

export interface SourceContext {
  readonly ready: Promise<void>
  configured(): boolean
  config<C extends Record<string, unknown>>(kind: string): C | undefined
  receive(trigger: Trigger): unknown | Promise<unknown>
  atomic<T>(work: () => T): T
  state: { get<V>(key: Key<V>): V | undefined; set<V>(key: Key<V>, value: V | undefined): void }
  threads: { describe(key: string, description: { label?: string; facts?: Record<string, { label: Localized; value: string }> }): void }
  report(entry: string, health: Health): void
}
export interface SourceHost {
  readonly sources: { register(kind: SourceKind): () => void }
  context(kind: { kind: string; health: readonly string[] }): SourceContext
}
export const sourceContext = (host: SourceHost, kind: { kind: string; health: readonly string[] }): SourceContext => host.context(kind)

interface FieldBase { key: string; label: Localized; hint?: Localized }
type Column = { key: string; label: Localized; type: 'text'; optional?: boolean; choose?: Localized; refresh?: Localized }
export type FieldSpec =
  | FieldBase & { type: 'switch' }
  | FieldBase & { type: 'text' }
  | FieldBase & { type: 'rows'; columns: Column[] }

export interface ChannelLink { url: string; label: Localized; triggerId?: string }
export interface SourceChannel<C> {
  allowed?(address: Record<string, string>, config: C): boolean
  send(host: { commands: unknown }, message: OutboundMessage): Promise<'sent' | 'gone'>
  link(address: Record<string, string>, links: Record<string, unknown>): ChannelLink
}
export interface ThreadContext<C> {
  messageId(trigger: Trigger): string
  read(commands: unknown, trigger: Trigger, part: 'thread' | 'root' | 'parent', cursor: string | undefined, config: C): Promise<ContextPart>
}
export interface SourceKind<C extends Record<string, unknown> = Record<string, unknown>> {
  kind: string
  title: Localized
  description: Localized
  schema: z.ZodType<C>
  fields: FieldSpec[]
  health: string[]
  scope?(input: { meta: Record<string, unknown> }, config: C): ScopeResult
  channel?: SourceChannel<C>
  threadContext?: ThreadContext<C>
  refreshLabels?(host: SourceHost, signal?: AbortSignal): Promise<Record<string, string>>
  policy?: {
    schema: z.ZodType<{ allowed: { id: string; name?: string }[] }>
    fields: FieldSpec[]
    explicit: Localized
    unnamed?: { person: Localized; bot: Localized }
    rows?(config: Record<string, unknown>): { id: string; label: Localized | string; note: Localized;
      cells: { listedUnaddressed: boolean; unlistedAddressed: boolean; unlistedUnaddressed: boolean } }[]
  }
  environment?: { variables: readonly { key: string; description: Localized }[];
    values(input: { config: C; trigger?: Trigger }): Record<string, string> }
}
