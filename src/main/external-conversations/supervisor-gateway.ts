import type { Bot } from '../../shared/bot-types'
import type { ConnectorPromptAudience } from '../../shared/connector-prompt-contract'
import type { ExternalConversationBot } from '../../shared/connectors/external-conversation-link'
import { sha256 } from '../../shared/hashing/sha256'

type Participant = { senderId: string; role: 'owner' | 'member' }

// Existing DM links can point at the owner's Home. Never look those up under a supervisor identity.
export function gatewayConversation(
  bot: Pick<Bot, 'id' | 'supervisorMode'>,
  externalId: string,
  direct: Participant | null
): { externalId: string; target: ExternalConversationBot } {
  if (bot.supervisorMode && direct) {
    const identity = JSON.stringify([bot.id, direct.senderId, direct.role])
    const scope = Buffer.from(sha256(Buffer.from(identity))).toString('base64url')
    return {
      externalId: `${externalId}:svdm:${scope}`,
      target: { kind: 'bot', botId: bot.id }
    }
  }
  return { externalId, target: { kind: direct ? 'bot-chat' : 'bot', botId: bot.id } }
}

/** Only the native chat key is scoped. Provider addresses stay exactly as received. */
export function gatewayReplyAddress(externalId: string): string {
  return externalId.replace(/:svdm:[A-Za-z0-9_-]{43}$/, '')
}

// A pre-supervisor DM can still be linked to Home, even after its next message gets a new chat.
export function allowGatewayPrompt(
  supervisor: boolean | undefined,
  direct: boolean,
  externalId: string,
  prompt: ConnectorPromptAudience
): boolean {
  const scoped = gatewayReplyAddress(externalId) !== externalId
  if (!supervisor && !scoped) {
    return true
  }
  return (!direct || scoped) && prompt.raisedBy === 'conversation'
}
