/**
 * 404 Not Found Page
 */
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Page, StateBox } from "../ui";
import { Icon } from "../components/Icon";

export default function NotFound() {
  const { t } = useTranslation();

  return (
    <Page narrow>
      <StateBox
        headingLevel={1}
        icon={Icon.Search(32)}
        title={t("errors.pageNotFound")}
        detail="404"
        actions={
          <Link to="/" className="btn btn-primary">
            {t("errors.backToHome")}
          </Link>
        }
      >
        {t("errors.pageNotFoundDescription")}
      </StateBox>
    </Page>
  );
}
