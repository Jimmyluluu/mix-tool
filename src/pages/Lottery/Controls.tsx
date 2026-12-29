import { useState } from 'react'
import { Plus, Trash2, Download, ArrowUp, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatPrize, parseAmount, parseRoster, pool, warning, wins, type Game, type Prize } from './lottery'
import { downloadCsv, encodeCsv } from './csv'

type Props = { game: Game; save: (game: Game) => void }
const field = 'rounded-md border p-2 bg-background'
const id = () => crypto.getRandomValues(new Uint32Array(3)).join('-')

async function readLogo(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw Error('請選擇 5 MB 以內的 PNG、JPG 或 WebP 圖片。')
  }
  const image = await createImageBitmap(file)
  try {
    // 限制儲存大小，為抽獎紀錄保留瀏覽器空間。
    const scale = Math.min(1, 640 / image.width, 192 / image.height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png')
  } finally {
    image.close()
  }
}

export function Settings({ game, save }: Props) {
  const [title, setTitle] = useState(game.title)
  const [date, setDate] = useState(game.date)
  const [logo, setLogo] = useState(game.logo)
  const [loadingLogo, setLoadingLogo] = useState(false)
  const [text, setText] = useState(
    Object.entries(game.roster)
      .map(([g, names]) => `${g}：${names.join('、')}`)
      .join('\n'),
  )
  const [absent, setAbsent] = useState(game.absent)
  const [prizes, setPrizes] = useState(game.prizes)
  const [error, setError] = useState('')
  let roster = game.roster
  let invalid = ''
  try {
    roster = parseRoster(text)
  } catch (e) {
    invalid = (e as Error).message
  }
  const groups = Object.keys(roster)
  const draft = { ...game, title: title.trim(), date, logo, roster, absent, prizes }
  const warnings = [...new Set(prizes.map((p) => warning(draft, p)).filter(Boolean))]
  function update(p: Prize, changes: Partial<Prize>) {
    setPrizes(prizes.map((item) => (item === p ? { ...p, ...changes } : item)))
  }
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (loadingLogo) return
        if (invalid) return setError(invalid)
        if (!draft.title) return setError('請輸入活動名稱。')
        if (game.history.some((w) => !roster[w.group]?.includes(w.name)))
          return setError('已有紀錄的人員不可移除、改名或換組，請改用停抽。')
        if (!prizes.length) return setError('請保留至少一個獎項。')
        if (prizes.some((p) => p.groups.some((g) => !groups.includes(g))))
          return setError('有獎項找不到對應組別，請重新指定。')
        const normalized: Prize[] = []
        for (const p of prizes) {
          const amount = parseAmount(p.amount)
          if (amount === null) return setError('請填寫獎品名稱或最多 8 位數的正整數金額。')
          normalized.push({ ...p, amount })
        }
        save({
          ...draft,
          prizes: normalized,
          absent: absent.filter((n) => Object.values(roster).flat().includes(n)),
        })
      }}
    >
      <label>
        活動名稱
        <Input required maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        活動日期
        <Input required type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <div className="grid gap-2">
        <label>
          公司 Logo（選填）
          <Input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={loadingLogo}
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              setLoadingLogo(true)
              setError('')
              try {
                setLogo(await readLogo(file))
              } catch (err) {
                setError(err instanceof DOMException ? '圖片無法讀取，請換一張圖片。' : (err as Error).message)
              } finally {
                setLoadingLogo(false)
              }
            }}
          />
        </label>
        <p className="text-sm text-muted-foreground">PNG、JPG 或 WebP，最大 5 MB。僅存於本機活動，不含在 CSV 中。</p>
        {logo && (
          <div className="flex items-center justify-between gap-2">
            <img className="h-16 w-44 rounded bg-[#8b1018] object-contain p-2" src={logo} alt="Logo 預覽" />
            <Button type="button" variant="outline" disabled={loadingLogo} onClick={() => setLogo(undefined)}>
              移除 Logo
            </Button>
          </div>
        )}
      </div>
      <label className="grid gap-2">
        只更新名單（.txt 文字檔，會取代下方內容）
        <Input
          type="file"
          accept=".txt"
          onChange={async (e) => {
            const file = e.target.files?.[0]
            if (!file) return
            try {
              const content = await file.text()
              parseRoster(content)
              if (game.history.length || Object.values(game.roster).flat().length) {
                if (!confirm('要用此檔案取代名單嗎？')) return
              }
              setText(content)
              setError('')
            } catch (err) {
              setError((err as Error).message)
            }
          }}
        />
      </label>
      <label className="grid gap-1">
        每組一行，姓名以頓號分隔，同名請加編號
        <textarea
          className={field}
          placeholder="第一組：小明、小美"
          rows={7}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setError('')
          }}
        />
      </label>
      {!invalid && (
        <details>
          <summary className="cursor-pointer">
            出席資格 · 點選姓名停抽或恢復（停抽 {absent.length} 人）
          </summary>
          {groups.map((g) => (
            <div key={g} className="flex flex-wrap items-center gap-1 my-2">
              {g}
              {roster[g].map((n) => (
                <Button
                  key={n}
                  type="button"
                  size="sm"
                  aria-pressed={absent.includes(n)}
                  variant={absent.includes(n) ? 'destructive' : 'outline'}
                  onClick={() =>
                    setAbsent(absent.includes(n) ? absent.filter((a) => a !== n) : [...absent, n])
                  }
                >
                  {n}
                  {absent.includes(n) ? ' · 停抽' : ''}
                </Button>
              ))}
            </div>
          ))}
        </details>
      )}
      <p>依下方順序抽出 · 組別 / 每人獎品或金額 / 名額</p>
      {prizes.map((p, index) => {
        const locked = game.history.some((w) => w.prize === p.id)
        return (
          <div
            className="grid grid-cols-[1.2fr_2fr_0.8fr_auto] items-center gap-1 border-t pt-2"
            key={p.id}
          >
            {!p.bonus && (
              <>
                <Input
                  className="col-span-3"
                  placeholder={`第 ${index + 1} 項 · 獎項名稱`}
                  aria-label="獎項名稱"
                  maxLength={60}
                  disabled={locked}
                  value={p.title ?? ''}
                  onChange={(e) => update(p, { title: e.target.value })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="上移獎項"
                  disabled={
                    !index || locked || game.history.some((w) => w.prize === prizes[index - 1].id)
                  }
                  onClick={() => {
                    const next = [...prizes]
                    next.splice(index, 1)
                    next.splice(index - 1, 0, p)
                    setPrizes(next)
                  }}
                >
                  <ArrowUp />
                </Button>
              </>
            )}
            {p.bonus ? (
              <span>{p.bonus}</span>
            ) : (
              <select
                aria-label="組別"
                className={`${field} min-w-0`}
                disabled={locked || prizes.some((x) => x.bonus)}
                value={p.groups[0]}
                onChange={(e) => update(p, { groups: [e.target.value] })}
              >
                {!groups.includes(p.groups[0]) && (
                  <option value={p.groups[0]} disabled>
                    選擇組別
                  </option>
                )}
                {groups.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            )}
            <Input
              aria-label="獎品或金額"
              required
              placeholder="電鍋或 3000"
              disabled={locked}
              value={p.amount || ''}
              onChange={(e) => update(p, { amount: e.target.value })}
            />
            <Input
              aria-label="名額"
              required
              type="number"
              min={Math.max(1, wins(game, p).length)}
              max="999"
              disabled={
                p.bonus
                  ? p !== prizes.at(-1)
                  : prizes
                      .slice(index + 1)
                      .some((x) => x.bonus || game.history.some((w) => w.prize === x.id))
              }
              value={p.count || ''}
              onChange={(e) => update(p, { count: +e.target.value })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={locked}
              aria-label="刪除獎項"
              onClick={() => setPrizes(prizes.filter((x) => x !== p))}
            >
              <Trash2 />
            </Button>
          </div>
        )
      })}
      {!prizes.some((p) => p.bonus) && (
        <Button
          type="button"
          variant="outline"
          disabled={!!invalid}
          onClick={() =>
            setPrizes([...prizes, { id: id(), amount: 10000, count: 1, groups: [groups[0]] }])
          }
        >
          <Plus />
          新增獎項
        </Button>
      )}
      <div className="sticky bottom-0 bg-background py-2 grid gap-2">
        {!invalid &&
          warnings.map((w) => (
            <p key={w} className="text-amber-700 dark:text-amber-300">
              {w}
            </p>
          ))}
        {error && <p role="alert">{error}</p>}
        <Button disabled={loadingLogo}>儲存設定</Button>
      </div>
    </form>
  )
}

export function Bonus({ game, save }: Props) {
  const groups = Object.keys(game.roster)
  const bonuses = game.prizes.filter((p) => p.bonus)
  const last = bonuses.at(-1)
  const [p, set] = useState<Prize>(() => ({
    id: id(),
    bonus: `第 ${bonuses.length + 1} 次加碼`,
    amount: last?.amount ?? 10000,
    count: last?.count ?? 1,
    groups: last?.groups ?? [...new Set(game.prizes.flatMap((p) => p.groups))],
    allowRegular: true,
    allowBonus: false,
  }))
  const amount = parseAmount(p.amount)
  const eligible = pool(game, p).length
  const issue = !p.groups.length
    ? '請選擇至少一個組別。'
    : p.count > eligible
      ? '名額超過可抽人數，請減少名額或調整參與資格。'
      : ''
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!issue && amount !== null && p.bonus?.trim())
          save({ ...game, prizes: [...game.prizes, { ...p, amount, bonus: p.bonus.trim() }] })
      }}
    >
      <label>
        加碼名稱
        <Input
          required
          maxLength={30}
          value={p.bonus}
          onChange={(e) => set({ ...p, bonus: e.target.value })}
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label>
          每人獎品或金額
          <Input
            required
            placeholder="電鍋或 3000"
            value={p.amount || ''}
            onChange={(e) => set({ ...p, amount: e.target.value })}
          />
        </label>
        <label>
          抽出人數
          <Input
            required
            type="number"
            min="1"
            max="999"
            value={p.count || ''}
            onChange={(e) => set({ ...p, count: +e.target.value })}
          />
        </label>
      </div>
      <fieldset>
        <legend className="mb-2">參與組別</legend>
        <div className="flex flex-wrap gap-4">
          {groups.map((g) => (
            <label key={g}>
              <input
                type="checkbox"
                checked={p.groups.includes(g)}
                onChange={(e) =>
                  set({
                    ...p,
                    groups: e.target.checked ? [...p.groups, g] : p.groups.filter((x) => x !== g),
                  })
                }
              />{' '}
              {g}
            </label>
          ))}
        </div>
      </fieldset>
      <p className="text-sm text-muted-foreground">正式獎項得主可參加加碼。停抽人員不列入。</p>
      <label>
        <input
          type="checkbox"
          checked={!p.allowBonus}
          onChange={(e) => set({ ...p, allowBonus: !e.target.checked })}
        />{' '}
        排除已中過加碼獎的人
      </label>
      <div
        className="flex flex-wrap justify-between gap-2 rounded-md bg-muted p-3 font-medium"
        aria-live="polite"
      >
        <span>目前可抽 {eligible} 人</span>
        <span className="break-all">
          {amount === null ? '請填寫獎品名稱或最多 8 位數的正整數金額。' : `本次加碼 ${formatPrize(amount, p.count)}`}
        </span>
      </div>
      {issue && (
        <p role="alert" className="text-sm text-destructive">
          {issue}
        </p>
      )}
      <Button disabled={!!issue || !p.bonus?.trim() || p.count < 1 || amount === null}>確認加碼</Button>
    </form>
  )
}

