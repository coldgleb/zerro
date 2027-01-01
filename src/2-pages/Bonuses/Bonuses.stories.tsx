import type { Meta, StoryObj } from '@storybook/react-vite'
import {
  expect,
  screen,
  spyOn,
  userEvent,
  waitFor,
  within,
} from 'storybook/test'
import Bonuses from './index'

const meta = {
  title: 'App/Bonuses/Page',
  component: Bonuses,
  parameters: {
    layout: 'fullscreen',
    app: { scenario: 'bonuses', route: '/bonuses' },
  },
} satisfies Meta<typeof Bonuses>
export default meta
type Story = StoryObj<typeof meta>

/** Opens a menu of the page and chooses an action in it. */
const chooseAction = async (root: HTMLElement, menu: string, name: RegExp) => {
  await userEvent.click(within(root).getByRole('button', { name: menu }))
  // A phone shows the same actions as buttons of a drawer.
  // The page can show the same words, so look only inside the popup.
  await userEvent.click(
    await screen.findByText(name, {
      selector: ':is([role="menu"], [role="dialog"]) *',
    })
  )
}

const openTab = async (root: HTMLElement, name: string | RegExp) => {
  const tabs = within(within(root).getByRole('navigation'))
  await userEvent.click(tabs.getByRole('button', { name }))
}

const openBankRules = async (root: HTMLElement) => {
  await openTab(root, 'Rules')
  await userEvent.click(within(root).getByRole('button', { name: /^Bank/ }))
}

export const Month: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', {
        name: /^Market.*5% of .*2.000.* · Groceries/,
      })
    ).toHaveTextContent('100 points')
    // The limit leaves 50 of the 90 calculated points.
    await expect(
      canvas.getByRole('button', { name: /^Cafe.*Cut by limit/ })
    ).toHaveTextContent('50 points')
    await expect(canvas.getByText('0 of 50 left')).toBeVisible()
    await userEvent.click(
      canvas.getByRole('switch', { name: 'Missing data: 1' })
    )
    await expect(canvas.queryByText('Market')).not.toBeInTheDocument()
    await userEvent.click(canvas.getByRole('button', { name: /^Kiosk/ }))
    const dialog = within(await screen.findByRole('dialog'))
    await userEvent.type(dialog.getByLabelText('MCC'), '5411')
    await userEvent.click(dialog.getByRole('button', { name: 'Apply' }))
    await waitFor(() =>
      expect(screen.getByRole('dialog')).toHaveTextContent('Total7 points')
    )
  },
}

/** A very wide screen shows the working tabs next to the month. */
export const Dashboard: Story = {
  parameters: {
    app: { scenario: 'bonuses', route: '/bonuses?tab=accrue' },
  },
  globals: { viewport: { value: 'zerroWide' }, locale: 'en' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const tabs = within(canvas.getByRole('navigation'))
    await expect(tabs.getAllByRole('button')).toHaveLength(3)
    // A link to a tab that has moved here opens the month.
    await expect(tabs.getByRole('button', { name: /^Month/ })).toHaveAttribute(
      'aria-current',
      'page'
    )
    await expect(canvas.getByText('Purchases')).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Add offer points' })
    ).toBeVisible()
    await userEvent.type(canvas.getByLabelText('MCC'), '5411')
    // Both cards of the program give the same bonus.
    await expect(
      await canvas.findAllByText('Bank · 5% · Groceries')
    ).toHaveLength(2)
  },
}

export const AccountTransactions: Story = {
  parameters: {
    app: { scenario: 'bonuses', route: '/bonuses', globalWidgets: true },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(
      canvas.getByRole('button', { name: /^Bank.*Balance/ })
    )
    const list = within(
      await screen.findByRole('dialog', { name: 'Bank points' })
    )
    // Accrual, expense and transfer of the bonus account, but no card purchase.
    // The list fades in while it opens.
    await waitFor(() => expect(list.getByText('posted')).toBeVisible())
    await expect(list.getByText('Points spent')).toBeVisible()
    await expect(list.getByText('Points moved')).toBeVisible()
    await expect(list.queryByText('Market')).not.toBeInTheDocument()
  },
}

