import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

/**
 * Announcer: two live regions that are always in the page. A region that is mounted together with
 * its text is not read out by several screen reader and browser pairs, so messages that appear on
 * their own (toast, connection notice, results) go through here and carry no role themselves.
 *
 *   const announce = useAnnounce();
 *   announce("Saved");                 // polite: after the current sentence
 *   announce("Not saved", "assertive"); // interrupts
 *
 * A modal dialog makes everything outside it inert, these regions too. Modal therefore carries its
 * own pair (DialogAnnouncer) that repeats every message that comes while it is open.
 */
export type AnnounceTone = "polite" | "assertive";
export type Announce = (text: string, tone?: AnnounceTone) => void;

/** The text leaves the region again, so nobody finds an old message while reading the page. */
const CLEAR_AFTER_MS = 5000;

/** A message this young was cut off by the dialog that closed with it: the page reads it once more. */
const REPEAT_WITHIN_MS = 1000;

const silent: Announce = () => undefined;
const AnnouncerContext = createContext<Announce>(silent);

interface Message {
  id: number;
  text: string;
  tone: AnnounceTone;
  at: number;
}

interface Relay {
  message: Message | null;
  /** The open dialog went away */
  dialogClosed: () => void;
}
const RelayContext = createContext<Relay>({ message: null, dialogClosed: () => undefined });

/** The two regions. A new key replaces the line, so the same text twice in a row is read twice. */
function Regions({ message, where }: Readonly<{ message: Message | null; where: string }>) {
  const line = (tone: AnnounceTone) =>
    message?.tone === tone && message.text ? <p key={message.id}>{message.text}</p> : null;
  return (
    <>
      <div className="visually-hidden" aria-live="polite" data-testid={`${where}-polite`}>
        {line("polite")}
      </div>
      <div className="visually-hidden" aria-live="assertive" data-testid={`${where}-assertive`}>
        {line("assertive")}
      </div>
    </>
  );
}

/** The regions of an open dialog (Modal renders them): only messages that came after it opened. */
export function DialogAnnouncer() {
  const { message, dialogClosed } = use(RelayContext);
  const [before] = useState(message?.id ?? 0);
  useEffect(() => dialogClosed, [dialogClosed]);
  return (
    <Regions message={message && message.id > before ? message : null} where="dialog-announcer" />
  );
}

export function AnnouncerProvider({ children }: Readonly<{ children: ReactNode }>) {
  const [message, setMessage] = useState<Message | null>(null);
  const lastIdRef = useRef(0);

  const announce = useCallback<Announce>((text, tone = "polite") => {
    setMessage({ id: ++lastIdRef.current, text, tone, at: Date.now() });
  }, []);

  const dialogClosed = useCallback(() => {
    setMessage((current) =>
      current?.text && Date.now() - current.at < REPEAT_WITHIN_MS
        ? { ...current, id: ++lastIdRef.current }
        : current
    );
  }, []);
  const relay = useMemo(() => ({ message, dialogClosed }), [message, dialogClosed]);

  useEffect(() => {
    if (!message?.text) return;
    const timer = setTimeout(
      () => setMessage((current) => (current === message ? { ...message, text: "" } : current)),
      CLEAR_AFTER_MS
    );
    return () => clearTimeout(timer);
  }, [message]);

  return (
    <AnnouncerContext value={announce}>
      <RelayContext value={relay}>{children}</RelayContext>
      <Regions message={message} where="announcer" />
    </AnnouncerContext>
  );
}

/** Reads a text out without showing it. Outside an AnnouncerProvider (isolated tests) it does nothing. */
export function useAnnounce(): Announce {
  return use(AnnouncerContext);
}
