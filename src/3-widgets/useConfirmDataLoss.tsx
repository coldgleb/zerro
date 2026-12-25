import { useTranslation } from 'react-i18next'
import { useAsk } from '@/6-shared/overlays'
import { Confirm } from '@/6-shared/ui/kit/Confirm'

/** Ask before data of another Zenmoney account replaces what is open here. */
export function useConfirmDataLoss() {
  const { t } = useTranslation('token')
  const ask = useAsk()
  return async () =>
    !!(await ask<boolean>(
      <Confirm
        title={t('replaceDataTitle')}
        description={t('replaceDataDetails')}
        okText={t('replaceDataConfirm')}
        intent="danger"
      />
    ))
}
