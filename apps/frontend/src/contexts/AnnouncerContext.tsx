import { createContext, use, useCallback, useEffect, useState, type ReactNode } from "react";

/**
 * Announcer: two live regions that are always in the page. A region that is mounted together with
 * its text is not read out by several screen reader and browser pairs, so messages that appear on
 * their own (toast, connection notice, results) go through here and carry no role themselves.
 *
 *   const announce = useAnnounce();
 *   announce("Saved");                 // polite: after the current sentence
 *   announce("Not saved", "assertive"); // interrupts
 */
export type AnnounceTone = "polite" | "assertive";
export type Announce = (text: string, tone?: AnnounceTone) => void;

/** The text leaves the region again, so nobody finds an old message while reading the page. */
const CLEAR_AFTER_MS = 5000;

const silent: Announce = () => undefined;
const AnnouncerContext = createContext<Announce>(silent);

interface Message {
  id: number;
  text: string;
  tone: AnnounceTone;
}

export function AnnouncerProvider({ children }: Readonly<{ children: ReactNode }>) {
  const [message, setMessage] = useState<Message | null>(null);

  const announce = useCallback<Announce>((text, tone = "polite") => {
    setMessage((previous) => ({ id: (previous?.id ?? 0) + 1, text, tone }));
  }, []);

  useEffect(() => {
    if (!message?.text) return;
    const timer = setTimeout(
      () => setMessage((current) => (current === message ? { ...message, text: "" } : current)),
      CLEAR_AFTER_MS
    );
    return () => clearTimeout(timer);
  }, [message]);

  // A new key replaces the node, so the same text twice in a row is read twice
  const line = (tone: AnnounceTone) =>
    message?.tone === tone && message.text ? <p key={message.id}>{message.text}</p> : null;

  return (
    <AnnouncerContext value={announce}>
      {children}
      <div className="visually-hidden" aria-live="polite" data-testid="announcer-polite">
        {line("polite")}
      </div>
      <div className="visually-hidden" aria-live="assertive" data-testid="announcer-assertive">
        {line("assertive")}
      </div>
    </AnnouncerContext>
  );
}

/** Reads a text out without showing it. Outside an AnnouncerProvider (isolated tests) it does nothing. */
export function useAnnounce(): Announce {
  return use(AnnouncerContext);
}
