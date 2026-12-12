import {
  nativeChatTurnFold,
  nativeChatTurnFoldRow
} from '../../../../../../shared/native-chat/transcript/folding/native-chat-turn-fold'
import type { NativeChatMarkdownImageSources } from '../../../../../../shared/native-chat/transcript/images/native-chat-generated-image-answers'
import { nativeChatShownRows } from './native-chat-quiet-turn-rows'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import { isNativeChatOrcaCard } from '../../../../../../shared/native-chat/native-chat-orca-card'
import { hasNativeChatAskCall } from '../../../../../../shared/native-chat/input/questions/native-chat-ask-row'
import type { NativeChatTranscriptSlotsInput } from './native-chat-transcript-input'

function alwaysShow(message: NativeChatMessage, input: NativeChatTranscriptSlotsInput): boolean {
  return (
    input.unresolvedRowIds?.has(message.id) === true ||
    input.receipts.has(message.id) ||
    isNativeChatOrcaCard(message) ||
    hasNativeChatAskCall(message.blocks) ||
    message.blocks.some((block) => {
      switch (block.type) {
        case 'text':
          return block.tone === 'error' || block.failure !== undefined
        case 'tool-call':
          return (
            block.state === 'failed' ||
            (block.exitCode ?? 0) !== 0 ||
            block.mcpApp !== undefined ||
            Boolean(block.outputImagePaths?.length)
          )
        case 'tool-result':
          return block.isError === true
        case 'background-task':
        case 'image-ref':
        case 'subagent':
        case 'subagent-group':
          return true
      }
    })
  )
}

/** Keep indices and the journal intact: receipts, turn bars and diffs are anchored to the original rows. */
function supervisorTranscript(
  source: readonly NativeChatMessage[],
  input: NativeChatTranscriptSlotsInput
) {
  const visible = new Set<number>()
  const foldable = new Set<string>()
  const messages = source.map((message, index) => {
    if (alwaysShow(message, input)) {
      visible.add(index)
      return message
    }
    const key = input.turnKeys[index]
    const hideRow = message.role === 'reasoning' || message.role === 'tool'
    if (
      !hideRow &&
      !message.blocks.some((b) => b.type === 'tool-call' || b.type === 'tool-result')
    ) {
      return message
    }
    if (key !== undefined) {
      foldable.add(key)
      if (input.expandedTurnKeys.has(key)) {
        return message
      }
    }
    const blocks = hideRow
      ? []
      : message.blocks.filter((b) => b.type !== 'tool-call' && b.type !== 'tool-result')
    return { ...message, blocks }
  })
  return { messages, visible, foldable }
}

export function nativeChatTranscriptPresentation(
  input: NativeChatTranscriptSlotsInput,
  settledTurnKeys: ReadonlySet<string>,
  imageSources: NativeChatMarkdownImageSources
) {
  const { turnKeys, receipts, expandedTurnKeys } = input
  const {
    quiet,
    leaving,
    messages: source
  } = nativeChatShownRows(input, settledTurnKeys, imageSources)
  const supervisor =
    input.botChat && input.supervisorMode && !input.unfoldBotUpdates
      ? supervisorTranscript(source, input)
      : undefined
  const messages = supervisor?.messages ?? source
  // Share row rendering facts with fold selection so answer detection agrees with visible prose.
  const foldRows = source.map((message, index) => {
    const row = nativeChatTurnFoldRow(
      message,
      turnKeys[index],
      receipts.get(message.id),
      input.botAnswers
    )
    return supervisor?.visible.has(index) ? { ...row, explainsTurn: true } : row
  })
  const { foldedRows, foldableTurnKeys } = nativeChatTurnFold({
    rows: foldRows,
    settledTurnKeys,
    expandedTurnKeys
  })
  return {
    quiet,
    leaving,
    messages,
    visible: supervisor?.visible,
    foldedRows,
    foldableTurnKeys: supervisor
      ? new Set([...foldableTurnKeys, ...supervisor.foldable])
      : foldableTurnKeys
  }
}
