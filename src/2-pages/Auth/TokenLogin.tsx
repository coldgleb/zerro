import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { hasOAuth } from '@/6-shared/config'
import type { EndpointPreference } from '@/6-shared/api/zenmoney'
import { Button } from '@/6-shared/ui/kit/Button'
import { Input } from '@/6-shared/ui/kit/Input'
import { logInWithToken } from '@/4-features/authorization'
import { useAppDispatch } from '@/store'

export function TokenLogin({ endpoint }: { endpoint: EndpointPreference }) {
  const { t } = useTranslation('tokenLogin')
  const dispatch = useAppDispatch()
  const [token, setToken] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<'rejected' | 'unavailable'>()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!token.trim() || pending) return
    setPending(true)
    const result = await dispatch(logInWithToken(endpoint, token.trim()))
    if (result === 'ok') return
    setPending(false)
    setError(result)
  }

  return (
    <form onSubmit={submit} className="flex w-full max-w-120 items-start gap-2">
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
        description={error ? undefined : t('description')}
      />
      <Button
        type="submit"
        size="lg"
        className="h-16"
        variant={hasOAuth ? 'secondary' : 'primary'}
        disabled={!token.trim() || pending}
      >
        {t(pending ? 'checking' : 'submit')}
      </Button>
    </form>
  )
}