const addOffer = async (canvasElement: HTMLElement) => {
  await openTab(canvasElement, 'Offers')
  await userEvent.click(
    within(canvasElement).getByRole('button', { name: 'Add offer points' })
  )
  const dialog = within(await screen.findByRole('dialog'))
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
  await userEvent.type(dialog.getByLabelText('Points'), '300')
  return dialog
}

export const OfferPoints: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const dialog = await addOffer(canvasElement)
    await userEvent.type(dialog.getByLabelText('Offer name'), 'Welcome')
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }))
    const row = await canvas.findByRole('button', { name: /^Welcome.*Offer/ })
    await expect(row).toHaveTextContent('300 points')
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    await userEvent.click(row)
    const saved = within(await screen.findByRole('dialog'))
    await userEvent.click(saved.getByRole('button', { name: 'Delete' }))
    const confirm = within(await screen.findByRole('alertdialog'))
    await userEvent.click(confirm.getByRole('button', { name: 'Delete' }))
    await expect(
      await canvas.findByText('No offer points this month.')
    ).toBeVisible()
  },
}

export const UnmatchedIncome: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const total = canvas.getByRole('button', { name: /^Bank.*Balance 94/ })
    await expect(total).toHaveTextContent('222 points')
    await userEvent.click(canvas.getByRole('button', { name: 'Count: Gift' }))
    await waitFor(() =>
      expect(canvas.queryByText('Unmatched income')).not.toBeInTheDocument()
    )
    await expect(total).toHaveTextContent('247 points')
    await openTab(canvasElement, 'Offers')
    await expect(
      canvas.getByRole('button', { name: /^Gift.*25 points.*Accrued/ })
    ).toBeVisible()
  },
}

export const OfferForPurchase: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const dialog = await addOffer(canvasElement)
    await userEvent.click(dialog.getByLabelText(/^Transaction/))
    await userEvent.click(await screen.findByRole('option', { name: /Books/ }))
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }))
    await expect(
      await canvas.findByRole('button', { name: /^Books.*Offer.*300/ })
    ).toBeVisible()
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    // The month adds the offer to its purchase and keeps both parts visible.
    await openTab(canvasElement, /^Month/)
    await expect(
      canvas.getByRole('button', { name: /^Books.*307 points/ })
    ).toBeVisible()
    await userEvent.click(
      canvas.getByRole('button', { name: /^Offer.*300 points$/ })
    )
    await expect(
      within(await screen.findByRole('dialog')).getByLabelText('Points')
    ).toHaveValue('300')
  },
}

export const Waiting: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const tabs = within(canvas.getByRole('navigation'))
    await expect(tabs.getByRole('button', { name: 'Month 2' })).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: /^Bank.*Not accrued 157/ })
    ).toBeVisible()
    // An income edited elsewhere waits for a decision.
    const notice = canvas.getByRole('heading', { name: 'Needs review' })
    await userEvent.click(
      within(notice.closest('section')!).getByRole('button', { name: /^Taxi/ })
    )
    const dialog = within(await screen.findByRole('dialog'))
    await userEvent.click(dialog.getByRole('button', { name: 'Keep' }))
    await waitFor(() => expect(notice).not.toBeInTheDocument())
    await userEvent.keyboard('{Escape}')
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    // Purchases before automatic accruals are settled by hand.
    await expect(canvas.getByText('Not accrued in past months')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Accrue (1)' }))
    await waitFor(() =>
      expect(
        canvas.queryByText('Not accrued in past months')
      ).not.toBeInTheDocument()
    )
    await expect(tabs.getByRole('button', { name: 'Month' })).toBeVisible()
  },
}

export const WhichCard: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openTab(canvasElement, 'Which card')
    await userEvent.type(canvas.getByLabelText('MCC'), '5814')
    // The cafe limit is already spent, and its rate serves one card only.
    await waitFor(() => {
      expect(canvas.getByText(/10% · Cafes · Cut by limit/)).toBeVisible()
      expect(canvas.getByText(/1% · Everything/)).toBeVisible()
    })
  },
}

export const FrequentPlace: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openTab(canvasElement, 'Which card')
    const places = within(
      canvas.getByRole('group', { name: 'Frequent places' })
    )
    await userEvent.click(places.getByRole('button', { name: 'Market' }))
    await expect(canvas.getByLabelText('MCC')).toHaveValue('5411')
  },
}

