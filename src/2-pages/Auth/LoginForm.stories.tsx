import type { Meta, StoryObj } from '@storybook/react-vite'
import { userEvent, within } from 'storybook/test'
import { accountApi, AccountError } from '@/6-shared/api/account'
import { i18n } from '@/6-shared/localization'
import { LoginForm } from './LoginForm'

const meta = {
  title: 'App/Auth/LoginForm',
  component: LoginForm,
  parameters: { layout: 'centered', app: { scenario: 'empty' } },
} satisfies Meta<typeof LoginForm>

export default meta
type Story = StoryObj<typeof meta>

/** A new site asks for the setup code after the first attempt to sign in. */
export const FirstPassword: Story = {
  beforeEach: () => {
    const { logIn } = accountApi
    accountApi.logIn = () => Promise.reject(new AccountError('not_configured'))
    return () => {
      accountApi.logIn = logIn
    }
  },
  play: async ({ canvasElement }) => {
    const form = within(canvasElement)
    const field = (key: 'login' | 'password') =>
      form.getByLabelText(i18n.t(key, { ns: 'siteLogin' }))
    await userEvent.type(field('login'), 'owner')
    await userEvent.type(field('password'), 'long password')
    await userEvent.click(form.getByRole('button'))
    await form.findByLabelText(i18n.t('setupCode', { ns: 'siteLogin' }))
  },
}
