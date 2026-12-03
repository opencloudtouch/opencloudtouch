import { Link, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { BackLink } from "../ui";

/** Back link of the pages that belong to "About" (Diagnostics, Licenses). The target is /about; the selected device is kept like in the main navigation. */
export default function BackToAbout() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const device = searchParams.get("device") ?? searchParams.get("deviceId");
  const to = device ? `/about?device=${encodeURIComponent(device)}` : "/about";
  return (
    <BackLink as={Link} linkProps={{ to }}>
      {t("nav.backToAbout", { defaultValue: "Back to {{page}}", page: t("nav.about") })}
    </BackLink>
  );
}
