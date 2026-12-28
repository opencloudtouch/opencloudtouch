import { createContext, use, useEffect, useState } from "react";

/**
 * Results of the wizard steps, owned by the wizard page. A step is removed from the page when the user moves on;
 * this memory brings it back as it was left ("Back is always possible and loses nothing").
 */
export type WizardMemory = Map<string, unknown>;

export const WizardMemoryContext = createContext<WizardMemory | null>(null);

/** Tells the wizard page whether a step is working on the speaker (WizardStep reports it for every step). */
export const WizardBusyContext = createContext<(busy: boolean) => void>(() => undefined);

/** `useState` that survives the removal of a wizard step. Without a wizard page around it, it is a plain `useState`. */
export function useWizardState<T>(key: string, initial: T) {
  const memory = use(WizardMemoryContext);
  // The key is written only by this hook with the same T, so the stored value has that type.
  const [value, setValue] = useState<T>(() =>
    memory?.has(key) ? (memory.get(key) as T) : initial
  );
  useEffect(() => {
    memory?.set(key, value);
  }, [memory, key, value]);
  return [value, setValue] as const;
}

/** Forgets every stored value whose key starts with `prefix`, so the step starts fresh next time. */
export function forgetWizardState(memory: WizardMemory, prefix: string) {
  for (const key of memory.keys()) {
    if (key.startsWith(prefix)) memory.delete(key);
  }
}
