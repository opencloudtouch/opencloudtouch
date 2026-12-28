import { isApiErrorInstance } from "../api/types";
import { userErrorMessage } from "./errorMessages";

/** A complete IPv4 address: four numbers from 0 to 255 without leading zeros. */
export function isValidIp(ip: string): boolean {
  const parts = ip.split(".");
  return parts.length === 4 && parts.every((p) => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255);
}

/**
 * Sentence for a failed probe of one address. Only "nobody answers there" blames the address
 * (`notFoundText`); a lost connection to OCT or a server error is named as such.
 */
export function probeErrorText(error: unknown, notFoundText: string): string {
  const nobodyThere =
    isApiErrorInstance(error) && (error.status === 404 || error.code === "device_unreachable");
  return nobodyThere ? notFoundText : userErrorMessage(error);
}
