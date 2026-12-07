import { rendererInvoke } from '@common/rendererIpc'
import { WIN_MAIN_RENDERER_EVENT_NAME as names } from '@common/ipcNames'
import type { WebDAVCommand, WebDAVResult } from '@common/types/webdavSync'

export const webdavSyncAction = async(command: WebDAVCommand) => rendererInvoke<WebDAVCommand, WebDAVResult>(names.webdav_sync_action, command)
