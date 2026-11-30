<script setup lang="ts">
/** 快捷键设置：录制 + 冲突检测 + 恢复默认 */
import { computed } from 'vue'
import { settings } from '../../stores/settings'
import { DEFAULT_SETTINGS } from '../../types'
import SettingGroup from '../../components/ui/SettingGroup.vue'
import SettingRow from '../../components/ui/SettingRow.vue'
import KeyRecorder from '../../components/ui/KeyRecorder.vue'

const groups = [
  { key: 'global' as const, title: '全局快捷键', desc: '即使窗口不在前台也生效' },
  { key: 'interview' as const, title: '面试内快捷键', desc: '只在面试页生效' }
]

/** 找出重复绑定的 accelerator */
const conflicts = computed(() => {
  const seen = new Map<string, string[]>()
  for (const s of settings.shortcuts) {
    if (!s.accelerator) continue
    const arr = seen.get(s.accelerator) ?? []
    arr.push(s.id)
    seen.set(s.accelerator, arr)
  }
  const bad = new Set<string>()
  for (const ids of seen.values()) {
    if (ids.length > 1) ids.forEach((id) => bad.add(id))
  }
  return bad
})

function isConflict(id: string): boolean {
  return conflicts.value.has(id)
}

function restore(section: 'all' | 'group', key?: string): void {
  const defaults = DEFAULT_SETTINGS.shortcuts
  for (const s of settings.shortcuts) {
    const d = defaults.find((x) => x.id === s.id)
    if (!d) continue
    if (section === 'all' || s.group === key) s.accelerator = d.accelerator
  }
}
</script>

<template>
  <div class="page">
    <aside class="tips">
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <circle cx="8" cy="8" r="6.4" fill="none" stroke="currentColor" stroke-width="1.3" />
        <path d="M8 7v4M8 4.9v.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
      </svg>
      <span>
        点快捷键可重新录制。按 <code class="k">Esc</code> 取消，按
        <code class="k">⌫</code> 清空。同一组合被绑定两次会标红。
      </span>
    </aside>

    <SettingGroup
      v-for="g in groups"
      :key="g.key"
      :title="g.title"
      :desc="g.desc"
    >
      <SettingRow
        v-for="s in settings.shortcuts.filter((x) => x.group === g.key)"
        :key="s.id"
        :title="s.label"
        :danger="isConflict(s.id)"
      >
        <span v-if="isConflict(s.id)" class="warn">冲突</span>
        <KeyRecorder v-model="s.accelerator" />
      </SettingRow>

      <div class="group-foot">
        <button class="btn btn--ghost tap" @click="restore('group', g.key)">恢复本组默认</button>
      </div>
    </SettingGroup>

    <div class="page-foot">
      <button class="btn btn--ghost tap" @click="restore('all')">全部恢复默认</button>
    </div>
  </div>
</template>

<style scoped>
.page {
  padding: 4px 0 32px;
}

.tips {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 20px;
  padding: 11px 13px;
  border-radius: var(--r-block);
  background: rgba(74, 158, 255, 0.08);
  border: 1px solid var(--accent-line);
  color: var(--text-2);
  font-size: 12px;
  line-height: 1.55;
}

.tips svg {
  flex: 0 0 auto;
  margin-top: 1px;
  color: var(--accent-hi);
}

.k {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 17px;
  padding: 0 5px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.1);
  font-family: inherit;
  font-size: 11px;
  color: var(--text-1);
}

.warn {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--danger);
}

.group-foot {
  display: flex;
  justify-content: flex-end;
  padding: 8px 12px 12px;
}

.page-foot {
  display: flex;
  justify-content: flex-end;
}
</style>
