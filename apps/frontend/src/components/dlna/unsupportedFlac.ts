import type { DlnaItem } from "../../api/dlna";

/** Measured on a SoundTouch 10 and 20 (T31, T43, T49): 8- and 16-bit stereo FLAC up to 48 kHz plays;
 *  88.2 kHz is unreliable, >= 96 kHz, 24-bit and 5.1 fail. A missing DIDL-Lite attribute counts as supported.
 *  Backend twin (album rows): is_unsupported_flac in apps/backend/src/opencloudtouch/dlna/models.py. */
export const isUnsupportedFlac = (item: DlnaItem) =>
  // MiniDLNA/ReadyMedia report audio/x-flac, Gerbera audio/flac.
  ["audio/flac", "audio/x-flac"].includes(
    (item.protocol_info?.split(":")[2] ?? "").toLowerCase()
  ) &&
  (![8, 16].includes(item.bits_per_sample ?? 16) ||
    (item.audio_channels ?? 2) !== 2 ||
    (item.sample_frequency ?? 0) > 48000);
