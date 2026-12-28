/** States that exist in the code or on a device but not in this mocked browser, with the reason. */
export const notReachable: readonly { state: string; why: string }[] = [
  {
    state: "Devices page without speakers (.dv--empty)",
    why: "App.tsx sends an empty household to /welcome before the page renders",
  },
  {
    state: "Setup wizard loading (SetupWizardNoDevices isLoading)",
    why: "App.tsx renders the wizard only after the device list has loaded and passes isLoading={false}",
  },
  {
    state: "Demo banner of the wizard",
    why: "rendered by the dev server only, the audit runs the build",
  },
  { state: "Search dialog without TuneIn", why: "a build-time switch (__TUNEIN_SUPPORTED__)" },
  {
    state: "On-screen keyboard over a form or dialog, safe areas of a notched phone",
    why: "a browser on a desktop has no virtual keyboard and reports env(safe-area-inset-*) as 0",
  },
  {
    state: "Open native <select> lists",
    why: "drawn by the operating system, outside the page",
  },
  {
    state: "Swipe between speakers, half-way positions",
    why: "a transient touch gesture; the resting positions are covered",
  },
  {
    state: "Safari on iOS and Firefox",
    why: "the audit runs Chromium or WebKit for Linux (AUDIT_BROWSER), which is not Safari on a phone",
  },
];
