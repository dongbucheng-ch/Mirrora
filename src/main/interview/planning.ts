import type { Blueprint, QuestionIntent } from './blueprint'
import { deterministicBlueprint } from './blueprint'
import type { WindowDecision, WindowProposal } from './window'
import { gatePost, gatePre, refillWindow, windowTarget } from './window'
import type { GateContext } from './window'

export interface PlanningPorts {
  createBlueprint: (args: {
    questionCount: number
    phase: string
    objectives: string[]
  }) => Promise<Blueprint>
  reviewWindow: (args: {
    version: number
    context: GateContext
    candidates: QuestionIntent[]
  }) => Promise<WindowProposal>
}

export interface PlanningState {
  version: number
  blueprint: Blueprint | null
  window: string[]
  intents: QuestionIntent[]
}

export interface PlanningOptions {
  questionCount: number
  difficulties: string[]
  dimensions: string[]
  allowFollowUp: boolean
  onNotice: (level: 'info' | 'warn' | 'error', message: string) => void
}

export class PlanningCoordinator {
  private state: PlanningState = { version: 0, blueprint: null, window: [], intents: [] }
  private options: PlanningOptions
  private ports: PlanningPorts | null

  constructor(options: PlanningOptions, ports: PlanningPorts | null) {
    this.options = options
    this.ports = ports
  }

  getState(): PlanningState {
    return { ...this.state, intents: [...this.state.intents], window: [...this.state.window] }
  }

  get version(): number {
    return this.state.version
  }

  async start(): Promise<void> {
    const fallback = deterministicBlueprint({
      questionCount: this.options.questionCount,
      difficulties: this.options.difficulties,
      dimensions: this.options.dimensions
    })

    let blueprint = fallback
    if (this.ports) {
      try {
        blueprint = await this.ports.createBlueprint({
          questionCount: this.options.questionCount,
          phase: 'intro',
          objectives: []
        })
      } catch (err) {
        this.options.onNotice(
          'warn',
          `规划降级：蓝图生成失败，改用确定性大纲（${(err as Error).message}）`
        )
        blueprint = fallback
      }
    }

    this.state = {
      version: 1,
      blueprint,
      intents: blueprint.intents.map((i) => ({ ...i })),
      window: []
    }
    this.state.window = refillWindow(this.state.intents, this.targetFor(this.state.intents)).map(
      (i) => i.id
    )
    this.markWindow()
  }

  private targetFor(intents: QuestionIntent[]): number {
    const eligible = intents.filter((i) => i.status === 'pending' || i.status === 'window').length
    return windowTarget(eligible, this.options.questionCount)
  }

  private markWindow(): void {
    const inWindow = new Set(this.state.window)
    this.state.intents = this.state.intents.map((i) => {
      if (inWindow.has(i.id) && i.status === 'pending') return { ...i, status: 'window' }
      if (!inWindow.has(i.id) && i.status === 'window') return { ...i, status: 'pending' }
      return i
    })
  }

  currentIntent(): QuestionIntent | null {
    for (const id of this.state.window) {
      const intent = this.state.intents.find((i) => i.id === id)
      if (intent && (intent.status === 'window' || intent.status === 'pending')) return intent
    }
    return null
  }

  markAsked(intentId: string): void {
    this.state.intents = this.state.intents.map((i) =>
      i.id === intentId ? { ...i, status: 'asked' } : i
    )
    this.state.window = this.state.window.filter((id) => id !== intentId)
  }

  async review(args: { remainingBaseQuestions: number }): Promise<boolean> {
    const version = this.state.version + 1
    this.state.version = version

    const ctx: GateContext = {
      intents: this.state.intents,
      remainingBaseQuestions: args.remainingBaseQuestions,
      allowFollowUp: this.options.allowFollowUp,
      allowedDifficulties: this.options.difficulties
    }

    const pre = gatePre(ctx)
    if (pre.hardStop) {
      this.state.window = []
      return false
    }

    if (!this.ports) {
      this.state.window = refillWindow(
        pre.candidates,
        windowTarget(pre.candidates.length, args.remainingBaseQuestions)
      ).map((i) => i.id)
      this.markWindow()
      return true
    }

    let proposal: WindowProposal | null = null
    try {
      proposal = await this.ports.reviewWindow({
        version,
        context: ctx,
        candidates: pre.candidates
      })
    } catch (err) {
      this.options.onNotice('warn', `规划复核失败，已按确定性顺序回填（${(err as Error).message}）`)
    }

    if (version !== this.state.version) return false

    let window: string[]
    if (proposal) {
      const post = gatePost(proposal, { ...ctx, candidates: pre.candidates })
      if (post.ok) {
        this.applyDecisions(post.decisions)
        window = post.window
      } else {
        this.options.onNotice('warn', `规划复核结果不合法（${post.reason}），已按确定性顺序回填`)
        window = refillWindow(
          pre.candidates,
          windowTarget(pre.candidates.length, args.remainingBaseQuestions)
        ).map((i) => i.id)
      }
    } else {
      window = refillWindow(
        pre.candidates,
        windowTarget(pre.candidates.length, args.remainingBaseQuestions)
      ).map((i) => i.id)
    }

    this.state.window = window
    this.markWindow()
    return true
  }

  private applyDecisions(decisions: WindowDecision[]): void {
    const byId = new Map(decisions.map((d) => [d.intentId, d]))
    this.state.intents = this.state.intents.map((i) => {
      const d = byId.get(i.id)
      if (!d) return i
      const status =
        d.action === 'skip'
          ? 'skipped'
          : d.action === 'invalidate'
            ? 'invalidated'
            : d.action === 'complete'
              ? 'completed'
              : null
      return status ? { ...i, status } : i
    })
  }
}
