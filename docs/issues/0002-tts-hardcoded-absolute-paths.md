# 0002 · TTS 硬编码本机绝对路径

- 严重度：高
- 状态：待修
- 证据：`src/main/voice/tts.ts:54`、`:214`、`:219`

## 现象

```ts
'/Users/dongbucheng/workspace/open-source/GPT-SoVITS'
'/Users/dongbucheng/workspace/open-source/cosyvoice-venv/bin/python'
'/Users/dongbucheng/workspace/open-source/GPT-SoVITS/.venv-local/bin/python'
```

均为作者本机路径。其他机器上 TTS 无法启动。`docs/README.md` 已将其列为「关键隐患」，
但代码未处理。

## 修复方向

改为从 `MIRRORA_TTS_GSV_DIR` / `MIRRORA_TTS_PYTHON` 读取，缺失时给出明确错误并降级到
`say`（ADR-0005 D4 的降级链已支持）。不要把本机路径写进默认值。
