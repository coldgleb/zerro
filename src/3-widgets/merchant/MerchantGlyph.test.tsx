import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PersonIcon, PlaceIcon } from '@/6-shared/ui/Icons'
import { MerchantGlyph } from './MerchantGlyph'

const person = renderToStaticMarkup(<PersonIcon />)
const place = renderToStaticMarkup(<PlaceIcon />)

describe('MerchantGlyph', () => {
  it.each([
    ['no transactions', undefined, place],
    ['regular use', { regular: true, debt: false }, place],
    ['regular and debt use', { regular: true, debt: true }, place],
    ['debt use only', { regular: false, debt: true }, person],
  ])('picks the icon for %s', (_name, usage, expected) => {
    expect(renderToStaticMarkup(<MerchantGlyph usage={usage} />)).toBe(expected)
  })
})