/** A place that purchases only name in plain text can keep a code too. */
export const RememberPlaceMcc: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openTab(canvasElement, 'Which card')
    await userEvent.click(canvas.getByLabelText(/^Place/))
    await userEvent.click(await screen.findByRole('option', { name: 'Kiosk' }))
    await userEvent.type(canvas.getByLabelText('MCC'), '5411')
    const remember = { name: 'Remember MCC for the place' }
    await userEvent.click(await canvas.findByRole('button', remember))
    await waitFor(() =>
      expect(canvas.queryByRole('button', remember)).not.toBeInTheDocument()
    )
    await openTab(canvasElement, /^Month/)
    await userEvent.click(canvas.getByRole('button', { name: /^Kiosk/ }))
    const dialog = within(await screen.findByRole('dialog'))
    await expect(dialog.getByLabelText('MCC')).toHaveValue('5411')
    await expect(
      dialog.getByRole('button', { name: 'Whole place' })
    ).toHaveAttribute('aria-pressed', 'true')
  },
}

export const PlacesWithoutMcc: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openTab(canvasElement, 'No MCC')
    await expect(canvas.queryByText('Market')).not.toBeInTheDocument()
    // The code of the only purchase is offered, so it needs a confirmation.
    await expect(canvas.getByLabelText('MCC: Books')).toHaveValue('5942')
    const kiosk = canvas.getByLabelText('MCC: Kiosk')
    const row = within(kiosk.closest('li')!)
    const remember = row.getByRole('button', { name: 'Remember' })
    await expect(remember).toBeDisabled()
    await userEvent.type(kiosk, '5411')
    await userEvent.click(remember)
    await waitFor(() =>
      expect(canvas.queryByText('Kiosk')).not.toBeInTheDocument()
    )
  },
}

export const DigitsInComments: Story = {
  parameters: { app: { scenario: 'bonus-comments', route: '/bonuses' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // The fixture has two such comments, and one of them is a year.
    await openTab(canvasElement, 'No MCC')
    const code = canvas.getByRole('checkbox', { name: /^5942 · Bookshop/ })
    const year = canvas.getByRole('checkbox', { name: /^2026 · Calendar/ })
    await expect(code).toBeChecked()
    await expect(year).not.toBeChecked()
    await userEvent.click(
      canvas.getByRole('button', { name: 'Save as MCC (1)' })
    )
    await waitFor(() => expect(code).not.toBeInTheDocument())
    await expect(year).toBeVisible()
    // Nothing is left that looks like a code, so Month does not mention it.
    await openTab(canvasElement, /^Month/)
    await expect(
      canvas.queryByText('Digits in comments')
    ).not.toBeInTheDocument()
  },
}

export const DigitsInCommentsMobile: Story = {
  ...DigitsInComments,
  globals: { viewport: { value: 'iphone13' }, locale: 'en' },
}

export const PlacesWithoutMccMobile: Story = {
  ...PlacesWithoutMcc,
  globals: { viewport: { value: 'iphone13' }, locale: 'en' },
}

export const Rules: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openBankRules(canvasElement)
    await userEvent.click(
      canvas.getByRole('button', { name: /^Groceries.*5%$/ })
    )
    const dialog = within(await screen.findByRole('dialog'))
    const mcc = dialog.getByLabelText('MCC')
    await userEvent.type(mcc, ', 58125')
    await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.clear(mcc)
    await userEvent.type(mcc, '5411, 5499')
    const rate = dialog.getByLabelText('Rate')
    await userEvent.clear(rate)
    await userEvent.type(rate, '7')
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }))
    await expect(
      await canvas.findByRole('button', { name: /5411, 5499.*7%$/ })
    ).toBeVisible()
    await userEvent.click(
      canvas.getByRole('button', { name: /^Copy all terms to/ })
    )
    await expect(
      await canvas.findByRole('button', { name: /5411, 5499.*7%$/ })
    ).toBeVisible()
    // The rate for everything leads whatever the others are.
    const rows = canvas.getAllByRole('button', { name: /%$/ })
    await expect(rows[0]).toHaveAccessibleName(/^Everything/)
  },
}

