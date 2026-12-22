/** The standard-spec `@` source and its document marker. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClientSessionContext, CandidateRequest, InputTriggerPick } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import type { SpecsKey } from '../src/client/locales/specs.ts'
import { markerOf, specDocumentRule } from '../src/client/specs-markers.ts'
import { specsSource } from '../src/client/specs-source.ts'

/** Translate to the key itself: assertions then name the key, not the copy. */
const t = (key: SpecsKey): string => key

/** Root token as the descended draft carries it, under {@link t}. */
const ROOT = 'source.root'

/** One mounted composer session. */
const session = { sessionId: 'session-1' } as unknown as ClientSessionContext

/**
 * @param query - text after `@`.
 * @returns a leading-trigger candidate request.
 */
function request(query: string): CandidateRequest {
  return { query, position: 'leading', drilled: false, signal: new AbortController().signal }
}

/**
 * @param body - gateway response body.
 * @param status - gateway status.
 */
function stubList(body: unknown, status = 200): void {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))
}

/**
 * @param candidate - the picked row.
 * @returns the pick payload a source receives.
 */
function pick(candidate: { name: string; value?: string }): InputTriggerPick {
  return { candidate, session, position: 'leading', via: 'menu', action: 'pick', span: {} as never } as unknown as InputTriggerPick
}

afterEach(() => { vi.unstubAllGlobals() })

describe('the root level', () => {
  it('offers one descendable row and asks the gateway for nothing', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const rows = await specsSource(t).candidates(session, request(''))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      name: ROOT, section: 'source.section', icon: 'folder', drill: true,
    })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('descends into the uploads whether the row was settled or drilled', () => {
    const source = specsSource(t)
    const row = { name: ROOT, value: 'specs-root' }
    expect(source.onPick(pick(row))).toEqual({ text: `@${ROOT}/`, continue: true })
  })

  it('heads a descended menu with a back step naming the root', () => {
    const source = specsSource(t)
    expect(source.header?.(session, { query: '', drilled: false })).toBeUndefined()
    expect(source.header?.(session, { query: `${ROOT}/要求`, drilled: true }))
      .toEqual([
        { label: 'source.back', value: 'specs-back' },
        { label: ROOT, value: 'specs-root', current: true },
      ])
  })

  it('answers a foreign descent with nothing and no request', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const source = specsSource(t)
    await expect(source.candidates(session, request('我的文档/预算'))).resolves.toEqual([])
    expect(source.header?.(session, { query: '我的文档/预算', drilled: true })).toBeUndefined()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('walks back to the bare trigger from the back step', () => {
    const outcome = specsSource(t).onPick(pick({ name: 'source.back', value: 'specs-back' }))
    expect(outcome).toEqual({ text: '@', continue: true })
  })
})

describe('the document level', () => {
  it('lists the uploaded documents and filters them as the query grows', async () => {
    stubList({ uploads: [{ name: '预算规范.docx', size: 1, uploadedAt: 1 }, { name: '公文要求.docx', size: 2, uploadedAt: 2 }], packs: [] })
    const source = specsSource(t)
    expect((await source.candidates(session, request(`${ROOT}/`))).map(row => row.name))
      .toEqual(['预算规范.docx', '公文要求.docx'])
    expect((await source.candidates(session, request(`${ROOT}/公文`))).map(row => row.name))
      .toEqual(['公文要求.docx'])
  })

  it('describes each row by kind without asking the gateway for it', async () => {
    stubList({ uploads: [{ name: '要求.docx', size: 1, uploadedAt: 1 }, { name: '说明.md', size: 1, uploadedAt: 1 }, { name: '备注.txt', size: 1, uploadedAt: 1 }], packs: [] })
    const rows = await specsSource(t).candidates(session, request(`${ROOT}/`))
    expect(rows.map(row => row.description)).toEqual(['source.kindWord', 'source.kindMarkdown', 'source.kindText'])
  })

  it('names a listing failure instead of showing an empty list', async () => {
    stubList({ error: 'failed' }, 500)
    const rows = await specsSource(t).candidates(session, request(`${ROOT}/`))
    expect(rows).toHaveLength(1)
    expect(rows[0]?.name).toBe('source.failed')
  })

  it('says so when no document has been uploaded', async () => {
    stubList({ uploads: [], packs: [] })
    const rows = await specsSource(t).candidates(session, request(`${ROOT}/`))
    expect(rows[0]?.name).toBe('source.empty')
  })

  it('never claims a notice row', async () => {
    stubList({ uploads: [], packs: [] })
    const source = specsSource(t)
    const [row] = await source.candidates(session, request(`${ROOT}/`))
    expect(source.onPick(pick(row!))).toBeUndefined()
  })

  it('inserts an atomic reference on a pick', () => {
    const outcome = specsSource(t).onPick(pick({ name: '公文要求.docx', value: '公文要求.docx' }))
    expect(outcome).toEqual({
      insert: {
        source: 'specs',
        ref: '公文要求.docx',
        label: '公文要求.docx',
        appearance: 'file',
        clipboardText: '公文要求.docx',
      },
    })
  })

  it('serializes the reference into the marker the model reads', async () => {
    const source = specsSource(t)
    await expect(source.codec?.serialize('公文要求.docx', new AbortController().signal))
      .resolves.toBe('<spec-document>公文要求.docx</spec-document>')
    expect(source.codec?.clipboardText('公文要求.docx')).toBe('公文要求.docx')
  })
})

describe('the document marker', () => {
  it('matches one marker and yields its document name', () => {
    const text = '请按 <spec-document>公文要求.docx</spec-document> 检查'
    const match = specDocumentRule.match(text, 0, { read: () => undefined })
    expect(match).toEqual({
      id: 'specDocument',
      start: 3,
      end: 43,
      data: { name: '公文要求.docx' },
    })
    expect(markerOf('公文要求.docx')).toBe('<spec-document>公文要求.docx</spec-document>')
    expect(specDocumentRule.match('没有标记', 0, { read: () => undefined })).toBeUndefined()
  })
})
