import "./styles.css";

/**
 * Component catalog: the reusable UI building blocks of OpenCloudTouch.
 * Import from here (`import { Button, Alert } from "<path to>/ui"`), never re-implement a pattern.
 * Styles come from styles.css (tokens.css first); every colour, size and space comes from tokens.css.
 * Overview with usage rules: docs/COMPONENT_CATALOG.md
 */
export { Alert, type AlertProps, type AlertVariant } from "./Alert";
export { Badge, type BadgeProps } from "./Badge";
export { Button, type ButtonProps, type ButtonVariant } from "./Button";
export { Chip, ChipGroup, type ChipProps, type ChipGroupProps } from "./Chip";
export { Field, Select, TextArea, TextInput, type FieldProps } from "./Field";
export { ProgressBar, type ProgressBarProps } from "./ProgressBar";
export { Spinner, type SpinnerProps } from "./Spinner";
export {
  Checkbox,
  RadioGroup,
  Switch,
  type RadioGroupProps,
  type RadioOption,
  type SwitchProps,
} from "./Choices";
export { Slider, type SliderProps } from "./Slider";
export { Tabs, type TabItem, type TabsProps } from "./Tabs";
export { Code, Divider, Stack, VisuallyHidden, type StackProps } from "./Layout";
export { Link, type LinkProps } from "./Link";
export {
  Disclosure,
  IconButton,
  StateBox,
  Table,
  type DisclosureProps,
  type IconButtonProps,
  type StateBoxProps,
  type TableProps,
} from "./Misc";
export { Card, Heading, Text, type CardProps, type HeadingProps, type TextProps } from "./Surface";
export { cx } from "./cx";

// Dialog shell, icons and skeleton are part of the module too
export { Icon } from "./Icon";
export { default as Modal, type ModalProps } from "./Modal";
export { Skeleton, type SkeletonProps } from "./Skeleton";

// New standard components (design: tools/catalog-preview, CSS: patterns-*.css)
export * from "./index-feedback";
export * from "./index-player";
export * from "./index-wizard";
