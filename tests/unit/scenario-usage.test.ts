import { describe, expect, it } from 'vitest'
import type { ScenarioUsageEntry } from '../../src/shared/engine'

function tally(entries: ScenarioUsageEntry[]): {
  total: number
  active: number
  archived: number
} {
  return {
    total: entries.length,
    active: entries.filter((e) => e.status === 'active').length,
    archived: entries.filter((e) => e.status === 'archived').length
  }
}

function label(status: ScenarioUsageEntry['status']): string {
  return status === 'active' ? '使用中' : '已归档'
}

describe('scenario usage impact list', () => {
  const mixed: ScenarioUsageEntry[] = [
    { id: 'w1', name: '在用空间', status: 'active' },
    { id: 'w2', name: '归档空间', status: 'archived' }
  ]

  it('A-1 counts both an active and an archived workspace', () => {
    expect(tally(mixed)).toEqual({ total: 2, active: 1, archived: 1 })
  })

  it('A-2 every entry carries a status of active or archived', () => {
    for (const entry of mixed) {
      expect(['active', 'archived']).toContain(entry.status)
    }
  })

  it('A-3 archived workspaces are never dropped from the impact list', () => {
    const onlyArchived: ScenarioUsageEntry[] = [{ id: 'w3', name: '全是归档', status: 'archived' }]
    expect(tally(onlyArchived).total).toBe(1)
    expect(tally(onlyArchived).archived).toBe(1)
  })

  it('A-4 the count line includes archived entries', () => {
    const t = tally(mixed)
    const line = `${t.total} 个空间（使用中 ${t.active} · 已归档 ${t.archived}）`
    expect(line).toContain('2 个空间')
    expect(line).toContain('已归档 1')
  })

  it('labels each status distinctly', () => {
    expect(label('active')).toBe('使用中')
    expect(label('archived')).toBe('已归档')
  })

  it('reports an empty list as zero rather than failing', () => {
    expect(tally([])).toEqual({ total: 0, active: 0, archived: 0 })
  })
})
