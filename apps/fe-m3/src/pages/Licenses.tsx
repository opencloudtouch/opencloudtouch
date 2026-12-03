import { useId } from "react";
import { useTranslation, Trans } from "react-i18next";
import BackToAbout from "../components/BackToAbout";
import { plainNewTabLabel } from "../utils/newTabLabel";
import { Alert, Badge, Card, ExternalLink, Page } from "../ui";
import "./Licenses.css";

/**
 * Licenses Component
 *
 * Displays all external libraries and their licenses.
 * Ensures open-source compliance.
 */

interface Dependency {
  name: string;
  version: string;
  license: string;
  url: string;
}

interface Dependencies {
  frontend: Dependency[];
  backend: Dependency[];
  build: Dependency[];
}

const REPO_URL = "https://github.com/opencloudtouch/opencloudtouch";

// Data unchanged (outdated versions are tracked in issue #526).
const DEPENDENCIES: Dependencies = {
  frontend: [
    { name: "React", version: "18.2.0", license: "MIT", url: "https://reactjs.org" },
    { name: "React Router", version: "6.20.0", license: "MIT", url: "https://reactrouter.com" },
    {
      name: "Framer Motion",
      version: "10.16.16",
      license: "MIT",
      url: "https://www.framer.com/motion",
    },
  ],
  backend: [
    { name: "FastAPI", version: "0.100+", license: "MIT", url: "https://fastapi.tiangolo.com" },
    { name: "uvicorn", version: "latest", license: "BSD-3-Clause", url: "https://www.uvicorn.org" },
    {
      name: "httpx",
      version: "latest",
      license: "BSD-3-Clause",
      url: "https://www.python-httpx.org",
    },
    {
      name: "aiosqlite",
      version: "latest",
      license: "MIT",
      url: "https://github.com/omnilib/aiosqlite",
    },
    { name: "pydantic", version: "2.0+", license: "MIT", url: "https://docs.pydantic.dev" },
    {
      name: "libsoundtouch",
      version: "latest",
      license: "Apache-2.0",
      url: "https://github.com/CharlesBlonde/libsoundtouch",
    },
  ],
  build: [
    { name: "Vite", version: "5.0.8", license: "MIT", url: "https://vitejs.dev" },
    { name: "pytest", version: "latest", license: "MIT", url: "https://pytest.org" },
    { name: "Docker", version: "latest", license: "Apache-2.0", url: "https://www.docker.com" },
  ],
};

function LicenseGroup({
  title,
  items,
}: Readonly<{
  title: string;
  items: Dependency[];
}>) {
  const { t } = useTranslation();
  const titleId = useId();
  const newTabLabel = plainNewTabLabel(t("about.externalLink"));
  return (
    <section className="lic-group" aria-labelledby={titleId}>
      <h2 id={titleId} className="ui-h2">
        {title}
      </h2>
      <ul className="ui-card lic-list">
        {items.map((dep) => (
          <li key={dep.name} className="lic-item">
            <ExternalLink className="lic-name" href={dep.url} externalLabel={newTabLabel}>
              {dep.name}
            </ExternalLink>
            <span className="lic-version">
              <span className="lic-k">{t("about.licensesVersion")}</span>{" "}
              <span className="ui-mono">{dep.version}</span>
            </span>
            <Badge className="lic-badge">{dep.license}</Badge>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function Licenses() {
  const { t } = useTranslation();
  const newTabLabel = plainNewTabLabel(t("about.externalLink"));

  return (
    <Page
      title={t("about.licensesTitle")}
      sub={t("about.licensesDescription")}
      backLink={<BackToAbout />}
    >
      <div className="lic-groups">
        <LicenseGroup title={t("about.licensesGroup.frontend")} items={DEPENDENCIES.frontend} />
        <LicenseGroup title={t("about.licensesGroup.backend")} items={DEPENDENCIES.backend} />
        <LicenseGroup title={t("about.licensesGroup.build")} items={DEPENDENCIES.build} />
      </div>

      {/* Footer notices: h2 (not h3) so the heading order stays h1 > h2 */}
      <div className="lic-notes">
        <Card as="section" className="lic-note" aria-labelledby="lic-compliance-title">
          <h2 id="lic-compliance-title" className="ui-h3">
            {t("about.licenseCompliance")}
          </h2>
          <p className="lic-text">{t("about.licenseComplianceText")}</p>
          <p className="lic-text">
            <strong>{t("about.licenseProject")}:</strong>{" "}
            <ExternalLink inline href={`${REPO_URL}/blob/main/LICENSE`} externalLabel={newTabLabel}>
              {t("about.licenseApache")}
            </ExternalLink>
          </p>
        </Card>

        <Alert variant="warning" emphasis="calm" title={t("about.trademarkTitle")}>
          <p>
            <Trans i18nKey="about.trademarkText1" components={[<strong key="b" />]} />
          </p>
          <p>
            <Trans
              i18nKey="about.trademarkText2"
              components={[
                <ExternalLink
                  inline
                  key="l"
                  href={`${REPO_URL}/blob/main/TRADEMARK.md`}
                  externalLabel={newTabLabel}
                >
                  TRADEMARK.md
                </ExternalLink>,
              ]}
            />
          </p>
        </Alert>
      </div>

      <section className="lic-attribution" aria-labelledby="lic-about-title">
        <h2 id="lic-about-title" className="ui-h3">
          {t("about.sectionTitle")}
        </h2>
        <p className="lic-text">{t("about.appDescription")}</p>
      </section>
    </Page>
  );
}
