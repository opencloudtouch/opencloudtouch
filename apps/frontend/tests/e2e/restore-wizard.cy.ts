/**
 * E2E Test: Restore Wizard — Happy Path Tests
 *
 * Tests cover:
 * - T059: Clean restore happy path (choice → execution → verification → completion)
 * - T060: Backup restore happy path (choice → scan → execution → verification → completion)
 */

function visitDe(url: string) {
  cy.visit(url, {
    onBeforeLoad(win) {
      Object.defineProperty(win.navigator, "language", { value: "de-DE" });
      Object.defineProperty(win.navigator, "languages", { value: ["de-DE", "de"] });
    },
  });
}

const MOCK_DEVICE = {
  device_id: "DEVICE_RESTORE_01",
  name: "Living Room",
  model: "SoundTouch 30",
  ip: "192.168.1.100",
  mac: "A4:15:88:11:22:33",
  type: "soundtouch",
};

function setupBaseMocks() {
  cy.intercept("GET", "/api/devices", {
    statusCode: 200,
    body: { devices: [MOCK_DEVICE] },
  }).as("getDevices");

  // Milestone 4, task 17: the verification reads the device's diagnosis after the restore;
  // a clean restore is confirmed when the speaker reports the Bose address again.
  const finding = (code: string) => ({
    id: code.split(".")[0],
    code,
    title: code,
    status: "ok",
    confidence: "verified",
    evidence: {},
    scope: "this speaker",
    impact: "None.",
    next_step: "Nothing to do.",
  });
  cy.intercept("GET", "/api/diagnostics/devices/*", {
    statusCode: 200,
    body: {
      device_id: MOCK_DEVICE.device_id,
      collected_at: "2026-12-05T12:00:00Z",
      findings: ["reachable.ok", "identity.ok", "marge.bose_cloud"].map(finding),
    },
  }).as("diagnosis");
  cy.intercept("GET", "/api/wizard/audit-log*", { statusCode: 200, body: { entries: [] } });
  cy.intercept("POST", "/api/wizard/audit-log", {
    statusCode: 200,
    body: { success: true, id: 1 },
  });

  cy.intercept("GET", "/api/setup/wizard/server-info", {
    statusCode: 200,
    body: { server_url: "http://192.168.1.50:7778", server_ip: "192.168.1.50" },
  }).as("serverInfo");
}

describe("Restore Wizard — Clean Restore Happy Path (T059)", () => {
  beforeEach(() => {
    setupBaseMocks();

    cy.intercept("POST", "/api/setup/wizard/restore-wizard", {
      statusCode: 200,
      body: {
        success: true,
        restore_type: "clean",
        steps: [
          {
            name: "pre_snapshot",
            status: "completed",
            message: "Pre-restore snapshot saved",
            error: null,
            duration_seconds: 3.2,
          },
          {
            name: "config",
            status: "completed",
            message: "Config files restored",
            error: null,
            duration_seconds: 2.0,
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
            status: "completed",
            message: "OCT block removed from /etc/hosts",
            error: null,
            duration_seconds: 0.8,
          },
          {
            name: "remote_services",
            status: "completed",
            message: "/mnt/nv/remote_services deleted",
            error: null,
            duration_seconds: 0.3,
          },
        ],
        total_duration_seconds: 7.3,
        snapshot_skipped: false,
        device_rebooted: false,
      },
    }).as("executeRestore");

    cy.intercept("GET", "/api/devices", (req) => {
      // After restore, device comes back online
      req.reply({
        statusCode: 200,
        body: { devices: [MOCK_DEVICE] },
      });
    }).as("getDevices");
  });

  it("completes clean restore from the restore type to completion", () => {
    // The gear menu opens the restore wizard directly (no choice screen)
    visitDe(`/setup-wizard?deviceId=${MOCK_DEVICE.device_id}&mode=restore`);
    cy.wait("@getDevices");

    // Step 2: Choose Clean Restore
    cy.contains(".wz-radio", "Saubere Wiederherstellung").click();
    cy.contains("button", "Wiederherstellen").click();

    // The question names the speaker and the lost presets; nothing was sent yet
    cy.get('[role="alertdialog"]')
      .should("contain", MOCK_DEVICE.name)
      .and("contain", "Alle Presets auf dem Lautsprecher werden gelöscht");
    cy.get("@executeRestore.all").should("have.length", 0);
    cy.get('[data-testid="confirm-dialog-confirm"]').click();

    // Step 3: Execution starts automatically
    cy.wait("@executeRestore");
    cy.contains(".restore-execution__success", /Wiederherstellung abgeschlossen/i).should(
      "be.visible"
    );

    // Step 4: Continue to verification
    cy.contains("Weiter").click();

    // Step 5: no live reboot event in this mocked run: "Jetzt prüfen" reads the diagnosis,
    // which reports the Bose address again → confirmed, Continue enabled
    cy.contains("button", "Jetzt prüfen").click();
    cy.wait("@diagnosis");
    cy.contains(/Wiederherstellung bestätigt/i, { timeout: 10000 }).should("be.visible");
    cy.contains("Weiter").click();

    // Step 6: Completion
    cy.contains(/Wiederherstellung abgeschlossen/i).should("be.visible");
    // Target the button: the tracker also contains the word "Fertig" (compact line, hidden on desktop).
    cy.contains("button", "Fertig").scrollIntoView().should("be.visible");
  });
});

