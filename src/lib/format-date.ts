const DATE_OPTS: Intl.DateTimeFormatOptions = { year: "numeric", month: "short", day: "numeric" };
const DATETIME_OPTS: Intl.DateTimeFormatOptions = { ...DATE_OPTS, hour: "numeric", minute: "2-digit" };

export const formatDate = (iso: string): string => new Date(iso).toLocaleDateString(undefined, DATE_OPTS);

export const formatDateTime = (iso: string): string => new Date(iso).toLocaleString(undefined, DATETIME_OPTS);
