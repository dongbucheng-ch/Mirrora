import { reactive } from 'vue'
import type { FollowupLevel, Preset } from '../types'

export const wizard = reactive({
  step: 0,
  role: '',
  preset: 'quick' as Preset,
  followup: 'standard' as FollowupLevel,
  name: '',
  nameTouched: false,
  submitting: false,
  error: null as string | null
})

export function resetWizard(): void {
  wizard.step = 0
  wizard.role = ''
  wizard.preset = 'quick'
  wizard.followup = 'standard'
  wizard.name = ''
  wizard.nameTouched = false
  wizard.submitting = false
  wizard.error = null
}
