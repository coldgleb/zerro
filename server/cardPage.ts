const SITE = 'https://procash.app'
const MAX_PAGE = 2 * 1024 * 1024
const TIMEOUT = 15_000

export type TCardPageResult =
  { html: string } | { failure: 'not_found' | 'source_unavailable' }

/** Only card pages of one site: the service must not open other addresses. */
export const isCardPath = (path: string | null): path is string =>
  !!path && /^\/bank\/[a-z0-9-]+\/[a-z0-9-]+$/.test(path)

/** Nothing about the owner goes to the site: no cookies, no referrer. */
export async function loadCardPage(
  path: string,
  fetchPage: typeof fetch
): Promise<TCardPageResult> {
  try {
    const response = await fetchPage(`${SITE}${path}`, {
      // A redirect could lead away from the site.
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT),
    })
    if (response.status === 404) return { failure: 'not_found' }
    if (response.status !== 200 || !response.body)
      return { failure: 'source_unavailable' }
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.length
      if (size > MAX_PAGE) return { failure: 'source_unavailable' }
      chunks.push(chunk)
    }
    return { html: Buffer.concat(chunks).toString('utf8') }
  } catch {
    return { failure: 'source_unavailable' }
  }
}
