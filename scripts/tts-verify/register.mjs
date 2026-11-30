/**
 * 注册 TS 扩展名解析钩子，供 scripts/tts-verify/* 的验证脚本使用。
 *
 * 用法：node --import ./scripts/tts-verify/register.mjs <script.ts>
 */
import { register } from 'node:module'
register('./ts-resolve.mjs', import.meta.url)
