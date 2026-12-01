# 22: 设计令牌收敛与基础组件状态补齐

**What to build:** 界面所有颜色都来自设计令牌，深浅两个主题下表现一致；基础组件的禁用/悬停/错误态有统一样式，不再各页面自造。

**Blocked by:** 20 整体集成验证与 G4 前置冒烟

**Status:** done (2026-12-01)

- [x] 渲染层（除 `styles/theme.css`）零硬编码颜色
- [x] 32 处硬编码颜色收敛为令牌，必要时新增语义令牌
- [x] Toggle/Select/Slider/SettingRow 补齐 disabled / hover / error 态
- [x] 深浅主题下新令牌都有对应值
- [x] 不改变现有页面布局

**SPEC:** DG-UI-01、Q1 B、Q2 A
**非目标:** 不做视觉改版；不改页面结构；不引入 UI 组件库
**验证:** `npm run typecheck:web`；`npm run lint:ci`；`grep` 硬编码颜色计数为 0
**回滚:** `git revert`
**规模:** 1d