export const RulesWithoutRate: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openTab(canvasElement, 'Rules')
    // A closed card lists only the categories that earn something.
    const card = canvas.getByRole('button', { name: /^Bank/ })
    await expect(card).toHaveAttribute('aria-expanded', 'false')
    await expect(within(card).getByText('5% Groceries')).toBeVisible()
    await expect(within(card).getByText('1% Everything')).toBeVisible()
    await expect(canvas.queryByText(/Fuel/)).not.toBeInTheDocument()
    await userEvent.click(card)
    await expect(
      canvas.getByRole('button', { name: /^Fuel.*5541-5542.*no rate$/ })
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: /^Exceptions.*6010-6011/ })
    ).toBeVisible()
    // The limit of a category stands under it and opens its own dialog.
    await userEvent.click(
      canvas.getByRole('button', { name: /^Limit.*50 points$/ })
    )
    const dialog = within(await screen.findByRole('dialog'))
    await expect(dialog.getByLabelText(/^Bonus limit/)).toHaveValue('50')
  },
}

export const OneProgram: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openBankRules(canvasElement)
    await chooseAction(canvasElement, 'Actions: Bank', /^Copy terms to/)
    await waitFor(() =>
      expect(screen.getByText(/terms copied to/)).toBeVisible()
    )
    // Copying again would overwrite what is there now.
    await chooseAction(canvasElement, 'Actions: Bank', /^Copy terms to/)
    const confirm = within(await screen.findByRole('dialog'))
    await userEvent.click(confirm.getByRole('button', { name: /cancel/i }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )

    await userEvent.click(canvas.getByRole('button', { name: /^Exceptions/ }))
    const dialog = within(await screen.findByRole('dialog'))
    const mcc = dialog.getByLabelText('MCC')
    await userEvent.clear(mcc)
    await userEvent.type(mcc, '6011, 3989-3993')
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }))
    await expect(
      await canvas.findByRole('button', {
        name: /^Exceptions.*3989, 3993, 6011/,
      })
    ).toBeVisible()

    // A closing dialog returns the focus and would interrupt typing.
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    await chooseAction(canvasElement, 'Actions: Bank', /^Add category/)
    const category = within(await screen.findByRole('dialog'))
    await userEvent.type(category.getByLabelText('Name'), 'groceries')
    await userEvent.type(category.getByLabelText('MCC'), '5411')
    await expect(
      category.getByText('This category already exists.')
    ).toBeVisible()
    await expect(category.getByRole('button', { name: 'Save' })).toBeDisabled()
  },
}

export const AddLimit: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openBankRules(canvasElement)
    await chooseAction(canvasElement, 'Actions: Bank', /^Add limit/)
    const dialog = within(await screen.findByRole('dialog'))
    const now = new Date()
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
    await expect(dialog.getByLabelText('From')).toHaveValue(`${month}-01`)
    await expect(dialog.getByLabelText('To')).toHaveValue(`${month}-${lastDay}`)
    await userEvent.type(dialog.getByLabelText(/^Bonus limit/), '777')
    // Dates of the whole month do not narrow the limit, and an overall one is
    // set in another dialog.
    await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.click(dialog.getByLabelText(/^Category/))
    await userEvent.click(
      await screen.findByRole('option', { name: 'Groceries' })
    )
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }))
    await expect(
      await canvas.findByRole('button', { name: /^Limit.*777 points$/ })
    ).toBeVisible()
  },
}

export const CategorySpendingLimit: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openBankRules(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: /^Cafes/ }))
    const dialog = within(await screen.findByRole('dialog'))
    await expect(dialog.getByLabelText(/^Bonus limit/)).toHaveValue('50')
    await userEvent.click(dialog.getByLabelText(/^Limit/))
    await userEvent.click(
      await screen.findByRole('option', { name: 'On purchases' })
    )
    // Points do not turn into rubles, so the amount is asked again.
    await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.type(dialog.getByLabelText(/^Purchase limit/), '600')
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }))
    await expect(
      await canvas.findByRole('button', { name: /^Purchase limit.*600/ })
    ).toBeVisible()
    await expect(
      canvas.queryByRole('button', { name: /^Limit.*50 points$/ })
    ).not.toBeInTheDocument()
    // The month earns 10% of the first 600 rubles.
    await openTab(canvasElement, /^Month/)
    await expect(
      canvas.getByRole('button', { name: /^Cafe.*Cut by limit/ })
    ).toHaveTextContent('60 points')
    await expect(canvas.getByText(/^0 of 600.₽ left$/)).toBeVisible()
  },
}

