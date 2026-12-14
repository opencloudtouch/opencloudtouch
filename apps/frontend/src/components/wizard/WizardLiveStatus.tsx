/**
 * WizardLiveStatus: a polite live region for wizard step results and progress.
 * It is always mounted (empty at first), so screen readers announce each new message reliably.
 * Visually hidden: the visible boxes of the step show the same state.
 * Use role="alert" boxes only for new errors, never this region.
 */
interface WizardLiveStatusProps {
  /** Text to announce; an empty string clears the region. */
  readonly message: string;
}

export default function WizardLiveStatus({ message }: WizardLiveStatusProps) {
  return (
    <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
      {message}
    </div>
  );
}
