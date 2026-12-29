import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test'
import { useAppDispatch, useAppSelector } from '@/store'
import { undoClientCommand } from '@/store/data'
import { core } from '@/zerro-core/redux'
import { TransactionPreview } from '.'

/** The preview with the parts of the purchase next to it. */
function Harness({ initialId = 'Books' }: { initialId?: string }) {
  const [id, setId] = useState(initialId)
  const dispatch = useAppDispatch()
  const transactions = useAppSelector(core.transactions.selectAll)
  const commands = useAppSelector(state => state.data.outbox.length)
  const amounts = Object.values(transactions)
    .filter(tr => tr.payee === initialId && tr.outcome > 0.01 && !tr.deleted)
    .map(tr => tr.outcome)
    .sort((a, b) => b - a)
  return (
    <div className="w-90 rounded-ui-card bg-ui-card text-ui-primary">
      <button onClick={() => dispatch(undoClientCommand())}>Undo</button>
      <output aria-label="Parts">{amounts.join(' + ')}</output>
      <output aria-label="Commands">{commands}</output>
      <TransactionPreview id={id} onClose={() => {}} onOpenOther={setId} />
    </div>
  )
}

const meta = {
  title: 'App/Transactions/SplitDialog',
  component: Harness,
  parameters: {
    layout: 'centered',
    app: { scenario: 'bonuses', route: '/budget' },
  },
} satisfies Meta<typeof Harness>
export default meta
type Story = StoryObj<typeof meta>

/** On a phone the menu is a sheet of buttons. */
async function openSplit(
  canvasElement: HTMLElement,
  role: 'menuitem' | 'button' = 'menuitem'
) {
  const canvas = within(canvasElement)
  const body = within(canvasElement.ownerDocument.body)
  await userEvent.click(await canvas.findByRole('button', { name: 'More' }))
  await userEvent.click(await body.findByRole(role, { name: 'Split' }))
  const dialog = await body.findByRole('dialog', { name: 'Split transaction' })
  return { canvas, body, dialog, form: within(dialog) }
}

export const SplitsAndUndoes: Story = {
  play: async ({ canvasElement }) => {
    const { canvas, dialog, form } = await openSplit(canvasElement)
    const save = form.getByRole('button', { name: 'Split' })
    const remainder = form.getByRole('textbox', { name: 'Remainder' })
    expect(remainder).toHaveValue('700')
    expect(save).toBeDisabled()

    const first = form.getByRole('textbox', { name: 'Part 1' })
    await userEvent.type(first, '800')
    await waitFor(() =>
      expect(
        form.getByText(/The parts exceed the whole amount by/)
      ).toBeVisible()
    )
    expect(save).toBeDisabled()
    await userEvent.clear(first)
    await userEvent.type(first, '700')
    await waitFor(() =>
      expect(form.getByText('Nothing is left for the last part')).toBeVisible()
    )
    expect(save).toBeDisabled()
    await userEvent.clear(first)
    await userEvent.type(first, '500')
    expect(remainder).toHaveValue('200')

    await userEvent.click(form.getByRole('button', { name: 'Add part' }))
    expect(save).toBeDisabled()
    await userEvent.type(form.getByRole('textbox', { name: 'Part 2' }), '50,5')
    expect(remainder).toHaveValue('149,50')

    await userEvent.click(save)
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(canvas.getByLabelText('Parts')).toHaveTextContent(
      '500 + 149.5 + 50.5'
    )
    expect(canvas.getByLabelText('Commands')).toHaveTextContent('1')
    await userEvent.click(canvas.getByRole('button', { name: 'Undo' }))
    expect(canvas.getByLabelText('Parts')).toHaveTextContent('700')
  },
}

export const Mobile: Story = {
  globals: { viewport: { value: 'zerro499' } },
  play: async ({ canvasElement }) => {
    const { canvas, dialog, form } = await openSplit(canvasElement, 'button')
    await userEvent.type(form.getByRole('textbox', { name: 'Part 1' }), '500')
    await userEvent.click(form.getByRole('button', { name: 'Add part' }))
    await userEvent.click(form.getByRole('button', { name: 'Remove part 2' }))
    await userEvent.click(form.getByRole('button', { name: 'Split' }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(canvas.getByLabelText('Parts')).toHaveTextContent('500 + 200')
  },
}

/** Unfinished edits go first: the new sum and time are what gets split. */
export const KeepsUnfinishedEdits: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const amount = await canvas.findByRole('textbox', { name: 'Amount' })
    await userEvent.clear(amount)
    await userEvent.type(amount, '900')
    fireEvent.change(canvas.getByLabelText('Time'), {
      target: { value: '13:37' },
    })
    const { dialog, form } = await openSplit(canvasElement)
    expect(form.getByRole('textbox', { name: 'Remainder' })).toHaveValue('900')
    await userEvent.type(form.getByRole('textbox', { name: 'Part 1' }), '600')
    await userEvent.click(form.getByRole('button', { name: 'Split' }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(canvas.getByLabelText('Parts')).toHaveTextContent('600 + 300')
    expect(canvas.getByLabelText('Time')).toHaveValue('13:37')
  },
}

/** An accrual follows its purchase as a whole. */
export const NotForAccruals: Story = {
  args: { initialId: 'posted' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const body = within(canvasElement.ownerDocument.body)
    await userEvent.click(await canvas.findByRole('button', { name: 'More' }))
    await body.findByRole('menuitem', { name: 'Copy' })
    expect(body.queryByRole('menuitem', { name: 'Split' })).toBeNull()
  },
}
