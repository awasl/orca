import type { LarkAppCredential } from './lark-credential-store'
import type { LarkHostService } from './lark-host-service'

export async function resumeLarkForBot(
  host: LarkHostService,
  app: LarkAppCredential | undefined,
  botId: string,
  ownerOpenId?: string
): Promise<'active' | 'starting' | null> {
  if (
    !app ||
    app.botId !== botId ||
    !app.ownerOpenId ||
    (ownerOpenId && app.ownerOpenId !== ownerOpenId) ||
    app.groupMsgStatus === 'pending_admin'
  ) {
    return null
  }
  const state = host.wsManager.getConnectionState(app.appId)
  if (state === 'connected') {
    return 'active'
  }
  if (state === 'connecting' || state === 'reconnecting') {
    return 'starting'
  }
  return (await host.connectAppWithRetry(app)) ? 'starting' : null
}
