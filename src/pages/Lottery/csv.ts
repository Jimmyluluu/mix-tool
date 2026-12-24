import { initial, parseAmount, type Game } from './lottery.ts'

const legacy = ['活動名稱', '活動日期', '組別', '姓名', '停抽', '獎項名稱', '金額', '名額']
const activity = ['活動名稱', '活動日期']
const roster = ['組別', '姓名', '停抽']
const prizes = ['組別', '獎項名稱', '獎品或金額', '名額']
const oldPrizes = ['組別', '獎項名稱', '金額', '名額']

export function encodeCsv(rows: string[][]) {
  return (
    '\uFEFF' +
    rows
      .map((row) =>
          row.map((cell) => `"${cell.replace(/^(?=\s*[=+@-]|[\t\r\n])/, "'").replaceAll('"', '""')}"`).join(','),
      )
      .join('\r\n')
  )
}

export function settingsCsv(game: Game) {
  const rows = [
    [...activity, '', '', '【活動】只填一列，日期例如 2027/1/5。請保留三段欄名，另存為 CSV UTF-8。'],
    [game.title, game.date, '', '', ''],
    ['', '', '', '', ''],
    [...roster, '', '【名單】每人一列，同名請加編號。停抽填「是」，可抽請留白。'],
  ]
  for (const [group, names] of Object.entries(game.roster)) {
    for (const name of names.length ? names : ['']) {
      rows.push([group, name, game.absent.includes(name) ? '是' : '', '', ''])
    }
  }
  rows.push(
    ['', '', '', '', ''],
    [...prizes, '【獎項】由上往下抽，組別須與名單一致。每人填獎品名稱或正整數金額，名額填正整數。'],
  )
  for (const p of game.prizes) {
    if (!p.bonus)
      rows.push([p.groups[0], p.title ?? '', String(p.amount), String(p.count), ''])
  }
  return encodeCsv(rows)
}

// 每列一人或一個獎項，不接受跨行欄位。
function cells(line: string, row: number) {
  const field = /(?:"((?:[^"]|"")*)"|([^",]*)),/y
  const values: string[] = []
  const input = line + ','
  while (field.lastIndex < input.length) {
    const match = field.exec(input)
    if (!match) throw Error(`第 ${row} 列引號不完整。`)
    values.push(
      (match[1] ?? match[2])
        .replaceAll('""', '"')
        .trim()
        .replace(/^'(?=[=+@-])/, ''),
    )
  }
  return values
}

function isHeader(values: string[], fields: string[]) {
  return (
    fields.every((field, i) => values[i] === field) &&
    values.every((value, i) => i < fields.length || i === 4 || !value)
  )
}

function normalizeDate(value: string) {
  return value.replace(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, (_, y, m, d) =>
    `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`)
}

export function parseSettings(text: string): Game {
  const lines = text.trim().split(/\r\n?|\n/)
  const first = cells(lines[0], 1)
  const old = first.length === legacy.length && isHeader(first, legacy)
  if (!old && !isHeader(first, activity)) throw Error('請保留範例第一列的活動名稱、活動日期欄名。')
  const game = initial()
  const names = new Set<string>()
  let section = old ? legacy : activity
  for (const [i, line] of lines.entries()) {
    if (!i || !line.trim()) continue
    const values = cells(line, i + 1)
    if (old && values.length !== legacy.length) throw Error(`第 ${i + 1} 列應有 ${legacy.length} 欄。`)
    if (!old && !values.some(Boolean)) continue
    if (section === activity && isHeader(values, roster)) {
      section = roster
      continue
    }
    if (section === roster && (isHeader(values, prizes) || isHeader(values, oldPrizes))) {
      section = prizes
      continue
    }
    if (values.slice(section.length).some(Boolean)) throw Error(`第 ${i + 1} 列請只填${section.join('、')}。`)
    const field = (key: string) => values[section.indexOf(key)] ?? ''
    if (section === activity || old) {
      const title = field('活動名稱')
      const date = normalizeDate(field('活動日期'))
      if (
        (section === activity && (game.title || game.date)) ||
        (title && game.title && game.title !== title) ||
        (date && game.date && game.date !== date)
      )
        throw Error('一份 CSV 只能有一個活動。')
      game.title ||= title
      game.date ||= date
      if (!old) continue
    }
    const group = field('組別')
    const name = field('姓名')
    const absent = field('停抽')
    if (
      !group ||
      group in Object.prototype ||
      /[：:]/.test(group) ||
      /[：:、，,]/.test(name) ||
      !['', '是', '否'].includes(absent) ||
      (!name && absent === '是')
    )
      throw Error(`第 ${i + 1} 列組別、姓名或停抽欄位有誤。`)
    if (section === prizes && !game.roster[group]) throw Error(`第 ${i + 1} 列組別「${group}」不在名單中。`)
    game.roster[group] ??= []
    if (name) {
      if (names.has(name)) throw Error(`姓名重複：${name}，請加上編號或門市。`)
      names.add(name)
      game.roster[group].push(name)
      if (absent === '是') game.absent.push(name)
    }
    const label = field('獎項名稱')
    const value = field(old ? '金額' : '獎品或金額')
    const count = field('名額')
    if (section === prizes || label || value || count) {
      const amount = parseAmount(value)
      if (amount === null || !/^\d{1,3}$/.test(count) || !+count)
        throw Error(`第 ${i + 1} 列請填獎品名稱或最多 8 位數的正整數金額，名額須為正整數。`)
      game.prizes.push({ id: String(i), title: label, groups: [group], amount, count: +count })
    }
  }
  if (!game.title || !names.size || !game.prizes.length) throw Error('請填寫活動名稱、名單及獎項。')
  if (
    !/^\d{4}-\d\d-\d\d$/.test(game.date) ||
    !Number.isFinite(Date.parse(game.date)) ||
    new Date(game.date).toISOString().slice(0, 10) !== game.date
  )
    throw Error('活動日期請填 YYYY-MM-DD 或 YYYY/M/D，例如 2027-01-05 或 2027/1/5。')
  return game
}

export function downloadCsv(filename: string, csv: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
