import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'react-redux'
import { useAsked } from '@/6-shared/overlays'
import { Button } from '@/6-shared/ui/kit/Button'
import { DialogSurface } from '@/6-shared/ui/kit/Dialog'
import { Textarea } from '@/6-shared/ui/kit/Textarea'
import { previewRules } from '@/4-features/bonuses/rulesFile'
import type { RootState } from '@/store'

/** Answers with the pasted text once it reads as bonus rules. */
export function PasteRulesDialog() {
  const { controller, answer } = useAsked<string>()
  const { t } = useTranslation('bonuses')
  const store = useStore<RootState>()
  const [text, setText] = useState('')
  const valid = !!previewRules(store.getState(), text)
  return (
    <DialogSurface
      controller={controller}
      mobile="drawer"
      disablePointerDismissal
      title={t('pasteRules')}
      className="max-w-120"
    >
      <div className="grid gap-4">
        <Textarea
          label="JSON"
          labelMode="floating"
          maxRows={12}
          value={text}
          onValueChange={setText}
          error={text.trim() && !valid ? t('notRulesText') : undefined}
          description={t('pasteRulesHint')}
        />
        <Button
          className="justify-self-end"
          disabled={!valid}
          onClick={() => answer(text)}
        >
          {t('continue')}
        </Button>
      </div>
    </DialogSurface>
  )
}
