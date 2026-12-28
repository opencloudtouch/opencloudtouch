/**
 * Props of a control whose own action is running. It is not `disabled`: a disabled element loses the
 * keyboard focus and does not get it back. The handler must return early while busy.
 *
 *   <button {...busyProps(saving)} onClick={() => { if (!saving) save(); }}>
 *
 * Native `disabled` stays for controls that are unavailable before the user acts; text inputs use
 * `readOnly` while saving.
 */
export function busyProps(busy: boolean): { "aria-disabled"?: true; "aria-busy"?: true } {
  return busy ? { "aria-disabled": true, "aria-busy": true } : {};
}
