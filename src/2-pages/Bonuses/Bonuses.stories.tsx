import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'
import { bonusAccruals } from '@/6-shared/localFlag'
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

const openTab = async (root: HTMLElement, name: string | RegExp) => {
  const tabs = within(within(root).getByRole('navigation'))
  await userEvent.click(tabs.getByRole('button', { name }))
}

export const Month: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', { name: /^Market.*5% · Groceries/ })
    ).toHaveTextContent('100 points')
    // The limit leaves 50 of the 90 calculated points.
    await expect(
      canvas.getByRole('button', { name: /^Cafe.*Cut by limit/ })
    ).toHaveTextContent('50 points')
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

export const AccountTransactions: Story = {
  parameters: {
    app: { scenario: 'bonuses', route: '/bonuses', globalWidgets: true },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(
      canvas.getByRole('button', { name: /^Bank.*Accrued/ })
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
  },
}

export const Accrue: Story = {
  play: async ({ canvasElement }) => {
    bonusAccruals.set(false)
    try {
      const canvas = within(canvasElement)
      await openTab(canvasElement, /^To accrue/)
      const accrue = canvas.getByRole('button', { name: 'Accrue (3)' })
      await expect(accrue).toBeDisabled()
      await userEvent.click(canvas.getByRole('button', { name: 'Turn on' }))
      const confirm = within(await screen.findByRole('dialog'))
      await userEvent.click(confirm.getByRole('button', { name: 'Turn on' }))
      await userEvent.click(
        await canvas.findByRole('checkbox', { name: 'Select: Books' })
      )
      await userEvent.click(
        await canvas.findByRole('button', { name: 'Accrue (2)' })
      )
      await waitFor(() =>
        expect(canvas.queryByText('Market')).not.toBeInTheDocument()
      )
      await expect(canvas.getByText('Books')).toBeVisible()
      // An income edited elsewhere waits for a decision.
      await userEvent.click(canvas.getByRole('button', { name: /^Taxi/ }))
      const dialog = within(await screen.findByRole('dialog'))
      await userEvent.click(dialog.getByRole('button', { name: 'Keep' }))
      await waitFor(() =>
        expect(canvas.queryByText('Needs review')).not.toBeInTheDocument()
      )
    } finally {
      bonusAccruals.set(false)
    }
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

export const Rules: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openTab(canvasElement, 'Rules')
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

export const OneProgram: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openTab(canvasElement, 'Rules')
    await userEvent.click(
      canvas.getByRole('button', { name: /^Copy terms to/ })
    )
    await waitFor(() =>
      expect(screen.getByText(/terms copied to/)).toBeVisible()
    )
    // Copying again would overwrite what is there now.
    await userEvent.click(
      canvas.getByRole('button', { name: /^Copy terms to/ })
    )
    const confirm = within(await screen.findByRole('dialog'))
    await userEvent.click(confirm.getByRole('button', { name: /cancel/i }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )

    await userEvent.click(
      canvas.getByRole('button', { name: /^(Add e|E)xceptions/ })
    )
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
    await userEvent.click(canvas.getByRole('button', { name: 'Add category' }))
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
    await openTab(canvasElement, 'Rules')
    await userEvent.click(canvas.getByRole('button', { name: 'Add limit' }))
    const dialog = within(await screen.findByRole('dialog'))
    const now = new Date()
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
    await expect(dialog.getByLabelText('From')).toHaveValue(`${month}-01`)
    await expect(dialog.getByLabelText('To')).toHaveValue(`${month}-${lastDay}`)
    await userEvent.type(dialog.getByLabelText(/^Bonus limit/), '777')
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }))
    // Dates of the whole month do not narrow the limit.
    await expect(
      await canvas.findByRole('button', { name: /^Whole program.*777/ })
    ).toBeVisible()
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

    await openTab(canvasElement, /^To accrue/)
    await userEvent.click(
      await canvas.findByRole('button', { name: /^Market.*Enter bonus/ })
    )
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

export const PasteRules: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await openTab(canvasElement, 'Rules')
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
    await userEvent.click(canvas.getByRole('button', { name: 'Paste JSON' }))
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
      await canvas.findByRole('button', { name: 'Second' })
    ).toBeVisible()
    // The program that was there keeps its rules and rates.
    await expect(
      canvas.getByRole('button', { name: /^Groceries.*5%$/ })
    ).toBeVisible()
  },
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
