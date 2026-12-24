import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { formatPrize, prizeTotal, parseRoster, current, draw, warning, pool, remaining, wins } from '../src/pages/Lottery/lottery.ts'
import { parseSettings, settingsCsv } from '../src/pages/Lottery/csv.ts'

function event() {
  const csv = `活動名稱,活動日期,組別,姓名,停抽,獎項名稱,金額,名額
"春酒,抽獎",2027-01-05,兼職,甲,,,,
,,兼職,乙,,,,
,,兼職,丙,,,,
,,兼職,丁,,,,
,,兼職,戊,,,,
,,兼職,己,,,,
,,兼職,,,第一輪,3000,3
,,兼職,,,第一輪,4000,3`
  return parseSettings(csv)
}

test('活動設定 CSV 往返保留日期、引號、停抽及自訂順序', () => {
  const game = event()
  game.absent = ['甲']
  game.prizes.reverse()
  game.prizes[0].title = '頭獎 "A"'
  const copy = parseSettings(settingsCsv(game))
  assert.equal(copy.title, '春酒,抽獎')
  assert.equal(copy.date, game.date)
  assert.equal(copy.prizes[0].title, '頭獎 "A"')
  assert.equal(copy.prizes[0].amount, 4000)
  assert.deepEqual(copy.absent, ['甲'])
  assert.throws(() => parseSettings(settingsCsv(game).replace('2027-01-05', '2027-02-30')))
  assert.throws(() => parseSettings(settingsCsv(game).replace('乙', '甲')))
})

test('同名與兼職名額不足時擋下抽獎', () => {
  assert.throws(() => parseRoster('正職：甲、乙\n兼職：甲'))
  const game = event()
  game.roster.兼職.pop()
  assert.match(warning(game, current(game)), /5 人.*6 個/)
  assert.throws(() => draw(game, current(game), false))
})

test('逐位轉批次到完場，正式不重複，加碼可選擇是否排除得主', () => {
  let game = event()
  game = draw(game, current(game), false)
  assert.equal(game.history.length, 1)
  const amounts = []
  while (current(game)) {
    amounts.push(current(game).amount)
    game = draw(game, current(game), true)
  }
  assert.deepEqual(amounts, [3000, 4000])
  assert.equal(new Set(game.history.map((x) => x.name)).size, 6)
  const bonus = {
    id: 'extra',
    bonus: '加碼',
    groups: ['兼職'],
    amount: 2000,
    count: 3,
    allowRegular: true,
  }
  game.prizes.push(bonus)
  game = draw(game, bonus, true)
  assert.equal(pool(game, { ...bonus, id: 'again' }).length, 3)
  assert.equal(pool(game, { ...bonus, id: 'again', allowBonus: true }).length, 6)
})

test('拒絕跳過未抽完的獎項及重抽已完成的獎項', () => {
  const game = event()
  const [first, second] = game.prizes
  assert.throws(() => draw(game, second, true), /順序/)
  const updated = draw(game, first, true)
  assert.throws(() => draw(updated, first, false), /順序/)
  assert.equal(game.history.length, 0)
  assert.equal(updated.history.length, 3)
})

test('重新載入後保留揭曉結果，批次只抽剩餘名額', () => {
  const game = event()
  const first = current(game)
  const saved = JSON.parse(JSON.stringify(draw(game, first, false)))
  assert.equal(saved.reveal, first.id)
  assert.equal(remaining(saved, first), 2)
  assert.ok(pool(saved, first).every(({ name }) => name !== saved.history[0].name))
  const updated = draw(saved, current(saved), true)
  assert.equal(wins(updated, first).length, 3)
  assert.equal(current(updated).id, game.prizes[1].id)
})

test('缺席取消後保留原紀錄，補抽一人且只從原組抽出', () => {
  const game = event()
  game.roster.兼職.push('庚')
  game.roster.來賓 = ['辛']
  const first = current(game)
  const drawn = draw(game, first, true)
  const absent = drawn.history[0]
  absent.void = true
  drawn.absent.push(absent.name)
  assert.equal(remaining(drawn, first), 1)
  const updated = draw(drawn, first, true)
  assert.equal(updated.history.length, 4)
  assert.equal(updated.history[0].void, true)
  assert.equal(wins(updated, first).length, 3)
  assert.ok(wins(updated, first).every(w => w.name !== absent.name && w.group === '兼職'))
})

