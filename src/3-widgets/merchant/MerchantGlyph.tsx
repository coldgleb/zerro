import { PersonIcon, PlaceIcon } from '@/6-shared/ui/Icons'

/** Only debt-only merchants look like people; no usage says nothing, so default to a place. */
export function MerchantGlyph({
  usage,
}: {
  usage?: { regular: boolean; debt: boolean }
}) {
  return usage?.debt && !usage.regular ? <PersonIcon /> : <PlaceIcon />
}
