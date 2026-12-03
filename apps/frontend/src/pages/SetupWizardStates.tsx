/** The `devices.length === 0` branch of the setup wizard: loading and empty state (same condition, same targets). */
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Icon } from "../components/wizard/Icon";
import { Page, StateBox } from "../ui";
import "../components/wizard/wizard-base.css";

export default function SetupWizardNoDevices({ isLoading }: Readonly<{ isLoading: boolean }>) {
  const { t } = useTranslation();

  return (
    <Page as="div" id="setup-wizard" narrow className="setup-wizard-page">
      <h1 className="visually-hidden">{t("restore.choice.setup_title", "Setup Wizard")}</h1>
      {isLoading ? (
        <StateBox
          className="wizard-loading"
          variant="loading"
          title={t("setup.loading")}
        />
      ) : (
        <StateBox
          className="wizard-empty-state"
          variant="empty"
          icon={Icon.Smartphone(32)}
          title={t("setup.noDevices")}
          actions={
            <>
              <Link className="btn btn-primary" to="/welcome">
                {t("setup.noDevicesHint2")}
              </Link>
              <Link className="btn btn-secondary" to="/">
                {t("setup.goHome")}
              </Link>
            </>
          }
        >
          {t("setup.noDevicesHint")}
        </StateBox>
      )}
    </Page>
  );
}
