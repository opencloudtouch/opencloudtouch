/// <reference types="node" />
/**
 * Optional "listening" for the real-hardware specs: the PC's microphone tells whether the
 * speaker really makes sound or is silent. Opt-in with HW_LISTEN=1 and HW_MIC (the Windows
 * DirectShow name of the input, for example "Mikrofon (Realtek(R) Audio)"); needs ffmpeg on the PATH.
 * Without them the checks are skipped and the specs run as before.
 *
 * The room noise varies (a fan), so it is measured right before every check (`room`) and the
 * volume is raised in steps (`audibleVolume`) until the speaker is 10 dB over it; silence is
 * judged against the level measured while it played (`expectDropFrom`), not against an old value.
 * Calibrated on the test speaker at 1.8 m next to a fan (2026-12-18): volume 30 is +6 dB over the
 * room, 40 is +20 dB, 50 is +26 dB, the room alone moves by +-3 dB. Only sound or silence is
 * detected, not which station plays.
 *
 * shortcut: DirectShow is Windows-only; port the input option of `level` for another host.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect } from "@playwright/test";

const run = promisify(execFile);

export const mic = process.env.HW_MIC ?? "";
export const listening = process.env.HW_LISTEN === "1" && mic !== "";

const SOUND_DB = 10; // over the room: sound; under the playing level: silence
const STEPS = [20, 30, 40, 50].filter((v) => v <= Number(process.env.HW_LISTEN_MAX ?? 50));

/** Mean level (dBFS, RMS) over `seconds` at the microphone. */
export async function level(seconds = 5): Promise<number> {
  const { stderr } = await run("ffmpeg", [
    "-hide_banner",
    "-f",
    "dshow",
    "-i",
    `audio=${mic}`,
    "-t",
    String(seconds),
    "-af",
    "astats",
    "-f",
    "null",
    "-",
  ]);
  const overall = stderr.slice(stderr.lastIndexOf("Overall"));
  const rms = /RMS level dB:\s*(-?[\d.]+|-inf)/.exec(overall)?.[1];
  if (rms === undefined) throw new Error(`no level from ffmpeg: ${stderr.slice(-300)}`);
  return rms === "-inf" ? -120 : Number(rms);
}

/** The room without the speaker: the loudest of three short measurements. */
export async function room(): Promise<number> {
  const levels = [await level(2), await level(2), await level(2)];
  return Math.max(...levels);
}

/**
 * Raises the volume step by step (setVolume) until the speaker is 10 dB over the room measured
 * before it played; returns that volume and the level heard. Fails if even the highest step is not.
 */
export async function audibleVolume(
  noise: number,
  setVolume: (volume: number) => Promise<unknown>
): Promise<{ volume: number; sound: number }> {
  let heard = noise;
  for (const volume of STEPS) {
    await setVolume(volume);
    await new Promise((r) => setTimeout(r, 2500));
    heard = await level(3);
    if (heard >= noise + SOUND_DB) return { volume, sound: heard };
  }
  expect(heard, `room ${noise} dBFS, loudest step heard ${heard} dBFS`).toBeGreaterThanOrEqual(
    noise + SOUND_DB
  );
  throw new Error("unreachable");
}

/** The speaker is silent: at least 10 dB under the level measured while it played. */
export async function expectDropFrom(sound: number) {
  const heard = await level();
  expect(heard, `heard ${heard} dBFS, while playing ${sound} dBFS`).toBeLessThanOrEqual(
    sound - SOUND_DB
  );
}
