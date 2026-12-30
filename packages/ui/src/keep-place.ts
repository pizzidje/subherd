/** Buttons come and go. When the one in use is gone, the keyboard continues at what replaced it. */
export const keepPlace = (e: HTMLElement | null): void => { if (document.activeElement === document.body) e?.focus() }

/** Gives the keyboard to the first of these that takes it. What has left the page or can't be seen doesn't. */
export function focusFirst(...places: (Element | null | undefined)[]): void {
  for (const e of places) {
    if (!(e instanceof HTMLElement) || e === document.body) continue
    e.focus()
    if (document.activeElement === e) return
  }
}
