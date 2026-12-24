import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test'
import { useAppDispatch } from '@/store'
import { core } from '@/zerro-core/redux'
import RefreshButton from '../RefreshButton'

function Harness() {
  const dispatch = useAppDispatch()
  return (
    <div className="flex items-center gap-4">
      <button
        onClick={() => {
          dispatch(core.accounts.update('HSBC USD', { inBalance: false }))
          dispatch(core.accounts.update('HSBC USD', { title: 'Travel' }))
        }}
      >
        Edit
      </button>
      <div data-testid="refresh">
        <RefreshButton />
      </div>
    </div>
  )
}

const meta = {
  title: 'App/Sync/PendingChanges',
  component: Harness,
  parameters: { app: { scenario: 'demo' }, layout: 'centered' },
} satisfies Meta<typeof Harness>
export default meta
type Story = StoryObj<typeof meta>

export const RevertChanges: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Edit' }))
    const refresh = within(canvas.getByTestId('refresh'))
    fireEvent.contextMenu(refresh.getByRole('button'))

    const dialog = within(
      await within(document.body).findByRole('dialog', {
        name: 'Unsent changes',
      })
    )
    await waitFor(() => expect(dialog.getByText(/→ Travel/)).toBeVisible())
    expect(dialog.getByText('In balance: yes → no')).toBeVisible()
    await userEvent.click(
      dialog.getAllByRole('button', { name: /^Revert:/ })[1]
    )
    await waitFor(() =>
      expect(dialog.queryByText('In balance: yes → no')).toBeNull()
    )
    expect(dialog.getByText(/→ Travel/)).toBeVisible()
    expect(dialog.getByRole('button', { name: 'Reapply' })).toBeVisible()
  },
}

export const Mobile: Story = {
  ...RevertChanges,
  globals: { viewport: { value: 'iphone13' } },
}
