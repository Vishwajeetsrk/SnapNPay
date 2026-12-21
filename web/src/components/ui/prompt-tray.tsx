'use client'

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ClipboardEvent, CSSProperties, KeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode, Ref } from 'react'

/* Prompt tray · a quiet tray holds the writing sheet. Files sit on the tray
   above it as pills; the sheet holds the words and the tools that act on them.
     left of the bar  = what goes in   (+, voice, the mode, switches)
     right of the bar = where it goes  (model, send)
   Corners stay concentric: 4px gap all round, so each outer radius is the
   inner one + 4 (sheet 16 → tray 20; with files on top, pills 10 → 14). */

export type TrayFile = {
  id: string
  name: string
  size: number
  kind: 'file' | 'image' | 'voice' | 'paste'
  url?: string
  file?: File
  /** The pasted text, for kind 'paste'. */
  text?: string
  /** Seconds, for kind 'voice'. */
  duration?: number
  loading?: boolean
}
export type TrayModel = { id: string; name: string; short?: string; icon?: ReactNode; group?: string }
export type TrayMode = { id: string; label: string; note: string; color: string; placeholder?: string; icon: ReactNode }
export type TrayMessage = { text: string; files: TrayFile[]; mode: string | null; model: string; web: boolean; think: boolean }
export type PromptTrayHandle = { type(text: string): void; attach(files: TrayFile[]): void; mode(id: string | null): void; send(): void; stop(): void; focus(): void }

const LINE = 22
const now = () => performance.now()
const MAX_LINES = 10
const PASTE_CHARS = 1500
const PASTE_LINES = 30

/* ─── icons · one 16px grid · 1.5 stroke · round joins ─── */
const I = ({ d, s = 16, w = 1.5 }: { d: ReactNode; s?: number; w?: number }) => (
  <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
)
const ic = {
  plus: <I d={<path d="M8 3.25v9.5M3.25 8h9.5" />} />,
  mic: <I d={<><rect x="5.75" y="1.75" width="4.5" height="7.5" rx="2.25" /><path d="M3.5 7.75a4.5 4.5 0 0 0 9 0M8 12.25v2" /></>} />,
  up: <I w={1.6} d={<path d="M8 12.75V3.5M4 7.5l4-4 4 4" />} />,
  stop: <I d={<rect x="4.5" y="4.5" width="7" height="7" rx="1.5" fill="currentColor" stroke="none" />} />,
  search: <I s={14} w={1.4} d={<><circle cx="6.75" cy="6.75" r="4.25" /><path d="m10 10 3 3" /></>} />,
  clip: <I d={<path d="M13.1 7.55 8.05 12.6a3.2 3.2 0 0 1-4.52-4.52l5.3-5.3a2.13 2.13 0 0 1 3.02 3.02L6.55 11.1a1.07 1.07 0 0 1-1.5-1.5l4.8-4.8" />} />,
  globe: <I d={<><circle cx="8" cy="8" r="6" /><path d="M2 8h12M8 2c1.65 1.7 2.5 3.7 2.5 6S9.65 12.3 8 14C6.35 12.3 5.5 10.3 5.5 8S6.35 3.7 8 2Z" /></>} />,
  bulb: <I d={<path d="M6.25 12.25h3.5M6.75 14.25h2.5M8 1.75a4.25 4.25 0 0 0-2.45 7.73c.4.28.7.7.7 1.2v.32h3.5v-.32c0-.5.3-.92.7-1.2A4.25 4.25 0 0 0 8 1.75Z" />} />,
  check: <I d={<path d="m3.5 8.25 3 3 6-6.5" />} />,
  cv: <I s={12} w={1.4} d={<path d="M3.5 4.75 6 7.25l2.5-2.5" />} />,
  x12: <I s={12} w={1.4} d={<path d="m3.5 3.5 5 5M8.5 3.5l-5 5" />} />,
  trash: <I d={<path d="M2.75 4.25h10.5M6.25 4.25V3a.75.75 0 0 1 .75-.75h2a.75.75 0 0 1 .75.75v1.25M4.25 4.25l.6 8.6a1.25 1.25 0 0 0 1.25 1.15h3.8a1.25 1.25 0 0 0 1.25-1.15l.6-8.6" />} />,
  drop: <I d={<path d="M8 2.25v7.5M5 7l3 3 3-3M2.5 10.5v1.25A2 2 0 0 0 4.5 13.75h7a2 2 0 0 0 2-2V10.5" />} />,
}

export const DEFAULT_MODES: TrayMode[] = [
  { id: 'plan', label: 'Plan', note: 'Outline the steps first', color: 'var(--pt-m-plan)', placeholder: 'Describe what you want planned', icon: <I d={<><circle cx="4" cy="3.5" r="1.75" /><circle cx="12" cy="12.5" r="1.75" /><path d="M5.75 3.5h4a2.25 2.25 0 0 1 0 4.5h-3.5a2.25 2.25 0 0 0 0 4.5h4" /></>} /> },
  { id: 'debug', label: 'Debug', note: 'Find the root cause of an issue', color: 'var(--pt-m-debug)', placeholder: 'Describe the bug, or paste the error', icon: <I d={<><rect x="5" y="5" width="6" height="8.75" rx="3" /><path d="M6.25 5.25a1.75 1.75 0 0 1 3.5 0M8 8.25v5.5M2.75 9.25H5M11 9.25h2.25M3.5 5.75l1.65 1.1M12.5 5.75l-1.65 1.1M3.5 13.25l1.65-1.1M12.5 13.25l-1.65-1.1" /></>} /> },
  { id: 'multi', label: 'Multitask', note: 'Run parallel agents on one goal', color: 'var(--pt-m-multi)', placeholder: 'Describe the goal to split up', icon: <I d={<><rect x="2" y="5" width="8.5" height="9" rx="2" /><path d="M5.5 5V3.75A1.75 1.75 0 0 1 7.25 2h5A1.75 1.75 0 0 1 14 3.75v5.5A1.75 1.75 0 0 1 12.25 11H10.5" /></>} /> },
  { id: 'ask', label: 'Ask', note: 'Answer without making edits', color: 'var(--pt-m-ask)', placeholder: 'Ask a question', icon: <I d={<><circle cx="8" cy="8" r="6" /><path d="M6.3 6.3a1.75 1.75 0 0 1 3.4.6c0 1.2-1.7 1.45-1.7 2.6" /><circle cx="8" cy="11.4" r=".8" fill="currentColor" stroke="none" /></>} /> },
]

const mark = (path: ReactNode, name: string) => (
  <svg width="16" height="16" viewBox="0 0 24 24" role="img" aria-label={name}>
    {path}
  </svg>
)

export const ANTHROPIC = mark(
  <path
    fill="#D97757"
    d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z"
  />,
  'Anthropic',
)

export const OPENAI = mark(
  <path
    fill="currentColor"
    fillRule="evenodd"
    d="M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z"
  />,
  'OpenAI',
)

export const GOOGLE = mark(
  <path
    fill="#3186FF"
    d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z"
  />,
  'Google',
)

export const DEFAULT_MODELS: TrayModel[] = [
  { id: 'opus', name: 'Claude Opus 5.5', short: 'Opus 5.5', icon: ANTHROPIC, group: 'Anthropic' },
  { id: 'sonnet', name: 'Claude Sonnet 5.5', short: 'Sonnet 5.5', icon: ANTHROPIC, group: 'Anthropic' },
  { id: 'haiku', name: 'Claude Haiku 5.5', short: 'Haiku 5.5', icon: ANTHROPIC, group: 'Anthropic' },
  { id: 'gpt5', name: 'GPT-5', icon: OPENAI, group: 'OpenAI' },
  { id: 'gpt5m', name: 'GPT-5 mini', icon: OPENAI, group: 'OpenAI' },
  { id: 'gpro', name: 'Gemini 2.5 Pro', icon: GOOGLE, group: 'Google' },
  { id: 'gflash', name: 'Gemini 2.5 Flash', icon: GOOGLE, group: 'Google' },
]

