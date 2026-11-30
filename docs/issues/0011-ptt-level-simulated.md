# 0011 · PTT 电平为随机模拟

- 严重度：低
- 状态：待修
- 证据：`src/renderer/src/lib/usePtt.ts:37`（正弦波 + `Math.random()` 模拟电平）

## 现象

按住说话时驱动波形的 `level` 由 `Math.sin` + `Math.random()` 合成：

```ts
level.value = Math.min(1, Math.max(0.08, wave * (0.65 + Math.random() * 0.35)))
```

不是真实麦克风电平。`useRecorder` 已计算真实 `avgAmp` / `peak`，但未接给 `usePtt`。

## 影响

波形与用户实际说话无关；音量门禁（ADR-0006 D6）用的是另一条路径，故不影响识别正确性，
但界面反馈是假的。

## 修复方向

由 `useRecorder` 暴露实时电平（`ScriptProcessor` 回调里已有逐帧幅度统计），`usePtt` 读取它。
注意不能在 `AudioWorklet` 里取（ADR-0006 D1 的 CSP 限制）。
