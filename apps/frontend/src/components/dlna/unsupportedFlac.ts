import type { DlnaItem } from "../../api/dlna";

/** Measured on a SoundTouch 10 (T31) and 20 (T43): only 16-bit stereo FLAC up to 48 kHz plays.
 *  A missing DIDL-Lite attribute counts as supported. */
export const isUnsupportedFlac = (item: DlnaItem) =>
  // MiniDLNA/ReadyMedia report audio/x-flac, Gerbera audio/flac.
  ["audio/flac", "audio/x-flac"].includes(
    (item.protocol_info?.split(":")[2] ?? "").toLowerCase()
  ) &&
  ((item.bits_per_sample ?? 16) !== 16 ||
    (item.audio_channels ?? 2) !== 2 ||
    (item.sample_frequency ?? 0) > 48000);
