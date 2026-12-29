import {
  EditorState,
  Prec,
  StateEffect,
  StateField,
  Transaction,
  type Range,
  type Text,
} from '@codemirror/state'
import { Decoration, EditorView, WidgetType, dropCursor, keymap } from '@codemirror/view'
import {
  defaultKeymap,
  history,
  historyKeymap,
  invertedEffects,
  isolateHistory,
  redo,
  undo,
} from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { bracketMatching, defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language'
import {
  decorateText,
  escapeAlt,
  formatSelection,
  indexDocument,
  markdownImage,
  type Format,
  type Picture,
} from './markdown'
import type { Asset } from '../shared'

export type Purpose = 'insert' | 'replace' | 'cover'
export interface Pending {
  id: number
  at: number
  label: string
  purpose: Purpose
  replacePath?: string
  error?: string
}
type Notes = { pictures: Picture[]; selected: Picture | undefined; jobs: Pending[] }
type Events = {
  body: (body: string) => void
  cover: (path: string) => void
  link: () => void
  choose: (path: string) => void
  files: (files: File[], at: number) => void
  retry: (id: number) => void
  inspect: (notes: Notes) => void
  url: (path: string) => string
}
const redraw = StateEffect.define<null>()
const select = StateEffect.define<number>()
const queue = StateEffect.define<Pending[]>()
const cover = StateEffect.define<{ before: string; after: string }>()

class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly ref: Picture,
    readonly number: number,
    readonly active: boolean,
    readonly block: boolean,
    readonly pick: () => void
  ) {
    super()
  }
  eq(other: ImageWidget) {
    return (
      other.src === this.src &&
      this.ref.from === other.ref.from &&
      this.ref.alt === other.ref.alt &&
      other.ref.path === this.ref.path &&
      other.active === this.active &&
      this.number === other.number &&
      other.block === this.block
    )
  }
  toDOM() {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'ed-photo' + (this.active ? ' is-selected' : '') + (this.block ? ' standalone' : '')
    button.setAttribute('aria-label', '编辑正文图片 ' + this.number + ' ' + this.ref.alt)
    const label = document.createElement('span')
    label.textContent = '正文图片  ' + this.number
    const fallback = () => {
      button.classList.add('unavailable')
      button.textContent =
        (/^https?:|^\/\//i.test(this.ref.path) ? '外链图片 · ' : '图片不可用 · ') +
        (this.ref.alt || this.ref.path.slice(0, 100))
    }
    if (this.src) {
      const img = document.createElement('img')
      img.alt = this.ref.alt
      img.draggable = false
      img.onerror = fallback
      img.src = this.src
      button.append(img, label)
    } else fallback()
    button.onmousedown = (event) => event.preventDefault()
    button.onclick = this.pick
    return button
  }
}

class ImportWidget extends WidgetType {
  constructor(
    readonly job: Pending,
    readonly remove: () => void,
    readonly retry: () => void
  ) {
    super()
  }
  eq(other: ImportWidget) {
    return this.job.id === other.job.id && this.job.error === other.job.error
  }
  toDOM() {
    const box = document.createElement('div')
    box.className = 'ed-import' + (this.job.error ? ' error' : '')
    box.textContent = (this.job.error || '正在导入') + ' · ' + this.job.label
    for (const action of this.job.error ? ['重试', '移除'] : ['取消']) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = action
      button.onclick = action === '重试' ? this.retry : this.remove
      box.append(button)
    }
    return box
  }
}

