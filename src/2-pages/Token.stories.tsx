import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { i18n } from '@/6-shared/localization'
import { useAppDispatch } from '@/store'
import { setToken } from '@/store/token'
import Token from './Token'

const meta = {
  title: 'App/Token',
  component: Token,
  parameters: { layout: 'fullscreen', app: { scenario: 'empty' } },
} satisfies Meta<typeof Token>

export default meta
type Story = StoryObj<typeof meta>

export const Connect: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const submit = canvas.getByRole('button', {
      name: i18n.t('token:btnConnect'),
    })
    await expect(submit).toBeDisabled()
    await userEvent.type(canvas.getByLabelText(i18n.t('token:label')), 'token')
    await expect(submit).toBeEnabled()
  },
}
export const ConnectMobile: Story = {
  ...Connect,
  globals: { viewport: { value: 'iphone13' } },
}

function CurrentToken() {
  const dispatch = useAppDispatch()
  useEffect(() => {
    dispatch(setToken('storybook-token'))
    return () => void dispatch(setToken(null))
  }, [dispatch])
  return <Token />
}

export const Replace: Story = {
  render: () => <CurrentToken />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByText('storybook-token')).toBeNull()
    await userEvent.click(
      await canvas.findByRole('button', { name: i18n.t('token:btnShow') })
    )
    await expect(canvas.getByText('storybook-token')).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: i18n.t('token:btnReplace') })
    ).toBeDisabled()
  },
}
