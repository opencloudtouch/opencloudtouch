import { Link, type To } from "react-router";
import { Icon } from "./Icon";
import "./BackLink.css";

/** Link to the parent page, above the page title: arrow and the name of the target. */
export default function BackLink({
  to,
  label,
  dataTest,
}: Readonly<{ to: To; label: string; dataTest?: string }>) {
  return (
    <Link to={to} className="ui-link pg-back" data-test={dataTest}>
      <span aria-hidden="true">{Icon.ArrowLeft(18)}</span>
      <span>{label}</span>
    </Link>
  );
}
