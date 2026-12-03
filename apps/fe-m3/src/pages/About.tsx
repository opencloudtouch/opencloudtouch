import { useTranslation, Trans } from "react-i18next";
import { useState, useEffect, useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { useHealth } from "../hooks/useHealth";
import { Icon } from "../components/Icon";
import {
  type Supporter,
  type UpdateInfo,
  parseCSVLine,
  getRandomThankYou,
  getFontSize,
  cleanName,
} from "./aboutUtils";
import { plainNewTabLabel } from "../utils/newTabLabel";
import {
  Alert,
  Avatar,
  Badge,
  Card,
  LinkRow,
  LinkRowList,
  Page,
  Skeleton,
  Spinner,
  cx,
} from "../ui";
import "./About.css";

const GITHUB_REPO = "opencloudtouch/opencloudtouch";
const GITHUB_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const BMC_URL = "https://buymeacoffee.com/b49rjg5k6vj";

/** Marks the update button as a link that opens a new tab: icon for the eye, text for assistive technology. */
function NewTabHint({ label }: Readonly<{ label: string }>) {
  return (
    <>
      <span className="ab-ext" aria-hidden="true">
        {Icon.ExternalLink(16)}
      </span>
      <span className="visually-hidden"> ({label})</span>
    </>
  );
}

/** The name cloud has five sizes (tokens), the supporters' amounts are mapped onto them (12 to 32 px in getFontSize). */
function fontStep(px: number): 1 | 2 | 3 | 4 | 5 {
  if (px < 16) return 1;
  if (px < 20) return 2;
  if (px < 24) return 3;
  if (px < 28) return 4;
  return 5;
}

// The list of the last visit: the Supporters block must not pop in (and push the page down) on every visit
let supportersCache: Supporter[] | null = null;

/** Test helper: forget the supporters kept across page visits. */
export function _resetSupportersCache() {
  supportersCache = null;
}

export default function About() {
  const { t, i18n } = useTranslation();
  const { data: health, isLoading: healthLoading } = useHealth();
  const [searchParams] = useSearchParams();
  const deviceParam = searchParams.get("device");
  const licensesPath = deviceParam
    ? `/licenses?device=${encodeURIComponent(deviceParam)}`
    : "/licenses";
  // 0 is a valid uptime (server just started): only a missing or non-numeric value hides the line
  const uptime =
    typeof health?.uptime === "number" && Number.isFinite(health.uptime)
      ? health.uptime
      : undefined;
  const startTime = useMemo(
    () => (uptime === undefined ? "" : new Date(Date.now() - uptime * 1000).toLocaleString()),
    [uptime]
  );

  const [supporters, setSupporters] = useState<Supporter[]>(() => supportersCache ?? []);
  const [supportersLoading, setSupportersLoading] = useState(supportersCache === null);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo>({ available: false });
  const [updateLoading, setUpdateLoading] = useState(true);
  // one thank-you sentence per visit instead of a tooltip on every name
  const thanks = useMemo(() => getRandomThankYou(false, i18n.language), [i18n.language]);

  // Load supporters from CSV
  useEffect(() => {
    const loadSupporters = async () => {
      try {
        // Cache-busting: Add timestamp to prevent stale data
        const response = await fetch(`/supporters.csv?t=${Date.now()}`);
        if (!response.ok) {
          supportersCache = [];
          setSupporters([]);
          setSupportersLoading(false);
          return;
        }

        let text = await response.text();

        // Strip UTF-8 BOM if present
        if (text.codePointAt(0) === 0xfeff) {
          text = text.substring(1);
        }

        const lines = text.trim().split("\n").slice(1); // Skip header

        if (lines.length === 0 || lines[0] === "") {
          supportersCache = [];
          setSupporters([]);
          setSupportersLoading(false);
          return;
        }

        const parsed: Supporter[] = lines
          .filter((line) => line.trim())
          .map((line) => parseCSVLine(line))
          .filter((fields): fields is string[] => fields.length >= 5)
          .map(
            ([
              name = "",
              type = "one-time",
              amount = "",
              monthlyAmount = "",
              firstSupportDate = "",
            ]) => ({
              name,
              type: type as "monthly" | "one-time",
              amount: Number.parseFloat(amount) || 0,
              monthlyAmount: Number.parseFloat(monthlyAmount) || 0,
              firstSupportDate,
            })
          );

        // Sort: amount DESC, then monthlyAmount DESC, then firstSupportDate ASC (older first)
        parsed.sort((a, b) => {
          if (b.amount !== a.amount) return b.amount - a.amount;
          if (b.monthlyAmount !== a.monthlyAmount) return b.monthlyAmount - a.monthlyAmount;
          return a.firstSupportDate.localeCompare(b.firstSupportDate);
        });

        supportersCache = parsed;
        setSupporters(parsed);
        setSupportersLoading(false);
      } catch (error) {
        console.error("Failed to load supporters:", error);
        supportersCache = [];
        setSupporters([]);
        setSupportersLoading(false);
      }
    };

    loadSupporters();
  }, []);

  // Check for updates
  useEffect(() => {
    const checkUpdate = async () => {
      if (!health?.version) {
        setUpdateLoading(false);
        return;
      }

      if (health.build !== "official") {
        setUpdateInfo({ available: false });
        setUpdateLoading(false);
        return;
      }

      try {
        const response = await fetch(GITHUB_API);
        if (!response.ok) {
          setUpdateLoading(false);
          return;
        }

        const release = await response.json();
        const latestTag = release.tag_name?.replace(/^v/, "");
        const currentVersion = health.version;
        const isNewer = latestTag && latestTag !== currentVersion;

        setUpdateInfo({
          available: isNewer,
          latestVersion: latestTag,
          releaseUrl: release.html_url,
        });
        setUpdateLoading(false);
      } catch (error) {
        console.error("Failed to check for updates:", error);
        setUpdateLoading(false);
      }
    };

    if (health?.version) {
      const timer = setTimeout(checkUpdate, 3000);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [health?.version, health?.build]);

  const maxAmount = Math.max(...supporters.map((s) => s.amount + s.monthlyAmount), 1);
  const newTabLabel = plainNewTabLabel(t("about.externalLink"));

  return (
    <Page title="OpenCloudTouch" sub={t("about.appDescription")}>
      <div className="ab-grid">
        <div className="ab-col">
          {/* Identity */}
          <div className="ab-id">
            <Avatar
              src="/images/logo/oct-logo-dark_539x539.png"
              name="OpenCloudTouch"
              size={64}
              className="ab-logo"
            />
            <div className="ab-id-text">
              <div className="ab-version-slot">
                {healthLoading && (
                  <Skeleton width="64px" height="28px" borderRadius="var(--border-radius-pill)" />
                )}
                {!healthLoading && health && (
                  <Badge variant="info" size="large">
                    v{health.version}
                  </Badge>
                )}
              </div>
              {/* /health sends the seconds since server start; older servers do not, then nothing is rendered */}
              {!healthLoading && uptime !== undefined && (
                <p className="ui-small ab-build-time">
                  {t("about.runningSince", { time: startTime })}
                </p>
              )}
            </div>
          </div>

          {/* Update Check: the slot is always there, so the result is announced and the page does not jump */}
          <div className="ab-update" aria-live="polite">
            {updateLoading && (
              <Alert emphasis="calm" trailing={<Spinner />}>
                {t("about.checkingUpdates")}
              </Alert>
            )}
            {!updateLoading && updateInfo.available && (
              <Alert
                title={t("about.updateAvailable", { version: updateInfo.latestVersion })}
                actions={
                  <span className="ab-update-body">
                    <a
                      href={updateInfo.releaseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-primary btn-sm"
                    >
                      {t("about.viewRelease")}
                      <NewTabHint label={newTabLabel} />
                    </a>
                  </span>
                }
              />
            )}
            {!updateLoading && !updateInfo.available && health && health.build !== "official" && (
              <Alert emphasis="calm">{t("about.devBuild")}</Alert>
            )}
            {!updateLoading && !updateInfo.available && health?.build === "official" && (
              <Alert variant="success" emphasis="calm">
                {t("about.upToDate")}
              </Alert>
            )}
          </div>

          {/* Links */}
          <nav aria-label={t("about.linksLabel")}>
            <LinkRowList>
              <LinkRow
                href={`https://github.com/${GITHUB_REPO}`}
                external
                externalLabel={newTabLabel}
                icon={Icon.Github(22)}
                title={t("about.github")}
              />
              <LinkRow
                href={`https://github.com/${GITHUB_REPO}/issues/new?template=bug_report.yml`}
                external
                externalLabel={newTabLabel}
                icon={Icon.Bug(22)}
                title={t("about.reportBug")}
              />
              <LinkRow
                as={Link}
                linkProps={{ to: "/diagnostics" }}
                icon={Icon.Wrench(22)}
                title={t("about.diagnostics")}
              />
              {/* the Licenses page was only reachable by URL */}
              <LinkRow
                as={Link}
                linkProps={{ to: licensesPath }}
                icon={Icon.FileText(22)}
                title={t("about.licenses")}
              />
              <LinkRow
                href={BMC_URL}
                external
                externalLabel={newTabLabel}
                icon={Icon.Coffee(22)}
                title={t("about.support")}
              />
            </LinkRowList>
          </nav>
        </div>

        {/* Supporters Wimmelbild: the space is reserved while the list loads, the page must not grow afterwards */}
        {supportersLoading && (
          <div className="ab-supporters-ph" aria-hidden="true">
            <span className="ui-skeleton ab-sk-title" />
            <Card className="ab-sk-card">
              <span className="ui-skeleton ab-sk-line ab-sk-line--70" />
              <span className="ui-skeleton ab-sk-line ab-sk-line--90" />
              <span className="ui-skeleton ab-sk-line ab-sk-line--55" />
              <span className="ui-skeleton ab-sk-line ab-sk-line--80" />
            </Card>
          </div>
        )}
        {!supportersLoading && supporters.length > 0 && (
          <section className="ab-supporters" aria-labelledby="ab-supporters-title">
            <h2 id="ab-supporters-title" className="ui-h2" aria-label={t("about.supportersLabel")}>
              <Trans
                i18nKey="about.supportersTitle"
                components={[
                  <span className="ab-heart" aria-hidden="true" key="heart">
                    {Icon.Heart(22)}
                  </span>,
                ]}
              />
            </h2>
            <p className="ui-small ab-thanks">{thanks}</p>
            <ul className="ui-card ab-cloud">
              {supporters.map((supporter, index) => {
                const step = fontStep(getFontSize(supporter, maxAmount));
                const isMonthly = supporter.monthlyAmount > 0;
                const supporterKey = `${supporter.name}-${index}`;

                return (
                  <li
                    key={supporterKey}
                    className={cx("ab-name", `ab-s${step}`, isMonthly && "ab-name--monthly")}
                  >
                    {cleanName(supporter.name)}
                    {isMonthly && (
                      <>
                        <span className="ab-mark" aria-hidden="true">
                          {Icon.Heart(14)}
                        </span>
                        <span className="visually-hidden"> {t("about.monthlySupporter")}</span>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </Page>
  );
}
