export const money = (n: number) => `NT$ ${n.toLocaleString('en-US')}`

export function parseAmount(input: string | number) {
  const value = String(input).trim()
  if (!value) return null
  if (/^\d{1,8}$/.test(value) && +value > 0) return +value
  return /^[+-]?[\d.,]+$/.test(value) ? null : value
}

export function formatPrize(amount: number | string, count = 1) {
  if (typeof amount === 'number') return money(amount * count)
  return count === 1 ? amount : `${amount} × ${count}`
}

export function prizeTotal(game: Game) {
  let cash = 0
  let items = 0
  for (const p of game.prizes) {
    const count = wins(game, p).length
    if (typeof p.amount === 'number') cash += p.amount * count
    else items += count
  }
  if (!items) return money(cash)
  return [cash && money(cash), `獎品 ${items} 份`].filter(Boolean).join(' ＋ ')
}

export type Prize = {
  title?: string
  id: string
  amount: number | string
  count: number
  groups: string[]
  bonus?: string
  allowRegular?: boolean
  allowBonus?: boolean
}
export type Winner = {
  prize: string
  group: string
  name: string
  time: string
  void?: boolean
}
export type Game = {
  title: string
  date: string
  logo?: string
  reveal?: string
  roster: Record<string, string[]>
  absent: string[]
  prizes: Prize[]
  history: Winner[]
}

export function initial(): Game {
  return { title: '', date: '', roster: {}, absent: [], prizes: [], history: [] }
}

export function parseRoster(text: string) {
  const roster: Game['roster'] = {}
  const seen = new Set<string>()
  for (const line of text.trim().split(/\r?\n/)) {
    if (!line.trim()) continue
    const [group, names, ...extra] = line
      .trim()
      .split(/[：:]/)
      .map((s) => s.trim())
    if (!group || group in roster || names === undefined || extra.length)
      throw Error('每組請寫一行，例如「第一組：小明、小美」，組別不可重複。')
    roster[group] = names
      .split(/[、,，]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    for (const name of roster[group]) {
      if (seen.has(name)) throw Error(`姓名重複：${name}，請加上編號或門市。`)
      seen.add(name)
    }
  }
  if (!seen.size) throw Error('請先加入人員。')
  return roster
}

export const wins = (game: Game, p: Prize) => game.history.filter((w) => !w.void && w.prize === p.id)
export const remaining = (game: Game, p: Prize) => p.count - wins(game, p).length
export const current = (game: Game) => game.prizes.find((p) => remaining(game, p) > 0)
export function pool(game: Game, p: Prize) {
  const excluded = new Set(game.absent)
  for (const w of game.history) {
    if (w.void) continue
    const priorBonus = game.prizes.find((item) => item.id === w.prize)?.bonus
    if (w.prize === p.id || !(priorBonus ? p.allowBonus : p.allowRegular)) excluded.add(w.name)
  }
  return p.groups.flatMap((group) =>
    (game.roster[group] ?? []).filter((name) => !excluded.has(name)).map((name) => ({ name, group })),
  )
}

export function warning(game: Game, p: Prize) {
  const needed = p.bonus
    ? remaining(game, p)
    : game.prizes
        .filter((item) => !item.bonus && item.groups[0] === p.groups[0])
        .reduce((sum, item) => sum + remaining(game, item), 0)
  const available = pool(game, p).length
  return available < needed
    ? `${p.groups.join('、')}可抽 ${available} 人，尚有 ${needed} 個名額。請調整名單或獎項。`
    : ''
}

export function draw(game: Game, p: Prize, batch: boolean): Game {
  if (current(game)?.id !== p.id || warning(game, p)) throw Error('請確認抽獎順序及人數。')
  const people = pool(game, p)
  const time = new Date().toISOString()
  const picked = Array.from({ length: batch ? remaining(game, p) : 1 }, () => {
    const n = people.length
    const value = new Uint32Array(1)
    do {
      crypto.getRandomValues(value)
    } while (value[0] >= Math.floor(2 ** 32 / n) * n)
    return { ...people.splice(value[0] % n, 1)[0], prize: p.id, time }
  })
  return { ...game, reveal: p.id, history: [...game.history, ...picked] }
}
