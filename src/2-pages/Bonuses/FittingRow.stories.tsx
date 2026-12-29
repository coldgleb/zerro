import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { FittingRow } from './FittingRow'

const values = [
  '920 of 1,000 left',
  '920/1,000 left',
  '80 of 1,000',
  '80/1,000',
]

const meta = {
  title: 'App/Bonuses/Fitting row',
  component: FittingRow,
  args: { label: 'Card with a credit limit', values },
} satisfies Meta<typeof FittingRow>
export default meta
type Story = StoryObj<typeof meta>

export const Widths: Story = {
  render: args => (
    <div className="p-4 text-ui-14">
      <div data-testid="row">
        <FittingRow {...args} />
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const box = within(canvasElement).getByTestId('row')
    const [label, value] = box.querySelectorAll('span')
    const seen: string[] = []
    const resize = async (width: number) => {
      box.style.width = `${width}px`
      // The row is measured again after the browser reports its new size.
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    for (let width = 340; width >= 100; width -= 4) {
      await resize(width)
      const text = value.textContent
      if (seen.at(-1) !== text) seen.push(text)
      // The label is whole until the shortest wording is reached.
      if (text !== values.at(-1))
        expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth)
      expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth)
    }
    expect(seen).toEqual(values)
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth)
    await resize(340)
    await waitFor(() => expect(value).toHaveTextContent(values[0]))
  },
}
