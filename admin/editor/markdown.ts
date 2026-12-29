import { markdownLanguage } from '@codemirror/lang-markdown'
import type { EditorState, Text } from '@codemirror/state'
import { Decoration } from '@codemirror/view'
import type { Range } from '@codemirror/state'
import type { SyntaxNode } from '@lezer/common'

export interface Picture {
  from: number
  to: number
  altFrom: number
  altTo: number
  alt: string
  path: string
  implicitLabel?: string
}

export function canonical(value: string) {
  if (/^https?:\/\//i.test(value)) return value
  try {
    return decodeURIComponent(value.split(/[?#]/)[0]).replace(/^(\.\/)+/, '')
  } catch {
    return value
  }
}
export const escapeAlt = (alt: string) => alt.replace(/[\r\n]+/g, ' ').replace(/[\\[\]]/g, '\\$&')
export function markdownImage(path: string, alt: string) {
  const url = path.startsWith('/') ? path : './' + path.replace(/^(\.\/)+/, '')
  const safe = url.replace(/[\s%#?()<>]/g, (value) => '%' + value.charCodeAt(0).toString(16))
  return '![' + escapeAlt(alt) + '](' + safe + ')'
}

function url(node: SyntaxNode, doc: Text) {
  const token = node.getChild('URL')
  if (!token) return ''
  return canonical(doc.sliceString(token.from, token.to).replace(/^<|>$/g, ''))
}

// Parse the same Markdown the editor displays. Code fences and inline code have no Image nodes.
export function indexDocument(doc: Text) {
  const tree = markdownLanguage.parser.parse(doc.toString())
  const images: SyntaxNode[] = []
  const styles: SyntaxNode[] = []
  const definitions = new Map<string, string>()
  const key = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase()
  tree.iterate({
    enter({ node, name }) {
      if (name === 'LinkReference') {
        const label = node.getChild('LinkLabel')
        if (label) definitions.set(key(doc.sliceString(label.from + 1, label.to - 1)), url(node, doc))
        return false
      }
      if (name === 'Image') {
        images.push(node)
        return false
      }
      if (
        /^(ATXHeading\d|StrongEmphasis|Emphasis|ListMark|QuoteMark|Link|Strikethrough|InlineCode|FencedCode)$/.test(
          name
        )
      ) {
        styles.push(node)
      }
    },
  })
  const pictures: Picture[] = []
  for (const node of images) {
    const { from, to } = node
    const altFrom = from + 2
    const end = node
      .getChildren('LinkMark')
      .find((item) => doc.sliceString(item.from, item.to).startsWith(']'))
    if (!end) continue
    const altTo = end.from
    const alt = doc.sliceString(altFrom, altTo).replace(/\\([\\[\]])/g, '$1')
    const label = node.getChild('LinkLabel')
    const ref = label && doc.sliceString(label.from + 1, label.to - 1)
    const direct = url(node, doc)
    const path = direct || definitions.get(key(ref || alt))
    const implicitLabel = !direct && !ref ? doc.sliceString(altFrom, altTo) : undefined
    if (path) pictures.push({ from, to, altFrom, altTo, alt, path, implicitLabel })
  }
  return { pictures, styles }
}

export function decorateText(state: EditorState, styles: SyntaxNode[], ranges: Range<Decoration>[]) {
  const { doc } = state
  const { from: start, to: end } = state.selection.main
  const mark = (cls: string, from: number, to: number) => {
    if (from < to) ranges.push(Decoration.mark({ class: 'ed-' + cls }).range(from, to))
  }
  const hide = (from: number, to: number) => {
    if (from < to && doc.lineAt(from).from === doc.lineAt(to).from) {
      ranges.push(Decoration.replace({}).range(from, to))
    }
  }
  for (const node of styles) {
    const { from, to, name } = node
    const active = start <= to && end >= from
    if (name.startsWith('ATXHeading')) {
      ranges.push(Decoration.line({ class: 'ed-heading ed-h' + name.at(-1) }).range(doc.lineAt(from).from))
      if (!active && node.firstChild) hide(from, Math.min(to, node.firstChild.to + 1))
    } else if (name === 'ListMark' || name === 'QuoteMark') {
      mark('prefix', from, to)
    } else if (name === 'FencedCode') {
      mark('code', from, to)
    } else if (name === 'Link') {
      const close = node.getChildren('LinkMark')[1]
      if (close) {
        mark('link', from + 1, close.from)
        if (!active) {
          hide(from, from + 1)
          hide(close.from, to)
        }
      }
    } else {
      const cls =
        name === 'StrongEmphasis'
          ? 'bold'
          : name === 'Emphasis'
            ? 'italic'
            : name === 'Strikethrough'
              ? 'strike'
              : 'code'
      mark(cls, from, to)
      if (!active && node.firstChild && node.lastChild) {
        hide(from, node.firstChild.to)
        hide(node.lastChild.from, to)
      }
    }
  }
}

export type Format = 'heading' | 'bold' | 'italic' | 'list' | 'link' | 'code'

export function formatSelection(state: EditorState, format: Format, link = '') {
  const { doc } = state
  let { from, to } = state.selection.main
  let content = doc.sliceString(from, to)
  if (format === 'heading' || format === 'list') {
    const first = doc.lineAt(from)
    const last = doc.lineAt(to > from ? to - 1 : to)
    const lines = doc.sliceString(first.from, last.to).split('\n')
    const marker = format === 'heading' ? '## ' : '- '
    const enable = !lines.every((line) => line.startsWith(marker))
    const insert = lines
      .map((line) =>
        enable
          ? marker + line.replace(format === 'heading' ? /^#{1,6} / : /^[-*+] /, '')
          : line.slice(marker.length)
      )
      .join('\n')
    const end = first.from + insert.length
    return {
      changes: { from: first.from, to: last.to, insert },
      selection: { anchor: from === to ? end : first.from, head: end },
    }
  }
  const code = format === 'code'
  const ticks = '`'.repeat(Math.max(0, ...(content.match(/`+/g) || []).map((item) => item.length)) + 1)
  const multiline = code && content.includes('\n')
  const delimiter = multiline ? ticks.padEnd(3, '`') : code ? ticks : format === 'bold' ? '**' : '*'
  const left = format === 'link' ? '[' : delimiter + (multiline ? '\n' : '')
  const right = format === 'link' ? '](' + link + ')' : (multiline ? '\n' : '') + delimiter
  if (
    format !== 'link' &&
    from >= left.length &&
    doc.sliceString(from - left.length, from) === left &&
    doc.sliceString(to, to + right.length) === right
  ) {
    from -= left.length
    return {
      changes: { from, to: to + right.length, insert: content },
      selection: { anchor: from, head: from + content.length },
    }
  }
  if (!content)
    content = format === 'link' ? link : code ? '代码' : format === 'bold' ? '加粗文字' : '斜体文字'
  const anchor = from + left.length
  return {
    changes: { from, to, insert: left + content + right },
    selection: { anchor, head: anchor + content.length },
  }
}
