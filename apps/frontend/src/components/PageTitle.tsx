const APP_NAME = "OpenCloudTouch";

/** Browser tab title of a page, "<page> · OpenCloudTouch". React moves the <title> into <head>. */
export default function PageTitle({ title }: Readonly<{ title: string }>) {
  return <title>{title.includes(APP_NAME) ? title : `${title} · ${APP_NAME}`}</title>;
}
