import type { FC } from 'react'
import { cn } from '@/6-shared/ui/shadcn/utils'
import { core } from '@/zerro-core/redux'
import type { TFxAmount } from '@/6-shared/types'
import { toISOMonth } from '@/6-shared/helpers/date'
import { DisplayAmount } from '@/3-widgets/DisplayAmount'

import type { ComponentPropsWithoutRef } from 'react'
import {
  ListRowButton,
  ListRowHeader,
  type ListRowSize,
} from '@/6-shared/ui/kit/ListRow'
import { TextFade } from '@/6-shared/ui/kit/TextFade'
import { Amount } from '@/6-shared/ui/Amount'
import { Tooltip } from '@/6-shared/ui/kit/Tooltip'

import { useTransactionDrawer } from '@/3-widgets/global/TransactionListDrawer'
import { accountTransactions } from '@/3-widgets/transaction/relatedTransactionFilters'
import { AccountMenu } from '@/3-widgets/global/AccountContextMenu'
import { useAsk } from '@/6-shared/overlays'
import { useContextMenu } from '@/6-shared/hooks/useContextMenu'
import { getEventAnchor } from '@/3-widgets/global/shared/helpers'
import { AccountIcon } from '../AccountIcon'

export const Account: FC<
  { account: core.accounts.TAccountPopulated; size?: ListRowSize } & Omit<
    ComponentPropsWithoutRef<'button'>,
    'children'
  >
> = ({ account, className, size = 'sm', ...rest }) => {
  const showTransactions = useTransactionDrawer()
  const ask = useAsk()
  const propsToPass = useContextMenu({
    onContextMenu: e =>
      ask(<AccountMenu id={account.id} anchor={getEventAnchor(e)} />),
    onClick: () => showTransactions(accountTransactions(account)),
  })
  return (
    <ListRowButton
      size={size}
      className={className}
      {...rest}
      {...propsToPass}
      start={<AccountIcon account={account} />}
      end={
        <Tooltip
          content={
            <Amount value={account.balance} currency={account.fxCode} noShade />
          }
          side="right"
        >
          <Amount
            className={cn(
              'block whitespace-nowrap',
              account.balance < 0 ? 'text-ui-error' : 'text-ui-secondary'
            )}
            value={account.balance}
            currency={account.fxCode}
            decimals="ifOnly"
            noShade
          />
        </Tooltip>
      }
    >
      <TextFade
        className={cn(account.archive && 'line-through')}
        title={account.title}
      >
        {account.title}
      </TextFade>
    </ListRowButton>
  )
}

export const BankSubheader: FC<{
  name: string
  amount: TFxAmount
  size?: ListRowSize
}> = ({ name, amount, size = 'sm' }) => {
  const month = toISOMonth(new Date())
  const toDisplay = core.currency.useToDisplay(month)
  return (
    <ListRowHeader size={size} className="flex pt-3 pb-1">
      <TextFade className="grow" title={name}>
        {name}
      </TextFade>
      <DisplayAmount
        className={cn(
          'ml-4 shrink-0 whitespace-nowrap',
          toDisplay(amount) < 0 && 'text-ui-error'
        )}
        month={month}
        value={amount}
        decimals="ifOnly"
        noShade
      />
    </ListRowHeader>
  )
}
