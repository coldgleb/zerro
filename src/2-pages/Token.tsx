import { Button } from '@/6-shared/ui/kit/Button'
import React from 'react'
import { useTranslation } from 'react-i18next'
import { logOut } from '@/4-features/account'
import { zenmoney } from '@/6-shared/api/zenmoney'
import { getToken } from '@/store/token'
import { useAppDispatch, useAppSelector } from '@/store'
import { TokenForm } from './TokenForm'

export default function Token() {
  const { t } = useTranslation('token')
  const token = useAppSelector(getToken)

  return (
    <>
      <title>{`${t('pageTitle')} | Zerro`}</title>
      <meta name="description" content={t('pageDescription')} />
      <link rel="canonical" href="https://zerro.app/token" />
      <div className="flex h-[inherit] items-center justify-center">
        <div className="mx-auto w-full max-w-[500px] p-6 sm:p-10">
          {!token ? (
            <ConnectToken />
          ) : token === zenmoney.fakeToken ? (
            <>
              <h1 className="mt-0 mb-4 text-display">{t('pageTitle')}</h1>
              <p className="m-0 text-body">{t('demo')}</p>
            </>
          ) : (
            <CurrentToken token={token} />
          )}
        </div>
      </div>
    </>
  )
}

/** The first page after sign-in, shown without the app navigation. */
function ConnectToken() {
  const { t } = useTranslation(['token', 'settings'])
  const dispatch = useAppDispatch()
  return (
    <>
      <h1 className="mt-0 mb-4 text-display">{t('connectTitle')}</h1>
      <p className="mt-0 mb-6 text-body">{t('connectDetails')}</p>
      <TokenForm submitText={t('btnConnect')} />
      <Button
        className="mt-6 -ml-4"
        variant="ghost"
        muted
        onClick={() => void dispatch(logOut())}
      >
        {t('settings:logOut')}
      </Button>
    </>
  )
}

function CurrentToken({ token }: { token: string }) {
  const { t } = useTranslation('token')
  const [tokenIsVisible, setTokenVisibility] = React.useState(false)
  return (
    <>
      <h1 className="mt-0 mb-4 text-display">{t('heading')}</h1>
      <p className="mt-0 mb-4 text-body">{t('body')}</p>
      <div className="mt-6">
        <Button
          size="sm"
          variant="secondary"
          onClick={() => setTokenVisibility(!tokenIsVisible)}
        >
          {t(tokenIsVisible ? 'btnHide' : 'btnShow')}
        </Button>
      </div>
      {tokenIsVisible ? <h3 className="break-all">{token}</h3> : null}

      <section className="mt-10">
        <h2 className="mt-0 mb-2 text-ui-20 font-medium">
          {t('replaceTitle')}
        </h2>
        <p className="mt-0 mb-4 text-body">{t('replaceDetails')}</p>
        <TokenForm submitText={t('btnReplace')} />
      </section>
    </>
  )
}
