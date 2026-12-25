const reasons = [
  'denied',
  'throttled',
  'not_found',
  'source_unavailable',
] as const
export type TCardPageFailure = (typeof reasons)[number] | 'unavailable'

export class CardPageError extends Error {
  constructor(readonly reason: TCardPageFailure) {
    super(`Card page: ${reason}`)
  }
}

/** The site's own service opens the page: the source does not let browsers
 * read it from another address. */
export async function fetchCardPage(path: string): Promise<string> {
  let answer: { html?: unknown; error?: unknown }
  try {
    const query = new URLSearchParams({ path })
    const response = await fetch(`/api/card-page?${query}`)
    // Any other server on this address answers with HTML, which fails here.
    answer = await response.json()
  } catch {
    throw new CardPageError('unavailable')
  }
  if (typeof answer?.html === 'string') return answer.html
  throw new CardPageError(
    reasons.find(reason => reason === answer?.error) ?? 'unavailable'
  )
}
