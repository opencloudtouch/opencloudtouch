import { useEffect, useState, type ReactNode, type Ref } from "react";
import { cx } from "./cx";

/** Number of initials tones (`ui-avatar--t0` ... `ui-avatar--t7`). */
export const AVATAR_TONES = 8;

/** Deterministic tone index (0..7) for a name: the same name always gets the same colour. */
export function avatarTone(name: string): number {
  let hash = 0;
  for (const ch of name.trim().toLowerCase()) {
    hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  }
  return hash % AVATAR_TONES;
}

/** Two words or more: first letters of the first two words. Otherwise the first two letters. Upper case. */
export function avatarInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .map((w) => Array.from(w).filter((c) => /[\p{L}\p{N}]/u.test(c)))
    .filter((w) => w.length > 0);
  if (words.length === 0) return "";
  const [first, second] = words;
  const letters = second ? [first?.[0], second[0]] : (first ?? []).slice(0, 2);
  return letters.join("").toUpperCase();
}

export interface AvatarProps {
  /** source of the initials and of the tone */
  name?: string;
  /** image URL; when it fails to load the initials show instead */
  src?: string;
  /** accessible name; without it the avatar is decorative (the name stands next to it) */
  label?: string;
  size?: 24 | 32 | 40 | 44 | 64 | "cover";
  round?: boolean;
  /** force a tone 0..7 instead of the one derived from `name` */
  tone?: number;
  /** override the derived initials */
  initials?: string;
  /** source tile (radio, bluetooth ...): an icon instead of initials, no tone */
  icon?: ReactNode;
  className?: string;
  ref?: Ref<HTMLSpanElement>;
}

/** Tile for a station logo, cover, initials or a source icon. A missing or broken image falls back to the initials. */
export function Avatar({
  name,
  src,
  label,
  size = 40,
  round = false,
  tone,
  initials,
  icon,
  className,
  ref,
}: Readonly<AvatarProps>) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);

  const text = initials ?? (name ? avatarInitials(name) : "");
  const isSource = icon !== undefined && icon !== null;
  const toneIndex = tone ?? (name ? avatarTone(name) : undefined);
  const classes = cx(
    "ui-avatar",
    `ui-avatar--${size}`,
    round && "ui-avatar--round",
    isSource && "ui-avatar--source",
    !isSource && text && toneIndex !== undefined && `ui-avatar--t${toneIndex % AVATAR_TONES}`,
    className
  );
  const a11y = label
    ? ({ role: "img", "aria-label": label } as const)
    : ({ "aria-hidden": true } as const);

  return (
    <span ref={ref} className={classes} {...a11y} data-failed={failed && src ? "" : undefined}>
      {isSource ? icon : null}
      {!isSource && text ? (
        <span className="ui-avatar-text" aria-hidden="true">
          {text}
        </span>
      ) : null}
      {!isSource && src ? (
        <img className="ui-avatar-img" alt="" src={src} onError={() => setFailed(true)} />
      ) : null}
    </span>
  );
}
