/* eslint-disable */
// @ts-nocheck
/** Pure calculation copied unchanged from the spreadsheet script this module
 * replaces. Tests use it as the reference; the app never imports it. */
const bsEmpty = v => v === null || v === undefined || v === ''
const bsNorm = v =>
  String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
const bsRound = v => Math.round((v + Number.EPSILON) * 10000) / 10000
function bsDay(v) {
  return String(v ?? '').slice(0, 10)
}
function bsIn(d, a, b) {
  return (bsEmpty(a) || d >= bsDay(a)) && (bsEmpty(b) || d <= bsDay(b))
}
function bsIds(v) {
  return String(v || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .sort()
}
function bsMatch(v, x) {
  return !bsEmpty(v) && bsNorm(v) === bsNorm(x)
}
function bsCalc(group, p, cats, rates, exceptions) {
  const x = group[0],
    d = bsDay(x.date),
    m = x.mccResolved,
    acc = x.outcomeAccount
  const merchant = r =>
    bsMatch(r, x.merchantName) ||
    bsMatch(r, x.payee) ||
    bsMatch(r, x.originalPayee)
  const c = cats.filter(
    r => r[9] === p[0] && r[10] === acc && bsIn(d, r[4], r[5])
  )
  const rr = rates.filter(
    r => r[5] === p[0] && r[6] === acc && bsIn(d, r[2], r[3])
  )
  const specific = c.filter(
    r =>
      merchant(r[3]) ||
      (!bsEmpty(m) && !bsEmpty(r[2]) && Number(r[2]) === Number(m))
  )
  const selected = specific.flatMap(rule =>
    rr
      .filter(r => r[1] === rule[1])
      .map(rate => ({
        rule,
        rate: Number(rate[4]),
        merchant: merchant(rule[3]),
      }))
  )
  const ex = exceptions.some(
    r =>
      r[6] === p[0] &&
      (!r[7] || r[7] === acc) &&
      (!r[1] || r[1] === c[0]?.[0]) &&
      bsIn(d, r[2], r[3]) &&
      (merchant(r[5]) ||
        (!bsEmpty(m) && !bsEmpty(r[4]) && Number(r[4]) === Number(m)))
  )
  // Выбранная именная повышенная категория имеет приоритет над исключением базовой.
  let found = selected
    .filter(s => s.merchant)
    .sort((a, b) => b.rate - a.rate)[0]
  if (ex && !found) return { category: 'Исключение', rate: 0, amount: 0 }
  if (bsEmpty(m) && !found)
    return {
      category: '',
      rate: '',
      amount: '',
      error: 'Нет MCC — проверь мерчанта',
    }
  found = found || selected.sort((a, b) => b.rate - a.rate)[0]
  if (!found) {
    const rule = c.find(r => r[1] === 'На всё'),
      rate = rr.find(r => r[1] === 'На всё')
    if (!rule || !rate) return { category: '', rate: 0, amount: 0 }
    found = { rule, rate: Number(rate[4]) }
  }
  const { rule, rate } = found,
    step = Number(rule[7])
  if (!Number.isFinite(rate) || rate < 0 || !Number.isFinite(step) || step <= 0)
    throw Error('Некорректная ставка/округление ' + p[0])
  const fn =
    rule[8] === 'Вниз'
      ? Math.floor
      : rule[8] === 'Вверх'
        ? Math.ceil
        : rule[8] === 'Математика'
          ? Math.round
          : null
  if (!fn || !['Сумма', 'Кешбэк'].includes(rule[6]))
    throw Error('Неизвестное округление ' + rule[8])
  const sum = bsRound(group.reduce((a, t) => a + Number(t.outcome), 0))
  const round = v => fn(v / step + 1e-10) * step
  return {
    category: rule[1],
    rate,
    amount: bsRound(
      rule[6] === 'Сумма' ? round(sum) * rate : round(sum * rate)
    ),
  }
}
function bsPlanRows(input) {
  const { programs, cats, rates, exceptions, limits, txs } = input
  const rows = input.rows.filter(r => r[14]).map(r => r.slice(0, 21))
  const active = programs.filter(p => p[0] && p[10] === true)
  const pMap = new Map(active.map(p => [p[0], p]))
  if (pMap.size !== active.length) throw Error('Дубли ID программ')
  const bonusIds = new Set(active.map(p => p[9]))
  if (
    bonusIds.size !== active.length ||
    bonusIds.has('') ||
    bonusIds.has(undefined)
  )
    throw Error('Не настроены уникальные бонусные счета')
  const groups = new Map()
  for (const t of txs) {
    if (
      t.deleted ||
      !t.id ||
      Number(t.outcome) <= 0 ||
      bonusIds.has(t.outcomeAccount) ||
      bonusIds.has(t.incomeAccount) ||
      (t.incomeAccount !== t.outcomeAccount
        ? bsEmpty(commentMcc_(t.comment))
        : Number(t.income) !== 0)
    )
      continue
    // Только настроенные карточные счета. Переводы учитываем при явном MCC в комментарии; бонусные счета исключаем.
    const d = bsDay(t.date)
    const ps = active.filter(
      p =>
        p[4] !== 'Ручное' &&
        bsIn(d, p[7], null) &&
        cats.some(
          r =>
            r[9] === p[0] && r[10] === t.outcomeAccount && bsIn(d, r[4], r[5])
        ) &&
        rates.some(
          r => r[5] === p[0] && r[6] === t.outcomeAccount && bsIn(d, r[2], r[3])
        )
    )
    for (const p of ps) {
      // Split: одна операция с одинаковыми created, счётом, датой, мерчантом и MCC.
      const k = [
        p[0],
        t.outcomeAccount,
        d,
        t.created || t.id,
        t.merchant || t.merchantName || t.payee,
        t.mccResolved,
      ].join('|')
      if (!groups.has(k)) groups.set(k, { p, tx: [] })
      groups.get(k).tx.push(t)
    }
  }
  const seen = new Set(),
    candidates = []
  for (const { p, tx } of groups.values()) {
    const ids = tx.map(t => t.id).sort(),
      x = tx[0],
      d = bsDay(x.date),
      a = x.outcomeAccount
    let hits = rows.filter(
      r =>
        r[3] === 'Авто' &&
        r[1] === p[0] &&
        bsIds(r[15]).some(id => ids.includes(id))
    )
    if (hits.length > 1)
      throw Error('Несколько начислений на одну покупку: ' + ids.join(','))
    let r = hits[0]
    const isNew = !r
    if (!r) {
      r = Array(21).fill('')
      r[1] = p[0]
      r[2] = 'Кешбэк'
      r[3] = 'Авто'
      r[11] = true
      r[13] = false
      r[14] = 'AUTO-' + p[0] + '-' + ids.join('_')
      rows.push(r)
    }
    if (seen.has(r[14]))
      throw Error('Неоднозначное разделение покупки: ' + r[14])
    seen.add(r[14])
    const old = JSON.stringify([
      bsDay(r[0]),
      r[4],
      r[5],
      r[6],
      r[7],
      r[8],
      r[15],
      r[20],
    ])
    const calc = bsCalc(tx, p, cats, rates, exceptions)
    r[0] = d
    r[4] = x.merchantName || x.payee || x.originalPayee || ''
    r[5] = calc.category
    r[6] = bsRound(tx.reduce((n, t) => n + Number(t.outcome), 0))
    r[7] = calc.rate
    r[8] = calc.amount
    r[15] = ids.join(',')
    r[20] = a
    r[19] = calc.error || ''
    if (
      isNew ||
      old !== JSON.stringify([d, r[4], r[5], r[6], r[7], r[8], r[15], r[20]])
    )
      r[13] = false
    candidates.push({ r, t: x })
  }
  // Никакой эвристической перепривязки ручного значения к похожей покупке.
  // При замене UUID старое автоначисление отменяется, новое рассчитывается отдельно.
  // Если ручное значение задано на исчезнувшей покупке — нужна проверка человеком.
  const alive = new Set(txs.filter(t => !t.deleted).map(t => t.id))
  for (const r of rows) {
    if (r[3] === 'Авто' && !seen.has(r[14])) {
      if (bsIds(r[15]).some(id => alive.has(id))) {
        r[19] = 'Покупка есть, но не подходит текущим правилам — проверь'
        r[13] = false
      } else if (!bsEmpty(r[9])) {
        r[19] =
          'Исходная покупка отсутствует; ручное значение сохранено, проверь связь'
        r[13] = false
      } else {
        r[8] = 0
        r[13] = false
        r[19] = 'Исходная покупка отменена'
        candidates.push({ r, t: null, cancel: true })
      }
    } else if (r[3] === 'Ручной') candidates.push({ r, t: null })
  }
  // Лимиты: денежные значения за указанный диапазон; ручное значение приоритетно.
  // Пустой лимит не ограничивает расчёт. Все заданные ограничения применяются одновременно.
  const caps = limits
    .filter(r => r[0] && !bsEmpty(r[7]))
    .map(r => {
      if (
        !pMap.has(r[0]) ||
        bsEmpty(r[4]) ||
        bsEmpty(r[5]) ||
        !Number.isFinite(Number(r[7])) ||
        Number(r[7]) < 0
      )
        throw Error('Неполный лимит: ' + r[0])
      if (
        r[6] &&
        !['Разово', 'Период', 'Месяц', 'Ежемесячно', 'Месячный'].includes(r[6])
      )
        throw Error('Неизвестная периодичность лимита: ' + r[6])
      return { r, remaining: Number(r[7]) }
    })
  const matching = r =>
    caps.filter(
      c =>
        c.r[0] === r[1] &&
        r[11] === true &&
        bsIn(bsDay(r[0]), c.r[4], c.r[5]) &&
        (!c.r[2] ||
          c.r[2] === r[20] ||
          cats.some(k => k[0] === c.r[2] && k[10] === r[20])) &&
        (!c.r[3] || c.r[3] === r[5])
    )
  const fixed = rows.filter(r => !bsEmpty(r[9]) && r[11] === true)
  for (const r of fixed)
    for (const c of matching(r)) c.remaining -= Math.max(0, Number(r[9]))
  candidates.sort(
    (a, b) =>
      bsDay(a.r[0]).localeCompare(bsDay(b.r[0])) ||
      Number(a.t?.created || 0) - Number(b.t?.created || 0) ||
      String(a.r[14]).localeCompare(String(b.r[14]))
  )
  for (const { r } of candidates)
    if (bsEmpty(r[9]) && !bsEmpty(r[8]) && r[11] === true) {
      const cap = matching(r)
      if (cap.length)
        r[8] = bsRound(
          Math.max(0, Math.min(Number(r[8]), ...cap.map(c => c.remaining)))
        )
      for (const c of cap) c.remaining -= Number(r[8])
    }
  return { rows, candidates, programs: pMap }
}
function commentMcc_(comment) {
  const text = String(comment ?? '').trim()
  const match =
    text.match(/\[\s*MCC\s+(\d{4})\s*\]/i) ||
    text.match(/\bMCC\s+(\d{4})(?!\d)/i) ||
    text.match(/^(\d{4})$/)
  return match ? Number(match[1]) : ''
}
export { bsPlanRows }
