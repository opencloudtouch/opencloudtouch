import { useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";
import "./VolumeSlider.css";

interface VolumeSliderProps {
  volume: number;
  onVolumeChange: (volume: number) => void;
  muted: boolean;
  onMuteToggle: () => void;
  /** Speaker the slider belongs to; needed where several are on one page */
  name?: string;
}

/** A finger that moves less than this has not started to drag: it may be about to scroll the page. */
const DRAG_START_PX = 8;

interface Gesture {
  pointerId: number;
  startX: number;
  startY: number;
  /** Volume before the gesture, to go back to when it is cancelled */
  startVolume: number;
  /** false while a finger may still scroll or tap */
  dragging: boolean;
  /** A volume was already sent to the speaker */
  sent: boolean;
}

const ACCENT_COLOR = "var(--primary-text)"; // design token, same blue as links and active chips
const MUTED_COLOR = "var(--color-text-tertiary, #949494)"; // was rgba(255,255,255,.35): too faint against the track (UI contrast 3:1)

function calcValueFromClientX(trackEl: HTMLDivElement, clientX: number): number {
  const { left, width } = trackEl.getBoundingClientRect();
  return Math.round(Math.max(0, Math.min(100, ((clientX - left) / width) * 100)));
}

export default function VolumeSlider({
  volume,
  onVolumeChange,
  muted,
  onMuteToggle,
  name,
}: Readonly<VolumeSliderProps>) {
  const { t } = useTranslation();
  const trackRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const lastClientXRef = useRef<number>(0);
  const isDraggingRef = useRef(false);
  const gestureRef = useRef<Gesture | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const onVolumeChangeRef = useRef(onVolumeChange);
  const throttleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSentRef = useRef<number>(0);
  onVolumeChangeRef.current = onVolumeChange;

  // Sync prop → DOM only when NOT dragging.
  // During drag, refs control the visual position exclusively.
  useEffect(() => {
    if (isDraggingRef.current) return;
    const pct = `${volume}%`;
    if (fillRef.current) {
      fillRef.current.style.width = pct;
      fillRef.current.style.backgroundColor = muted ? MUTED_COLOR : ACCENT_COLOR;
    }
    if (thumbRef.current) thumbRef.current.style.left = pct;
  }, [volume, muted]);

  const calcValue = (clientX: number): number => {
    if (!trackRef.current) return volume;
    return calcValueFromClientX(trackRef.current, clientX);
  };

  const applyValueDOM = (val: number) => {
    const pct = `${val}%`;
    if (fillRef.current) fillRef.current.style.width = pct;
    if (thumbRef.current) thumbRef.current.style.left = pct;
  };

  const THROTTLE_MS = 150;

  const send = (val: number) => {
    if (gestureRef.current) gestureRef.current.sent = true;
    onVolumeChangeRef.current(val);
  };

  const sendThrottled = (val: number) => {
    const now = Date.now();
    if (now - lastSentRef.current >= THROTTLE_MS) {
      lastSentRef.current = now;
      send(val);
    } else if (!throttleTimerRef.current) {
      throttleTimerRef.current = setTimeout(() => {
        throttleTimerRef.current = null;
        lastSentRef.current = Date.now();
        if (isDraggingRef.current) {
          send(calcValue(lastClientXRef.current));
        }
      }, THROTTLE_MS);
    }
  };

  const scheduleFrame = () => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      if (!isDraggingRef.current) return;
      const val = calcValue(lastClientXRef.current);
      applyValueDOM(val);
      sendThrottled(val);
      scheduleFrame();
    });
  };

  const startDrag = (track: HTMLDivElement, pointerId: number, clientX: number) => {
    isDraggingRef.current = true;
    track.setPointerCapture(pointerId);
    lastClientXRef.current = clientX;
    applyValueDOM(calcValue(clientX));
    scheduleFrame();
  };

  const stopDrag = () => {
    isDraggingRef.current = false;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (throttleTimerRef.current) {
      clearTimeout(throttleTimerRef.current);
      throttleTimerRef.current = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation(); // prevent card swipe (Framer Motion drag) on mobile
    // A finger waits for a horizontal move or its release: a vertical move scrolls the page instead
    const dragging = e.pointerType !== "touch";
    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startVolume: volume,
      dragging,
      sent: false,
    };
    if (dragging) startDrag(e.currentTarget, e.pointerId, e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (gesture?.pointerId !== e.pointerId) return;
    if (!gesture.dragging) {
      if (Math.abs(e.clientX - gesture.startX) < DRAG_START_PX) return;
      gesture.dragging = true;
      startDrag(e.currentTarget, e.pointerId, e.clientX);
      return;
    }
    lastClientXRef.current = e.clientX;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (gesture?.pointerId !== e.pointerId) return;
    gestureRef.current = null;
    stopDrag();
    const tapped = Math.abs(e.clientY - gesture.startY) < DRAG_START_PX;
    if (!gesture.dragging && !tapped) return;
    const finalVal = calcValue(e.clientX);
    applyValueDOM(finalVal);
    onVolumeChangeRef.current(finalVal);
    inputRef.current?.focus({ preventScroll: true }); // the arrow keys go on from here
  };

  // The system took the gesture over (scrolling, a system swipe, the palm): as if it had not happened
  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (gesture?.pointerId !== e.pointerId) return;
    gestureRef.current = null;
    stopDrag();
    applyValueDOM(gesture.startVolume);
    if (gesture.sent) onVolumeChangeRef.current(gesture.startVolume);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const targets: Record<string, number> = {
      ArrowLeft: volume - 1,
      ArrowDown: volume - 1,
      ArrowRight: volume + 1,
      ArrowUp: volume + 1,
      PageDown: volume - 10,
      PageUp: volume + 10,
      Home: 0,
      End: 100,
    };
    const target = targets[e.key];
    if (target === undefined) return;
    e.preventDefault();
    onVolumeChange(Math.min(100, Math.max(0, target)));
  };

  let muteLabel = t(muted ? "player.muteOn" : "player.muteOff");
  if (name) muteLabel = muted ? t("a11y.unmuteNamed", { name }) : t("a11y.muteNamed", { name });

  return (
    <div className="vs">
      <button
        type="button"
        className={`vs-mute${muted ? " muted" : ""}`}
        onClick={onMuteToggle}
        aria-label={muteLabel}
        title={muteLabel}
      >
        {muted || volume === 0 ? Icon.VolumeX(24) : Icon.Volume2(24)}
      </button>
      {/* The track is for pointers only; keyboard and screen readers use the native slider in it. */}
      <div
        ref={trackRef}
        className={`vs-track${muted ? " muted" : ""}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        <input
          ref={inputRef}
          type="range"
          className="vs-input"
          min={0}
          max={100}
          step={1}
          value={volume}
          onChange={(e) => onVolumeChange(Number(e.target.value))}
          onKeyDown={handleKeyDown}
          aria-label={name ? t("a11y.volumeNamed", { name }) : t("a11y.volume")}
          aria-valuetext={muted ? t("a11y.volumeMuted", { volume }) : undefined}
        />
        <div className="vs-track-bg" />
        <div ref={fillRef} className="vs-track-fill" />
        <div ref={thumbRef} className="vs-thumb" />
      </div>
      <span className="vs-value" aria-hidden="true">
        {muted ? "–" : volume}
      </span>
    </div>
  );
}
