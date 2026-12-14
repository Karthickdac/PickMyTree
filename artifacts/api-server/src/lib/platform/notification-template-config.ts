export const notificationTemplateKeys = [
  "support-opened",
  "support-reply",
  "support-status",
  "support-escalated",
  "care-paid",
  "care-verified",
  "gift-claimed",
  "adoption-reserved",
  "adoption-active",
  "adoption-review",
] as const;

export const notificationTemplateVariables: Record<(typeof notificationTemplateKeys)[number], string[]> = {
  "support-opened": ["caseTitle"],
  "support-reply": ["caseTitle"],
  "support-status": ["caseTitle", "caseStatus"],
  "support-escalated": ["caseTitle"],
  "care-paid": [],
  "care-verified": [],
  "gift-claimed": ["benefit"],
  "adoption-reserved": ["treeName"],
  "adoption-active": ["treeName"],
  "adoption-review": ["treeName"],
};

const textFields = ["titleEn", "bodyEn", "titleTa", "bodyTa"] as const;
const placeholderPattern = /\{\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}\}/g;

export function validateNotificationTemplate(data: Record<string, unknown>) {
  const key = data.templateKey;
  if (typeof key !== "string" || !notificationTemplateKeys.includes(key as (typeof notificationTemplateKeys)[number])) {
    throw new Error("Choose a supported notification event.");
  }
  const allowed = new Set(notificationTemplateVariables[key as (typeof notificationTemplateKeys)[number]]);
  for (const field of textFields) {
    const value = data[field];
    if (typeof value !== "string" || !value.trim()) throw new Error("Complete all English and Tamil notification copy.");
    for (const match of value.matchAll(placeholderPattern)) {
      if (!allowed.has(match[1]!)) throw new Error(`{{${match[1]}}} is not available for this event.`);
    }
  }
}

export function renderNotificationText(template: string, variables: Record<string, string> = {}) {
  return template.replace(placeholderPattern, (_match, key: string) => variables[key] ?? "").trim();
}
