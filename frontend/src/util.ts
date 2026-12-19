export const tog = (arr: string[], k: string) => (arr.includes(k) ? arr.filter((x) => x !== k) : [...arr, k]);
export const splitList = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
export const INTEGRATIONS = [
  { key: "gmail", label: "Gmail" },
  { key: "googlecalendar", label: "Google Calendar" },
  { key: "notion", label: "Notion" },
];
export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s).getTime());
