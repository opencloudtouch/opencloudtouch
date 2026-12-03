import type { ElementType, HTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";

export interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: ElementType;
  children?: ReactNode;
}

/** Card surface: background, border, radius and padding from the tokens. */
export function Card({ as: Tag = "div", className, children, ...rest }: Readonly<CardProps>) {
  return (
    <Tag {...rest} className={cx("ui-card", className)}>
      {children}
    </Tag>
  );
}

export interface HeadingProps extends HTMLAttributes<HTMLHeadingElement> {
  /** document outline level (the element): keep it logical for screen readers */
  level: 1 | 2 | 3 | 4 | 5 | 6;
  /** visual size, independent of the level; defaults to the size that matches the level */
  look?: "h1" | "h2" | "h3";
}

export function Heading({ level, look, className, children, ...rest }: Readonly<HeadingProps>) {
  const Tag = `h${level}` as ElementType;
  const style = look ?? (`h${Math.min(level, 3)}` as "h1" | "h2" | "h3");
  return (
    <Tag {...rest} className={cx(`ui-${style}`, className)}>
      {children}
    </Tag>
  );
}

export interface TextProps extends HTMLAttributes<HTMLElement> {
  as?: ElementType;
  /** body = default size, small = secondary hint, mono = addresses, ids, commands */
  look?: "body" | "small" | "mono";
}

export function Text({
  as: Tag = "p",
  look = "body",
  className,
  children,
  ...rest
}: Readonly<TextProps>) {
  return (
    <Tag
      {...rest}
      className={cx(look === "small" && "ui-small", look === "mono" && "ui-mono", className)}
    >
      {children}
    </Tag>
  );
}
