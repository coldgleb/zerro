import type { TFunction } from 'i18next'
import { commandVerbLabelKeys } from '@/6-shared/localization/commandVerbs'
import type { TCommand } from '@/zerro-core/replica'

/** Older or unreadable commands can have no label; render a generic title. */
export function commandTitle(
  command: TCommand,
  t: TFunction<'history'>
): string {
  const label = command.label
  if (!label) return t('unnamedChange')
  const verb = t(commandVerbLabelKeys[label.verb])
  return label.args?.name ? `${verb} · ${label.args.name}` : verb
}
