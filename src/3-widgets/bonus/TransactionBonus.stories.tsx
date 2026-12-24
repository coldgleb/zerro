import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, screen, userEvent, within } from 'storybook/test'
import { TransactionBonus } from './TransactionBonus'

const meta = {
  title: 'Widgets/Bonus/TransactionBonus',
  component: TransactionBonus,
  args: { id: 'Books' },
  parameters: { app: { scenario: 'bonuses' } },
} satisfies Meta<typeof TransactionBonus>
export default meta

export const AddOffer: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(
      canvas.getByRole('button', { name: 'Add offer points' })
    )
    const dialog = within(await screen.findByRole('dialog'))
    await expect(dialog.getByLabelText(/^Transaction/)).toHaveTextContent(
      'Books'
    )
    await userEvent.type(dialog.getByLabelText('Points'), '300')
    await userEvent.type(dialog.getByLabelText('Offer name'), 'Welcome')
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }))
    // The usual bonus of the purchase stays next to the offer.
    await expect(
      await canvas.findByRole('button', { name: /Offer · Welcome.*300/ })
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: /1% · Everything/ })
    ).toBeVisible()
  },
}