const TYPE: Record<string, [string, string]> = {
  pdf: ['PDF', 'pdf'], doc: ['Word', 'doc'], docx: ['Word', 'doc'], md: ['Markdown', 'doc'], txt: ['Text', 'doc'], rtf: ['Text', 'doc'], key: ['Keynote', 'doc'],
  csv: ['CSV', 'sheet'], xls: ['Excel', 'sheet'], xlsx: ['Excel', 'sheet'], numbers: ['Numbers', 'sheet'], zip: ['ZIP', 'zip'],
  js: ['JavaScript', 'code'], ts: ['TypeScript', 'code'], tsx: ['TypeScript', 'code'], json: ['JSON', 'code'], py: ['Python', 'code'], html: ['HTML', 'code'], css: ['CSS', 'code'],
}
const IMG = /^(png|jpe?g|gif|webp|avif|heic|svg)$/
const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '')
const kindOf = (f: File): TrayFile['kind'] => (f.type.startsWith('image/') || IMG.test(extOf(f.name)) ? 'image' : 'file')
let uid = 0
const nextId = () => `pt${Date.now().toString(36)}${(uid++).toString(36)}`
export const fromFile = (f: File): TrayFile => ({ id: nextId(), name: f.name, size: f.size, kind: kindOf(f), file: f, url: kindOf(f) === 'image' ? URL.createObjectURL(f) : undefined })

function Page({ label }: { label: string }) {
  const wide = label.length > 3
  return (
    <svg width="16" height="18" viewBox="0 0 16 18" aria-hidden="true">
      <path className="pt-pg" d="M3.5.5h6.2l4.8 4.8v9.2a3 3 0 0 1-3 3h-8a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3Z" />
      <path className="pt-fd" d="M9.7.5v3.3a1.5 1.5 0 0 0 1.5 1.5h3.3" />
      <g className="pt-tag">
        <rect x="0" y="8.5" width={wide ? 13 : 11} height="6" rx="1.5" fill="currentColor" />
        <text x={wide ? 6.5 : 5.5} y="13.1" textAnchor="middle" fill="#fff">{label}</text>
      </g>
    </svg>
  )
}
const Bars = ({ levels }: { levels: number[] }) => (
  <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true">
    {levels.map((v, i) => {
      const h = Math.max(2, Math.round(v * 14))
      return <rect key={i} x={i * 2.5 + 0.25} y={(14 - h) / 2} width="1.5" height={h} rx=".75" fill="currentColor" />
    })}
  </svg>
)

const GLYPH = Array.from({ length: 25 }, (_, n) => {
  const x = n % 5, y = Math.floor(n / 5)
  const corner = (x === 0 || x === 4) && (y === 0 || y === 4)
  return corner ? null : { d: ((x + y) * 0.1 - 1.4).toFixed(2), still: (0.14 + 0.5 * Math.max(0, 1 - Math.abs(x + y - 4) / 3)).toFixed(2) }
})
const Glyph = () => (
  <span className="pt-mark" aria-hidden="true">
    {GLYPH.map((g, i) => (g ? <i key={i} className="s" style={{ '--d': `${g.d}s`, '--still': g.still } as CSSProperties} /> : <i key={i} />))}
  </span>
)

