import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  ChevronRight,
  CirclePlus,
  Download,
  Maximize,
  Settings2,
  Tickets,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { current, draw, initial, formatPrize, prizeTotal, pool, remaining, warning, wins, type Game } from './lottery'
import { Bonus, History, ResetButton, Settings } from './Controls'
import { parseSettings, downloadCsv, settingsCsv } from './csv'
import './stage.css'

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/lottery-sw.js', { scope: '/lottery' }).catch(console.error)
}

const panels = { settings: '活動設定', bonus: '現場加碼', history: '得獎紀錄' }
const exampleLink = (
  <a
    className="inline-flex items-center gap-1 underline underline-offset-4"
    href="/lottery-example.csv"
    download="抽獎活動範例.csv"
  >
    <Download size={16} />
    下載範例 CSV
  </a>
)
const storageKey = 'lottery-event'
const read = (): Game => JSON.parse(localStorage.getItem(storageKey) || 'null') ?? initial()

function Lantern() {
  return (
    <svg viewBox="0 0 160 340" aria-hidden="true">
      <path d="M80 0V340 M75 240v85m10-85v85" />
      <ellipse cx="80" cy="155" rx="76" ry="85" fill="#a5161d" />
      {[26, 55, 70].map((r) => (
        <ellipse key={r} cx="80" cy="155" rx={r} ry="85" />
      ))}
      <path d="M16 110Q80 85 144 110M16 200Q80 225 144 200" />
      <path fill="currentColor" d="M55 61h50v16H55zM55 233h50v16H55zM72 262h16v12H72z" />
      <path fill="#831118" d="M80 111l44 44-44 44-44-44z" />
      <text x="80" y="168" textAnchor="middle" fontSize="36" fill="currentColor">
        福
      </text>
    </svg>
  )
}

function tone(ctx: AudioContext, hz: number, delay: number, length: number) {
  const osc = ctx.createOscillator(),
    gain = ctx.createGain(),
    t = ctx.currentTime + delay
  osc.frequency.value = hz
  gain.gain.setValueAtTime(0.085, t)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length)
  osc.connect(gain).connect(ctx.destination)
  osc.start(t)
  osc.stop(t + length)
}

