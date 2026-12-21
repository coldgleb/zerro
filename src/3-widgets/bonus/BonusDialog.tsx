import { useCallback, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDate } from '@/6-shared/helpers/date'
import { useAsk, useAsked } from '@/6-shared/overlays'
import { Amount } from '@/6-shared/ui/Amount'
import { AmountInput } from '@/6-shared/ui/kit/AmountInput'
import { Button } from '@/6-shared/ui/kit/Button'
import { DialogSurface } from '@/6-shared/ui/kit/Dialog'
import { FieldAddon } from '@/6-shared/ui/kit/Field'
import { Input } from '@/6-shared/ui/kit/Input'
import { SwitchField } from '@/6-shared/ui/kit/Switch'
import { useAppCommand } from '@/store'
import { core } from '@/zerro-core/redux'
import { BonusAmount } from './BonusAmount'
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
      title={item?.title || t('unknownPlace')}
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
  const editable = item.review !== 'notEligible' && item.status !== 'cancel'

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
        {!entered && (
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

      {item.review && <Review item={item} />}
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
                  <FieldAddon>{program.unit}</FieldAddon>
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

function Review({ item }: { item: core.bonuses.TBonusItem }) {
  const { t } = useTranslation('bonuses')
  const resolve = useAppCommand(core.bonuses.resolve)
  const resolvable = item.review === 'edited' || item.review === 'deleted'
  return (
    <div className="rounded-ui-control rounded-smooth bg-ui-error/10 p-4">
      <p className="m-0">{t(`review_${item.review!}`)}</p>
      {resolvable && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => resolve(item.id, 'keep')}
          >
            {t(item.review === 'edited' ? 'keepEdited' : 'keepDeleted')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => resolve(item.id, 'recalculate')}
          >
            {t('recalculate')}
          </Button>
        </div>
      )}
    </div>
  )
}

function MccEditor({ item }: { item: core.bonuses.TBonusItem }) {
  const { t } = useTranslation('bonuses')
  const setMcc = useAppCommand(core.bonuses.setMcc)
  const saved = item.mcc === undefined ? '' : core.bonuses.formatMcc(item.mcc)
  const [text, setText] = useState(saved)
  const valid = /^\d{4}$/.test(text) && Number(text) > 0
  return (
    <form
      className="flex items-start gap-2"
      onSubmit={event => {
        event.preventDefault()
        if (valid && text !== saved) setMcc(item.id, Number(text))
      }}
    >
      <Input
        label="MCC"
        labelMode="floating"
        className="min-w-0 flex-1"
        inputMode="numeric"
        maxLength={4}
        value={text}
        onValueChange={setText}
        description={t('mccHint')}
      />
      <Button
        type="submit"
        size="lg"
        className="h-16"
        variant="secondary"
        disabled={!valid || text === saved}
      >
        {t('apply')}
      </Button>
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
