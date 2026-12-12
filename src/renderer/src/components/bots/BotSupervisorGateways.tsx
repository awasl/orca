import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useBotHostHas } from '@/lib/bot-host-status'
import { useBotHostOffline } from '@/lib/bot-host-views'
import { useBotLark } from '@/lib/bot-lark-state'
import { useBotTelegram } from '@/lib/bot-telegram-state'
import { BOTS_CONNECTORS_RUNTIME_CAPABILITY } from '../../../../shared/bot-runtime-capabilities'
import type { Bot } from '../../../../shared/bot-types'
import { SettingsInsetGroup, SettingsInsetRow } from './settings-view/BotSettingsRows'
import {
  checkGateways,
  gatewayKey,
  larkGateways,
  telegramGateways,
  type GatewayRow
} from './supervisor-gateways'

type Source = GatewayRow['source']

export function BotSupervisorGateways({
  bot,
  start
}: {
  bot: Bot
  start: (source: Source) => void
}): React.JSX.Element {
  const t = useTranslate()
  const lark = useBotLark(bot.hostId)
  const telegram = useBotTelegram(bot.hostId)
  const offline = useBotHostOffline(bot.hostId)
  const capable = useBotHostHas(bot.hostId, BOTS_CONNECTORS_RUNTIME_CAPABILITY)
  const [waiting, setWaiting] = useState({ lark: false, telegram: false })
  const [errors, setErrors] = useState<Partial<Record<Source, string[]>>>({})
  const rows = [...larkGateways(bot, lark), ...telegramGateways(bot, telegram)]
  const disabled = offline || !capable || Boolean(bot.paused)
  const busy = waiting.lark || waiting.telegram

  async function run(source: Source, accountId?: string): Promise<void> {
    setWaiting((w) => ({ ...w, [source]: true }))
    const failed = await checkGateways(bot, source, accountId).catch(() =>
      rows.filter((r) => r.source === source).map(gatewayKey)
    )
    setErrors((e) => ({ ...e, [source]: failed }))
    setWaiting((w) => ({ ...w, [source]: false }))
  }

  const labels = {
    loading: t('settings.bots.gatewayLoading', 'Checking connection…'),
    online: t('settings.bots.gatewayOnline', 'Online'),
    starting: t('settings.bots.gatewayStarting', 'Connecting…'),
    offline: t('settings.bots.gatewayOffline', 'Offline'),
    failed: t(
      'settings.bots.gatewayFailed',
      'Could not verify this connection. Check its settings below.'
    ),
    empty: t('settings.bots.gatewayEmpty', 'Not connected'),
    pairing: t('settings.bots.gatewayPairing', 'Finish owner pairing in the connector below.'),
    pending: t('settings.bots.gatewayPending', 'Waiting for administrator approval'),
    conflict: t('settings.bots.gatewayConflict', 'Check for another poller or webhook.'),
    credentials: t(
      'settings.bots.gatewayCredentials',
      'Authorization failed. Reconnect in the connector below.'
    ),
    off: t('settings.bots.gatewayOff', 'Not enabled on this host')
  }
  return (
    <SettingsInsetGroup
      className="mb-3"
      title={t('settings.bots.gatewayTitle', 'Supervisor gateways')}
      foot={
        bot.paused
          ? t('settings.bots.gatewayPaused', 'Resume this bot before starting its gateways.')
          : t(
              'settings.bots.gatewayHelp',
              'Only paired, offline connections are started. Replies stay in the original conversation.'
            )
      }
      action={
        <Button
          size="xs"
          variant="outline"
          disabled={disabled || busy}
          onClick={() => {
            void run('lark')
            void run('telegram')
          }}
        >
          {busy ? labels.loading : t('settings.bots.gatewayStart', 'Check and start')}
        </Button>
      }
    >
      {rows.map((row) => {
        const key = gatewayKey(row)
        const title =
          row.source === 'lark'
            ? t('bots.lark.service.combined', 'Feishu / Lark')
            : t('bots.telegram.serviceName', 'Telegram')
        const failed = row.state === 'offline' && errors[row.source]?.includes(key)
        const detail = failed
          ? t(
              'settings.bots.gatewayRetryFailed',
              'Could not reconnect. Check the connection and retry.'
            )
          : labels[row.state]
        return (
          <SettingsInsetRow
            key={key}
            title={row.name ? `${title} · ${row.name}` : title}
            detail={<span aria-live="polite">{detail}</span>}
            wrapDetail
            wrapEnd="button"
            end={
              row.state === 'empty' ? (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={disabled || waiting[row.source]}
                  onClick={() => start(row.source)}
                >
                  {t('settings.bots.gatewaySetup', 'Set up')}
                </Button>
              ) : row.state === 'offline' ? (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={disabled || waiting[row.source]}
                  onClick={() => void run(row.source, row.accountId)}
                >
                  {t('settings.bots.gatewayRetry', 'Reconnect')}
                </Button>
              ) : null
            }
          />
        )
      })}
    </SettingsInsetGroup>
  )
}
