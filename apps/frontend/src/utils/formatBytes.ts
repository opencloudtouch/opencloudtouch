/** "512 KB" below 1 MB, else "2.1 MB" in the page language. */
export const formatBytes = (bytes: number, language: string) =>
  bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(0)} KB`
    : `${new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(bytes / 1024 / 1024)} MB`;
