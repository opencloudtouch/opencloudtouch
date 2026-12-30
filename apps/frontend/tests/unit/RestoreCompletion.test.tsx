/**
 * Tests for RestoreCompletion component — summary screen
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import RestoreCompletion from "../../src/components/wizard/RestoreCompletion";

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
      <div {...props}>{children}</div>
    ),
  },
  AnimatePresence: ({ children }: React.PropsWithChildren) => children,
}));

describe("RestoreCompletion", () => {
  const completedSteps = [
    {
      name: "config",
      status: "completed",
      message: "Config files restored",
      error: null,
      duration_seconds: 2.1,
    },
    {
      name: "presets",
      status: "completed",
      message: "Presets cleared",
      error: null,
      duration_seconds: 1.0,
    },
    {
      name: "hosts",
      status: "skipped",
      message: "No OCT block found",
      error: null,
      duration_seconds: 0,
    },
  ];

  it.each([
    { title: "renders title", restoreType: "clean", text: "Restore complete" },
    {
      title: "shows clean restore summary for clean type",
      restoreType: "clean",
      text: "Clean restore summary",
    },
    {
      title: "shows backup restore summary for backup type",
      restoreType: "backup",
      text: "Backup restore summary",
    },
  ] as const)("$title", ({ restoreType, text }) => {
    render(
      <RestoreCompletion
        restoreType={restoreType}
        confirmed
        steps={completedSteps}
        onFinish={vi.fn()}
      />
    );
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("claims only what was confirmed (UA-023)", () => {
    const summary = (props: Partial<React.ComponentProps<typeof RestoreCompletion>>) => {
      const { unmount } = render(
        <RestoreCompletion
          restoreType="clean"
          confirmed
          steps={completedSteps}
          onFinish={vi.fn()}
          {...props}
        />
      );
      const text = {
        title: screen.getByRole("heading", { level: 2 }).textContent,
        note: document.querySelector(".restore-completion__note")?.textContent,
        warning: document.querySelector(".wz-status--warning") !== null,
      };
      unmount();
      return text;
    };
    expect(summary({})).toEqual({
      title: "Restore complete",
      note: "The speaker is in its original state again. You can unplug it safely.",
      warning: false,
    });
    expect(summary({ restoreType: "backup", backupDate: "20261020-101500" })).toEqual({
      title: "Backup restored",
      note: expect.stringMatching(/content of the backup from 10\/20\/2026/),
      warning: false,
    });
    expect(summary({ confirmed: false })).toEqual({
      title: "Outcome not confirmed",
      note: expect.stringMatching(/could not confirm the restore/),
      warning: true,
    });
  });

  it("lists completed steps", () => {
    render(
      <RestoreCompletion restoreType="clean" confirmed steps={completedSteps} onFinish={vi.fn()} />
    );
    expect(screen.getByText("Config files restored")).toBeInTheDocument();
    expect(screen.getByText("Presets cleared")).toBeInTheDocument();
  });

  it("lists skipped steps separately", () => {
    render(
      <RestoreCompletion restoreType="clean" confirmed steps={completedSteps} onFinish={vi.fn()} />
    );
    expect(screen.getByText("No OCT block found")).toBeInTheDocument();
  });

  it("shows failed steps with the translated message only", () => {
    const stepsWithFailure = [
      ...completedSteps,
      {
        name: "remote_services",
        status: "failed",
        message: "Could not remove",
        error: "Permission denied",
        duration_seconds: 0.5,
      },
    ];
    render(
      <RestoreCompletion
        restoreType="clean"
        confirmed
        steps={stepsWithFailure}
        onFinish={vi.fn()}
      />
    );
    expect(screen.getByText(/Could not remove/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("Permission denied"); // raw device error is not shown
  });

  it("calls onFinish when Done button is clicked", () => {
    const onFinish = vi.fn();
    render(
      <RestoreCompletion restoreType="clean" confirmed steps={completedSteps} onFinish={onFinish} />
    );
    fireEvent.click(screen.getByRole("button", { name: /done/i }));
    expect(onFinish).toHaveBeenCalledOnce();
  });
});