const openOverallLimit = async (canvasElement: HTMLElement) => {
  await chooseAction(canvasElement, 'Actions: Bank', /^Overall limit$/)
  return within(await screen.findByRole('dialog'))
}

const saveOverallLimit = async (
  dialog: Awaited<ReturnType<typeof openOverallLimit>>,
  amount: string
) => {
  const input = dialog.getByLabelText(/^Bonus limit/)
  await userEvent.clear(input)
  await userEvent.type(input, amount)
  await userEvent.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  )
}

/** Set once, it holds in later months. One month can differ. */
export const OverallLimit: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const row = (amount: number) =>
      canvas.findByRole('button', {
        name: new RegExp(`^Overall limit.*${amount} points$`),
      })
    await openBankRules(canvasElement)
    await saveOverallLimit(await openOverallLimit(canvasElement), '700')
    await expect(await row(700)).toBeVisible()

    const dialog = await openOverallLimit(canvasElement)
    await userEvent.click(
      dialog.getByRole('switch', { name: 'Only this month' })
    )
    await waitFor(() =>
      expect(dialog.getByText(/usual amount of 700 returns/)).toBeVisible()
    )
    await saveOverallLimit(dialog, '900')
    await expect(await row(900)).toHaveTextContent('Only this month')

    await userEvent.click(canvas.getByRole('button', { name: 'Next month' }))
    await expect(await row(700)).toBeVisible()

    // A month that is over changes alone.
    for (let i = 0; i < 2; i++)
      await userEvent.click(
        canvas.getByRole('button', { name: 'Previous month' })
      )
    const past = await openOverallLimit(canvasElement)
    await expect(
      past.getByRole('switch', { name: 'Only this month' })
    ).toHaveAttribute('data-disabled')
    await waitFor(() =>
      expect(past.getByText(/^This month is over/)).toBeVisible()
    )
  },
}

export const OverallLimitMobile: Story = {
  globals: { viewport: { value: 'iphone13' }, locale: 'en' },
  play: async ({ canvasElement }) => {
    await openBankRules(canvasElement)
    const dialog = await openOverallLimit(canvasElement)
    await waitFor(() => expect(dialog.getByText(/^Holds from/)).toBeVisible())
  },
}

export const ManualProgram: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openTab(canvasElement, 'Rules')
    await userEvent.click(canvas.getByRole('button', { name: 'Add program' }))
    const dialog = within(await screen.findByRole('dialog'))
    await userEvent.type(dialog.getByLabelText('Name'), 'Store club')
    await userEvent.click(
      dialog.getByRole('switch', { name: 'Enter bonuses by hand' })
    )
    await userEvent.type(dialog.getByLabelText('Places'), 'Market')
    await userEvent.type(dialog.getByLabelText('Unit'), 'pts')
    const rate = dialog.getByLabelText('Rubles per unit')
    await userEvent.clear(rate)
    await userEvent.type(rate, '0.1')
    await userEvent.click(dialog.getByLabelText(/^Bonus account/))
    await userEvent.click(
      await screen.findByRole('option', { name: /Bank points/ })
    )
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )

    await openTab(canvasElement, /^Month/)
    const [waiting] = await canvas.findAllByRole('button', {
      name: /^Market.*Enter bonus/,
    })
    await userEvent.click(waiting)
    const bonus = within(await screen.findByRole('dialog'))
    await expect(bonus.queryByLabelText('MCC')).not.toBeInTheDocument()
    const amount = bonus.getByLabelText('Bonus')
    await userEvent.clear(amount)
    await userEvent.type(amount, '120')
    await userEvent.click(bonus.getByRole('button', { name: 'Save' }))
    const row = await canvas.findByRole('button', {
      name: /^Market.*Store club/,
    })
    await expect(row).toHaveTextContent('120 pts')
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    await userEvent.click(row)
    await expect(await screen.findByRole('dialog')).toHaveTextContent(
      /In rubles.*12/
    )
  },
}

/** No field may reach past the content of its dialog. */
const expectFieldsToFit = (dialog: HTMLElement) => {
  const form = dialog.querySelector('.grid')!
  const { right } = form.getBoundingClientRect()
  for (const button of within(form as HTMLElement).getAllByRole('button'))
    expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(right + 1)
  expect(form.scrollWidth).toBeLessThanOrEqual(form.clientWidth)
}

