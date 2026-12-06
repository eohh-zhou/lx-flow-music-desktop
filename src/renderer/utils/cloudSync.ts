import { rendererInvoke } from '@common/rendererIpc'
import { WIN_MAIN_RENDERER_EVENT_NAME as names } from '@common/ipcNames'
import type { CloudCommand, CloudResult } from '@common/types/cloudSync'

export const cloudSyncAction = async(command: CloudCommand) => rendererInvoke<CloudCommand, CloudResult>(names.cloud_sync_action, command)
