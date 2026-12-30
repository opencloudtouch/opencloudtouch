import type { InPageApi } from "./pageChecks";

declare global {
  interface Window {
    /** Hooks of harness.ts, present from the first script on. */
    __audit: {
      setTimeout: typeof setTimeout;
      clearTimeout: typeof clearTimeout;
      raf: typeof requestAnimationFrame;
      openers: Element[];
      emit: (url: string, type: string, data: unknown) => void;
      drop: () => void;
    };
    /** The bundled checks of pageChecks.ts. */
    __checks: InPageApi;
  }
}
