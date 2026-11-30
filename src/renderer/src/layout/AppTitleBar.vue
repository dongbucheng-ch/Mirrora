<script setup lang="ts">
/**
 * 布局层：顶部标题栏。
 *
 * 只做「把 store / router 的数据喂给展示组件」这一件事。
 * 展示组件 TitleBar 不知道自己接的是哪个 store。
 *
 * 上下文显示规则：
 *   只有在**面试页且已选中会话**时才显示「会话名 · 阶段 题号 · 计时」。
 *   其他页面（会话列表 / RAG / 配置 / 引导）没有面试上下文，
 *   显示「未选择会话 · 自我介绍 1/8 · 00:00」全是无意义的默认值，
 *   反而是噪音 —— 直接不显示，只留窗口控制区与拖动区。
 */
import { computed } from 'vue'
import TitleBar from '../components/TitleBar.vue'
import { settings } from '../stores/settings'
import { activeSession } from '../stores/sessions'
import { view } from '../router'
import { PHASE_META } from '../types'
import type { Phase } from '../types'

const props = defineProps<{
  progress: { phase: Phase; idx: number; total: number; elapsed: string }
  filled: boolean
}>()

const emit = defineEmits<{ (e: 'toggle-fullscreen'): void }>()

/** 只有面试页 + 有会话，才谈得上"上下文" */
const showContext = computed(() => view.value === 'interview' && !!activeSession.value)

const sessionName = computed(() => activeSession.value?.name ?? '')
const phaseLabel = computed(() => PHASE_META[props.progress.phase]?.label ?? '')
</script>

<template>
  <TitleBar
    :session-name="sessionName"
    :phase-label="phaseLabel"
    :idx="progress.idx"
    :total="progress.total"
    :elapsed="progress.elapsed"
    :theme="settings.general.theme"
    :fullscreen="filled"
    :hide-context="!showContext"
    @toggle-fullscreen="emit('toggle-fullscreen')"
  />
</template>
