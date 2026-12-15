import { useId } from "react";
import { useTranslation, Trans } from "react-i18next";
import { Icon } from "../components/Icon";
import BackToAbout from "../components/BackToAbout";
import { dependencies, devDependencies } from "../../package.json";
import "./Licenses.css";

/**
 * Licenses Component
 *
 * Displays all external libraries and their licenses.
 * Ensures open-source compliance.
 */

interface Dependency {
  name: string;
  /** Absent where the version is not known to the frontend build (backend and tooling). */
  version?: string;
  license: string;
  url: string;
}

interface Dependencies {
  frontend: Dependency[];
  backend: Dependency[];
  build: Dependency[];
}

const REPO_URL = "https://github.com/opencloudtouch/opencloudtouch";

/**
 * Licence metadata of the runtime dependencies shipped in the frontend bundle. Names and versions
 * are not written here: they come from package.json at build time, so the list cannot drift. A
 * dependency added to package.json without an entry here fails Licenses.test.tsx.
 */
export const FRONTEND_LICENSES: Readonly<
  Record<string, { name: string; license: string; url: string }>
> = {
  "@tanstack/react-query": {
    name: "TanStack Query",
    license: "MIT",
    url: "https://tanstack.com/query",
  },
  "flag-icons": {
    name: "flag-icons",
    license: "MIT",
    url: "https://github.com/lipis/flag-icons",
  },
  "framer-motion": {
    name: "Framer Motion",
    license: "MIT",
    url: "https://motion.dev",
  },
  html2canvas: { name: "html2canvas", license: "MIT", url: "https://html2canvas.hertzen.com" },
  i18next: { name: "i18next", license: "MIT", url: "https://www.i18next.com" },
  react: { name: "React", license: "MIT", url: "https://react.dev" },
  "react-dom": { name: "React DOM", license: "MIT", url: "https://react.dev" },
  "react-i18next": {
    name: "react-i18next",
    license: "MIT",
    url: "https://react.i18next.com",
  },
  "react-router": { name: "React Router", license: "MIT", url: "https://reactrouter.com" },
};

/** "^19.2.4" -> "≥ 19.2.4": a range in package.json names the lowest compatible version. */
export function displayVersion(range: string): string {
  const value = range.trim();
  const match = /^(\^|~|>=)?\s*(\d[\w.+-]*)$/.exec(value);
  if (!match) return value;
  return match[1] ? `\u2265 ${match[2]}` : value;
}

function fromPackageJson(pkg: string, range: string): Dependency {
  const meta = FRONTEND_LICENSES[pkg];
  // Unknown packages still appear (with their package name), never silently dropped.
  return {
    name: meta?.name ?? pkg,
    version: displayVersion(range),
    license: meta?.license ?? "?",
    url: meta?.url ?? `https://www.npmjs.com/package/${pkg}`,
  };
}

const DEPENDENCIES: Dependencies = {
  frontend: Object.entries(dependencies).map(([pkg, range]) => fromPackageJson(pkg, range)),
  // The backend is a separate app (no imports across apps): versions are not repeated here.
  backend: [
    { name: "FastAPI", license: "MIT", url: "https://fastapi.tiangolo.com" },
    { name: "uvicorn", license: "BSD-3-Clause", url: "https://www.uvicorn.org" },
    { name: "httpx", license: "BSD-3-Clause", url: "https://www.python-httpx.org" },
    { name: "aiosqlite", license: "MIT", url: "https://github.com/omnilib/aiosqlite" },
    { name: "pydantic", license: "MIT", url: "https://docs.pydantic.dev" },
    {
      name: "libsoundtouch",
      license: "Apache-2.0",
      url: "https://github.com/CharlesBlonde/libsoundtouch",
    },
  ],
  build: [
    {
      name: "Vite",
      version: displayVersion(devDependencies.vite),
      license: "MIT",
      url: "https://vite.dev",
    },
    { name: "pytest", license: "MIT", url: "https://pytest.org" },
    { name: "Docker", license: "Apache-2.0", url: "https://www.docker.com" },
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
  return (
    <section className="lic-group" aria-labelledby={titleId}>
      <h2 id={titleId} className="ui-h2">
        {title}
      </h2>
      <ul className="ui-card lic-list">
        {items.map((dep) => (
          <li key={dep.name} className="lic-item">
            <a
              className="lic-name"
              href={dep.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${t("about.libraryWebsite", { name: dep.name })} ${t("about.externalLink")}`}
            >
              <span>{dep.name}</span>
              <span className="lic-ext" aria-hidden="true">
                {Icon.ExternalLink(14)}
              </span>
            </a>
            {dep.version && (
              <span className="lic-version">
                <span className="lic-k">{t("about.licensesVersion")}</span>{" "}
                <span className="ui-mono">{dep.version}</span>
              </span>
            )}
            <span className="ui-badge lic-badge">{dep.license}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function Licenses() {
  const { t } = useTranslation();

  return (
    <div className="lic">
      <BackToAbout />
      <header className="lic-header">
        <h1 className="ui-h1">{t("about.licensesTitle")}</h1>
        <p className="lic-text">{t("about.licensesDescription")}</p>
      </header>

      <div className="lic-groups">
        <LicenseGroup title={t("about.licensesGroup.frontend")} items={DEPENDENCIES.frontend} />
        <LicenseGroup title={t("about.licensesGroup.backend")} items={DEPENDENCIES.backend} />
        <LicenseGroup title={t("about.licensesGroup.build")} items={DEPENDENCIES.build} />
      </div>

      {/* Footer notices: h2 (not h3) so the heading order stays h1 > h2 */}
      <div className="lic-notes">
        <section className="ui-card lic-note" aria-labelledby="lic-compliance-title">
          <h2 id="lic-compliance-title" className="ui-h3">
            {t("about.licenseCompliance")}
          </h2>
          <p className="lic-text">{t("about.licenseComplianceText")}</p>
          <p className="lic-text">
            <strong>{t("about.licenseProject")}:</strong>{" "}
            <a
              className="lic-link"
              href={`${REPO_URL}/blob/main/LICENSE`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("about.licenseApache")}
              <span className="visually-hidden"> {t("about.externalLink")}</span>
            </a>
          </p>
        </section>

        <section
          className="wz-status wz-status--warning lic-trademark"
          aria-labelledby="lic-trademark-title"
        >
          <span className="wz-icon" aria-hidden="true">
            {Icon.Alert(22)}
          </span>
          <div className="wz-status-body">
            <h2 id="lic-trademark-title" className="ui-h3">
              {t("about.trademarkTitle")}
            </h2>
            <p>
              <Trans i18nKey="about.trademarkText1" components={[<strong key="b" />]} />
            </p>
            <p>
              <Trans
                i18nKey="about.trademarkText2"
                components={[
                  <a
                    className="lic-link"
                    key="l"
                    href={`${REPO_URL}/blob/main/TRADEMARK.md`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    TRADEMARK.md
                  </a>,
                ]}
              />
            </p>
          </div>
        </section>
      </div>

      <section className="lic-note lic-attribution" aria-labelledby="lic-about-title">
        <h2 id="lic-about-title" className="ui-h3">
          {t("about.sectionTitle")}
        </h2>
        <p className="lic-text">{t("about.appDescription")}</p>
      </section>
    </div>
  );
}
