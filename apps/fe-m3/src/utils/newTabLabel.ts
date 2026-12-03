/**
 * The library components add the parentheses around the "opens in a new tab" hint themselves; the existing i18n text
 * ("(opens in new tab)") carries them already. This returns the text without the surrounding brackets.
 */
export function plainNewTabLabel(text: string): string {
  return text.replace(/^\s*[(（]\s*/, "").replace(/\s*[)）]\s*$/, "");
}