describe("Restore Wizard — Backup Restore Happy Path (T060)", () => {
  beforeEach(() => {
    setupBaseMocks();

    cy.intercept("POST", "/api/setup/wizard/scan-backups", {
      statusCode: 200,
      body: {
        usb_mounted: true,
        backup_dir: "/media/sda1/oct-backup",
        selected_set: {
          device_id: "DEVICE_RESTORE_01",
          backup_date: "20260101",
          is_legacy: false,
          is_match: true,
          files: [
            {
              filename: "soundtouch-DEVICE_RESTORE_01-20260101-rootfs.tgz",
              volume_type: "rootfs",
              file_path: "/media/sda1/oct-backup/soundtouch-DEVICE_RESTORE_01-20260101-rootfs.tgz",
              validation_status: "valid",
              validation_message: "",
            },
            {
              filename: "soundtouch-DEVICE_RESTORE_01-20260101-nv.tgz",
              volume_type: "persistent",
              file_path: "/media/sda1/oct-backup/soundtouch-DEVICE_RESTORE_01-20260101-nv.tgz",
              validation_status: "valid",
              validation_message: "",
            },
          ],
        },
        all_sets: [],
        error: null,
      },
    }).as("scanBackups");

    cy.intercept("POST", "/api/setup/wizard/restore-wizard", {
      statusCode: 200,
      body: {
        success: true,
        restore_type: "backup",
        steps: [
          {
            name: "pre_snapshot",
            status: "completed",
            message: "Pre-restore snapshot saved",
            error: null,
            duration_seconds: 3.0,
          },
          {
            name: "config",
            status: "completed",
            message: "Config restored from backup",
            error: null,
            duration_seconds: 4.5,
          },
          {
            name: "presets",
            status: "completed",
            message: "Presets restored from backup",
            error: null,
            duration_seconds: 1.2,
          },
          {
            name: "hosts",
            status: "completed",
            message: "OCT block removed from /etc/hosts",
            error: null,
            duration_seconds: 0.9,
          },
          {
            name: "remote_services",
            status: "completed",
            message: "/mnt/nv/remote_services deleted",
            error: null,
            duration_seconds: 0.3,
          },
        ],
        total_duration_seconds: 9.9,
        snapshot_skipped: false,
        device_rebooted: false,
      },
    }).as("executeRestore");
  });

  it("completes backup restore from scan to completion", () => {
    // The gear menu opens the restore wizard directly (no choice screen)
    visitDe(`/setup-wizard?deviceId=${MOCK_DEVICE.device_id}&mode=restore`);
    cy.wait("@getDevices");

    // Step 2: Choose Backup Restore
    cy.contains(".wz-radio", "Aus Backup wiederherstellen").click();
    cy.contains("button", "Weiter").click();

    // Step 3: Backup scan runs automatically
    cy.wait("@scanBackups");
    // One backup on the stick: nothing to choose, it says it will be used (date only: no invented time)
    cy.contains(".wz-radio", "01.01.2026").should("be.visible");
    cy.contains(".wz-radio-sub", "Diese Sicherung wird verwendet").should("be.visible");

    // Go on with that backup
    cy.contains("button", "Wiederherstellen").click();
    cy.get('[role="alertdialog"]').should("contain", "durch die gewählte Sicherung ersetzt");
    cy.get('[data-testid="confirm-dialog-confirm"]').click();

    // Step 4: Execution runs
    cy.wait("@executeRestore");
    cy.contains(".restore-execution__success", /Wiederherstellung abgeschlossen/i).should(
      "be.visible"
    );

    // Continue to verification
    cy.contains("Weiter").click();

    // A backup restore without an observed reboot cannot be confirmed: outcome unknown,
    // the user confirms after looking at the speaker
    cy.contains("button", "Jetzt prüfen").click();
    cy.wait("@diagnosis");
    cy.contains(/Ergebnis ist daher unbekannt/i, { timeout: 10000 }).should("be.visible");
    cy.contains("button", "Lautsprecher ist zurück").click();

    // Completion screen: nobody confirmed the restore, so it does not claim success
    cy.contains("h2", "Ergebnis nicht bestätigt").should("be.visible");
  });
});
