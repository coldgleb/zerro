import { expect, test } from 'vitest'
import { i18n } from './i18n'

// The type check rejects unknown keys only while typings/i18n.d.ts resolves the
// translations. If that breaks, the directive below becomes unused and fails it.
test('an unknown key is a type error and shows its name', () => {
  // @ts-expect-error The key does not exist.
  expect(i18n.t('noSuchKey')).toBe('noSuchKey')
})
