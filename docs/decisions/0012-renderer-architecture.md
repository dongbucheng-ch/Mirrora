# ADR-0012 · 渲染层架构：无 router、三层布局与错误边界

- 状态：已采纳
- 日期：2026-11-30
- 代码：`src/renderer/src/{router/index,App,main}.ts`、`layout/*`、`composables/*`

## 决策

### D1 自研视图路由，不引 vue-router

五个视图、无嵌套、无参数、无历史栈需求。一个 `ref` 足够；引 router 多约 30KB 与一层
心智负担。

**所有视图都渲染在布局的 main 区**，顶部标题栏与左侧活动栏始终存在。不存在「独立页面
整体替换布局」模式——那样内容会顶到 y=0，被 macOS 红绿灯压住且没有可拖动区。

### D2 默认落点直接进会话列表

启动时 profiles 尚未从引擎加载完，不能依赖 `sessions.length` 判断「有没有档案」——
那样会先跳 setup，数据回来后又停在 setup，用户被卡在引导页。SessionsPage 自己在空列表时
显示「新建第一个档案」。setup 视图保留供「新建面试」进入。

### D3 三部分布局：顶部 / 左侧活动栏 / 主内容

参照 VS Code：窗口控制（红绿灯）在左、命令中心在中、窗口布局按钮在右；导航图标全部在
左侧 Activity Bar。活动栏宽 48 px、图标 22 px，选中用背景块而非左竖条。
所有页面（含引导流程）共用同一布局。

### D4 macOS 红绿灯让位与拖动区

`trafficLightPosition` 指红灯左上角而非圆心。VS Code 实测：左边缘 11 pt、上边缘 10.3 pt、
直径 13 pt、间距 46 pt，三按钮总宽 59 pt。渲染层标题栏左侧预留 72 px。

拖动区只把「能点的东西」设为 `no-drag`；不能写 `.bar > * { no-drag }`——那会把占满
剩余空间的 spacer 也设成不可拖，结果只有 padding 那一小条能拖。

### D5 填充屏幕用 `setSimpleFullScreen`，不用 `setFullScreen`

前者铺满当前显示器、留在原 Space、顶边唤出菜单栏；后者在 macOS 新建 Space、切走当前桌面。
状态以主进程返回为准，不做乐观更新（系统可能拒绝）。系统手势退出时主进程回报渲染层，
否则标题栏图标与真实状态不一致。`simpleFullScreen` 不走 enter/leave-full-screen 事件，
靠 resize 兜底。

### D6 错误边界 + 全局兜底

Vue 默认行为：setup 抛异常 → 子树空白，用户既不知情也退不出去。用 `onErrorCaptured`
（返回 false 阻止冒泡），提供「重试 / 回到会话列表」两个出口——永久性错误重试无意义，
必须能切走。超过 `MAX_RETRY` 后「重试」换成「回到会话列表」。

`ErrorBoundary` 挡不住三类：边界自身崩溃、事件处理器同步异常、watch/异步 setup 未捕获异常，
故 `main.ts` 另有全局 handler。开发期完整打印，生产期只精简日志不弹窗。

切换视图必须 `clear()` 边界状态，否则新页面仍显示旧页面报错。恢复动作先 clear 再交给路由，
否则坏掉的若是 sessions 页会立刻再崩。

### D7 主题

`useTheme` 把 settings 值同步到 `<html data-theme>`，所有颜色为 `var(--token)`，
换主题只是换一组同名令牌。品牌色仅 `--accent`，定义在 `theme.css`。

### D8 快捷键

当前在渲染层监听，仅本窗口聚焦时生效，足够 v1。Esc 只从非面试页退回列表；面试中 Esc 由
面试页自行处理。

## 后果

- 见 `docs/issues/0007`（引导向导为前端演示实现）。
