import { createContext, use } from "react";

/**
 * Whether the new layout preview is on (Settings → Preview): the Train home and the workout screen
 * with progress and jump-to. Without a provider (tests), off.
 */
export const NewLayoutContext = createContext(false);

export function useNewLayout(): boolean {
  return use(NewLayoutContext);
}
