import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import { cx } from "./cx";
import { Icon } from "./Icon";

export interface CarouselItem {
  /** stable key */
  id: string;
  /** name of the slide: dot label and (sticky bar) name in the bar */
  name: string;
  content: ReactNode;
}

export interface CarouselProps {
  items: CarouselItem[];
  /** accessible name of the carousel */
  label: string;
  /** aria-roledescription of the region (a localized "carousel") */
  roleDescription: string;
  prevLabel: string;
  nextLabel: string;
  /** accessible name of the group of dots */
  dotsLabel: string;
  /** accessible name of one dot, e.g. `(i, name) => "Device 2: Kitchen"` */
  dotLabel: (index: number, name: string) => string;
  /** live position text, e.g. `(i, n) => "Device 2 of 5"` (announced politely) */
  statusText: (index: number, count: number) => string;
  /** controlled index; with `onIndexChange` */
  index?: number;
  /** start index when uncontrolled */
  defaultIndex?: number;
  onIndexChange?: (index: number) => void;
  /** the bar (name + position) stays on top while the page scrolls and shows the slide name */
  sticky?: boolean;
  className?: string;
  ref?: Ref<HTMLElement>;
}

const LOCK_PX = 10;
const MAX_THRESHOLD_PX = 80;
const FLICK_MIN_PX = 24;
const FLICK_SPEED = 0.4;
const DOT_WINDOW = 5;
const DOT_WINDOW_FROM = 6;

const clampIndex = (i: number, n: number) => Math.max(0, Math.min(Math.max(0, n - 1), i));

function scrollParentOf(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement ?? null;
  while (node) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === "auto" || overflowY === "scroll") return node;
    node = node.parentElement;
  }
  return null;
}