export function History({ game, save }: Props) {
  const rows = game.history.map((w) => {
    const p = game.prizes.find((p) => p.id === w.prize)!
    return [
      p.bonus || p.title || '正式獎',
      w.group,
      w.name,
      String(p.amount),
      new Date(w.time).toLocaleString('zh-TW'),
      w.void ? '取消' : '有效',
    ]
  })
  function download() {
    downloadCsv(
      `${game.title}-得獎紀錄.csv`,
      encodeCsv([['獎項', '組別', '姓名', '獎品或金額', '時間', '狀態'], ...rows]),
    )
  }
  const latest = [...game.history].reverse().find((w) => !w.void)?.prize
  return (
    <>
      <Button onClick={download} disabled={!rows.length}>
        <Download />
        匯出 CSV
      </Button>
      {rows.map((row, i) => {
        const w = game.history[i]
        return (
          <div key={i} className="flex items-center justify-between border-b pb-2">
            <span className={w.void ? 'line-through' : ''}>
              {row.slice(0, 4).join(' · ')}
              <br />
              {row[4]}
            </span>
            {!w.void && latest === w.prize && (
              <Button
                variant="outline"
                onClick={() => {
                  if (confirm(`取消 ${w.name} 的得獎資格並停抽？此筆將留存，回舞台補抽。`))
                    save({
                      ...game,
                      absent: [...new Set([...game.absent, w.name])],
                      history: game.history.map((x) => (x === w ? { ...w, void: true } : x)),
                    })
                }}
              >
                缺席補抽
              </Button>
            )}
          </div>
        )
      })}
      <ResetButton game={game} save={save} />
    </>
  )
}

export function ResetButton({ game, save, compact = false, spinning = false }: Props & {
  compact?: boolean
  spinning?: boolean
}) {
  const disabled = spinning || (!game.history.length && !game.prizes.some((p) => p.bonus))
  function reset() {
    if (confirm(`確定重置「${game.title}」？所有得獎紀錄和現場加碼將清除，無法復原。請先匯出紀錄。名單、一般獎項與停抽設定會保留。`))
      save({ ...game, prizes: game.prizes.filter((p) => !p.bonus), history: [] })
  }
  return compact ? (
    <button disabled={disabled} onClick={reset} title="重置本場抽獎">
      <RotateCcw />
      重置
    </button>
  ) : (
    <Button variant="destructive" disabled={disabled} onClick={reset}>
      重置本場抽獎
    </Button>
  )
}
