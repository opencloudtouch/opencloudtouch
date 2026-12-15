/**
 * EmergencyRecovery - the USB emergency update of a speaker that no longer starts, as a guide
 * (Milestone 4, task 18). OCT never runs it, ships no firmware and contacts no speaker here:
 * the procedure needs the user's hands on the speaker (keys at power-on). Evidence: research
 * RECOVERY.md (U-Boot sweup from a FAT stick, verified on a SoundTouch 10 on 2026-11-24).
 */
import { Trans, useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Icon } from "../components/Icon";
import "./Diagnostics.css";
import "./EmergencyRecovery.css";

/** step3 names the key combinations, so it uses the marked-up variant of the text */
const STEPS = ["step1", "step2", "step3Keys", "step4", "step5"] as const;
/** keys in a text are written as <key>…</key> and shown as emphasised key caps */
const KEY_COMPONENTS = { key: <kbd className="em-key" /> };

function KeyText({ i18nKey }: Readonly<{ i18nKey: string }>) {
  return <Trans i18nKey={`emergency.${i18nKey}`} components={KEY_COMPONENTS} />;
}
const NEEDS = ["need1", "need2", "need3"] as const;

function Section({
  id,
  title,
  children,
}: Readonly<{ id: string; title: string; children: React.ReactNode }>) {
  return (
    <section className="dg-section" aria-labelledby={id}>
      <h2 id={id} className="ui-h2">
        {title}
      </h2>
      <div className="ui-card dg-kv">{children}</div>
    </section>
  );
}

export default function EmergencyRecovery() {
  const { t } = useTranslation();
  const k = (key: string) => t(`emergency.${key}`);

  return (
    <div className="dg" data-test="emergency-recovery-page">
      <h1 className="ui-h1">{k("title")}</h1>
      <p>{k("intro")}</p>
      <p className="ui-small">
        <Link to="/recovery/backups">{t("backups.linkHint")}</Link>
      </p>

      <p className="wz-status wz-status--warning" role="note">
        <span className="wz-icon" aria-hidden="true">
          {Icon.Alert()}
        </span>
        <span>{k("notOct")}</span>
      </p>

      <Section id="em-when" title={k("whenTitle")}>
        <ul>
          <li>{k("when1")}</li>
          <li>{k("when2")}</li>
        </ul>
      </Section>

      <Section id="em-models" title={k("modelsTitle")}>
        <p>{k("modelsVerified")}</p>
        <p>{k("modelsOther")}</p>
      </Section>

      <Section id="em-need" title={k("needTitle")}>
        <ul>
          {NEEDS.map((key) => (
            <li key={key}>{k(key)}</li>
          ))}
        </ul>
      </Section>

      {/* DS EmergencyGuide: two cards of equal weight; the destructive one has a danger border,
          a warning icon and "Alles löschen" in its title (REC-15) */}
      <section className="dg-section" aria-labelledby="em-variants">
        <h2 id="em-variants" className="ui-h2">
          {k("variantsTitle")}
        </h2>
        <div className="em-variants">
          <div className="ui-card em-variant">
            <h3 className="ui-h3">
              <KeyText i18nKey="keepHeading" />
            </h3>
            <p>{k("keepText")}</p>
          </div>
          <div className="ui-card em-variant em-variant--danger">
            <h3 className="ui-h3 em-variant-title">
              <span className="em-variant-icon" aria-hidden="true">
                {Icon.Alert(20)}
              </span>
              <span>
                <KeyText i18nKey="eraseHeading" />
              </span>
            </h3>
            <p>{k("eraseText")}</p>
          </div>
        </div>
      </section>

      <Section id="em-steps" title={k("stepsTitle")}>
        {/* index.css removes list markers, so the order is shown with explicit number discs */}
        <ol className="em-steps" aria-label={k("stepsTitle")}>
          {STEPS.map((key, index) => (
            <li key={key} className="em-step">
              <span className="em-step-num" aria-hidden="true">
                {index + 1}
              </span>
              <span>
                <KeyText i18nKey={key} />
              </span>
            </li>
          ))}
        </ol>
      </Section>

      {/* DS EmergencyGuide: risks (with "do not unplug") are a warning notice after the steps (REC-16) */}
      <section className="dg-section" aria-labelledby="em-risk">
        <h2 id="em-risk" className="ui-h2">
          {k("riskTitle")}
        </h2>
        <p className="wz-status wz-status--warning" role="note">
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert()}
          </span>
          <span>{k("risk")}</span>
        </p>
      </section>

      <Section id="em-after" title={k("afterTitle")}>
        <p>{k("after")}</p>
        <p>
          <Link to="/diagnostics">{k("diagnosticsLink")}</Link>
        </p>
      </Section>
    </div>
  );
}