/** Page through devices. Swipe is only a shortcut: buttons, dots and arrow keys do the same. */
export function Carousel({
  items,
  label,
  roleDescription,
  prevLabel,
  nextLabel,
  dotsLabel,
  dotLabel,
  statusText,
  index: controlled,
  defaultIndex = 0,
  onIndexChange,
  sticky = false,
  className,
  ref,
}: Readonly<CarouselProps>) {
  const count = items.length;
  const [inner, setInner] = useState(defaultIndex);
  const index = clampIndex(controlled ?? inner, count);
  const indexRef = useRef(index);
  indexRef.current = index;

  const viewRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const dotsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const focusDotRef = useRef(false);
  const [stuck, setStuck] = useState(false);
  const [armed, setArmed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const swipedRef = useRef(false);
  const gestureRef = useRef({ x: 0, y: 0, t: 0, lock: "", id: -1, dx: 0 });

  const setTransform = useCallback((i: number, dx = 0) => {
    const track = trackRef.current;
    if (track) track.style.transform = `translateX(calc(${-i * 100}% + ${dx}px))`;
  }, []);

  const goTo = useCallback(
    (next: number, focus = false) => {
      const i = clampIndex(next, count);
      focusDotRef.current = focus;
      if (i === indexRef.current) {
        if (focus) dotsRef.current[i]?.focus();
        return;
      }
      if (controlled === undefined) setInner(i);
      onIndexChange?.(i);
    },
    [controlled, count, onIndexChange]
  );

  useLayoutEffect(() => {
    setTransform(index);
    if (focusDotRef.current) {
      focusDotRef.current = false;
      dotsRef.current[index]?.focus();
    }
  }, [index, setTransform]);

  // sticky bar: marks itself as stuck once it reaches the top of its scroll container
  useEffect(() => {
    if (!sticky) return undefined;
    const bar = barRef.current;
    if (!bar) return undefined;
    const parent = scrollParentOf(bar);
    const target: HTMLElement | Window = parent ?? window;
    const check = () => {
      const top = parent ? parent.getBoundingClientRect().top + parent.clientTop : 0;
      const scrolled = parent ? parent.scrollTop > 0 : window.scrollY > 0;
      setStuck(bar.getBoundingClientRect().top <= top + 0.5 && scrolled);
    };
    target.addEventListener("scroll", check, { passive: true });
    check();
    return () => target.removeEventListener("scroll", check);
  }, [sticky]);

  const threshold = () => Math.min(MAX_THRESHOLD_PX, (viewRef.current?.clientWidth ?? 0) * 0.25);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (
      e.button > 0 ||
      (e.target as Element).closest("[data-no-swipe],input,button,select,textarea,a,[role=slider]")
    ) {
      return;
    }
    gestureRef.current = {
      x: e.clientX,
      y: e.clientY,
      t: e.timeStamp,
      lock: "",
      id: e.pointerId,
      dx: 0,
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (g.id !== e.pointerId) return;
    const mx = e.clientX - g.x;
    const my = e.clientY - g.y;
    if (!g.lock) {
      if (Math.abs(mx) < LOCK_PX && Math.abs(my) < LOCK_PX) return;
      g.lock = Math.abs(mx) > Math.abs(my) ? "x" : "y";
      if (g.lock === "x") {
        setDragging(true);
        try {
          viewRef.current?.setPointerCapture?.(e.pointerId);
        } catch {
          /* pointer already gone */
        }
      }
    }
    if (g.lock !== "x") return;
    const atEdge = (index === 0 && mx > 0) || (index === count - 1 && mx < 0);
    g.dx = atEdge ? Math.sign(mx) * Math.min(32, Math.abs(mx) * 0.35) : mx;
    setTransform(index, g.dx);
    setArmed(!atEdge && Math.abs(g.dx) >= threshold());
  };

  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (g.id !== e.pointerId) return;
    g.id = -1;
    setArmed(false);
    if (g.lock !== "x") return;
    setDragging(false);
    const speed = Math.abs(g.dx) / Math.max(1, e.timeStamp - g.t);
    const go =
      e.type !== "pointercancel" &&
      (Math.abs(g.dx) >= threshold() || (Math.abs(g.dx) >= FLICK_MIN_PX && speed >= FLICK_SPEED));
    const next = index + (go ? (g.dx < 0 ? 1 : -1) : 0);
    swipedRef.current = true;
    setTimeout(() => {
      swipedRef.current = false;
    }, 50);
    setTransform(index);
    goTo(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (!target.closest(".ui-carousel-bar, .ui-carousel-dots")) return;
    if (target.closest(".ui-carousel") !== e.currentTarget) return;
    const onDot = target.classList.contains("ui-carousel-dot");
    if (e.key === "ArrowLeft") goTo(index - 1, onDot);
    else if (e.key === "ArrowRight") goTo(index + 1, onDot);
    else if (e.key === "Home" && onDot) goTo(0, true);
    else if (e.key === "End" && onDot) goTo(count - 1, true);
    else return;
    e.preventDefault();
  };

  // window of dots when there are many slides
  let lo = 0;
  let hi = count - 1;
  const windowed = count >= DOT_WINDOW_FROM + 1;
  if (windowed) {
    lo = Math.max(0, Math.min(count - DOT_WINDOW, index - 2));
    hi = lo + DOT_WINDOW - 1;
  }

  return (
    <section
      ref={ref}
      className={cx("ui-carousel", sticky && "ui-carousel--sticky", className)}
      aria-roledescription={roleDescription}
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      <div ref={barRef} className="ui-carousel-bar" data-stuck={stuck ? "" : undefined}>
        <button
          type="button"
          className="ui-carousel-nav ui-carousel-nav--prev"
          aria-label={prevLabel}
          aria-disabled={index === 0}
          onClick={() => goTo(index - 1)}
        >
          {Icon.ChevronLeft(24)}
        </button>
        <div className="ui-carousel-center">
          {sticky ? <span className="ui-carousel-name">{items[index]?.name}</span> : null}
          <span className="ui-carousel-status" role="status" aria-live="polite">
            {count > 0 ? statusText(index, count) : ""}
          </span>
        </div>
        <button
          type="button"
          className="ui-carousel-nav ui-carousel-nav--next"
          aria-label={nextLabel}
          aria-disabled={index >= count - 1}
          onClick={() => goTo(index + 1)}
        >
          {Icon.ChevronRight(24)}
        </button>
      </div>
      <div className="ui-carousel-dots" role="group" aria-label={dotsLabel}>
        {items.map((item, k) => (
          <button
            key={item.id}
            ref={(el) => {
              dotsRef.current[k] = el;
            }}
            type="button"
            className="ui-carousel-dot"
            hidden={k < lo || k > hi}
            aria-label={dotLabel(k, item.name)}
            aria-current={k === index ? "true" : undefined}
            tabIndex={k === index ? 0 : -1}
            data-edge={
              windowed && ((k === lo && lo > 0) || (k === hi && hi < count - 1)) ? "" : undefined
            }
            onClick={() => goTo(k)}
          />
        ))}
      </div>
      <div
        ref={viewRef}
        className="ui-carousel-viewport"
        data-armed={armed ? "" : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={(e) => {
          if (swipedRef.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        <div
          ref={trackRef}
          className="ui-carousel-track"
          data-dragging={dragging ? "" : undefined}
          style={{ transform: `translateX(${-index * 100}%)` }}
        >
          {items.map((item, k) => (
            <div
              key={item.id}
              className="ui-carousel-slide"
              data-name={item.name}
              inert={k !== index}
              aria-hidden={k === index ? undefined : true}
            >
              {item.content}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