export const ProgramWithManyCards: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openTab(canvasElement, 'Rules')
    await userEvent.click(canvas.getByRole('button', { name: 'Add program' }))
    const popup = await screen.findByRole('dialog')
    const cards = within(popup).getByLabelText(/^Program cards/)
    await userEvent.click(cards)
    const options = await screen.findAllByRole('option')
    const names = options.slice(0, 5).map(option => option.textContent)
    for (const option of options.slice(0, 5)) await userEvent.click(option)
    await userEvent.keyboard('{Escape}')
    await waitFor(() =>
      expect(screen.queryByRole('option')).not.toBeInTheDocument()
    )
    // Every chosen card has its own line, in the order of the list.
    const lines = [...cards.querySelectorAll('[title]')]
    await expect(lines).toHaveLength(5)
    lines.forEach((line, index) => {
      expect(names[index]).toContain(line.textContent)
      if (index)
        expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(
          lines[index - 1].getBoundingClientRect().bottom - 1
        )
    })
    // A long name is cut instead of widening the dialog.
    lines[0].textContent = 'A very long card name '.repeat(8)
    expectFieldsToFit(popup)
  },
}

export const ProgramWithNewAccount: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openTab(canvasElement, 'Rules')
    await userEvent.click(canvas.getByRole('button', { name: 'Add program' }))
    const popup = await screen.findByRole('dialog')
    const dialog = within(popup)
    await userEvent.type(dialog.getByLabelText('Name'), 'Bank points')
    await userEvent.click(dialog.getByLabelText(/^Program cards/))
    await userEvent.click(
      await screen.findByRole('option', { name: /^Ruble card 1/ })
    )
    await expect(
      screen.queryByRole('option', { name: /^N26 EUR/ })
    ).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await waitFor(() =>
      expect(screen.queryByRole('option')).not.toBeInTheDocument()
    )
    await userEvent.click(dialog.getByLabelText(/^Bonus account/))
    await userEvent.click(
      await screen.findByRole('option', { name: 'Create new account' })
    )
    // The account takes the name of the program, which is already used here.
    const name = await dialog.findByLabelText('Account name')
    await expect(name).toHaveValue('Bank points')
    const save = dialog.getByRole('button', { name: 'Save' })
    await expect(
      dialog.getByText('An account with this name already exists.')
    ).toBeVisible()
    await expect(save).toBeDisabled()
    await userEvent.clear(name)
    await userEvent.type(name, 'Second points')
    const rate = dialog.getByLabelText('Rubles per unit')
    await userEvent.clear(rate)
    await userEvent.type(rate, '0.1')
    const opening = dialog.getByLabelText('Opening balance')
    await userEvent.clear(opening)
    await userEvent.type(opening, '500')
    await expect(
      dialog.getByText('The balance without cashback that Zerro will accrue.')
    ).toBeVisible()
    expectFieldsToFit(popup)
    await userEvent.click(save)
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    // 500 units are shown again after a conversion to rubles and back.
    await openTab(canvasElement, /^Month/)
    await expect(
      await canvas.findByRole('button', { name: /^Bank points.*500/ })
    ).toBeVisible()
  },
}

export const ProgramWithNewAccountMobile: Story = {
  ...ProgramWithNewAccount,
  globals: { viewport: { value: 'iphone13' }, locale: 'en' },
}

export const ProgramWithManyCardsMobile: Story = {
  ...ProgramWithManyCards,
  globals: { viewport: { value: 'iphone13' }, locale: 'en' },
}

