import { expect, it } from 'vitest'
import { workspaceOf } from '../bots/bot-stamped-askers'
import { makeTestBot } from '../bots/bot.test-fixture'
import { botConversations } from '../bots/bot-conversations'
import {
  larkConversationExternalId,
  parseLarkConversationExternalId
} from '../lark/lark-message-text'
import {
  parseTelegramConversationExternalId,
  telegramConversationExternalId
} from '../telegram/telegram-addressing'
import { gatewayConversation, allowGatewayPrompt } from './supervisor-gateway'

it('isolates supervisor DMs from Home, the other gateway and past principals without changing return addresses', async () => {
  const bot = makeTestBot({ supervisorMode: true })
  const owner = { senderId: '11', role: 'owner' } as const
  const member = { senderId: '22', role: 'member' } as const
  const lark = larkConversationExternalId('app', 'chat')
  const topic = { telegramBotId: '77', chatId: 123, kind: 'topic', threadId: 5 } as const
  const telegram = telegramConversationExternalId(topic)
  const dm = gatewayConversation(bot, lark, member)
  const tgDm = gatewayConversation(bot, telegram, member)
  const old = gatewayConversation({ ...bot, supervisorMode: false }, lark, member)
  expect(old).toEqual({ externalId: lark, target: { kind: 'bot-chat', botId: bot.id } })
  expect(gatewayConversation(bot, lark, null)).toEqual({
    externalId: lark,
    target: { kind: 'bot', botId: bot.id }
  })
  expect(gatewayConversation(bot, lark, member)).toEqual(dm)
  expect(
    new Set([
      old.externalId,
      dm.externalId,
      tgDm.externalId,
      gatewayConversation(bot, lark, owner).externalId,
      gatewayConversation(bot, lark, { ...member, role: 'owner' }).externalId,
      gatewayConversation(bot, lark, { ...member, senderId: '33' }).externalId,
      gatewayConversation({ ...bot, id: 'another' }, lark, member).externalId,
      gatewayConversation(bot, 'app2:chat', member).externalId,
      gatewayConversation(bot, 'app:chat2', member).externalId
    ]).size
  ).toBe(9)
  expect(workspaceOf(dm.externalId)).toBe('app')
  expect(workspaceOf(tgDm.externalId)).toBe('77')
  expect(parseTelegramConversationExternalId(tgDm.externalId)).toEqual(topic)
  expect(parseLarkConversationExternalId(dm.externalId)).toEqual({
    appId: 'app',
    containerId: 'chat'
  })
  let next = 0
  const conversations = botConversations({
    bots: { enabled: () => true, list: () => [bot] },
    ensureChat: async () => 'home',
    startSession: async () => `external-${++next}`,
    botWork: { pullRequests: async () => [] }
  })
  for (const [source, binding, expected] of [
    ['lark', old, 'home'],
    ['lark', dm, 'external-1'],
    ['telegram', tgDm, 'external-2']
  ] as const) {
    const chat = await conversations.open(binding.target, {
      key: { source, externalId: binding.externalId }
    })
    expect(chat.sessionId).toBe(expected)
  }
})

it('keeps Home approvals off both legacy and scoped DM routes, without losing gateway approvals', () => {
  const bot = makeTestBot({ supervisorMode: true })
  for (const address of ['app:chat', 'telegram:77:123:dm', 'telegram:77:123:topic:5']) {
    const { externalId } = gatewayConversation(bot, address, { role: 'owner', senderId: '123' })
    expect(allowGatewayPrompt(true, true, address, { raisedBy: 'orca' })).toBe(false)
    expect(allowGatewayPrompt(true, true, address, { raisedBy: 'conversation' })).toBe(false)
    expect(allowGatewayPrompt(true, true, externalId, { raisedBy: 'orca' })).toBe(false)
    expect(allowGatewayPrompt(true, true, externalId, {})).toBe(false)
    expect(allowGatewayPrompt(true, true, externalId, { raisedBy: 'conversation' })).toBe(true)
    expect(allowGatewayPrompt(false, true, address, { raisedBy: 'orca' })).toBe(true)
  }
})
