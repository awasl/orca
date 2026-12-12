import { botLarkApps, botTelegramBots } from '../../../../shared/bot-types'
import { BotGatewayResume } from '../../../../shared/rpc-contract/bots-connector-setup-params'
import { botShareScopeOf } from '../../../bots/team-share/bot-share-chats'
import { larkConnectorOn } from '../../../lark/lark-switch'
import { telegramConnectorOn } from '../../../telegram/telegram-switch'
import { defineMethod, InvalidArgumentError, type RpcContext } from '../core'
import { ownerOnly } from './bots-caller-gates'

type Resume = { botId: string; source: 'lark' | 'telegram'; accountId: string }
type Result = { ok: true; value: 'active' | 'starting' } | { ok: false; error: string }
const unavailable = (): Result => ({ ok: false, error: 'gateway_unavailable' })
const pending = new WeakMap<RpcContext['runtime'], Map<string, Promise<Result>>>()

async function resumeBoundAccount(
  { botId, source, accountId }: Resume,
  { runtime }: RpcContext
): Promise<Result> {
  const bot = runtime.bots.list().find((b) => b.id === botId)
  if (!bot?.supervisorMode || bot.paused) {
    return unavailable()
  }

  if (source === 'lark') {
    const link = botLarkApps(bot).find((app) => app.appId === accountId)
    if (!link || !larkConnectorOn() || !runtime.larkHost) {
      return unavailable()
    }
    const value = await runtime.larkHost.resumeForBot(botId, accountId, link.ownerOpenId)
    return value ? { ok: true, value } : unavailable()
  }

  const host = runtime.telegramHost
  const link = botTelegramBots(bot).find((t) => t.telegramBotId === accountId)
  if (!link || !telegramConnectorOn() || !host) {
    return unavailable()
  }
  const live = host
    .listBotStatuses()
    .find((t) => t.botId === botId && t.telegramBotId === accountId)
  if (
    !live?.ownerTelegramUserId ||
    (link.ownerTelegramUserId && link.ownerTelegramUserId !== live.ownerTelegramUserId) ||
    live.webhookConflictUrl ||
    live.pollState === 'conflict' ||
    live.pollState === 'auth_error'
  ) {
    return unavailable()
  }
  if (live.pollState === 'connected') {
    return { ok: true, value: 'active' }
  }
  if (live.pollState === 'connecting' || live.pollState === 'reconnecting') {
    return { ok: true, value: 'starting' }
  }
  return host.retryPoller(accountId) ? { ok: true, value: 'starting' } : unavailable()
}

export function resumeSupervisorGateway(params: Resume, ctx: RpcContext): Promise<Result> {
  const refusal = 'Only the owner can resume a gateway in Orca.'
  ownerOnly(ctx, refusal)
  if (botShareScopeOf(ctx)) {
    throw new InvalidArgumentError(refusal)
  }

  const calls = pending.get(ctx.runtime) ?? new Map<string, Promise<Result>>()
  const key = JSON.stringify([params.botId, params.source, params.accountId])
  const existing = calls.get(key)
  if (existing) {
    return existing
  }
  // Bulk and individual actions may overlap across windows. Never recycle an active connection.
  const started = resumeBoundAccount(params, ctx)
    .catch(unavailable)
    .finally(() => calls.delete(key))
  calls.set(key, started)
  pending.set(ctx.runtime, calls)
  return started
}

export const BOT_GATEWAY_RESUME_METHOD = defineMethod({
  name: 'bots.gateways.resume',
  permission: 'accounts-admin',
  share: 'not-shared',
  params: BotGatewayResume,
  handler: resumeSupervisorGateway
})