const size = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`)

export function PromptTray({
  models = DEFAULT_MODELS,
  defaultModel,
  selectedModelId: controlledModelId,
  onModelChange,
  modes = DEFAULT_MODES,
  selectedModeId: controlledModeId,
  onModeChange,
  value: controlledText,
  onValueChange,
  placeholder = 'Ask anything',
  limit = 100000,
  defaultText = '',
  defaultFiles = [],
  busy: busyProp,
  onSend,
  onStop,
  onAttach,
  voice = true,
  ref,
}: {
  models?: TrayModel[]
  defaultModel?: string
  selectedModelId?: string
  onModelChange?: (modelId: string) => void
  modes?: TrayMode[]
  selectedModeId?: string | null
  onModeChange?: (modeId: string | null) => void
  value?: string
  onValueChange?: (val: string) => void
  placeholder?: string
  limit?: number
  defaultText?: string
  defaultFiles?: TrayFile[]
  busy?: boolean
  onSend?: (message: TrayMessage) => void
  onStop?: () => void
  onAttach?: (file: TrayFile) => void | Promise<void>
  voice?: boolean
  ref?: Ref<PromptTrayHandle>
}) {
  const [uncontrolledText, setUncontrolledText] = useState(defaultText)
  const text = controlledText !== undefined ? controlledText : uncontrolledText
  const setText = useCallback(
    (next: string | ((prev: string) => string)) => {
      const resolved = typeof next === 'function' ? next(text) : next
      if (onValueChange) onValueChange(resolved)
      if (controlledText === undefined) setUncontrolledText(resolved)
    },
    [controlledText, onValueChange, text],
  )

  const [files, setFiles] = useState<TrayFile[]>(defaultFiles)
  const [uncontrolledModeId, setUncontrolledModeId] = useState<string | null>(null)
  const modeId = controlledModeId !== undefined ? controlledModeId : uncontrolledModeId
  const setModeId = useCallback(
    (next: string | null | ((prev: string | null) => string | null)) => {
      const resolved = typeof next === 'function' ? next(modeId) : next
      if (onModeChange) onModeChange(resolved)
      if (controlledModeId === undefined) setUncontrolledModeId(resolved)
    },
    [controlledModeId, modeId, onModeChange],
  )

  const [uncontrolledModelId, setUncontrolledModelId] = useState(defaultModel ?? models[0]?.id ?? '')
  const modelId = controlledModelId !== undefined ? controlledModelId : uncontrolledModelId
  const setModelId = useCallback(
    (id: string) => {
      if (onModelChange) onModelChange(id)
      if (controlledModelId === undefined) setUncontrolledModelId(id)
    },
    [controlledModelId, onModelChange],
  )

  const [web, setWeb] = useState(false)
  const [think, setThink] = useState(false)
  const [selfBusy, setSelfBusy] = useState(false)
  const busy = busyProp ?? selfBusy
  const [panel, setPanel] = useState(false)
  const [query, setQuery] = useState('')
  const [hi, setHi] = useState(0)
  const [menu, setMenu] = useState(false)
  const [mhi, setMhi] = useState(0)
  const [recording, setRecording] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [focused, setFocused] = useState(false)
  const [more, setMore] = useState(false)
  const [scheme, setScheme] = useState<string>('')

  const root = useRef<HTMLDivElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const cardsEl = useRef<HTMLDivElement>(null)
  const addBtn = useRef<HTMLButtonElement>(null)
  const modelBtn = useRef<HTMLButtonElement>(null)
  const panelEl = useRef<HTMLDivElement>(null)
  const menuEl = useRef<HTMLDivElement>(null)
  const queryEl = useRef<HTMLInputElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const timeEl = useRef<HTMLSpanElement>(null)
  const recCanvas = useRef<HTMLCanvasElement>(null)
  const recTime = useRef<HTMLSpanElement>(null)
  const recState = useRef<{ stream: MediaStream; rec: MediaRecorder; chunks: Blob[]; ctx: AudioContext; an: AnalyserNode; t0: number; raf: number; levels: number[]; keep: boolean } | null>(null)
  const lastSent = useRef<{ text: string; files: TrayFile[]; mode: string | null } | null>(null)
  const selfTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const typed = useRef({ s: '', t: 0 as unknown as ReturnType<typeof setTimeout> })
  const dragN = useRef(0)

  const model = models.find((m) => m.id === modelId) ?? models[0]
  const mode = modes.find((m) => m.id === modeId) ?? null
  const loading = files.some((f) => f.loading)
  const n = text.length
  const ready = (text.trim().length > 0 || files.length > 0) && n <= limit && !loading

  const attach = useCallback(
    (list: TrayFile[]) => {
      if (!list.length) return
      setFiles((fs) => [...fs, ...list.map((f) => ({ ...f, loading: false }))])
      for (const f of list) {
        const r = onAttach?.(f)
        if (r && typeof (r as Promise<void>).then === 'function') {
          setFiles((fs) => fs.map((x) => (x.id === f.id ? { ...x, loading: true } : x)))
          ;(r as Promise<void>).then(
            () => setFiles((fs) => fs.map((x) => (x.id === f.id ? { ...x, loading: false } : x))),
            () => setFiles((fs) => fs.filter((x) => x.id !== f.id)),
          )
        }
      }
    },
    [onAttach],
  )
  const remove = (id: string, focusNext?: boolean) => {
    if (focusNext) {
      const pills = [...(cardsEl.current?.querySelectorAll<HTMLElement>('.pt-card') ?? [])]
      const at = pills.findIndex((p) => p.dataset.id === id)
      const next = pills[at + 1] ?? pills[at - 1]
      requestAnimationFrame(() => (next && document.contains(next) ? next.focus() : area.current?.focus()))
    }
    setFiles((fs) => fs.filter((f) => f.id !== id))
  }

  const [clip, setClip] = useState(false)
  const fit = useCallback(() => {
    const el = area.current
    if (!el) return
    el.style.height = '0px'
    const h = Math.min(Math.max(el.scrollHeight, LINE * 2), LINE * MAX_LINES)
    el.style.height = `${h}px`
    const over = el.scrollHeight > LINE * MAX_LINES + 1
    setClip((c) => (c === over ? c : over))
  }, [])
  useLayoutEffect(fit, [text, fit])

  useEffect(() => {
    const el = area.current
    if (!el) return
    let w = el.clientWidth
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === w) return
      w = el.clientWidth
      fit()
    })
    ro.observe(el)
    void document.fonts?.ready.then(fit)
    return () => ro.disconnect()
  }, [fit])

  useLayoutEffect(() => {
    const c = cardsEl.current
    if (!c) return
    const check = () => setMore(c.scrollWidth > c.clientWidth + c.scrollLeft + 1)
    check()
    c.addEventListener('scroll', check)
    const ro = new ResizeObserver(check)
    ro.observe(c)
    return () => {
      c.removeEventListener('scroll', check)
      ro.disconnect()
    }
  }, [files.length])

  const finish = useCallback(() => {
    clearTimeout(selfTimer.current)
    setSelfBusy(false)
    lastSent.current = null
  }, [])
  const send = useCallback(() => {
    if (busy) return
    if (!ready) return
    const message: TrayMessage = { text: text.trim(), files, mode: modeId, model: modelId, web, think }
    lastSent.current = { text, files, mode: modeId }
    setText('')
    setFiles([])
    onSend?.(message)
    if (busyProp === undefined) {
      setSelfBusy(true)
      clearTimeout(selfTimer.current)
      selfTimer.current = setTimeout(finish, 3200 + Math.random() * 900)
    }
    area.current?.focus()
  }, [busy, ready, text, files, modeId, modelId, web, think, onSend, busyProp, finish, setText])
  const stop = useCallback(() => {
    if (!busy) return
    onStop?.()
    clearTimeout(selfTimer.current)
    setSelfBusy(false)
    const b = lastSent.current
    if (b && !text.trim() && !files.length) {
      setText(b.text)
      setFiles(b.files)
    }
    lastSent.current = null
    area.current?.focus()
  }, [busy, onStop, text, files.length, setText])
  useEffect(() => () => clearTimeout(selfTimer.current), [])
  useEffect(() => {
    if (busyProp === false) lastSent.current = null
  }, [busyProp])

  useEffect(() => {
    if (!busy || !think) return
    const t0 = now()
    const paint = () => {
      if (timeEl.current) timeEl.current.textContent = `${((now() - t0) / 1000).toFixed(1)}s`
    }
    paint()
    const id = setInterval(paint, 100)
    return () => clearInterval(id)
  }, [busy, think])

  type Row = { kind: 'mode'; m: TrayMode } | { kind: 'files' } | { kind: 'flag'; id: 'web' | 'think'; label: string; icon: ReactNode; on: boolean }
  const rows = useMemo<Row[]>(() => {
    const all: Row[] = [
      ...modes.map((m) => ({ kind: 'mode' as const, m })),
      { kind: 'files' },
      { kind: 'flag', id: 'web', label: 'Web search', icon: ic.globe, on: web },
      { kind: 'flag', id: 'think', label: 'Extended thinking', icon: ic.bulb, on: think },
    ]
    const q = query.trim().toLowerCase()
    if (!q) return all
    return all.filter((r) => (r.kind === 'mode' ? `${r.m.label} ${r.m.note}` : r.kind === 'files' ? 'files upload attach' : r.label).toLowerCase().includes(q))
  }, [modes, query, web, think])

  const openPanel = () => {
    setMenu(false)
    setQuery('')
    setHi(0)
    setPanel(true)
  }
  const closePanel = (back = true) => {
    setPanel(false)
    if (back) area.current?.focus()
  }
  const choose = (r: Row | undefined) => {
    if (!r) return
    if (r.kind === 'flag') return r.id === 'web' ? setWeb((v) => !v) : setThink((v) => !v)
    closePanel()
    if (r.kind === 'mode') setModeId((id) => (id === r.m.id ? null : r.m.id))
    else fileInput.current?.click()
  }

  const openMenu = () => {
    if (recording) return
    setPanel(false)
    setMhi(Math.max(0, models.findIndex((m) => m.id === modelId)))
    setMenu(true)
  }
  const closeMenu = (back = true) => {
    setMenu(false)
    if (back) area.current?.focus()
  }
  const pick = (i: number) => {
    const m = models[i]
    if (m) setModelId(m.id)
    closeMenu()
  }

  const place = useCallback((el: HTMLElement | null, btn: HTMLElement | null, align: 'start' | 'end') => {
    if (!el || !btn || !root.current) return
    el.style.maxHeight = ''
    const r = btn.getBoundingClientRect(), w = el.offsetWidth, h = el.scrollHeight, G = 6, M = 8
    const floor = root.current.getBoundingClientRect().bottom + G
    const below = innerHeight - M - floor, above = r.top - G - M
    const up = h > below && above > below, room = up ? above : below
    if (h > room) el.style.maxHeight = `${Math.max(120, room)}px`
    const hh = Math.min(h, Math.max(120, room))
    let x = align === 'end' ? r.right - w : r.left + r.width / 2 - 20
    x = Math.max(M, Math.min(innerWidth - w - M, x))
    el.style.left = `${Math.round(x)}px`
    el.style.top = `${Math.round(up ? r.top - G - hh : floor)}px`
    el.dataset.up = up ? '1' : ''
    el.style.transformOrigin = `${Math.round(r.left + r.width / 2 - x)}px ${up ? '100%' : '0'}`
  }, [])
  useLayoutEffect(() => {
    if (!panel && !menu) return
    if (root.current) setScheme(getComputedStyle(root.current).colorScheme)
    const go = () => {
      if (panel) place(panelEl.current, addBtn.current, 'start')
      if (menu) place(menuEl.current, modelBtn.current, 'end')
    }
    go()
    if (panel) queryEl.current?.focus({ preventScroll: true })
    if (menu) menuEl.current?.focus({ preventScroll: true })
    const onScroll = (e: Event) => {
      if (e.target === panelEl.current?.querySelector('.pt-body') || e.target === menuEl.current) return
      go()
    }
    addEventListener('resize', go)
    addEventListener('scroll', onScroll, true)
    const outside = (e: PointerEvent) => {
      const t = e.target as Node
      if (panel && !panelEl.current?.contains(t) && !addBtn.current?.contains(t)) setPanel(false)
      if (menu && !menuEl.current?.contains(t) && !modelBtn.current?.contains(t)) setMenu(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => {
      removeEventListener('resize', go)
      removeEventListener('scroll', onScroll, true)
      document.removeEventListener('pointerdown', outside)
    }
  }, [panel, menu, place, rows.length])

  const startRec = async () => {
    if (busy || recording || !navigator.mediaDevices?.getUserMedia) return
    setPanel(false)
    setMenu(false)
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      return
    }
    const ctx = new AudioContext()
    const an = ctx.createAnalyser()
    an.fftSize = 512
    ctx.createMediaStreamSource(stream).connect(an)
    const rec = new MediaRecorder(stream)
    const st = { stream, rec, chunks: [] as Blob[], ctx, an, t0: now(), raf: 0, levels: [] as number[], keep: false }
    rec.ondataavailable = (e) => e.data.size && st.chunks.push(e.data)
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop())
      void ctx.close()
      if (!st.keep) return
      const secs = Math.max(1, Math.round((now() - st.t0) / 1000))
      const blob = new Blob(st.chunks, { type: rec.mimeType || 'audio/webm' })
      const file = new File([blob], 'Voice note.webm', { type: blob.type })
      attach([{ id: nextId(), name: 'Voice note', size: blob.size, kind: 'voice', file, url: URL.createObjectURL(blob), duration: secs }])
    }
    rec.start()
    recState.current = st
    setRecording(true)
  }
  const stopRec = (keep: boolean) => {
    const st = recState.current
    if (!st) return
    st.keep = keep
    cancelAnimationFrame(st.raf)
    if (st.rec.state !== 'inactive') st.rec.stop()
    recState.current = null
    setRecording(false)
    area.current?.focus()
  }
  useEffect(() => {
    if (!recording) return
    const st = recState.current, cv = recCanvas.current
    if (!st || !cv) return
    const cx = cv.getContext('2d')!, dpr = devicePixelRatio || 1, data = new Uint8Array(st.an.fftSize)
    const cs = getComputedStyle(cv), on = cs.getPropertyValue('--pt-ink-2').trim(), off = cs.getPropertyValue('--pt-ink-4').trim()
    let acc = 0, last = now()
    const tick = (t: number) => {
      acc += t - last
      last = t
      st.an.getByteTimeDomainData(data)
      let peak = 0
      for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128)
      while (acc > 70) {
        acc -= 70
        st.levels.push(Math.min(1, 0.08 + peak * 1.6))
      }
      const s = (t - st.t0) / 1000
      if (recTime.current) recTime.current.textContent = `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
      const W = cv.clientWidth, H = cv.clientHeight
      if (cv.width !== W * dpr) cv.width = W * dpr
      if (cv.height !== H * dpr) cv.height = H * dpr
      cx.setTransform(dpr, 0, 0, dpr, 0, 0)
      cx.clearRect(0, 0, W, H)
      const slots = Math.floor(W / 4)
      for (let i = 0; i < slots; i++) {
        const v = st.levels[st.levels.length - slots + i], x = i * 4 + 0.5
        if (v === undefined) {
          cx.fillStyle = off
          cx.fillRect(x, H / 2 - 0.5, 1.5, 1)
          continue
        }
        const h = Math.max(1, Math.round(v * H))
        cx.fillStyle = on
        cx.fillRect(x, Math.round((H - h) / 2), 1.5, h)
      }
      st.raf = requestAnimationFrame(tick)
    }
    st.raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(st.raf)
  }, [recording])
  useEffect(() => () => recState.current?.stream.getTracks().forEach((t) => t.stop()), [])

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const inside = root.current?.contains(document.activeElement) || panel || menu
      if (!inside) return
      const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase()
      if (e.key === 'Escape' && recording) {
        e.preventDefault()
        stopRec(false)
      } else if (e.key === 'Escape' && busy && !panel && !menu) {
        e.preventDefault()
        stop()
      } else if (mod && !e.shiftKey && k === 'u') {
        e.preventDefault()
        fileInput.current?.click()
      } else if (mod && !e.shiftKey && k === '/') {
        e.preventDefault()
        if (menu) closeMenu()
        else openMenu()
      } else if (voice && mod && e.shiftKey && k === 'v') {
        e.preventDefault()
        if (recording) stopRec(true)
        else void startRec()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  const onAreaKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (recording) {
      if (e.key === 'Enter') {
        e.preventDefault()
        stopRec(true)
      }
      return
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send()
    } else if (e.key === '/' && !text && !panel) {
      e.preventDefault()
      openPanel()
    } else if (e.key === 'ArrowUp' && files.length) {
      const el = e.currentTarget
      if (!el.value.slice(0, el.selectionStart).includes('\n')) {
        e.preventDefault()
        const pills = cardsEl.current?.querySelectorAll<HTMLElement>('.pt-card')
        pills?.[pills.length - 1]?.focus()
      }
    }
  }
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const fl = [...e.clipboardData.files]
    if (fl.length) {
      e.preventDefault()
      attach(fl.map(fromFile))
      return
    }
    const t = e.clipboardData.getData('text/plain')
    const lines = t.split(/\r\n|\r|\n/).length
    if (t.length > PASTE_CHARS || lines > PASTE_LINES) {
      e.preventDefault()
      attach([{ id: nextId(), name: `Pasted text · ${lines.toLocaleString()} line${lines === 1 ? '' : 's'}`, size: new Blob([t]).size, kind: 'paste', text: t }])
    }
  }

  useImperativeHandle(ref, () => ({
    type: (t) => setText((v) => v + t),
    attach,
    mode: (id) => setModeId(id),
    send,
    stop,
    focus: () => area.current?.focus(),
  }), [attach, send, stop, setText, setModeId])

  const [tip, setTip] = useState<{ label: string; keys?: string; x: number; y: number } | null>(null)
  const tipT = useRef<ReturnType<typeof setTimeout>>(undefined)
  const warm = useRef(0)
  const onTipOver = (e: ReactPointerEvent<HTMLElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]')
    if (!el || el.contains(e.relatedTarget as Node) || e.pointerType === 'touch' || panel || menu) return
    const show = () => {
      const r = el.getBoundingClientRect()
      if (root.current) setScheme(getComputedStyle(root.current).colorScheme)
      setTip({ label: el.dataset.tip!, keys: el.dataset.keys, x: r.left + r.width / 2, y: r.top - 8 })
    }
    clearTimeout(tipT.current)
    if (now() < warm.current) show()
    else tipT.current = setTimeout(show, 550)
  }
  const onTipOut = (e: ReactPointerEvent<HTMLElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]')
    if (!el || el.contains(e.relatedTarget as Node)) return
    clearTimeout(tipT.current)
    setTip((t) => {
      if (t) warm.current = now() + 350
      return null
    })
  }
  const hideTip = () => {
    clearTimeout(tipT.current)
    setTip(null)
  }

  const pop = (node: ReactNode) => (typeof document === 'undefined' ? null : createPortal(<div className="pt-root pt-pop" style={{ colorScheme: scheme || undefined }}>{node}</div>, document.body))
  const ext = (f: TrayFile) => extOf(f.name)
  const meta = (f: TrayFile) => (f.kind === 'voice' ? 'Voice' : f.kind === 'paste' ? 'Pasted text' : f.kind === 'image' ? ext(f).toUpperCase() : TYPE[ext(f)]?.[0] ?? (ext(f).toUpperCase() || 'File'))
  const tint = (f: TrayFile) => (f.kind === 'voice' ? 'var(--pt-ink-2)' : f.kind === 'image' ? 'var(--pt-ink-3)' : f.kind === 'paste' ? 'var(--pt-t-doc)' : `var(--pt-t-${TYPE[ext(f)]?.[1] ?? 'zip'})`)
  const showCount = n >= limit * 0.9
  const left = limit - n
  const groups = models.reduce<number[]>((acc, m, i) => (i > 0 && m.group !== models[i - 1].group ? [...acc, i] : acc), [])

  return (
    <div
      ref={root}
      className="pt-root"
      data-on={focused || panel || menu || recording ? '' : undefined}
      data-files={files.length ? '' : undefined}
      data-busy={busy ? '' : undefined}
      data-state={left < 0 ? 'over' : left <= limit * 0.02 ? 'warn' : undefined}
      data-dragging={dragging ? '' : undefined}
      onPointerOver={onTipOver}
      onPointerOut={onTipOut}
      onPointerDownCapture={hideTip}
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        dragN.current++
        setDragging(true)
      }}
      onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDragLeave={() => {
        if (--dragN.current <= 0) {
          dragN.current = 0
          setDragging(false)
        }
      }}
      onDrop={(e) => {
        e.preventDefault()
        dragN.current = 0
        setDragging(false)
        attach([...e.dataTransfer.files].map(fromFile))
        area.current?.focus()
      }}
    >
      <style>{CSS}</style>
      <div className="pt-tray">
        <div className="pt-shelf" data-open={files.length ? '' : undefined}>
          <div>
            <div ref={cardsEl} className="pt-cards" data-more={more ? '' : undefined} role="list" aria-label="Attachments">
              {files.map((f) => (
                <div
                  key={f.id}
                  data-id={f.id}
                  className="pt-card"
                  tabIndex={0}
                  role="listitem"
                  aria-label={`${f.name}, ${meta(f)}, ${f.kind === 'voice' ? `${f.duration ?? 0}s` : size(f.size)}`}
                  data-loading={f.loading ? '' : undefined}
                  style={{ '--tc': tint(f) } as CSSProperties}
                  onKeyDown={(e) => {
                    const el = e.currentTarget
                    if (e.key === 'Backspace' || e.key === 'Delete') {
                      e.preventDefault()
                      remove(f.id, true)
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault()
                      ;(el.nextElementSibling as HTMLElement | null)?.focus()
                    } else if (e.key === 'ArrowLeft') {
                      e.preventDefault()
                      ;(el.previousElementSibling as HTMLElement | null)?.focus()
                    } else if (e.key === 'ArrowDown' || e.key === 'Escape') {
                      e.preventDefault()
                      area.current?.focus()
                    }
                  }}
                >
                  <span className={`pt-thumb${f.kind === 'image' ? ' pic' : f.kind === 'voice' ? ' voice' : ''}`}>
                    {f.kind === 'image' ? f.url ? (
                      <img src={f.url} alt="" />
                    ) : <span className="pt-pv" /> : f.kind === 'voice' ? <Bars levels={[0.3, 0.6, 0.9, 0.5, 0.75, 0.4, 0.8]} /> : <Page label={f.kind === 'paste' ? 'TXT' : (ext(f).slice(0, 4) || 'file').toUpperCase()} />}
                  </span>
                  <span className="pt-nm">{f.name}</span>
                  <button type="button" className="pt-del" tabIndex={-1} aria-label={`Remove ${f.name}`} onMouseDown={(e) => e.preventDefault()} onClick={() => remove(f.id)} data-tip={'Remove'}>
                    {ic.x12}
                  </button>
                  <span className="pt-up" />
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="pt-sheet">
          <div ref={scroller} className="pt-scroll" data-clip={clip ? '' : undefined} onMouseDown={(e) => {
            if (e.target !== e.currentTarget) return
            e.preventDefault()
            area.current?.focus()
          }}>
            {!text && !recording && (
              <span className="pt-ph" aria-hidden="true">
                {mode?.placeholder ?? placeholder}
                {!mode && (
                  <span className="pt-hint">
                    , or type <b>/</b> for actions
                  </span>
                )}
              </span>
            )}
            <textarea
              ref={area}
              className="pt-ed"
              rows={2}
              value={text}
              aria-label="Message"
              placeholder=""
              spellCheck={false}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onAreaKey}
              onPaste={onPaste}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
            />
          </div>
          <div className="pt-bar" onMouseDown={(e) => {
            if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains('pt-fill')) return
            e.preventDefault()
            area.current?.focus()
          }}>
            <button ref={addBtn} type="button" className="pt-tb" aria-label="Modes, files and options" aria-haspopup="dialog" aria-expanded={panel} onMouseDown={(e) => e.preventDefault()} onClick={() => (panel ? closePanel() : openPanel())} data-tip={'Add'} data-keys={'/'}>
              {ic.plus}
            </button>
            {voice && (
              <button type="button" className="pt-tb" data-live={recording ? '' : undefined} aria-label="Record a voice note" onMouseDown={(e) => e.preventDefault()} onClick={() => (recording ? stopRec(true) : void startRec())} data-tip={'Voice note'} data-keys={'⌘⇧V'}>
                {ic.mic}
              </button>
            )}
            {mode && (
              <button type="button" className="pt-tb pt-txt pt-mode" style={{ '--mc': mode.color } as CSSProperties} aria-label={`${mode.label} mode, click to clear`} onMouseDown={(e) => e.preventDefault()} onClick={() => setModeId(null)} data-tip={'Clear mode'}>
                {mode.icon}
                <span className="pt-ml">{mode.label}</span>
                <span className="pt-x">{ic.x12}</span>
              </button>
            )}
            {web && (
              <button type="button" className="pt-tb pt-flag" aria-label="Web search on, click to turn off" onMouseDown={(e) => e.preventDefault()} onClick={() => setWeb(false)} data-tip={'Web search is on'}>
                {ic.globe}
              </button>
            )}
            {think && (
              <button type="button" className="pt-tb pt-flag" aria-label="Extended thinking on, click to turn off" onMouseDown={(e) => e.preventDefault()} onClick={() => setThink(false)} data-tip={'Extended thinking is on'}>
                {ic.bulb}
              </button>
            )}
            <span className="pt-fill" />
            <span className="pt-count" data-show={showCount ? '' : undefined} aria-live="polite">
              {showCount ? (left < 0 ? `${(-left).toLocaleString()} over` : `${left.toLocaleString()} left`) : ''}
            </span>
            {model && (
              <button ref={modelBtn} type="button" className="pt-tb pt-txt pt-model" aria-label={`Model: ${model.name}`} aria-haspopup="listbox" aria-expanded={menu} onMouseDown={(e) => e.preventDefault()} onClick={() => (menu ? closeMenu() : openMenu())} data-tip={'Model'} data-keys={'⌘/'}>
                {model.icon && <span className="pt-bm">{model.icon}</span>}
                <span className="pt-mn">{model.short ?? model.name}</span>
                <span className="pt-cv">{ic.cv}</span>
              </button>
            )}
            <button
              type="button"
              className="pt-send"
              data-ready={!busy && ready ? '' : undefined}
              data-busy={busy ? '' : undefined}
              aria-label={busy ? 'Stop' : 'Send'}
              aria-disabled={!(busy || ready)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => (busy ? stop() : send())}
              data-tip={busy ? 'Stop' : 'Send'} data-keys={busy ? 'esc' : '↵'}
            >
              <span className="pt-g" data-off={busy ? '' : undefined}>{ic.up}</span>
              <span className="pt-g" data-off={busy ? undefined : ''}>{ic.stop}</span>
            </button>
            {recording && (
              <div className="pt-rec">
                <span className="pt-rdot" />
                <span ref={recTime} className="pt-rt">0:00</span>
                <canvas ref={recCanvas} />
                <button type="button" className="pt-tb" aria-label="Discard" onMouseDown={(e) => e.preventDefault()} onClick={() => stopRec(false)} data-tip={'Discard'} data-keys={'esc'}>
                  {ic.trash}
                </button>
                <button type="button" className="pt-send" data-ready="" aria-label="Attach voice note" onMouseDown={(e) => e.preventDefault()} onClick={() => stopRec(true)} data-tip={'Attach'} data-keys={'↵'}>
                  <span className="pt-g">{ic.check}</span>
                </button>
              </div>
            )}
          </div>
          <div className="pt-drop" aria-hidden="true">
            {ic.drop}
            <b>Drop to attach</b>
            <span>Images, PDFs, documents and sheets</span>
          </div>
        </div>

        <div className="pt-think" aria-live="polite">
          <div>
            <div className="pt-tline">
              {busy && (
                <>
                  <Glyph />
                  <span className="pt-tx">
                    <span className="pt-v">{model?.short ?? model?.name}</span>
                    <span className="pt-shim">is thinking</span>
                    {think && (
                      <span className="pt-time">
                        <span className="pt-sep" />
                        <span ref={timeEl} className="pt-sec">0.0s</span>
                      </span>
                    )}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
      <input ref={fileInput} type="file" multiple hidden onChange={(e) => {
        attach([...(e.target.files ?? [])].map(fromFile))
        e.target.value = ''
        area.current?.focus()
      }} />

      {panel && pop(
        <div ref={panelEl} className="pt-panel" role="dialog" aria-label="Add to message">
          <label className="pt-field">
            <span>{ic.search}</span>
            <input
              ref={queryEl}
              type="search"
              value={query}
              placeholder="Search here…"
              autoComplete="off"
              spellCheck={false}
              aria-label="Search actions"
              onChange={(e) => {
                setQuery(e.target.value)
                setHi(0)
              }}
              onKeyDown={(e) => {
                const len = rows.length
                if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && len) {
                  e.preventDefault()
                  setHi((h) => (h + (e.key === 'ArrowDown' ? 1 : -1) + len) % len)
                } else if (e.key === 'Enter') {
                  e.preventDefault()
                  choose(rows[hi])
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  closePanel()
                }
              }}
            />
          </label>
          <div className="pt-body" role="listbox">
            {rows.length === 0 && <div className="pt-empty">No results for “{query}”</div>}
            {rows.map((r, i) => {
              const sep = !query && r.kind === 'files'
              const key = r.kind === 'mode' ? r.m.id : r.kind === 'flag' ? r.id : 'files'
              const common = {
                className: `pt-row${r.kind === 'mode' ? ' mode' : ''}`,
                'data-hi': i === hi ? '' : undefined,
                onMouseDown: (e: ReactMouseEvent) => e.preventDefault(),
                onPointerMove: () => i !== hi && setHi(i),
                onClick: () => choose(r),
              }
              return (
                <div key={key} style={{ display: 'contents' }}>
                  {sep && <div className="pt-sepl" />}
                  {r.kind === 'mode' ? (
                    <button type="button" {...common} role="option" aria-selected={i === hi} style={{ '--mc': r.m.color } as CSSProperties}>
                      {r.m.icon}
                      <span className="pt-lb">{r.m.label}</span>
                      <span className="pt-ds">{r.m.note}</span>
                      <span className="pt-r">{modeId === r.m.id && <span className="pt-ck">{ic.check}</span>}</span>
                    </button>
                  ) : r.kind === 'files' ? (
                    <button type="button" {...common} role="option" aria-selected={i === hi}>
                      {ic.clip}
                      <span className="pt-lb">Files</span>
                      <span className="pt-r"><span className="pt-k">⌘U</span></span>
                    </button>
                  ) : (
                    <button type="button" {...common} role="switch" aria-checked={r.on}>
                      {r.icon}
                      <span className="pt-lb">{r.label}</span>
                      <span className="pt-r"><span className="pt-sw" data-on={r.on ? '' : undefined} /></span>
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>,
      )}

      {menu && pop(
        <div
          ref={menuEl}
          className="pt-menu"
          role="listbox"
          aria-label="Model"
          tabIndex={-1}
          aria-activedescendant={`pt-mo-${models[mhi]?.id}`}
          onKeyDown={(e) => {
            const len = models.length
            const go = (f: () => void) => {
              e.preventDefault()
              f()
            }
            if (e.key === 'ArrowDown') go(() => setMhi((h) => (h + 1) % len))
            else if (e.key === 'ArrowUp') go(() => setMhi((h) => (h - 1 + len) % len))
            else if (e.key === 'Home') go(() => setMhi(0))
            else if (e.key === 'End') go(() => setMhi(len - 1))
            else if (e.key === 'Enter' || e.key === ' ') go(() => pick(mhi))
            else if (e.key === 'Escape' || e.key === 'Tab') go(() => {
              e.stopPropagation()
              closeMenu()
            })
            else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
              clearTimeout(typed.current.t)
              typed.current.s += e.key.toLowerCase()
              typed.current.t = setTimeout(() => (typed.current.s = ''), 600)
              const j = models.findIndex((m) => m.name.toLowerCase().split(/[\s-]/).some((w) => w.startsWith(typed.current.s)))
              if (j >= 0) setMhi(j)
            }
          }}
        >
          {models.map((m, i) => (
            <div key={m.id} style={{ display: 'contents' }}>
              {groups.includes(i) && <div className="pt-sepl" role="separator" />}
              <div id={`pt-mo-${m.id}`} className="pt-mi" role="option" aria-selected={m.id === modelId} data-hi={i === mhi ? '' : undefined} onPointerMove={() => i !== mhi && setMhi(i)} onClick={() => pick(i)}>
                {m.icon && <span className="pt-bm">{m.icon}</span>}
                <span className="pt-nm2">{m.name}</span>
                <span className="pt-r"><span className="pt-ck">{ic.check}</span></span>
              </div>
            </div>
          ))}
        </div>,
      )}

      {tip && pop(
        <div className="pt-tip" style={{ left: tip.x, top: tip.y }} role="tooltip">
          <span>{tip.label}</span>
          {tip.keys && <span className="pt-k">{tip.keys}</span>}
        </div>,
      )}
    </div>
  )
}

const CSS = `
.pt-root{
  --pt-accent:light-dark(#3d6dff,#5b8cff);
  --pt-tray:light-dark(#f5f5f5,#111111); --pt-tray-edge:light-dark(rgb(0 0 0/.05),rgb(255 255 255/.06));
  --pt-sheet:light-dark(#ffffff,#191919); --pt-raised:light-dark(#ffffff,#222222);
  --pt-edge:light-dark(rgb(0 0 0/.08),rgb(0 0 0/.6)); --pt-edge-2:light-dark(rgb(0 0 0/.16),rgb(255 255 255/.16)); --pt-rule:light-dark(rgb(0 0 0/.06),rgb(255 255 255/.07));
  --pt-lift:light-dark(0 1px 1px -1px rgb(0 0 0/.1),0 1px 2px rgb(0 0 0/.3)); --pt-inner:inset 0 0 0 .5px light-dark(transparent,rgb(255 255 255/.07));
  --pt-ink-1:light-dark(rgb(0 0 0/.875),rgb(255 255 255/.93)); --pt-ink-2:light-dark(rgb(0 0 0/.608),rgb(255 255 255/.685)); --pt-ink-3:light-dark(rgb(0 0 0/.447),rgb(255 255 255/.46)); --pt-ink-4:light-dark(rgb(0 0 0/.267),rgb(255 255 255/.3));
  --pt-hover:light-dark(rgb(0 0 0/.06),rgb(255 255 255/.07)); --pt-press:light-dark(rgb(0 0 0/.09),rgb(255 255 255/.11)); --pt-well:light-dark(#f0f0f0,#262626);
  --pt-track:light-dark(rgb(0 0 0/.063),rgb(255 255 255/.105)); --pt-track-hi:light-dark(rgb(0 0 0/.09),rgb(255 255 255/.134));
  --pt-solid:light-dark(#171717,#ededed); --pt-solid-ink:light-dark(#ffffff,#111111); --pt-solid-hover:light-dark(#2e2e2e,#ffffff);
  --pt-ring:color-mix(in srgb,var(--pt-accent) 10%,transparent);
  --pt-warn:light-dark(#b97300,#e0a03a); --pt-danger:light-dark(#df3f45,#f0646a);
  --pt-t-pdf:light-dark(#d24a35,#ef8a75); --pt-t-doc:var(--pt-accent); --pt-t-sheet:light-dark(#24935d,#5fd39a); --pt-t-code:light-dark(#7d4fd0,#b593f0); --pt-t-zip:light-dark(#6c6c75,#a4a4ac);
  --pt-menu-shadow:0 0 0 .5px light-dark(rgb(0 0 0/.08),rgb(0 0 0/.7)),0 8px 40px light-dark(rgb(0 0 0/.05),rgb(0 0 0/.45)),0 12px 32px -16px light-dark(rgb(0 0 0/.15),rgb(0 0 0/.6));
  --pt-m-plan:light-dark(#1f8fe5,#52a9f2); --pt-m-debug:light-dark(#e5484d,#f2777b); --pt-m-multi:light-dark(#6550d8,#9584f2); --pt-m-ask:light-dark(#12a37f,#3cc79f);
  --pt-pad:16px; --pt-ease:cubic-bezier(0,0,.2,1); --pt-pop:cubic-bezier(.4,0,.2,1); --pt-out:cubic-bezier(.16,1,.3,1);
  font-size:13px; line-height:1.45; font-weight:400; font-feature-settings:"calt","case","ss03","cv11"; -webkit-font-smoothing:antialiased; color:var(--pt-ink-1);
}
.pt-root:not(.pt-pop){position:relative;width:100%;container-type:inline-size}
:where(.dark) .pt-root{color-scheme:dark}
:where(.pt-root) *{box-sizing:border-box}
:where(.pt-root) :where(button,input,textarea){font:inherit;color:inherit;background:none;border:0;margin:0;padding:0;outline:none}
:where(.pt-root) :where(button){cursor:pointer;-webkit-tap-highlight-color:transparent}
.pt-root button:focus-visible{box-shadow:0 0 0 2px var(--pt-sheet),0 0 0 3.5px var(--pt-accent)}
:where(.pt-root) :where(svg){display:block;flex:none}
.pt-k{color:var(--pt-ink-4);font-size:12px;letter-spacing:.02em;font-variant-numeric:tabular-nums}

.pt-tray{position:relative;border-radius:20px;background:var(--pt-tray);box-shadow:inset 0 0 0 .5px var(--pt-tray-edge);padding:4px;transition:border-radius .24s var(--pt-out)}
.pt-root[data-files] .pt-tray{border-top-left-radius:14px;border-top-right-radius:14px}
.pt-shelf{display:grid;grid-template-rows:0fr;transition:grid-template-rows .24s var(--pt-out)}
.pt-shelf[data-open]{grid-template-rows:1fr}
.pt-shelf>div{min-height:0;overflow:hidden}
.pt-cards{display:flex;gap:4px;padding:0 0 4px;overflow-x:auto;scrollbar-width:none}
.pt-cards::-webkit-scrollbar{display:none}
.pt-cards[data-more]{mask-image:linear-gradient(90deg,#000 calc(100% - 40px),transparent)}
.pt-card{flex:none;position:relative;display:flex;align-items:center;gap:7px;height:32px;padding:0 4px 0 8px;border-radius:10px;background:var(--pt-sheet);box-shadow:inset 0 0 0 .5px var(--pt-edge),var(--pt-lift),var(--pt-inner);max-width:224px;outline:none;overflow:hidden;cursor:default;transition:box-shadow .12s var(--pt-ease);animation:pt-in .2s var(--pt-out)}
.pt-card:hover{box-shadow:inset 0 0 0 .5px var(--pt-edge-2),var(--pt-lift),var(--pt-inner)}
.pt-card:focus-visible{box-shadow:inset 0 0 0 1px var(--pt-accent),0 0 0 3px var(--pt-ring)}
@keyframes pt-in{from{opacity:0;transform:translateY(4px)}}
.pt-thumb{position:relative;width:16px;height:18px;flex:none;display:grid;place-items:center;color:var(--tc);transition:opacity .2s}
.pt-thumb.pic,.pt-thumb.voice{width:18px;height:18px;border-radius:5px;overflow:hidden;background:var(--pt-well)}
.pt-thumb.voice{color:var(--pt-ink-2)}
.pt-thumb img,.pt-thumb .pt-pv{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.pt-thumb.pic::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 .5px var(--pt-edge-2)}
.pt-pg{fill:var(--pt-raised);stroke:var(--pt-edge-2)}
.pt-fd{fill:none;stroke:var(--pt-edge-2)}
.pt-tag text{font-size:4.6px;font-weight:700;letter-spacing:.02em}
.pt-nm{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;line-height:20px;font-weight:500;letter-spacing:-.006em}
.pt-del{flex:none;width:22px;height:22px;border-radius:6px;display:grid;place-items:center;color:var(--pt-ink-3);transition:background-color .12s var(--pt-ease),color .12s var(--pt-ease)}
.pt-del:hover{background:var(--pt-hover);color:var(--pt-ink-1)}
.pt-del:active{background:var(--pt-press)}
.pt-card[data-loading] .pt-thumb{opacity:.45}
.pt-up{position:absolute;left:0;bottom:0;height:1.5px;width:100%;background:var(--pt-accent);opacity:0;transform-origin:left}
.pt-card[data-loading] .pt-up{opacity:.8;animation:pt-load 1.4s var(--pt-ease) infinite}
@keyframes pt-load{0%{transform:scaleX(0)}70%{transform:scaleX(.9)}100%{transform:scaleX(.96)}}

.pt-sheet{position:relative;border-radius:16px;background:var(--pt-sheet);box-shadow:0 0 0 .5px var(--pt-edge),var(--pt-lift),var(--pt-inner);transition:box-shadow .15s var(--pt-ease)}
.pt-root[data-on] .pt-sheet{box-shadow:0 0 0 .5px var(--pt-edge-2),var(--pt-lift),var(--pt-inner)}
.pt-root[data-state=warn] .pt-sheet{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--pt-warn) 55%,transparent),var(--pt-lift)}
.pt-root[data-state=over] .pt-sheet{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--pt-danger) 60%,transparent),var(--pt-lift)}
.pt-scroll{position:relative;padding:14px var(--pt-pad) 6px}
.pt-scroll[data-clip]{mask-image:linear-gradient(180deg,transparent,#000 12px,#000 calc(100% - 8px),transparent)}
.pt-ed{display:block;width:100%;resize:none;overflow-y:auto;scrollbar-width:none;font-size:13.5px;line-height:22px;letter-spacing:-.018em;caret-color:var(--pt-accent);min-height:44px}
.pt-ed::-webkit-scrollbar{display:none}
.pt-ph{position:absolute;left:var(--pt-pad);top:14px;font-size:13.5px;line-height:22px;letter-spacing:-.018em;color:var(--pt-ink-4);pointer-events:none;white-space:nowrap}
.pt-ph b{font-weight:500;color:var(--pt-ink-3)}

.pt-bar{position:relative;display:flex;align-items:center;gap:4px;height:48px;padding:0 10px}
.pt-tb{height:28px;min-width:28px;border-radius:6px;display:flex;align-items:center;justify-content:center;gap:6px;flex:none;color:var(--pt-ink-3);transition:background-color .15s var(--pt-ease),color .15s var(--pt-ease)}
.pt-tb:hover,.pt-tb[aria-expanded=true]{background:var(--pt-hover);color:var(--pt-ink-1)}
.pt-tb:active{background:var(--pt-press)}
.pt-tb[data-live]{color:var(--pt-danger)}
.pt-txt{padding:0 6px 0 8px;font-size:13px;line-height:20px;font-weight:500;letter-spacing:-.006em;color:var(--pt-ink-2);white-space:nowrap}
.pt-txt:hover,.pt-txt[aria-expanded=true]{color:var(--pt-ink-1)}
.pt-bm{display:grid;place-items:center;width:16px;height:16px;flex:none}
.pt-cv{color:var(--pt-ink-4);transition:transform .18s var(--pt-out),color .12s}
.pt-tb[aria-expanded=true] .pt-cv{transform:rotate(180deg);color:var(--pt-ink-3)}
.pt-model{flex:0 1 auto;min-width:28px;padding:0 8px 0 10px}
.pt-mn{min-width:0;overflow:hidden;text-overflow:ellipsis}
.pt-mode{gap:7px;padding:0 8px;color:var(--pt-ink-1);animation:pt-fade .16s var(--pt-ease)}
.pt-mode>svg:first-child{color:var(--mc)}
.pt-x{color:var(--pt-ink-4);margin:0 -2px 0 -1px;opacity:0;width:0;overflow:hidden;transition:opacity .12s,width .14s var(--pt-out)}
.pt-mode:hover .pt-x{opacity:1;width:12px}
.pt-flag,.pt-flag:hover{color:var(--pt-accent)}
.pt-flag{animation:pt-pop .12s var(--pt-out)}
@keyframes pt-pop{from{opacity:0;transform:scale(.8)}}
@keyframes pt-fade{from{opacity:0}}
.pt-fill{flex:1;align-self:stretch}
.pt-count{font-size:12px;color:var(--pt-ink-4);padding:0 6px;white-space:nowrap;font-variant-numeric:tabular-nums}
.pt-count:not([data-show]){padding:0}
.pt-root[data-state=warn] .pt-count{color:var(--pt-warn)}
.pt-root[data-state=over] .pt-count{color:var(--pt-danger)}
.pt-send{position:relative;width:28px;height:28px;margin-left:4px;border-radius:6px;display:grid;place-items:center;flex:none;background:var(--pt-well);color:var(--pt-ink-4);cursor:default;transition:background-color .15s var(--pt-ease),color .15s var(--pt-ease),transform .12s var(--pt-ease)}
.pt-send[data-ready],.pt-send[data-busy]{background:var(--pt-solid);color:var(--pt-solid-ink);cursor:pointer}
.pt-send[data-ready]:hover,.pt-send[data-busy]:hover{background:var(--pt-solid-hover)}
.pt-send[data-ready]:active,.pt-send[data-busy]:active{transform:scale(.94)}
.pt-g{grid-area:1/1;display:grid;transition:opacity .14s var(--pt-ease),transform .2s var(--pt-out)}
.pt-g[data-off]{opacity:0;transform:scale(.5)}

.pt-rec{position:absolute;inset:0 1px 1px;display:flex;align-items:center;gap:12px;padding:0 8px 0 var(--pt-pad);background:var(--pt-sheet);border-radius:0 0 16px 16px;animation:pt-fade .14s var(--pt-ease);z-index:3}
.pt-rt{font-size:13px;font-weight:500;min-width:32px;font-variant-numeric:tabular-nums}
.pt-rec canvas{flex:1;min-width:0;height:20px}
.pt-rec .pt-send{margin-left:0}
.pt-rdot{width:7px;height:7px;border-radius:50%;background:var(--pt-danger);flex:none;animation:pt-beat 1.6s var(--pt-ease) infinite}
@keyframes pt-beat{50%{opacity:.3}}

.pt-drop{position:absolute;inset:0;border-radius:inherit;background:var(--pt-sheet);display:grid;place-content:center;justify-items:center;gap:2px;z-index:6;opacity:0;pointer-events:none;transition:opacity .12s var(--pt-ease);box-shadow:inset 0 0 0 1px var(--pt-accent)}
.pt-drop svg{color:var(--pt-accent);margin-bottom:8px}
.pt-drop b{font-weight:500;font-size:13.5px;letter-spacing:-.006em}
.pt-drop span{font-size:12.5px;color:var(--pt-ink-3)}
.pt-root[data-dragging] .pt-drop{opacity:1}

.pt-think{display:grid;grid-template-rows:0fr;transition:grid-template-rows .24s var(--pt-out)}
.pt-root[data-busy] .pt-think{grid-template-rows:1fr}
.pt-think>div{min-height:0;overflow:hidden}
.pt-tline{display:flex;align-items:center;gap:10px;height:36px;padding:0 6px 0 17px;font-size:12.5px;font-weight:450;color:var(--pt-ink-3);opacity:0;transition:opacity .12s var(--pt-ease)}
.pt-root[data-busy] .pt-tline{opacity:1;transition:opacity .2s var(--pt-ease) .08s}
.pt-tx{display:flex;align-items:center;gap:5px;min-width:0;white-space:nowrap;overflow:hidden}
.pt-v{color:var(--pt-ink-2);font-weight:500}
.pt-shim{background:linear-gradient(90deg,var(--pt-ink-3) 0%,var(--pt-ink-3) 40%,var(--pt-ink-1) 50%,var(--pt-ink-3) 60%,var(--pt-ink-3) 100%);background-size:250% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:pt-shim 2.2s linear infinite}
@keyframes pt-shim{from{background-position:100% 0}to{background-position:-150% 0}}
.pt-time{display:inline-flex;align-items:center;gap:5px}
.pt-sep{width:2px;height:2px;border-radius:50%;background:var(--pt-ink-4);flex:none}
.pt-sec{font-variant-numeric:proportional-nums;letter-spacing:-.01em}
.pt-mark{display:grid;grid-template-columns:repeat(5,1.5px);grid-auto-rows:1.5px;gap:1.5px;flex:none;width:13.5px;color:var(--pt-ink-1)}
.pt-mark i{border-radius:.4px;background:currentColor;opacity:0}
.pt-mark i.s{opacity:.14;animation:pt-wave 1.4s cubic-bezier(.45,0,.55,1) infinite;animation-delay:var(--d)}
@keyframes pt-wave{0%,100%{opacity:.14}22%{opacity:.85}48%{opacity:.14}}

.pt-pop{position:fixed;inset:0 auto auto 0;z-index:50;width:0;height:0}
.pt-panel,.pt-menu{position:fixed;left:0;top:0;border-radius:12px;background:var(--pt-raised);box-shadow:var(--pt-menu-shadow),var(--pt-inner);padding:4px;animation:pt-open .2s var(--pt-pop)}
.pt-panel[data-up="1"],.pt-menu[data-up="1"]{animation-name:pt-open-up}
@keyframes pt-open{from{opacity:0;transform:translateY(-2px) scale(.95)}}
@keyframes pt-open-up{from{opacity:0;transform:translateY(2px) scale(.95)}}
.pt-panel{width:min(348px,calc(100vw - 16px));overflow:hidden}
.pt-menu{width:224px;border-radius:10px;overflow-y:auto;scrollbar-width:none;outline:none}
.pt-sepl{height:.5px;background:var(--pt-rule);margin:4px -4px}
.pt-field{position:relative;display:flex;align-items:center;height:36px}
.pt-field>span{position:absolute;left:8px;top:50%;transform:translateY(-50%);display:grid;color:var(--pt-ink-3);pointer-events:none}
.pt-field input{flex:1;min-width:0;height:100%;padding:0 8px 0 32px;font-size:13px;font-weight:450;letter-spacing:-.006em;color:var(--pt-ink-1)}
.pt-field input::placeholder{color:var(--pt-ink-4)}
.pt-field input::-webkit-search-cancel-button{display:none}
.pt-body{max-height:min(340px,60vh);overflow-y:auto;scrollbar-width:none;margin:0 -4px -4px;padding:0 4px 4px}
.pt-row{display:flex;align-items:center;width:100%;height:32px;padding:0 8px;gap:8px;border-radius:8px;font-size:13px;line-height:20px;font-weight:450;letter-spacing:-.006em;text-align:left;color:var(--pt-ink-1);user-select:none;transition:background-color .06s}
.pt-row>svg{color:var(--pt-ink-3)}
.pt-row.mode>svg{color:var(--mc)}
.pt-row[data-hi]{background:var(--pt-hover)}
.pt-row[data-hi]:not(.mode)>svg,.pt-row[data-hi] .pt-r{color:var(--pt-ink-2)}
.pt-row:active{background:var(--pt-press)}
.pt-lb{flex:none;white-space:nowrap}
.pt-ds{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--pt-ink-3);margin-left:2px}
.pt-r{margin-left:auto;display:flex;align-items:center;gap:6px;color:var(--pt-ink-4);flex:none}
.pt-ck{color:var(--pt-ink-1)}
.pt-empty{display:grid;place-items:center;height:64px;font-size:13px;color:var(--pt-ink-4)}
.pt-sw{position:relative;width:24px;height:16px;border-radius:999px;background:var(--pt-track);flex:none;transition:background-color .15s var(--pt-ease)}
.pt-row[data-hi] .pt-sw:not([data-on]){background:var(--pt-track-hi)}
.pt-sw::after{content:"";position:absolute;left:2px;top:2px;width:12px;height:12px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgb(0 0 0/.18),0 0 0 .5px rgb(0 0 0/.06);transition:transform .15s var(--pt-ease)}
.pt-sw[data-on]{background:var(--pt-accent)}
.pt-sw[data-on]::after{transform:translateX(8px)}
.pt-mi{display:flex;align-items:center;gap:8px;width:100%;height:28px;padding:0 6px 0 8px;border-radius:6px;font-size:13px;line-height:20px;font-weight:450;letter-spacing:-.006em;user-select:none;cursor:default}
.pt-nm2{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pt-mi .pt-ck{opacity:0}
.pt-mi[aria-selected=true] .pt-ck{opacity:1}
.pt-mi[data-hi]{background:var(--pt-hover)}
.pt-mi:active{background:var(--pt-press)}
.pt-tip{position:fixed;transform:translate(-50%,-100%);display:flex;align-items:center;gap:8px;height:28px;padding:0 10px;border-radius:8px;background:light-dark(#222,#2a2a2a);box-shadow:inset 0 0 0 .5px rgb(255 255 255/.08);color:rgb(255 255 255/.93);font-size:12px;line-height:16px;font-weight:500;white-space:nowrap;pointer-events:none;animation:pt-fade .08s}
.pt-tip .pt-k{color:rgb(255 255 255/.5);font-weight:400}

@container (max-width:420px){
  .pt-tray{--pt-pad:14px}
  .pt-hint{display:none}
  .pt-ml{display:none}
  .pt-mode{padding:0 6px}
  .pt-card{max-width:210px}
}
@media (pointer:coarse){.pt-tip{display:none}}
@media (prefers-reduced-motion:reduce){
  .pt-mark i.s{animation:none;opacity:var(--still)}
  .pt-root *,.pt-root *::before,.pt-root *::after{animation-duration:1ms!important;transition-duration:1ms!important}
}
`