// Only the actual Markdown belongs to the document. Assets, upload anchors and rendered
// widgets are separate state, so saving an in-flight import can never persist a temporary URL.
export function createWriter(parent: HTMLElement, initial: string, events: Events) {
  let source = false
  let imageKey = ''
  const eol = initial.includes('\r\n') ? '\r\n' : '\n'
  let view: EditorView
  const build = (
    state: EditorState,
    index: ReturnType<typeof indexDocument>,
    selectedAt: number,
    jobs: Pending[]
  ) => {
    const decorations: Range<Decoration>[] = []
    const atoms: Range<Decoration>[] = []
    const selected = index.pictures.find((pic) => pic.from === selectedAt)
    if (!source) {
      decorateText(state, index.styles, decorations)
      index.pictures.forEach((pic, i) => {
        const block = state.doc.lineAt(pic.from).from === pic.from && state.doc.lineAt(pic.to).to === pic.to
        const widget = new ImageWidget(events.url(pic.path), pic, i + 1, pic === selected, block, () => {
          view.dispatch({ effects: select.of(pic.from), selection: { anchor: pic.to } })
          events.choose(pic.path)
        })
        const range = Decoration.replace({ widget, block, inclusive: block }).range(pic.from, pic.to)
        decorations.push(range)
        atoms.push(range)
      })
    }
    for (const job of jobs) {
      const widget = new ImportWidget(
        job,
        () => cancel(job.id),
        () => events.retry(job.id)
      )
      decorations.push(Decoration.widget({ widget, side: 1, block: true }).range(state.doc.lineAt(job.at).to))
    }
    return {
      index,
      selected,
      jobs,
      decorations: Decoration.set(decorations, true),
      atoms: Decoration.set(atoms, true),
    }
  }
  const model = StateField.define<ReturnType<typeof build>>({
    create: (state) => build(state, indexDocument(state.doc), -1, []),
    update(prev, tr) {
      if (!tr.docChanged && !tr.selection && !tr.effects.length) return prev
      const index = tr.docChanged ? indexDocument(tr.newDoc) : prev.index
      let selectedAt = prev.selected ? tr.changes.mapPos(prev.selected.from, 1) : -1
      let jobs = tr.docChanged
        ? prev.jobs.map((job) => ({
            ...job,
            at: tr.changes.mapPos(job.at, job.error ? -1 : 1),
          }))
        : prev.jobs
      for (const effect of tr.effects) {
        if (effect.is(select)) selectedAt = effect.value
        if (effect.is(queue)) jobs = effect.value
      }
      return build(tr.state, index, selectedAt, jobs)
    },
    provide: (field) => [
      EditorView.decorations.from(field, (value) => value.decorations),
      EditorView.atomicRanges.of((editor) => editor.state.field(field).atoms),
    ],
  })
  const info = () => view.state.field(model)
  const notify = () => {
    const { index, selected, jobs } = info()
    events.inspect({ pictures: index.pictures, selected, jobs })
  }
  const sendJobs = (jobs: Pending[]) => view.dispatch({ effects: queue.of(jobs) })
  const cancel = (id: number) => sendJobs(info().jobs.filter((job) => job.id !== id))
  const undoLast = () => {
    const last = info().jobs.at(-1)
    if (last) {
      cancel(last.id)
      return true
    }
    return undo(view)
  }
  const format = (fmt: Format, link = '') => {
    const { from, to } = view.state.selection.main
    if (!source && info().index.pictures.some((p) => from < p.to && to > p.from)) return
    view.dispatch({
      ...formatSelection(view.state, fmt, link),
      scrollIntoView: true,
      annotations: isolateHistory.of('full'),
    })
    view.focus()
  }
  const fileAt = (event: DragEvent) => view.posAtCoords({ x: event.clientX, y: event.clientY }, false)
  const run = (fn: () => void) => () => {
    fn()
    return true
  }
  const extensions = [
    markdown(),
    history(),
    bracketMatching(),
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    EditorView.lineWrapping,
    dropCursor(),
    model,
    invertedEffects.of((tr) =>
      tr.effects.flatMap((effect) =>
        effect.is(cover) ? [cover.of({ before: effect.value.after, after: effect.value.before })] : []
      )
    ),
    EditorView.contentAttributes.of({
      'aria-label': '文章正文',
      spellcheck: 'false',
      'data-placeholder': '开始写作，或把图片拖到这里…',
    }),
    Prec.highest(
      keymap.of([
        { key: 'Mod-z', run: undoLast },
        { key: 'Mod-b', run: run(() => format('bold')) },
        { key: 'Mod-i', run: run(() => format('italic')) },
        { key: 'Mod-k', run: run(events.link) },
      ])
    ),
    keymap.of([...historyKeymap, ...defaultKeymap]),
    EditorView.domEventHandlers({
      paste(event, editor) {
        const files = Array.from(event.clipboardData?.files ?? [])
        if (!files.length) return false
        event.preventDefault()
        events.files(files, editor.state.selection.main.head)
        return true
      },
      dragover(event) {
        if (!event.dataTransfer?.types.includes('Files')) return false
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        return false
      },
      drop(event) {
        const files = Array.from(event.dataTransfer?.files ?? [])
        if (!files.length) return false
        event.preventDefault()
        events.files(files, fileAt(event))
        return true
      },
    }),
    EditorView.updateListener.of((update) => {
      if (update.docChanged && !update.transactions.some((tr) => tr.isUserEvent('sync'))) {
        events.body(update.state.doc.sliceString(0, undefined, eol))
      }
      for (const tr of update.transactions)
        for (const effect of tr.effects) {
          if (effect.is(cover)) events.cover(effect.value.after)
        }
      if (
        update.docChanged ||
        update.transactions.some((tr) => tr.effects.some((e) => e.is(select) || e.is(queue)))
      )
        notify()
    }),
  ]
  view = new EditorView({ parent, state: EditorState.create({ doc: initial, extensions }) })
  notify()

  function insert(at: number, path: string, alt: string, swap?: Picture, completed?: number) {
    const doc = view.state.doc
    const inside = info().index.pictures.find((pic) => pic.from < at && pic.to > at)
    const from = swap?.from ?? inside?.to ?? at
    const to = swap?.to ?? from
    const before = swap || !from ? '' : separate(doc, from, -1)
    const after = swap ? '' : separate(doc, to, 1)
    const insert = before + markdownImage(path, alt) + after
    const changes = view.state.changes({ from, to, insert })
    const jobs = info()
      .jobs.filter((job) => job.id !== completed)
      .map((job) => ({
        ...job,
        at: changes.mapPos(job.at, job.error ? -1 : 1),
      }))
    view.dispatch({
      changes,
      selection: { anchor: from + insert.length },
      effects: [select.of(from + before.length), queue.of(jobs)],
      annotations: isolateHistory.of('full'),
      scrollIntoView: true,
    })
    events.choose(path)
  }

  return {
    destroy: () => view.destroy(),
    focus: () => view.focus(),
    format,
    cancel,
    sendJobs,
    undo: () => {
      undoLast()
      view.focus()
    },
    redo: () => {
      redo(view)
      view.focus()
    },
    at: () => view.state.selection.main.head,
    sync(body: string, assets: Asset[]) {
      const key = JSON.stringify(assets.map((a) => a.path))
      if (body !== view.state.doc.sliceString(0, undefined, eol)) {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: body },
          annotations: [Transaction.addToHistory.of(false), Transaction.userEvent.of('sync')],
        })
      }
      if (key !== imageKey) {
        imageKey = key
        view.dispatch({ effects: redraw.of(null) })
      }
    },
    source(value: boolean) {
      source = value
      view.dispatch({ effects: redraw.of(null), scrollIntoView: true })
      view.focus()
    },
    insert,
    setCover(before: string, after: string) {
      if (before !== after)
        view.dispatch({ effects: cover.of({ before, after }), annotations: isolateHistory.of('full') })
    },
    show(pic?: Picture, scroll = true) {
      view.dispatch({
        effects: select.of(pic?.from ?? -1),
        ...(pic && scroll && { selection: { anchor: pic.to }, scrollIntoView: true }),
      })
    },
    editAlt(pic: Picture, alt: string) {
      // ![diagram][] uses the alt text as its key. Freeze the key before changing the caption.
      const replacement = pic.implicitLabel
        ? { from: pic.from, to: pic.to, insert: '![' + escapeAlt(alt) + '][' + pic.implicitLabel + ']' }
        : { from: pic.altFrom, to: pic.altTo, insert: escapeAlt(alt) }
      view.dispatch({ changes: replacement, effects: select.of(pic.from) })
    },
    remove(pic: Picture) {
      const doc = view.state.doc
      const wholeLine = doc.lineAt(pic.from).from === pic.from && doc.lineAt(pic.to).to === pic.to
      const trailing = wholeLine ? doc.sliceString(pic.to, pic.to + 2).match(/^\n{1,2}/)?.[0].length || 0 : 0
      view.dispatch({
        changes: { from: pic.from, to: pic.to + trailing },
        effects: select.of(-1),
        selection: { anchor: pic.from },
        annotations: isolateHistory.of('full'),
      })
      view.focus()
    },
    job(id: number) {
      return info().jobs.find((job) => job.id === id)
    },
    replaceTarget(job: Pending) {
      return info().index.pictures.find((pic) => pic.from === job.at && pic.path === job.replacePath)
    },
  }
}

function separate(doc: Text, pos: number, direction: -1 | 1) {
  const around = direction === -1 ? doc.sliceString(Math.max(0, pos - 2), pos) : doc.sliceString(pos, pos + 2)
  if (around === '\n\n') return ''
  return (direction === -1 ? around.endsWith('\n') : around.startsWith('\n')) ? '\n' : '\n\n'
}
