/**
 * EmergencyRecovery - the USB emergency update of a speaker that no longer starts, as a guide
 * (Milestone 4, task 18). OCT never runs it, ships no firmware and contacts no speaker here:
 * the procedure needs the user's hands on the speaker (keys at power-on). Evidence: research
 * RECOVERY.md (U-Boot sweup from a FAT stick, verified on a SoundTouch 10 on 2026-11-24).
 */
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import BackLink from "../components/BackLink";
import { Icon } from "../components/Icon";
import "./Diagnostics.css";
import "./EmergencyRecovery.css";

const STEPS = ["step1", "step2", "step3", "step4", "step5"] as const;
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
    <div className="dg dg--column" data-test="emergency-recovery-page">
      <BackLink to="/diagnostics" label={t("diagnostics.title")} />
      <h1 className="ui-h1">{k("title")}</h1>
      <p className="dg-text">{k("intro")}</p>
      <p className="wz-status" role="note" data-testid="em-not-oct">
        <span className="wz-icon" aria-hidden="true">
          {Icon.Info(22)}
        </span>
        <span className="wz-status-text">{k("notOct")}</span>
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

      <Section id="em-variants" title={k("variantsTitle")}>
        <div className="em-variants">
          <div className="em-variant" data-testid="em-variant">
            <h3 className="ui-h3">{k("keepTitle")}</h3>
            <p>{k("keepText")}</p>
          </div>
          <div className="em-variant em-variant--danger" data-testid="em-variant">
            <h3 className="ui-h3">
              <span aria-hidden="true">{Icon.Trash(18)}</span>
              {k("eraseTitle")}
            </h3>
            <p>{k("eraseText")}</p>
          </div>
        </div>
      </Section>

      <Section id="em-steps" title={k("stepsTitle")}>
        <ol className="em-steps" aria-label={k("stepsTitle")} data-testid="em-steps">
          {STEPS.map((key) => (
            <li key={key}>{k(key)}</li>
          ))}
        </ol>
      </Section>

      <p className="wz-status wz-status--warning em-risk" role="note" data-testid="em-risk">
        <span className="wz-icon" aria-hidden="true">
          {Icon.Alert(22)}
        </span>
        <span className="wz-status-text">
          <b>{k("riskTitle")}</b> {k("risk")}
        </span>
      </p>

      <Section id="em-after" title={k("afterTitle")}>
        <p>{k("after")}</p>
        <p>
          <Link className="btn btn-primary" to="/diagnostics">
            {k("diagnosticsLink")}
          </Link>
        </p>
      </Section>

      <Link className="ui-link dg-more" to="/recovery/backups">
        {t("backups.linkHint")}
      </Link>
    </div>
  );
}
