import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { planRevert, revertCommands } from '@/4-features/pendingChanges'
import { formatTimeAgo } from '@/6-shared/helpers/date'
import { useAsk, type PopupController } from '@/6-shared/overlays'
import { RedoIcon, UndoIcon } from '@/6-shared/ui/Icons'
import { Button, IconButton } from '@/6-shared/ui/kit/Button'
import { Confirm } from '@/6-shared/ui/kit/Confirm'
import { DialogSurface } from '@/6-shared/ui/kit/Dialog'
import { toast } from '@/6-shared/ui/kit/Toast'
import { useAppDispatch, useAppSelector } from '@/store'
import {
  getCanRedoClientCommand,
  getCanUndoClientCommand,
  redoClientCommand,
} from '@/store/data'
import { selectIsSyncPending } from '@/store/sync'
import {
  listOutboxChanges,
  type TCommand,
  type TEntityChange,
} from '@/zerro-core/replica'
import { commandTitle } from '../History/commandTitle'
import { describeChange } from './describeChange'

const collapsedChanges = 3
const changesPerStep = 50
const namedDependents = 5

export function PendingChangesDialog({ popup }: { popup: PopupController }) {
  const { t } = useTranslation('pendingChanges')
  return (
    <DialogSurface title={t('title')} controller={popup} mobile="drawer">
      <PendingChanges />
    </DialogSurface>
  )
}

function PendingChanges() {
  const { t } = useTranslation('pendingChanges')
  const { t: tHistory } = useTranslation('history')
  const dispatch = useAppDispatch()
  const ask = useAsk()
  const base = useAppSelector(state => state.data.base)
  const outbox = useAppSelector(state => state.data.outbox)
  const canRevert = useAppSelector(getCanUndoClientCommand)
  const canRedo = useAppSelector(getCanRedoClientCommand)
  const isSyncing = useAppSelector(selectIsSyncPending)
  const changes = useMemo(() => listOutboxChanges(base, outbox), [base, outbox])

  const apply = (commands: readonly TCommand[]) => {
    if (!dispatch(revertCommands(commands)))
      toast.add({ type: 'info', title: t('unavailable') })
  }

  const revertOne = async (command: TCommand) => {
    const plan = dispatch(planRevert(command))
    const dependents = plan.filter(item => item !== command)
    if (dependents.length) {
      const names = dependents
        .slice(0, namedDependents)
        .map(item => commandTitle(item, tHistory))
        .join('; ')
      const hidden = dependents.length - namedDependents
      const confirmed = await ask<boolean>(
        <Confirm
          intent="danger"
          title={t('dependentsTitle')}
          description={t('dependentsDescription', {
            names: hidden > 0 ? t('andMore', { names, count: hidden }) : names,
          })}
          okText={t('revert')}
        />
      )
      if (!confirmed) return
    }
    apply(plan)
  }

  const revertAll = async () => {
    const confirmed = await ask<boolean>(
      <Confirm
        intent="danger"
        title={t('revertAllTitle')}
        description={t('revertAllDescription')}
        okText={t('revertAll')}
      />
    )
    // Only what was on screen: a change made meanwhile was not agreed to.
    if (confirmed) apply(outbox)
  }

  return (
    <>
      {!outbox.length && (
        <div className="py-4 text-center">
          <p className="m-0">{t('empty')}</p>
          <p className="m-0 mt-1 text-ui-14 text-ui-secondary">
            {t('emptyHint')}
          </p>
        </div>
      )}
      {(outbox.length > 0 || canRedo) && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {isSyncing && (
            <p className="m-0 grow text-ui-14 text-ui-secondary">
              {t('syncing')}
            </p>
          )}
          {canRedo && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => dispatch(redoClientCommand())}
            >
              <RedoIcon data-icon="inline-start" />
              {t('redo')}
            </Button>
          )}
          {outbox.length > 0 && (
            <Button
              size="sm"
              variant="destructive"
              disabled={!canRevert}
              onClick={() => void revertAll()}
            >
              {t('revertAll')}
            </Button>
          )}
        </div>
      )}
      <ul className="m-0 mt-2 list-none divide-y divide-ui-border p-0">
        {outbox
          .map((command, index) => (
            <CommandItem
              key={`${command.issuedAt}:${index}`}
              command={command}
              changes={changes[index]}
              disabled={!canRevert}
              onRevert={() => void revertOne(command)}
            />
          ))
          .reverse()}
      </ul>
    </>
  )
}

function CommandItem({
  command,
  changes,
  disabled,
  onRevert,
}: {
  command: TCommand
  changes: TEntityChange[]
  disabled: boolean
  onRevert: () => void
}) {
  const { t } = useTranslation(['pendingChanges', 'settings'])
  const { t: tHistory } = useTranslation('history')
  const current = useAppSelector(state => state.data.current)
  const base = useAppSelector(state => state.data.base)
  const [limit, setLimit] = useState(collapsedChanges)
  const title = commandTitle(command, tHistory)
  const hidden = changes.length - limit

  return (
    <li className="flex items-start gap-3 py-3">
      <div className="min-w-0 flex-1 wrap-anywhere">
        <p className="m-0">{title}</p>
        <p className="m-0 text-ui-14 text-ui-secondary">
          {formatTimeAgo(command.issuedAt)}
        </p>
        <ul className="m-0 mt-2 grid list-none gap-2 p-0 text-ui-14">
          {changes.slice(0, limit).map(change => {
            const { title, meta, lines } = describeChange(change, {
              t,
              stores: [current, base],
            })
            return (
              <li key={`${change.entity}:${change.id}:${change.kind}`}>
                <p className="m-0">{title}</p>
                <p className="m-0 text-ui-secondary">{meta}</p>
                {lines.map(line => (
                  <p key={line} className="m-0 text-ui-secondary">
                    {line}
                  </p>
                ))}
              </li>
            )
          })}
        </ul>
        {hidden > 0 && (
          <Button
            size="xs"
            variant="ghost"
            muted
            className="mt-1 -ml-2"
            onClick={() => setLimit(limit + changesPerStep)}
          >
            {t('pendingChanges:showMore', {
              count: Math.min(hidden, changesPerStep),
            })}
          </Button>
        )}
      </div>
      <IconButton
        variant="ghost"
        size="sm"
        label={t('pendingChanges:revertNamed', { name: title })}
        disabled={disabled}
        onClick={onRevert}
      >
        <UndoIcon />
      </IconButton>
    </li>
  )
}