export default function Lottery() {
  const [game, setGame] = useState(read)
  const file = useRef<HTMLInputElement>(null)
  const [panel, setPanel] = useState<keyof typeof panels>()
  const [batch, setBatch] = useState(false)
  const [sound, setSound] = useState(true)
  const [idle, setIdle] = useState(false)
  const show = game.reveal
  const [rolling, setRolling] = useState<string[]>([])
  const [error, setError] = useState('')
  const audio = useRef<AudioContext | null>(null)
  const timer = useRef<number>(0)
  const spinning = !!rolling.length
  const next = current(game)
  const prize = game.prizes.find((p) => p.id === show) ?? next
  const results = prize ? wins(game, prize) : []
  const ready = Object.values(game.roster).some((names) => names.length)
  const finished = prize && remaining(game, prize) === 0
  const issue = prize && !finished && ready ? warning(game, prize) : ''
  const round = prize?.bonus || prize?.title || `第 ${prize ? game.prizes.indexOf(prize) + 1 : 0} 項`
  const total = prizeTotal(game)
  const bonusLabel = game.prizes.some((p) => p.bonus) ? '繼續加碼' : '現場加碼'
  const winners = new Set(game.history.filter((w) => !w.void).map((w) => w.name)).size
  const latestTime = results.at(-1)?.time
  const recent = results.filter((w) => w.time === latestTime)
  const labels = spinning ? rolling : (finished ? results : recent).map((w) => w.name)
  const previous = spinning ? results : finished ? [] : results.slice(0, -recent.length)

  useEffect(() => {
    document.title = game.title || '抽獎器'
  }, [game.title])
  useEffect(() => {
    let timeout = 0
    function wake() {
      setIdle(false)
      window.clearTimeout(timeout)
      if (document.fullscreenElement) timeout = window.setTimeout(() => setIdle(true), 3500)
    }
    document.addEventListener('fullscreenchange', wake)
    window.addEventListener('pointermove', wake)
    return () => {
      document.title = '小工具箱'
      document.removeEventListener('fullscreenchange', wake)
      window.removeEventListener('pointermove', wake)
      window.clearTimeout(timeout)
      window.clearTimeout(timer.current)
      void audio.current?.close()
    }
  }, [])
  function persist(updated: Game) {
    try {
      if (JSON.stringify(read()) !== JSON.stringify(game))
        throw Error('其他分頁已更新紀錄，請重新整理。')
      localStorage.setItem(storageKey, JSON.stringify(updated))
      setError('')
      return true
    } catch (e) {
      const msg = e instanceof DOMException ? '無法儲存，請確認瀏覽器儲存空間。' : String(e)
      if (panel) alert(msg)
      setError(msg)
      return false
    }
  }
  function save(updated: Game) {
    const changed = { ...updated, reveal: undefined }
    if (!persist(changed)) return
    setGame(changed)
    setPanel(undefined)
  }
  function start() {
    if (!prize || finished || spinning || issue || timer.current) return
    const updated = draw(game, prize, batch)
    // 先保存結果，讓斷電或重新整理無法重抽同一個名額。
    if (!persist(updated)) return
    const names = pool(game, prize).map((x) => x.name)
    const picked = updated.history.slice(game.history.length)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (sound && window.AudioContext) {
      try {
        audio.current ??= new AudioContext()
        void audio.current.resume()
      } catch {
        setSound(false)
      }
    }
    const ctx = sound ? audio.current : null
    let step = 0
    function tick() {
      const stopped = reduced ? picked.length : Math.max(0, step - 21)
      if (stopped >= picked.length) {
        timer.current = 0
        setGame(updated)
        setRolling([])
        if (ctx) [523, 659, 784, 1047].forEach((hz, i) => tone(ctx, hz, i * 0.11, 0.7))
        return
      }
      setRolling(picked.map((w, i) => (i < stopped ? w.name : names[(i + step) % names.length])))
      timer.current = window.setTimeout(tick, 55 + Math.min(step, 21) ** 2 * 0.45)
      step++
      if (ctx) tone(ctx, 160 + step * 6, 0, 0.07)
    }
    tick()
  }
  function fullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen()
    else document.documentElement.requestFullscreen?.().catch(() => setError('此瀏覽器無法使用全螢幕。'))
  }
  function action() {
    if (!ready) file.current?.click()
    else if (issue) setPanel('settings')
    else if (!prize) setPanel('history')
    else if (!next) setPanel('bonus')
    else if (finished) save(game)
    else start()
  }
  useEffect(() => {
    function hotkey(e: KeyboardEvent) {
      if (panel || e.altKey || e.ctrlKey || e.metaKey) return
      if (e.key.toLowerCase() === 'f' && !e.repeat) fullscreen()
      if (e.code === 'Space' || e.key === 'Enter') {
        if (
          (e.target as HTMLElement).closest('button,a') &&
          (e.target as HTMLElement).matches(':focus-visible')
        ) {
          if (e.repeat) e.preventDefault()
          return
        }
        e.preventDefault()
        if (!e.repeat && !spinning && (e.code === 'Space' ? !finished : finished)) action()
      }
    }
    window.addEventListener('keydown', hotkey)
    return () => window.removeEventListener('keydown', hotkey)
  })

  return (
    <main className={`banquet ${idle ? 'idle' : ''}`}>
      <div className="lanterns">
        <Lantern />
        <Lantern />
      </div>
      <header>
        <Link to="/" aria-label="回到工具箱">
          <ArrowLeft size={19} /> 工具箱
        </Link>
        <input
          hidden
          type="file"
          accept=".csv"
          ref={file}
          aria-label="活動 CSV"
          onChange={async (e) => {
            const selected = e.target.files?.[0]
            e.target.value = ''
            if (!selected) return
            try {
              const imported = parseSettings(await selected.text())
              if (
                ready &&
                !confirm(`匯入「${imported.title}」會取代目前活動及得獎紀錄，請先匯出。確定繼續？`)
              )
                return
              save(imported)
            } catch (err) {
              alert((err as Error).message)
            }
          }}
        />
      </header>
      <section className="stage">
        <h1>
          {game.logo && <img src={game.logo} alt="公司 Logo" />}
          {game.title || '抽獎器'}
        </h1>
        {game.date && <div className="date">{game.date.replaceAll('-', ' . ')}</div>}
        {ready && (
          <>
            <p className="group">{prize ? `${round} / ${prize.groups.join('、')}` : '本場累計送出'}</p>
            <h2>{prize ? formatPrize(prize.amount) : total}</h2>
          </>
        )}
        <div className="marquee">
          <div
            className={`reels ${labels.length > 1 ? 'multiple' : ''}`}
            aria-live="polite"
            aria-busy={spinning}
          >
            {labels.length ? (
              labels.map((name, i) => (
                <b key={`${i}-${name}-${spinning}`} className={spinning ? 'roll' : 'reveal'}>
                  {name}
                </b>
              ))
            ) : (
              <b className="waiting">{!ready || prize ? '好運開獎' : '抽獎圓滿結束'}</b>
            )}
          </div>
        </div>
        {show && !spinning && (
          <div className="confetti" key={game.history.length} aria-hidden="true">
            {Array.from({ length: 55 }, (_, i) => (
              <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 9) * 0.09}s` }} />
            ))}
          </div>
        )}
        {ready && (
          <p className="progress-line">
            {next && prize
              ? `已抽 ${results.length} / ${prize.count} 名`
              : `${prize ? (prize.bonus ? '本次加碼完成' : '正式獎項抽完') : '全場'} · ${winners} 位得獎者 · 累計 ${total}`}
          </p>
        )}
        {previous.length > 0 && <p>已得獎：{previous.map((w) => w.name).join('、')}</p>}
        {issue && <p role="alert">{issue}</p>}
        {!ready && <p>下載範例，依序填寫活動、名單和獎項，再另存為 CSV UTF-8。</p>}
        {error && <p role="alert">{error}</p>}
        {prize && !finished && (
          <div className="modes">
            {['逐位抽出', '一次抽完'].map((label, i) => (
              <button
                key={label}
                disabled={spinning}
                aria-pressed={batch === !!i}
                onClick={() => setBatch(!!i)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <button className="main-action" disabled={spinning} onClick={action}>
          {spinning ? (
            '抽獎中…'
          ) : !ready ? (
            '匯入活動 CSV'
          ) : issue ? (
            '調整設定'
          ) : !prize ? (
            <>
              <Trophy />
              查看得獎名單
            </>
          ) : !next ? (
            <>
              <CirclePlus />
              {bonusLabel}
            </>
          ) : finished ? (
            <>
              下一獎項
              <ChevronRight />
            </>
          ) : (
            <>
              <Tickets />
              {batch
                ? `抽出剩餘 ${remaining(game, prize)} 人`
                : results.length
                  ? '抽下一位'
                  : '開始抽獎'}
            </>
          )}
        </button>
        {ready &&
          !next &&
          (prize ? (
            <button className="border border-amber-200/60" onClick={() => save(game)}>
              結束抽獎
            </button>
          ) : (
            <button onClick={() => setPanel('bonus')}>
              <CirclePlus size={18} />
              {bonusLabel}
            </button>
          ))}
        {!ready && (
          <div className="flex flex-wrap justify-center">
            {exampleLink}
            <button onClick={() => setPanel('settings')}>手動建立活動</button>
          </div>
        )}
        {finished && next && (
          <p>
            接下來：{next.groups.join('、')} {formatPrize(next.amount)}
          </p>
        )}
      </section>
      <footer>
        <button disabled={spinning} onClick={() => setPanel('history')}>
          <Trophy />
          得獎紀錄
        </button>
        <button disabled={spinning} onClick={() => setSound(!sound)}>
          {sound ? <Volume2 /> : <VolumeX />}
          {sound ? '音效開' : '音效關'}
        </button>
        <button onClick={fullscreen}>
          <Maximize />
          全螢幕
        </button>
        <button disabled={spinning} onClick={() => setPanel('settings')}>
          <Settings2 />
          設定
        </button>
        <ResetButton compact spinning={spinning} game={game} save={save} />
      </footer>
      <Dialog
        open={!!panel}
        onOpenChange={(open) => {
          if (!open) setPanel(undefined)
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogTitle>{panel && panels[panel]}</DialogTitle>
          <DialogDescription>資料只保存在此瀏覽器</DialogDescription>
          {panel === 'settings' && (
            <>
              <div className="flex flex-wrap gap-4 text-sm underline">
                <button onClick={() => file.current?.click()}>匯入活動 CSV</button>
                {exampleLink}
                {ready && (
                  <button onClick={() => downloadCsv(`${game.title}-活動設定.csv`, settingsCsv(game))}>
                    匯出已儲存設定（不含加碼及紀錄）
                  </button>
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                範例分成三段：活動填一列、名單每人一列、獎項按抽獎順序排列。請保留各段欄名，組別名稱要一致。
              </p>
              <Settings game={game} save={save} />
            </>
          )}
          {panel === 'bonus' && <Bonus game={game} save={save} />}
          {panel === 'history' && <History game={game} save={save} />}
        </DialogContent>
      </Dialog>
    </main>
  )
}
