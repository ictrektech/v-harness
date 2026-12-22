/**
 * The `@` standard-spec document marker and the rule that renders it as a chip.
 *
 * A picked document serialises as `<spec-document>名字</spec-document>`, which
 * stays plain text in the user message: the model reads the attached spec as a
 * fact of the turn, and a replayed message renders the same chip without asking
 * the gateway anything.
 */
import type { UserTextRule } from '@deepseek-ai/dsh-client-ui-conversation/client'

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface UserTextDataMap {
    /** One uploaded standard-spec document this message points at. */
    specDocument: { readonly name: string }
  }
}

/** Marker tag; the dialog between this plugin and the correctness-gate skill. */
const TAG = 'spec-document'

/** One `<spec-document>` pair. */
const MARKER = new RegExp(`<${TAG}>([^<]+)</${TAG}>`, 'gu')

/**
 * Wrap a document's upload name in its model-facing marker.
 * @param name - the document's upload filename.
 * @returns its model-facing marker text.
 */
export function markerOf(name: string): string {
  return `<${TAG}>${name}</${TAG}>`
}

/** Render every spec-document marker in a user message as a chip. */
export const specDocumentRule: UserTextRule<'specDocument'> = {
  id: 'specDocument',
  order: 36,
  match(text, from) {
    MARKER.lastIndex = from
    const token = MARKER.exec(text)
    if (token === null) return undefined
    return {
      id: 'specDocument',
      start: token.index,
      end: token.index + token[0].length,
      data: { name: token[1] as string },
    }
  },
}
