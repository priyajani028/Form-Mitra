/**
 * Small DOM questions the screens share. Nothing here changes the page.
 */

/** Whether this element takes typed text (the typing box): focus is never taken from it. */
export const isTyping = (el: Pick<Element, 'tagName'> | null | undefined): boolean =>
  !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || (el as HTMLElement).isContentEditable === true);
