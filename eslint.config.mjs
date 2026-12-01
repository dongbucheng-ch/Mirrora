import { readFileSync } from 'node:fs'
import { defineConfig } from 'eslint/config'
import tseslint from '@electron-toolkit/eslint-config-ts'
import eslintConfigPrettier from '@electron-toolkit/eslint-config-prettier'
import eslintPluginVue from 'eslint-plugin-vue'
import vueParser from 'vue-eslint-parser'
import localRules from './eslint-rules/index.js'

// ratchet 基线：允许残留的说明性注释数，只降不升（ADR-0003）。
// 每次清扫后把数字改小；加注释会立刻失败。
const commentBaseline = JSON.parse(
  readFileSync(new URL('./eslint-comments-baseline.json', import.meta.url), 'utf8')
)

export default defineConfig(
  { ignores: ['**/node_modules', '**/dist', '**/out', '**/.venv', '**/.dev-app', '**/build'] },
  tseslint.configs.recommended,
  eslintPluginVue.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        ecmaFeatures: { jsx: true },
        extraFileExtensions: ['.vue'],
        parser: tseslint.parser
      }
    }
  },
  {
    files: ['**/*.{ts,mts,tsx,vue}'],
    plugins: {
      mirrora: localRules
    },
    rules: {
      'vue/require-default-prop': 'off',
      'vue/multi-word-component-names': 'off',
      'vue/block-lang': ['error', { script: { lang: 'ts' } }],
      // 注释被禁止后，`catch {}` 无法再靠注释说明「这里刻意忽略」。
      // 空 catch 本身就是这个语义，放行（ADR-0003）。
      'no-empty': ['error', { allowEmptyCatch: true }],
      'mirrora/no-comments': ['error', { baseline: commentBaseline }]
    }
  },
  {
    files: ['src/renderer/**/*.{ts,mts,tsx,vue}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['electron', 'electron/*'], message: 'Renderer 不得直接使用 Electron API' },
            { group: ['node:*'], message: 'Renderer 不得使用 Node 内置模块' },
            {
              group: ['fs', 'fs/*', 'path', 'path/*', 'child_process', 'crypto', 'os'],
              message: 'Renderer 不得访问文件系统、子进程或 Node 内置模块'
            },
            {
              group: ['**/main/*', '../../../main/*', '../../../../main/*'],
              message: 'Renderer 不得依赖 Main 模块'
            }
          ]
        }
      ]
    }
  },
  {
    // 工具自身与生成物不受限制（ADR-0003）
    files: ['scripts/**', 'eslint-rules/**'],
    rules: {
      'mirrora/no-comments': 'off',
      '@typescript-eslint/explicit-function-return-type': 'off'
    }
  },
  eslintConfigPrettier
)
