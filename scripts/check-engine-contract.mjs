import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = readFileSync(resolve(root, 'src/shared/engine.ts'), 'utf8')

const block = source.match(/export const ENGINE_METHODS = \[([\s\S]*?)\] as const/)
if (!block) {
  console.error('check-engine-contract: 未在 src/shared/engine.ts 找到 ENGINE_METHODS')
  process.exit(1)
}

const tsMethods = [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort()

const venv = resolve(root, '.venv/bin/python')
const python = process.env.PYTHON || (existsSync(venv) ? venv : 'python3')

let out
try {
  out = execFileSync(python, ['-m', 'app'], {
    cwd: resolve(root, 'backend'),
    input: JSON.stringify({ id: '1', method: 'engine.manifest', params: {} }) + '\n',
    encoding: 'utf8',
    timeout: 120_000,
    stdio: ['pipe', 'pipe', 'pipe']
  })
} catch (err) {
  const stderr = String(err.stderr ?? '')
  const lastLine = stderr.trim().split('\n').pop() ?? ''
  console.error(`check-engine-contract: 无法启动 Python 引擎（${python}）`)
  if (lastLine) console.error('  ' + lastLine)
  console.error('  需要 Python 3.11+，并安装 backend/requirements.txt')
  process.exit(1)
}

const line = out.split('\n').find((l) => l.trim().startsWith('{'))
if (!line) {
  console.error('check-engine-contract: Python 无响应')
  process.exit(1)
}

const msg = JSON.parse(line)
if (!msg.ok || !msg.data?.methods) {
  console.error('check-engine-contract: engine.manifest 调用失败', msg)
  process.exit(1)
}

const pyMethods = [...msg.data.methods].sort()
const onlyInTs = tsMethods.filter((m) => !pyMethods.includes(m))
const onlyInPython = pyMethods.filter((m) => !tsMethods.includes(m))

if (onlyInTs.length === 0 && onlyInPython.length === 0) {
  console.log(`check-engine-contract: OK（${tsMethods.length} 个方法一致）`)
  process.exit(0)
}

console.error('check-engine-contract: 契约不一致')
if (onlyInTs.length) console.error('  TS 声明但 Python 未注册：' + onlyInTs.join(', '))
if (onlyInPython.length) console.error('  Python 注册但 TS 未声明：' + onlyInPython.join(', '))
process.exit(1)
