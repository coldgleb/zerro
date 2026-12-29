import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useConfirmDataLoss } from '@/3-widgets/useConfirmDataLoss'
import { logIn } from '@/4-features/account'
import type { TAccountFailure } from '@/6-shared/api/account'
import { Button } from '@/6-shared/ui/kit/Button'
import { Input } from '@/6-shared/ui/kit/Input'
import { useAppDispatch } from '@/store'

export function LoginForm() {
  const { t } = useTranslation('siteLogin')
  const dispatch = useAppDispatch()
  const confirmDataLoss = useConfirmDataLoss()
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [setup, setSetup] = useState(false)
  const [code, setCode] = useState('')
  const [repeated, setRepeated] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<TAccountFailure>()
  const mismatch = setup && !!repeated && repeated !== password
  const incomplete =
    !login.trim() ||
    !password ||
    (setup && (!code.trim() || repeated !== password))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (incomplete || pending) return
    setPending(true)
    const result = await dispatch(
      logIn(
        login.trim(),
        password,
        confirmDataLoss,
        setup ? code.trim() : undefined
      )
    )
    setPending(false)
    if (result === 'ok') return
    if (result === 'not_configured' && !setup) setSetup(true)
    else setError(result)
  }

  return (
    <form onSubmit={submit} className="flex w-full max-w-80 flex-col gap-3">
      {setup && (
        <>
          <p className="m-0 text-body text-ui-secondary">{t('setupHint')}</p>
          <Input
            label={t('setupCode')}
            labelMode="floating"
            type="password"
            name="setup-code"
            autoComplete="off"
            autoFocus
            value={code}
            onValueChange={value => {
              setCode(value)
              setError(undefined)
            }}
          />
        </>
      )}
      <Input
        label={t('login')}
        labelMode="floating"
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        value={login}
        onValueChange={value => {
          setLogin(value)
          setError(undefined)
        }}
      />
      <Input
        label={t('password')}
        labelMode="floating"
        type="password"
        name="password"
        autoComplete={setup ? 'new-password' : 'current-password'}
        value={password}
        onValueChange={value => {
          setPassword(value)
          setError(undefined)
        }}
        error={
          error && t(setup && error === 'denied' ? 'wrongSetupCode' : error)
        }
      />
      {setup && (
        <Input
          label={t('repeatPassword')}
          labelMode="floating"
          type="password"
          name="repeat-password"
          autoComplete="new-password"
          value={repeated}
          onValueChange={setRepeated}
          error={mismatch && t('passwordsDiffer')}
        />
      )}
      <Button
        type="submit"
        size="lg"
        variant="primary"
        disabled={incomplete || pending}
      >
        {t(pending ? 'checking' : setup ? 'create' : 'submit')}
      </Button>
    </form>
  )
}
