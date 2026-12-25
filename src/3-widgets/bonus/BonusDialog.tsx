import { useCallback, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDate } from '@/6-shared/helpers/date'
import { useAsk, useAsked } from '@/6-shared/overlays'
import { Amount } from '@/6-shared/ui/Amount'
import { AmountInput } from '@/6-shared/ui/kit/AmountInput'
import { Button } from '@/6-shared/ui/kit/Button'
import { Chip } from '@/6-shared/ui/kit/Chip'
import { DialogSurface } from '@/6-shared/ui/kit/Dialog'
import { FieldAddon } from '@/6-shared/ui/kit/Field'
import { Input } from '@/6-shared/ui/kit/Input'
import { SwitchField } from '@/6-shared/ui/kit/Switch'
import { useAppCommand } from '@/store'
import { core } from '@/zerro-core/redux'
import { BonusAmount } from './BonusAmount'
import { BonusReview } from './BonusReview'
import { getUnitLabel } from './unitLabel'
import { useBonusText } from './useBonusText'

export function useOpenBonus() {
  const ask = useAsk()
  return useCallback((id: string) => void ask(<BonusDialog id={id} />), [ask])
}

function BonusDialog({ id }: { id: string }) {
  const { controller, answer } = useAsked<void>()
  const { t } = useTranslation('bonuses')
  // The editor follows recalculation, and the row can vanish after a sync.
  const item = core.bonuses.usePlan().byId[id]
  return (
    <DialogSurface
      controller={controller}
      mobile="drawer"
      title={item?.burn ? t('burn') : item?.title || t('unknownPlace')}
      className="max-w-112"
    >
      {item ? (
        <BonusEditor item={item} onDone={() => answer()} />
      ) : (
        <p className="m-0 text-ui-secondary">{t('itemGone')}</p>
      )}
    </DialogSurface>
  )
}

