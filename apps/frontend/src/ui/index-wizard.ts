/**
 * Group C of the component catalog: wizard and process components. Import from here, never re-implement a pattern.
 * Styles come from patterns-wizard.css (loaded by styles.css). Every visible and aria string is a prop: no default text.
 * Overview: docs/COMPONENT_CATALOG.md
 */
export { BeforeAfter, type BeforeAfterProps } from "./BeforeAfter";
export {
  Checklist,
  ChecklistGroup,
  ChecklistGroupHeading,
  ChecklistResults,
  type CheckResult,
  type CheckResultStatus,
  type ChecklistEntry,
  type ChecklistGroupProps,
  type ChecklistHeading,
  type ChecklistHeadingProps,
  type ChecklistItem,
  type ChecklistProps,
  type ChecklistResultsProps,
} from "./Checklist";
export {
  ChoiceCard,
  ChoiceGrid,
  ChoiceGroup,
  ChoiceOption,
  type ChoiceCardProps,
  type ChoiceGridProps,
  type ChoiceGroupProps,
  type ChoiceOptionProps,
} from "./ChoiceCard";
export {
  CopyableCode,
  type CopyableCodeLabels,
  type CopyableCodeProps,
  type CopyState,
} from "./CopyableCode";
export {
  Countdown,
  type CountdownAnnouncements,
  type CountdownLabels,
  type CountdownProps,
  type CountdownState,
  type CountdownStateText,
} from "./Countdown";
export {
  DeviceHeader,
  type DeviceHeaderProps,
  type DeviceHeaderReboot,
  type RebootState,
} from "./DeviceHeader";
export { DiffView, type DiffLine, type DiffLineType, type DiffViewProps } from "./DiffView";
export { GatedButton, type GatedButtonProps } from "./GatedButton";
export { KeyValueList, type KeyValueItem, type KeyValueListProps } from "./KeyValueList";
export { NumberedSteps, type NumberedStep, type NumberedStepsProps } from "./NumberedSteps";
export { ProgressBar, type ProgressBarProps, type ProgressTone } from "./ProgressBar";
export { ResultCard, type ResultCardProps, type ResultTone } from "./ResultCard";
export {
  StatusList,
  type StatusItemState,
  type StatusListItem,
  type StatusListProps,
} from "./StatusList";
export { StepFrame, type StepFrameProps } from "./StepFrame";
export { Stepper, type StepperProps, type StepperStep, type StepStatus } from "./Stepper";
export { formatClock } from "./wizard-shared";
