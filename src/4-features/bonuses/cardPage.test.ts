import { expect, it } from 'vitest'
import {
  getCardLink,
  parseCardPage,
  readCardPath,
  saveCardPath,
} from './cardPage'

const row = (name: string, codes: string) =>
  `<tr><td><span class="font-medium"> ${name} </span></td><td>${codes}</td></tr>`
const full = (codes: string) =>
  `<span class="short-mcc">…</span> <span class="full-mcc hidden">${codes}</span>`
const section = (id: string, rows: string) => `
  <div class="container"><h2 id="${id}">Heading</h2>
    <table><thead><tr><th>Name</th></tr></thead><tbody>${rows}</tbody></table>
  </div>`
const page = (categories: string, exceptions = '') => `<!DOCTYPE html>
  <h1>Card</h1>
  <div itemprop="additionalProperty"><meta itemprop="name" content="Лимит кешбэка"><span itemprop="value">3000 <b>points</b><br>a month</span></div>
  <div itemprop="additionalProperty"><meta itemprop="name" content="Доставка"><span itemprop="value">Yes</span></div>
  <time datetime="2026-10-26" itemprop="dateModified">26.10.2026</time>
  ${section('cashback-category', categories)}
  ${exceptions && section('mcc-exceptions', exceptions)}`

it('reads categories, exceptions, the date and notes', () => {
  const link = (code: string) => `<a href="#">${code}</a>`
  expect(
    parseCardPage(
      page(
        row('On everything', '1% on all purchases') +
          row('Food', full(`${link('5411')}, ${link('3990')}, 5812-5814`)) +
          row(' food', full(link('5499'))) +
          row('Partners', full(link('3991'))) +
          row('Pets', '<span class="short-mcc">0742, 5995</span>'),
        row('Codes', full('6010, 6011'))
      )
    )
  ).toEqual({
    title: 'Card',
    updated: '2026-10-26',
    categories: [
      {
        name: 'Food',
        mcc: [
          [5411, 5411],
          [5499, 5499],
          [5812, 5814],
        ],
      },
      {
        name: 'Pets',
        mcc: [
          [742, 742],
          [5995, 5995],
        ],
      },
    ],
    exceptions: [[6010, 6011]],
    notes: [{ name: 'Лимит кешбэка', text: '3000 points a month' }],
  })
})

it('refuses a page that it cannot read in full', () => {
  const food = row('Food', full('5411'))
  expect(parseCardPage('<h1>Just a moment</h1>')).toBeNull()
  expect(parseCardPage(page(food + row('Pets', full('soon'))))).toBeNull()
  expect(parseCardPage(page(food, row('Codes', full('all'))))).toBeNull()
  expect(parseCardPage(page(food))).not.toHaveProperty('exceptions')
})

it('accepts links to cards of the site only', () => {
  for (const link of [
    'https://procash.app/bank/psb/psb-card',
    ' procash.app/bank/psb/psb-card/?from=app#mcc ',
    '/bank/psb/psb-card',
  ])
    expect(readCardPath(link)).toBe('/bank/psb/psb-card')
  for (const link of [
    '',
    'https://procash.app/bank/psb',
    'https://procash.app/terms',
    'https://other.test/bank/psb/psb-card',
    'https://procash.app.other.test/bank/psb/psb-card',
  ])
    expect(readCardPath(link)).toBeNull()
})

it('remembers the link of a program', () => {
  expect(getCardLink('one', 'Unknown')).toBe('')
  expect(readCardPath(getCardLink('one', 'ПСБ'))).toMatch(/^\/bank\/psb\//)
  saveCardPath('one', '/bank/psb/other')
  expect(getCardLink('one', 'ПСБ')).toBe('https://procash.app/bank/psb/other')
})
