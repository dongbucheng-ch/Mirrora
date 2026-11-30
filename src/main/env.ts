import { app } from 'electron'

export const IS_DEV: boolean = !!process.env['ELECTRON_RENDERER_URL'] || !app.isPackaged

export const PACKAGED_ENGINE: string | null = process.env['MIRRORA_ENGINE_PATH'] ?? null
