import { QueryClient } from "@tanstack/react-query";
import { onRecovered } from "./reachability/reachability";

/** A request that got no answer: retrying at once is pointless, the reachability probe decides. */
const isTransportError = (error: unknown) => error instanceof TypeError;

export function createQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000, // 30 seconds
        refetchOnWindowFocus: false,
        // Fail fast. The default ("online") would pause every query while the browser reports no
        // network and leave its spinner up forever; OCT's own reachability notice covers that case.
        networkMode: "always",
        retry: (failureCount, error) => failureCount < 1 && !isTransportError(error),
      },
      mutations: { networkMode: "always" },
    },
  });
  // OCT is back: whatever failed or went stale meanwhile loads again.
  onRecovered(() => void client.refetchQueries({ type: "active" }));
  return client;
}
