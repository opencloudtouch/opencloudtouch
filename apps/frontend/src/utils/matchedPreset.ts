import type { Preset } from "../components/PresetRow";
import type { NowPlayingState } from "../api/devices";

const PRESET_SLOTS = [1, 2, 3, 4, 5, 6] as const;

/** The preset the speaker plays: the backend matches the playing ContentItem for every source, so a
 * renamed station still finds its slot. Only without a backend slot does a radio name match decide,
 * and only when one preset carries that name: two presets may share a name (TuneIn and RadioBrowser),
 * and guessing would light up the wrong row. */
export function findMatchedPreset(
  presets: Record<number, Preset>,
  np: NowPlayingState | null,
  replacedSlot: number | null,
  byRadioName: boolean
): number | null {
  const slot = np?.preset_number ?? null;
  if (slot !== null) {
    return presets[slot] && slot !== replacedSlot ? slot : null;
  }
  if (!byRadioName || !np?.station_name) return null;
  const sameName = PRESET_SLOTS.filter((n) => presets[n]?.station_name === np.station_name);
  return sameName.length === 1 ? (sameName[0] ?? null) : null;
}
