import { connectorHostCall } from '@/lib/bot-connector-host-calls'
import { refreshBotLark, type BotLarkView } from '@/lib/bot-lark-state'
import { refreshBotTelegram, type BotTelegramView } from '@/lib/bot-telegram-state'
import { botLarkApps, botTelegramBots, type Bot } from '../../../../shared/bot-types'

type Source = 'lark' | 'telegram'
type GatewayState =
  | 'empty'
  | 'loading'
  | 'off'
  | 'failed'
  | 'pairing'
  | 'pending'
  | 'conflict'
  | 'credentials'
  | 'online'
  | 'starting'
  | 'offline'
export type GatewayRow = {
  source: Source
  accountId?: string
  name?: string
  state: GatewayState
}

function connection(
  state: 'connecting' | 'reconnecting' | 'connected' | 'disconnected' | 'failed'
): GatewayState {
  if (state === 'connected') {
    return 'online'
  }
  return state === 'connecting' || state === 'reconnecting' ? 'starting' : 'offline'
}

export function larkGateways(bot: Bot, view: BotLarkView): GatewayRow[] {
  const source = 'lark'
  const apps = botLarkApps(bot)
  if (!apps.length) {
    return [{ source, state: view.status === 'ready' ? 'empty' : view.status }]
  }
  return apps.map(({ appId, botName, ownerOpenId }): GatewayRow => {
    const row = { source, accountId: appId, name: botName || appId } as const
    if (view.status !== 'ready') {
      return { ...row, state: view.status }
    }
    const live = view.lark.apps.find((a) => a.botId === bot.id && a.appId === appId)
    if (!live || (ownerOpenId && live.ownerOpenId !== ownerOpenId)) {
      return { ...row, state: 'failed' }
    }
    if (live.groupMsgStatus === 'pending_admin') {
      return { ...row, state: 'pending' }
    }
    return { ...row, state: live.ownerOpenId ? connection(live.wsState) : 'pairing' }
  })
}

export function telegramGateways(bot: Bot, view: BotTelegramView): GatewayRow[] {
  const source = 'telegram'
  const bots = botTelegramBots(bot)
  if (!bots.length) {
    return [{ source, state: view.status === 'ready' ? 'empty' : view.status }]
  }
  return bots.map(({ telegramBotId, botUsername, ownerTelegramUserId }): GatewayRow => {
    const row = { source, accountId: telegramBotId, name: botUsername } as const
    if (view.status !== 'ready') {
      return { ...row, state: view.status }
    }
    const live = view.telegram.bots.find(
      (b) => b.botId === bot.id && b.telegramBotId === telegramBotId
    )
    if (!live || (ownerTelegramUserId && live.ownerTelegramUserId !== ownerTelegramUserId)) {
      return { ...row, state: 'failed' }
    }
    if (live.webhookConflictUrl || live.pollState === 'conflict') {
      return { ...row, state: 'conflict' }
    }
    if (live.pollState === 'auth_error') {
      return { ...row, state: 'credentials' }
    }
    return { ...row, state: live.ownerTelegramUserId ? connection(live.pollState) : 'pairing' }
  })
}

export function gatewayKey(row: GatewayRow): string {
  return `${row.source}:${row.accountId ?? ''}`
}

// Fetch each channel independently so a failing host call cannot hold up the other channel.
export async function checkGateways(bot: Bot, source: Source, only?: string): Promise<string[]> {
  const rows =
    source === 'lark'
      ? larkGateways(bot, await refreshBotLark(bot.hostId))
      : telegramGateways(bot, await refreshBotTelegram(bot.hostId))
  if (bot.paused || !bot.supervisorMode) {
    return []
  }
  const targets = rows.filter((r) => r.state === 'offline' && (!only || r.accountId === only))
  if (!targets.length) {
    return []
  }
  const outcomes = await Promise.allSettled(
    targets.map((row) =>
      connectorHostCall<'active' | 'starting'>(bot.hostId, 'bots.gateways.resume', {
        botId: bot.id,
        source,
        accountId: row.accountId
      })
    )
  )
  await (source === 'lark' ? refreshBotLark(bot.hostId) : refreshBotTelegram(bot.hostId))
  return outcomes.flatMap((result, i) =>
    result.status === 'fulfilled' && result.value.ok ? [] : [gatewayKey(targets[i])]
  )
}
