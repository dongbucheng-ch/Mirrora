import type { ElectronAPI } from '@electron-toolkit/preload'
import type { api } from './index'

export type RendererApi = typeof api

declare global {
  interface Window {
    electron: ElectronAPI
    api: RendererApi
  }
}
