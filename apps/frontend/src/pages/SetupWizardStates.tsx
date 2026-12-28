/** What the wizard page shows instead of the wizard: loading, no speaker found, or a link to an unknown speaker. */
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import EmptyNotice from "../components/EmptyNotice";
import { Icon } from "../components/Icon";
import Loading from "../components/Loading";
import PageTitle from "../components/PageTitle";
import "../components/wizard/wizard-base.css";

export default function SetupWizardStates({
  state,
  title,
}: Readonly<{ state: "loading" | "noDevices" | "unknownDevice"; title: string }>) {
  const { t } = useTranslation();

  return (
    <div className="page setup-wizard-page">
      <PageTitle title={title} />
      <h1 className="ui-h1 wz-page-title">{title}</h1>
      <div className="wizard-content-v2">
        {state === "loading" && <Loading variant="page" label={t("setup.loading")} />}
        {state === "noDevices" && (
          <EmptyNotice
            icon={Icon.Smartphone()}
            text={t("setup.noDevices")}
            action={
              <Link className="btn btn-primary" to="/welcome">
                {t("setup.searchDevices")}
              </Link>
            }
          />
        )}
        {state === "unknownDevice" && (
          <EmptyNotice
            icon={Icon.Speaker()}
            text={t("setup.unknownDevice")}
            action={
              <Link className="btn btn-primary" to="/">
                {t("setup.wizard.step9.btnDone")}
              </Link>
            }
          />
        )}
      </div>
    </div>
  );
}
