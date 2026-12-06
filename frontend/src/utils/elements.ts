/** Element products offered in the Design System: the LX elements only (2 brackish + 5 seawater); the Vontron models stay in the backend. */
export function offeredElementOptions(elements: { model: string }[]): { value: string; label: string }[] {
  return elements.filter((e) => e.model.startsWith('LX-')).map((e) => ({ value: e.model, label: e.model }))
}
