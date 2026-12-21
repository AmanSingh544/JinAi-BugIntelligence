import { useCallback, useSyncExternalStore } from "react";

/** True while the CSS media query matches; updates live on resize/rotate. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Tailwind `lg` and up: the laptop/desktop layout with the docked sidebar. */
export const DESKTOP_QUERY = "(min-width: 1024px)";
/** Tailwind `sm` and up. */
export const SM_QUERY = "(min-width: 640px)";

export const useIsDesktop = () => useMediaQuery(DESKTOP_QUERY);
export const useIsSmUp = () => useMediaQuery(SM_QUERY);
