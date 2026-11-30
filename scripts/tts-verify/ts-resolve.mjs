/**
 * ESM 解析钩子：给没有扩展名的相对导入补上 .ts。
 *
 * Node 原生跑 TS（type stripping）要求显式扩展名，
 * 而项目源码按 bundler 习惯写的是无扩展名导入（machine.ts → './planner'）。
 * 这个钩子把 './planner' 改写成 './planner.ts'，剩下的交给
 * Node 自带的类型剥离加载器，不需要装任何打包工具。
 */
export async function resolve(specifier, context, nextResolve) {
  const isRelative = specifier.startsWith('./') || specifier.startsWith('../')
  const hasExt = /\.[a-z0-9]+$/i.test(specifier)
  if (isRelative && !hasExt) {
    try {
      return await nextResolve(specifier + '.ts', context)
    } catch {
      // 补了也不存在的，落到默认解析，保留原生错误信息
    }
  }
  return nextResolve(specifier, context)
}
