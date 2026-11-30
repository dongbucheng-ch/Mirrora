# 步骤 9 · 交付

- 生命周期：**Ship**
- 主 skill：`mattpocock/skills:pr`
- 条件 skill：`obra/superpowers:finishing-a-development-branch`、`mattpocock/skills:retro`
- 状态：⬜ 未开始
- 依赖：G4 通过
- 门禁：**G5**

## 目标

发版、重生成文档、复盘。单人项目没有"切换"概念——改完发版即切换。

## 发版

| 项 | 要求 |
|---|---|
| 版本号 | 遵循 semver，破坏性变更升 minor |
| 打包验证 | `npm run build:mac` 产物可启动 |
| 启动冒烟 | 能起、sidecar 握手、完成一次完整面试 |
| **门禁自测** | 故意引入违规，CI 必须失败 |

## 文档重生成（末期一次性）

| 文档 | 方式 |
|---|---|
| `AGENT.md` 描述章节 | 手工重写（重构期不双写） |
| `AGENT.md` 坑章节 | 按步骤 5 状态逐条更新：成立 / 待改 / 已失效 |
| `README.md` | 与命令、目录、架构对齐 |
| ADR | 归档到 `docs/decisions/` |

## 复盘

| 项 | 内容 |
|---|---|
| 基线对比 | 步骤 3 量化指标 vs 交付后指标 |
| 遗留问题 | 未完成的切片、新发现的问题 |
| 下一轮 Backlog | 按优先级排序 |

## G5 检查

- [ ] 全量静态检查通过
- [ ] 构建通过
- [ ] 后端测试通过
- [ ] 前端契约测试通过
- [ ] 启动冒烟通过
- [ ] 门禁自测通过
- [ ] `AGENT.md` 重生成
- [ ] `README.md` 与实际一致
- [ ] ADR 归档
- [ ] 复盘完成 + 下一轮 Backlog
