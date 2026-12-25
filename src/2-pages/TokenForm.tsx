import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useConfirmDataLoss } from '@/3-widgets/useConfirmDataLoss'
import { replaceToken, type TReplaceTokenResult } from '@/4-features/account'
import { zenmoney } from '@/6-shared/api/zenmoney'
import { hasOAuth } from '@/6-shared/config'
import { Button } from '@/6-shared/ui/kit/Button'
import { Input } from '@/6-shared/ui/kit/Input'
import { toast } from '@/6-shared/ui/kit/Toast'
import { useAppDispatch } from '@/store'

export function TokenForm({ submitText }: { submitText: string }) {
  const { t, i18n } = useTranslation('token')
  const dispatch = useAppDispatch()
  const confirmDataLoss = useConfirmDataLoss()
  const [token, setToken] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] =
    useState<Exclude<TReplaceTokenResult, 'ok' | 'cancelled'>>()

  const replace = async (value: string) => {
    setPending(true)
    const result = await dispatch(replaceToken(value, confirmDataLoss))
    setPending(false)
    if (result === 'cancelled') return
    if (result !== 'ok') return setError(result)
    setToken('')
    toast.add({ type: 'success', title: t('replaced') })
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (token.trim() && !pending) void replace(token.trim())
  }

  const authorize = async () => {
    const russian = (i18n.resolvedLanguage || i18n.language).startsWith('ru')
    const value = await zenmoney.authorize(russian ? 'ru' : 'app')
    if (value) await replace(value)
  }

  return (
    <>
      <form onSubmit={submit} className="flex w-full items-start gap-2">
        <Input
          label={t('label')}
          labelMode="floating"
          className="min-w-0 flex-1"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={token}
          onValueChange={value => {
            setToken(value)
            setError(undefined)
          }}
          error={error && t(error)}
        />
        <Button
          type="submit"
          size="lg"
          className="h-16"
          variant="primary"
          disabled={!token.trim() || pending}
        >
          {pending ? t('checking') : submitText}
        </Button>
      </form>
      {hasOAuth && (
        <Button
          className="mt-3"
          variant="secondary"
          disabled={pending}
          onClick={() => void authorize()}
        >
          {t('btnOAuth')}
        </Button>
      )}
    </>
  )
}