function BonusEditor(props: {
  item: core.bonuses.TBonusItem
  onDone: () => void
}) {
  const { item, onDone } = props
  const { t } = useTranslation('bonuses')
  const program = core.bonuses.usePrograms()[item.programId]
  const accounts = core.accounts.usePopulated()
  const explain = useBonusText()
  const edit = useAppCommand(core.bonuses.edit)
  // The program itself is manual, so there is no calculation to return to.
  const entered = !!program?.manual
  const [manual, setManual] = useState(entered || item.override !== undefined)
  const [amount, setAmount] = useState(item.override ?? item.amount ?? 0)
  const [skipLimit, setSkipLimit] = useState(item.skipLimit)
  const account = item.account ? accounts[item.account] : undefined
  const changed =
    manual !== (item.override !== undefined) ||
    (manual && amount !== item.override) ||
    skipLimit !== item.skipLimit
  const editable =
    !item.burn && item.review !== 'notEligible' && item.status !== 'cancel'

  return (
    <div className="grid gap-4">
      <dl className="m-0 grid gap-2">
        <Fact name={t('program')}>{program?.name}</Fact>
        {account && <Fact name={t('card')}>{account.title}</Fact>}
        <Fact name={t('date')}>{formatDate(item.date, 'd MMMM yyyy')}</Fact>
        {item.spent > 0 && (
          <Fact name={t('spent')}>
            <Amount
              value={item.spent}
              currency={account?.fxCode}
              decimals="ifAny"
              noShade
            />
          </Fact>
        )}
        {item.mcc !== undefined && (
          <Fact name="MCC">{core.bonuses.formatMcc(item.mcc)}</Fact>
        )}
        {!entered && !item.burn && (
          <Fact name={t('rule')}>
            {explain({ ...item, override: undefined })}
          </Fact>
        )}
        {item.value !== undefined && item.cut > 0 && (
          <Fact name={t('cutByLimit')}>
            <BonusAmount value={item.cut} unit={program?.unit} />
          </Fact>
        )}
        {item.amount !== undefined && (
          <Fact name={t('total')}>
            <BonusAmount
              value={item.amount}
              unit={program?.unit}
              className="font-medium"
            />
          </Fact>
        )}
        {item.amount !== undefined && program && program.unitRate !== 1 && (
          <Fact name={t('inRubles')}>
            <Amount
              value={core.bonuses.toRubles(item.amount, program.unitRate)}
              currency="RUB"
              decimals="ifAny"
              noShade
            />
          </Fact>
        )}
      </dl>

      {item.burn && (
        <p className="m-0 text-ui-14 text-ui-secondary">{t('burnHint')}</p>
      )}
      {item.review && <BonusReview item={item} />}
      {!entered && item.spent > 0 && item.reason !== 'noRates' && (
        <MccEditor key={item.mcc} item={item} />
      )}

      {editable && (
        <>
          {!entered && (
            <SwitchField
              label={t('setManually')}
              checked={manual}
              onCheckedChange={next => {
                setManual(next)
                if (next) setAmount(item.override ?? item.amount ?? 0)
              }}
            />
          )}
          {manual && (
            <AmountInput
              label={t('bonus')}
              labelMode="floating"
              value={amount}
              onChange={next => setAmount(Math.max(0, next))}
              description={entered ? t('enterHint') : undefined}
              end={
                program?.unit ? (
                  <FieldAddon>{getUnitLabel(program.unit, amount)}</FieldAddon>
                ) : undefined
              }
            />
          )}
          {!entered && (
            <SwitchField
              label={t('skipLimit')}
              checked={skipLimit}
              onCheckedChange={setSkipLimit}
            />
          )}
          <div className="flex justify-end">
            <Button
              disabled={!changed}
              onClick={() => {
                const result = edit(item.id, {
                  override: manual ? amount : null,
                  skipLimit,
                })
                if (result.status !== 'blocked') onDone()
              }}
            >
              {t('save')}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

function MccEditor({ item }: { item: core.bonuses.TBonusItem }) {
  const { t } = useTranslation('bonuses')
  const setMcc = useAppCommand(core.bonuses.setMcc)
  const place = core.bonuses.usePurchasePlace(item)
  const [scope, setScope] = useState<'place' | 'purchase'>(
    place ? 'place' : 'purchase'
  )
  const saved = item.mcc === undefined ? '' : core.bonuses.formatMcc(item.mcc)
  const [text, setText] = useState(saved)
  const mcc = Number(text)
  const valid = /^\d{4}$/.test(text) && mcc > 0
  // The bank can send a code for the purchase that its place does not keep.
  const changed = mcc !== item.mcc || (scope === 'place' && mcc !== place?.mcc)
  return (
    <form
      className="grid gap-2"
      onSubmit={event => {
        event.preventDefault()
        if (valid && changed) setMcc(item.id, mcc, scope)
      }}
    >
      <div className="flex items-start gap-2">
        <Input
          label="MCC"
          labelMode="floating"
          className="min-w-0 flex-1"
          inputMode="numeric"
          maxLength={4}
          value={text}
          onValueChange={setText}
          description={t(
            scope === 'place' ? 'mccPlaceHint' : 'mccPurchaseHint'
          )}
        />
        <Button
          type="submit"
          size="lg"
          className="h-16"
          variant="secondary"
          disabled={!valid || !changed}
        >
          {t('apply')}
        </Button>
      </div>
      {place && (
        <div
          role="group"
          aria-label={t('mccScope')}
          className="flex flex-wrap gap-2"
        >
          <Chip checked={scope === 'place'} onClick={() => setScope('place')}>
            {t('mccPlace')}
          </Chip>
          <Chip
            checked={scope === 'purchase'}
            onClick={() => setScope('purchase')}
          >
            {t('mccPurchase')}
          </Chip>
        </div>
      )}
    </form>
  )
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="shrink-0 text-ui-secondary">{name}</dt>
      <dd className="m-0 min-w-0 text-right wrap-anywhere">{children}</dd>
    </div>
  )
}