test('跨組加碼允許歷次得主再抽，仍排除停抽者與本輪得主', () => {
  let game = event()
  while (current(game)) game = draw(game, current(game), true)
  game.roster.來賓 = ['庚', '辛']
  game.absent = ['辛']
  const bonus = {
    id: 'bonus', bonus: '加碼', groups: ['兼職', '來賓'], amount: 500, count: 7,
    allowRegular: true, allowBonus: true,
  }
  game.prizes.push(bonus)
  game = draw(game, bonus, false)
  game = draw(game, bonus, true)
  assert.deepEqual(new Set(wins(game, bonus).map(w => w.name)), new Set([...game.roster.兼職, '庚']))
  const next = { ...bonus, id: 'next', count: 1, allowBonus: false }
  game.prizes.push(next)
  assert.throws(() => draw(game, next, false), /人數/)
  next.allowBonus = true
  assert.equal(pool(game, next).length, 7)
})

test('匯出活動設定不攜帶加碼及得獎紀錄', () => {
  let game = event()
  while (current(game)) game = draw(game, current(game), true)
  const bonus = { id: 'extra', bonus: '加碼', groups: ['兼職'], amount: 500, count: 1, allowRegular: true }
  game.prizes.push(bonus)
  const copy = parseSettings(settingsCsv(draw(game, bonus, true)))
  assert.equal(copy.prizes.length, 2)
  assert.deepEqual(copy.history, [])
  assert.equal(copy.reveal, undefined)
  assert.equal(pool(copy, current(copy)).length, 6)
})

test('下載範例可直接匯入並抽完，停抽者不會中獎', () => {
  let game = parseSettings(readFileSync(new URL('../public/lottery-example.csv', import.meta.url), 'utf8'))
  while (current(game)) game = draw(game, current(game), true)
  assert.equal(game.history.length, 5)
  assert.ok(game.history.every(w => !game.absent.includes(w.name)))
})

test('三段範例與匯出逐字一致，含 UTF-8 BOM 與編輯提示', () => {
  const csv = readFileSync(new URL('../public/lottery-example.csv', import.meta.url), 'utf8')
  assert.ok(csv.startsWith('\uFEFF'))
  assert.match(csv, /【活動】.*【名單】.*【獎項】/s)
  assert.equal(settingsCsv(parseSettings(csv)), csv)
})

test('Excel 日期可用於新舊格式，拒絕不存在的日期', () => {
  const old = '活動名稱,活動日期,組別,姓名,停抽,獎項名稱,金額,名額\n春酒,2028/2/29,甲組,甲,,頭獎,1000,1'
  assert.equal(parseSettings(old).date, '2028-02-29')
  const csv = '活動名稱,活動日期\n春酒,2027/1/5\n,,,,\n組別,姓名,停抽\n甲組,甲,\n組別,獎項名稱,金額,名額\n甲組,頭獎,1000,1'
  assert.equal(parseSettings(csv).date, '2027-01-05')
  assert.throws(() => parseSettings(csv.replace('1/5', '2/29')), /活動日期/)
  assert.throws(() => parseSettings(old + ','), /8 欄/)
})

test('三段格式防公式注入，拒絕危險組名、錯組、非法停抽及金額', () => {
  const game = event()
  game.title = '=1+1'
  const csv = settingsCsv(game)
  assert.ok(csv.includes(`"'=1+1"`))
  assert.equal(parseSettings(csv).title, game.title)
  assert.throws(() => parseSettings(csv.replace('兼職', '__proto__')), /組別/)
  assert.throws(() => parseSettings(csv.replace('"兼職","第一輪"', '"其他","第一輪"')), /組別/)
  assert.throws(() => parseSettings(csv.replace('"甲",""', '"甲","停"')), /停抽/)
  assert.throws(() => parseSettings(csv.replace('3000', '0')), /正整數/)
})

test('獎品可匯入、匯出及抽出，與獎金分開累計', () => {
  const game = event()
  game.prizes[0].amount = '藍牙耳機, 白色'
  let copy = parseSettings(settingsCsv(game))
  assert.equal(formatPrize(current(copy).amount), '藍牙耳機, 白色')
  assert.equal(formatPrize(current(copy).amount, 3), '藍牙耳機, 白色 × 3')
  copy = draw(copy, current(copy), true)
  assert.equal(prizeTotal(copy), '獎品 3 份')
  copy = draw(copy, current(copy), false)
  assert.equal(prizeTotal(copy), 'NT$ 4,000 ＋ 獎品 3 份')
})
