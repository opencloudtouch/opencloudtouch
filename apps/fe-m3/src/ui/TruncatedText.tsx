import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { cx } from "./cx";
import { Icon } from "./Icon";

export interface TruncatedTextProps {
  /** the full text; it is always in the DOM and also fills the tooltip */
  children: string;
  /** ellipsis on one line (default), two lines, or a scrolling line that only moves when the text overflows */
  mode?: "ellipsis" | "clamp2" | "marquee";
  /** accessible name of the pause button of a marquee (static name, the state is aria-pressed). Without it no button renders. */
  pauseLabel?: string;
  /**
   * Only the clipped text: no tooltip, no pause button, never focusable.
   * For text inside a button or link (the host already carries the full text as title) and for plain lines.
   */
  bare?: boolean;
  className?: string;
}

interface Overflow {
  over: boolean;
  shift: number;
  duration: number;
}

const NONE: Overflow = { over: false, shift: 0, duration: 0 };

/** Measures whether the text really overflows. Re-measures on resize (ResizeObserver) and when the text changes. */
function useOverflow(clamp: boolean, text: string) {
  const textRef = useRef<HTMLSpanElement>(null);
  const [state, setState] = useState<Overflow>(NONE);
  const interactiveHostRef = useRef(false);

  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return undefined;
    interactiveHostRef.current = !!el.closest("button,a");
    const measure = () => {
      const inner = el.querySelector<HTMLElement>(".ui-trunc-inner");
      if (!inner) return;
      const over = clamp
        ? inner.scrollHeight > inner.clientHeight + 1
        : inner.scrollWidth > el.clientWidth + 1;
      const distance = clamp ? 0 : inner.scrollWidth - el.clientWidth;
      const next: Overflow = over
        ? { over, shift: -distance, duration: Math.max(6, Math.round(distance / 20) + 4) }
        : NONE;
      setState((prev) =>
        prev.over === next.over && prev.shift === next.shift && prev.duration === next.duration
          ? prev
          : next
      );
    };
    measure();
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      observer.observe(el);
    }
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [clamp, text]);

  return { textRef, ...state, interactiveHostRef };
}

/** Long names and titles: ellipsis, two lines or marquee. Tooltip and marquee only exist when the text really overflows. */
export function TruncatedText({
  children,
  mode = "ellipsis",
  pauseLabel,
  bare = false,
  className,
}: Readonly<TruncatedTextProps>) {
  const clamp = mode === "clamp2";
  const marquee = mode === "marquee";
  const { textRef, over, shift, duration, interactiveHostRef } = useOverflow(clamp, children);
  const [paused, setPaused] = useState(false);
  const [tipOff, setTipOff] = useState(false);

  const style: CSSProperties | undefined =
    over && !clamp
      ? ({ "--ui-trunc-shift": `${shift}px`, "--ui-trunc-dur": `${duration}s` } as CSSProperties)
      : undefined;
  const classes = cx("ui-trunc", clamp && "ui-trunc--clamp2", marquee && "ui-trunc--marquee");
  const focusable = over && !bare && !interactiveHostRef.current;

  const trunc = (
    <span
      ref={textRef}
      className={cx(classes, bare && className)}
      style={style}
      data-overflow={over ? "" : undefined}
      data-paused={marquee && paused ? "" : undefined}
      tabIndex={focusable ? 0 : undefined}
    >
      <span className="ui-trunc-inner">{children}</span>
    </span>
  );
  if (bare) return trunc;

  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
    if (e.key === "Escape") setTipOff(true);
  };

  return (
    <span
      className={cx("ui-trunc-wrap", className)}
      data-tip-off={tipOff ? "" : undefined}
      onKeyDown={onKeyDown}
      onMouseLeave={() => setTipOff(false)}
      onBlur={() => setTipOff(false)}
    >
      {trunc}
      {marquee && pauseLabel ? (
        <button
          type="button"
          className="ui-trunc-pause"
          aria-pressed={paused}
          aria-label={pauseLabel}
          hidden={!over}
          onClick={() => setPaused((p) => !p)}
        >
          {paused ? Icon.Play(16) : Icon.Pause(16)}
        </button>
      ) : null}
      <span className="ui-trunc-tip" role="tooltip" aria-hidden="true">
        {children}
      </span>
    </span>
  );
}