export const PasteRules: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openBankRules(canvasElement)
    const rules = JSON.stringify({
      format: 'zerro-bonuses',
      version: 1,
      programs: {
        second: {
          name: 'Second',
          payout: 'HSBC USD',
          accounts: ['HSBC USD'],
          unit: '',
          unitRate: 1,
          rounding: { base: 'bonus', mode: 'down', step: 1 },
          categories: {
            all: { name: 'All', mcc: [], merchants: [], base: true },
          },
          exceptions: {},
        },
      },
      terms: {
        [new Date().toISOString().slice(0, 7)]: {
          rates: { second: { program: 'second', category: 'all', rate: 0.02 } },
          limits: {},
        },
      },
      entries: {},
    })
    await chooseAction(canvasElement, 'Rules file', /^Paste JSON/)
    const dialog = within(await screen.findByRole('dialog'))
    const field = dialog.getByLabelText('JSON')
    await userEvent.click(field)
    await userEvent.paste(rules.slice(0, -5))
    await expect(
      dialog.getByRole('button', { name: 'Continue' })
    ).toBeDisabled()
    await userEvent.clear(field)
    await userEvent.paste('```json\n' + rules + '\n```')
    await userEvent.click(dialog.getByRole('button', { name: 'Continue' }))
    const confirm = await screen.findByText(/Will be added: Second\./)
    await expect(confirm).toHaveTextContent('Other programs stay as they are.')
    await userEvent.click(screen.getByRole('button', { name: 'Load' }))
    await expect(
      await canvas.findByRole('button', { name: /^Second/ })
    ).toBeVisible()
    // The program that was there keeps its rules and rates.
    await expect(
      canvas.getByRole('button', { name: /^Groceries.*5%$/ })
    ).toBeVisible()
  },
}

const cardRow = (name: string, codes: string) =>
  `<tr><td><span class="font-medium">${name}</span></td><td><span class="full-mcc">${codes}</span></td></tr>`
const cardPage = `<h1>Bank card</h1>
  <time datetime="2026-10-26" itemprop="dateModified"></time>
  <div itemprop="additionalProperty"><meta itemprop="name" content="Лимит кешбэка"><span itemprop="value">3000 a month</span></div>
  <div class="container"><h2 id="cashback-category"></h2><table><tbody>
    ${cardRow('Groceries', '5411, 5499')}
    ${cardRow('Restaurants', '5812-5814')}
    ${cardRow('Pets', '0742, 5995')}
    ${cardRow('Books', '5942')}
  </tbody></table></div>
  <div class="container"><h2 id="mcc-exceptions"></h2><table><tbody>
    ${cardRow('Codes', '6010, 6011, 6012')}
  </tbody></table></div>`

export const CompareWithCardPage: Story = {
  beforeEach: () => {
    const real = window.fetch
    let failed = false
    const mock = spyOn(window, 'fetch').mockImplementation((input, init) => {
      if (!String(input).startsWith('/api/card-page')) return real(input, init)
      const body = failed ? { html: cardPage } : { error: 'not_found' }
      failed = true
      return Promise.resolve(Response.json(body))
    })
    return () => mock.mockRestore()
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openBankRules(canvasElement)
    await chooseAction(canvasElement, 'Actions: Bank', /^Compare with PROCASH/)
    const dialog = within(await screen.findByRole('dialog'))
    const link = dialog.getByLabelText('Card link')
    const compare = dialog.getByRole('button', { name: 'Compare' })
    await userEvent.clear(link)
    await userEvent.type(link, 'https://other.test/bank/some/card')
    await expect(compare).toBeDisabled()
    await userEvent.clear(link)
    await userEvent.type(link, 'https://procash.app/bank/some/card')
    await userEvent.click(compare)
    await expect(await dialog.findByRole('alert')).toHaveTextContent(
      'PROCASH has no such card.'
    )
    await userEvent.click(compare)
    await expect(
      await dialog.findByText(/updated 26 October 2026|updated .*2026/)
    ).toBeVisible()
    await expect(dialog.queryByRole('alert')).not.toBeInTheDocument()
    await expect(dialog.getByText(/Restaurants = Cafes/)).toBeVisible()
    // Nothing is selected until the owner picks it.
    await expect(
      dialog.getByRole('button', { name: 'Apply (0)' })
    ).toBeDisabled()
    await userEvent.click(dialog.getByRole('button', { name: 'Select all' }))
    await expect(
      dialog.getByRole('button', { name: 'Apply (2)' })
    ).toBeEnabled()
    await userEvent.click(
      dialog.getByRole('button', { name: 'Clear selection' })
    )
    await userEvent.click(dialog.getByRole('checkbox', { name: /^Groceries/ }))
    await userEvent.click(dialog.getByRole('button', { name: 'Apply (1)' }))
    await expect(
      await canvas.findByRole('button', { name: /^Groceries.*5411, 5499.*5%$/ })
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: /^Exceptions.*6010-6011/ })
    ).toBeVisible()
  },
}

