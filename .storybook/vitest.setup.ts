import '@/6-shared/localization'
import '@testing-library/jest-dom/vitest'
import { configure } from 'storybook/test'
import { commands } from 'vitest/browser'

// The default 1 s is too short for focus and transitions on busy CI machines.
configure({ asyncUtilTimeout: 5000 })

// Release detached story iframes before Chromium runs out of resources and drops live WebSockets.
await commands.collectBrowserGarbage()
await commands.parkPointer()

// Disable backdrop blur in software-rendered tests to avoid timing failures.
const noBackdropBlur = document.createElement('style')
noBackdropBlur.textContent =
  '.kit-modal-backdrop { backdrop-filter: none !important; }'
document.head.append(noBackdropBlur)
