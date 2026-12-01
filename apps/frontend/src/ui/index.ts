import "./ui.css";

/**
 * Component catalog: the reusable UI building blocks of OpenCloudTouch.
 * Import from here (`import { Button, Alert } from "../ui"`), never re-implement a pattern.
 * Styles come from ui-base.css; every colour, size and space comes from tokens.css.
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

// Existing shared components, re-exported so the catalog is complete in one place
export { Icon } from "../components/Icon";
export { default as Modal, type ModalProps } from "../components/Modal";
export { default as ConfirmDialog } from "../components/ConfirmDialog";
export { Skeleton } from "../components/LoadingSkeleton";
