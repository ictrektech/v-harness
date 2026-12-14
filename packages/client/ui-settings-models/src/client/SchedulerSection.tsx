/** Managed model settings over the same catalog used by the conversation picker. */
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import type { ModelCatalog } from '@deepseek-ai/dsh-api-remotes/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { en } from './locales.ts'
import styles from './ModelsSection.module.css'

interface Operations {
  load(): Promise<ModelCatalog>
  select(provider: string, model: string): Promise<void>
}

/** What the scheduler catalog section renders from. */
export interface SchedulerState {
  catalog: ModelCatalog | null
  busy: boolean
  error: string | null
}

/** Own the catalog, refresh/save failures, and confirmed default selection. */
export class SchedulerController {
  readonly store = createSnapshotStore<SchedulerState>({ catalog: null, busy: false, error: null })

  /** @param operations - authenticated catalog and default-selection callbacks. */
  constructor(private readonly operations: Operations) {}

  /**
   * Refresh models, or persist a selection and reload its confirmed value.
   * @param selection - optional default model to save before reloading.
   * @returns after the current operation settles and its state is published.
   */
  async load(selection?: { provider: string; model: string }): Promise<void> {
    if (this.store.getSnapshot().busy) return
    this.store.update((state) => { state.busy = true; state.error = null })
    try {
      if (selection) await this.operations.select(selection.provider, selection.model)
      const catalog = await this.operations.load()
      this.store.update((state) => { state.catalog = catalog })
    } catch (error) {
      this.store.update((state) => { state.error = error instanceof Error ? error.message : String(error) })
    } finally {
      this.store.update((state) => { state.busy = false })
    }
  }
}

interface Injected {
  controller: SchedulerController
  t: (key: keyof typeof en) => string
}

/**
 * Render V-Scheduler guidance and select a default from all available providers.
 * @param props - injected catalog state, actions and localized copy.
 * @returns the managed Models settings section.
 */
export function SchedulerSection({ controller, t }: Injected) {
  const subscribe = useCallback((listener: () => void): (() => void) => controller.store.subscribe(listener), [controller])
  const getSnapshot = useCallback((): SchedulerState => controller.store.getSnapshot(), [controller])
  const state = useSyncExternalStore(subscribe, getSnapshot)
  useEffect(() => { void controller.load() }, [controller])
  const rows = state.catalog?.groups.flatMap(group => group.models.map(model => ({
    key: JSON.stringify([group.id, model.id]), provider: group.id, model: model.id, name: model.name,
  }))) ?? []
  const selected = rows.find(row => row.provider === state.catalog?.default.provider && row.model === state.catalog.default.model)?.key ?? ''
  const reload = useCallback((): void => { void controller.load() }, [controller])
  const chooseModel = useCallback((event: { readonly target: { readonly value: string } }): void => {
    const row = rows.find(item => item.key === event.target.value)
    if (row) void controller.load(row)
  }, [controller, rows])
  return <section className={styles['section']}>
    <h2 className={styles['title']}>{t('title')}</h2>
    <p className={styles['intro']}>{t('schedulerIntro')}</p>
    <a href="/#/app/app-drawer/com.ictrek.v-scheduler/v-scheduler" target="_top">{t('schedulerOpen')}</a>
    <label className={styles['schedulerLabel']}>
      {t('schedulerDefault')}
      <select className={styles['selectInput']} value={selected} disabled={state.busy || rows.length === 0} onChange={chooseModel}>
        <option value="" disabled>{state.busy ? t('schedulerLoading') : t('schedulerChoose')}</option>
        {state.catalog?.groups.filter(group => group.models.length > 0).map(group =>
          <optgroup key={group.id} label={group.name}>
            {group.models.map((model) => {
              const key = JSON.stringify([group.id, model.id])
              return <option key={key} value={key}>{model.name}</option>
            })}
          </optgroup>)}
      </select>
    </label>
    <div><Button disabled={state.busy} onClick={reload}>{t('schedulerRefresh')}</Button></div>
    {!state.busy && rows.length === 0 && !state.error && !state.catalog?.failures.length
      ? <p role="status" className={styles['intro']}>{t('schedulerEmpty')}</p> : null}
    <p className={styles['intro']}>{t('schedulerSelectionHint')}</p>
    {state.error ? <p role="alert" className={styles['notice']}>{state.error}</p> : null}
    {state.catalog?.failures.map(failure => <p role="alert" className={styles['notice']} key={failure.id}>{failure.message}</p>)}
  </section>
}