export const CompareWithCardPageMobile: Story = {
  ...CompareWithCardPage,
  globals: { viewport: { value: 'iphone13' }, locale: 'en' },
}

export const RulesMobile: Story = {
  ...Rules,
  globals: { viewport: { value: 'iphone13' }, locale: 'en' },
}

export const NoPrograms: Story = {
  parameters: { app: { scenario: 'demo', route: '/bonuses' } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('No programs yet')
    ).toBeVisible()
  },
}

const setThreshold = async (canvasElement: HTMLElement, amount: string) => {
  await chooseAction(canvasElement, 'Actions: Bank', /^Spending threshold$/)
  const dialog = within(await screen.findByRole('dialog'))
  const input = dialog.getByLabelText(/^Spending per month/)
  await userEvent.clear(input)
  await userEvent.type(input, amount)
  await userEvent.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  )
}

export const SpendingThreshold: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openBankRules(canvasElement)
    await setThreshold(canvasElement, '10000')
    await expect(
      canvas.getByRole('button', { name: /^Spending threshold.*10.000/ })
    ).toBeVisible()
    await openTab(canvasElement, /^Month/)
    // The kiosk has no MCC, so its 150 do not count.
    await expect(canvas.getByText(/^5.300 of 10.000/)).toBeVisible()
  },
}

/** A closed month below the threshold loses its accrued bonuses. */
export const BurnedBonuses: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Accrue (1)' }))
    await openTab(canvasElement, 'Rules')
    while (!canvas.queryByRole('button', { name: /^November 2026/i }))
      await userEvent.click(
        canvas.getByRole('button', { name: 'Previous month' })
      )
    await setThreshold(canvasElement, '1000')
    await openTab(canvasElement, /^Month/)
    await expect(canvas.getByText(/^400 of 1.000/)).toBeVisible()
    await userEvent.click(
      canvas.getByRole('button', { name: /^Burned bonuses.*4 points/ })
    )
    await expect(await screen.findByRole('dialog')).toHaveTextContent(
      'Offers stay'
    )
  },
}

const setMinTransfer = async (
  canvasElement: HTMLElement,
  unit: string,
  amount?: string
) => {
  await chooseAction(canvasElement, 'Actions: Bank', /^Program settings$/)
  const dialog = within(await screen.findByRole('dialog'))
  const unitInput = dialog.getByLabelText('Unit')
  await userEvent.clear(unitInput)
  await userEvent.type(unitInput, unit)
  if (amount === undefined) {
    await expect(
      dialog.queryByLabelText(/^Minimum transfer/)
    ).not.toBeInTheDocument()
  } else {
    const input = dialog.getByLabelText(/^Minimum transfer/)
    await userEvent.clear(input)
    if (amount) await userEvent.type(input, amount)
  }
  await userEvent.click(dialog.getByRole('button', { name: 'Save' }))
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  )
}

/** The bonus account holds 94. Only a program in rubles has a minimum. */
export const MinimumTransfer: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByText(/^Transfer/)).not.toBeInTheDocument()
    await openBankRules(canvasElement)
    await setMinTransfer(canvasElement, 'RUB', '90')
    await openTab(canvasElement, /^Month/)
    await expect(canvas.getByText('94 of 90')).toBeVisible()
    await openTab(canvasElement, 'Rules')
    await setMinTransfer(canvasElement, '₽', '')
    await openTab(canvasElement, /^Month/)
    await expect(canvas.queryByText('94 of 90')).not.toBeInTheDocument()
    await openTab(canvasElement, 'Rules')
    await setMinTransfer(canvasElement, '₽', '500')
    await openTab(canvasElement, /^Month/)
    await expect(canvas.getByText('406 of 500 left')).toBeVisible()
    await openTab(canvasElement, 'Rules')
    await setMinTransfer(canvasElement, 'points')
    await openTab(canvasElement, /^Month/)
    await expect(canvas.queryByText('406 of 500 left')).not.toBeInTheDocument()
  },
}

export const MinimumTransferMobile: Story = {
  ...MinimumTransfer,
  globals: { viewport: { value: 'iphone13' }, locale: 'en' },
}
