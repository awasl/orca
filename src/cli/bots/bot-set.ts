import type { Bot } from '../../shared/bot-types'
import { chatAsksNoApprovals } from '../../shared/agent-launch/permissions/agent-chat-permission-support'
import { checkBotAgentChoice } from '../agents/agent-models'
import { getRequiredStringFlag } from '../arguments/flags'
import { applyBotAgentSetupEdit, getBotAgentSetupEdit } from '../automations/automation-bot-create'
import type { CommandHandler } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { callBots, findBot } from './bot'

export const BOT_SET_HANDLERS: Record<string, CommandHandler> = {
  'bot set': async ({ flags, client, json }) => {
    const selector = getRequiredStringFlag(flags, 'bot')
    const edit = getBotAgentSetupEdit(flags)
    if (edit?.kind !== 'set') {
      throw new RuntimeClientError('invalid_argument', 'Pass --agent, --model or --effort.')
    }

    const bot = await findBot(client, selector)
    const launch = applyBotAgentSetupEdit(bot, edit)?.launch
    const switching = edit.agent !== undefined && edit.agent !== bot.agent
    if (edit.agent && switching && chatAsksNoApprovals(edit.agent)) {
      throw new RuntimeClientError(
        'invalid_argument',
        'This agent runs without approvals. Ask the owner to switch agents in Orca.'
      )
    }
    if (
      (flags.has('model') && launch?.model !== flags.get('model')) ||
      (flags.has('effort') && launch?.options?.effort !== flags.get('effort'))
    ) {
      throw new RuntimeClientError('invalid_argument', 'Invalid launch choice')
    }

    if (edit.agent) {
      await checkBotAgentChoice(client, edit.agent, launch?.model, launch?.options?.effort)
    }

    const result = await callBots<{ bot: Bot }>(client, 'bots.update', {
      botId: bot.id,
      updates: { ...(edit.agent ? { agent: edit.agent } : {}), launch: launch ?? null }
    })
    printResult(result, json, ({ bot: updated }) => {
      const model = updated.launch?.model ?? 'the default model'
      const effort = updated.launch?.options?.effort
      const effortNote = effort ? ` (effort ${effort})` : ''
      if (switching) {
        return `Updated ${updated.name} to use ${updated.agent} with ${model}${effortNote}. Its next Home Chat starts fresh. The previous chat stays in history.`
      }
      return `Updated ${updated.name} to use ${model}${effortNote}. On hosts that sync bot settings to open chats, chats using its defaults switch on their next turn.`
    })
  }
}
