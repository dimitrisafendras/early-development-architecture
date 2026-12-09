import { useSyncExternalStore } from 'react'

/**
 * Whether a media query matches, kept current.
 *
 * For the few places where a breakpoint changes what an element *is*, not how
 * it looks: a heading that is a fold-away button on a phone and a plain heading
 * on a desktop cannot be done with a `lg:` class, because the role differs.
 * Everything that is only layout stays in CSS.
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

/** From `lg` up — where the Day dashboard is two columns of fixed height. */
export const useIsWide = () => useMediaQuery('(min-width: 1024px)')

/** From `sm` up — where a logging form has room for a second button beside the first. */
export const useFromSm = () => useMediaQuery('(min-width: 640px)')
