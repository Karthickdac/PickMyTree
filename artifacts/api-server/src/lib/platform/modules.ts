import { notificationTemplateKeys } from "./notification-template-config";

export type Field = { key: string; label: string; type: string; required: boolean; options?: string[]; help?: string };
export type ModuleDefinition = {
  key: string; title: string; description: string; roles: string[]; createRoles: string[];
  fields: Field[]; transitions: Record<string, string[]>; reviewRoles?: string[]; initial: string;
};
const f = (key: string, label: string, type = "text", required = true, options?: string[], help?: string): Field =>
  ({ key, label, type, required, options, help });
const review = { draft: ["submitted", "cancelled"], submitted: ["approved", "rejected"], rejected: ["draft"], approved: ["archived"], cancelled: [], archived: [] };
const admin = ["administrator", "super-administrator"];
const farm = [...admin, "farm-manager"];
const expert = [...farm, "agronomist"];
const definition = (key: string, title: string, description: string, roles: string[], fields: Field[], transitions: Record<string, string[]> = review, createRoles = roles, reviewRoles = admin): ModuleDefinition =>
  ({ key, title, description, roles, createRoles, fields, transitions, reviewRoles, initial: Object.keys(transitions)[0]! });

export const modules: ModuleDefinition[] = [
  definition("farms", "Farms & agreements", "Farm authority and operational profiles. Approval requires recorded agreement review.", farm, [
    f("district", "District", "select", true, ["Madurai", "Dindigul", "Other"]),
    f("description", "Public farm story", "textarea"), f("operator", "Farm operator"),
    f("agreementReference", "Executed agreement reference"), f("agreementExpires", "Agreement valid until", "date"),
    f("address", "Internal farm address", "textarea"), f("emergencyContact", "Emergency contact"),
    f("waterSource", "Water source", "text", false), f("irrigation", "Irrigation system", "text", false),
    f("authorityReviewed", "I verified the executed authority document", "boolean"),
  ]),
  definition("zones", "Farm zones", "Organize authorized farms into zones, rows and blocks.", farm, [
    f("farmId", "Farm"), f("zoneCode", "Permanent zone code", "text", true, undefined, "Unique within this farm. Keep the code stable when the zone name changes."),
    f("description", "Boundary and access notes", "textarea"),
    f("row", "Row / block", "text", false),
  ]),
  definition("trees", "Tree inventory", "Permanent identities, physical inspections and productive-stage verification.", [...expert, "farm-worker", "harvest-operator"], [
    f("farmId", "Farm"), f("zone", "Farm zone"), f("zoneCode", "Registered zone code", "text", false),
    f("treeCode", "Permanent Tree ID"),
    f("species", "Species", "select", true, ["Mango", "Guava", "Coconut"]),
    f("variety", "Variety"), f("description", "Public tree description", "textarea"),
    f("age", "Age and evidence/source", "text", false), f("productiveAssessment", "Productive-stage assessment", "textarea"),
    f("inspectedAt", "Inspection date", "date"), f("condition", "Current condition"),
    f("latitude", "Latitude (restricted)", "number", false), f("longitude", "Longitude (restricted)", "number", false),
    f("evidenceIds", "Four registration file IDs, comma separated", "textarea", true, undefined, "Full tree, trunk/label, canopy and identifying surroundings. Upload verification is required before approval."),
  ], {
    draft: ["inspection-pending", "retired"], "inspection-pending": ["approved", "draft", "suspended"],
    approved: ["available", "suspended", "retired"], available: ["temporarily-unavailable", "suspended", "retired"],
    "temporarily-unavailable": ["available", "suspended", "retired"], suspended: ["inspection-pending", "retired"], retired: [],
  }, farm, expert),
  definition("schemes", "Adoption schemes", "Customize versioned schemes, publish assigned listings and review complete commercial terms separately.", admin, [
    f("version", "Version", "number"), f("species", "Eligible species", "select", true, ["Mango", "Guava", "Coconut"]),
    f("feePaise", "Fee in paise", "number"), f("durationMonths", "Duration in months", "number"),
    f("entitlement", "Exact entitlement and calculation basis", "textarea"),
    f("fulfilment", "Fulfilment method", "select", true, ["pickup", "delivery", "sale-proceeds"]),
    f("disclosures", "Risks, inclusions, exclusions and remedies", "textarea"),
    f("agreementVersion", "Agreement version"), f("terms", "Approved agreement text", "textarea"),
  ]),
  definition("updates", "Tree updates", "Authentic, dated field observations subject to manager approval.", [...farm, "farm-worker", "content-manager"], [
    f("farmId", "Farm record ID"), f("treeId", "Tree record ID"),
    f("category", "Activity", "select", true, ["routine observation", "irrigation", "pruning", "soil care", "flowering", "fruit development", "pest/disease observation", "harvest", "weather impact", "farm visit"]),
    f("capturedAt", "Capture date", "date"), f("description", "Observation", "textarea"),
  ], review, [...farm, "farm-worker"], [...farm, "content-manager"]),
  definition("tasks", "Field tasks", "Assigned work with review, evidence and recorded exceptions.", [...expert, "farm-worker"], [
    f("farmId", "Farm record ID"), f("treeId", "Tree record ID", "text", false),
    f("assigneeId", "Assigned farm worker", "text", false, undefined, "Choose an active worker authorized for this farm."),
    f("recommendationId", "Approved care recommendation ID", "text", false),
    f("category", "Task type", "select", true, ["inspection", "irrigation", "pruning", "soil care", "care application", "pest/disease observation", "harvest preparation", "farm maintenance"]),
    f("dueDate", "Due date", "date"), f("instructions", "Instructions", "textarea"),
    f("completionNotes", "Completion / exception notes", "textarea", false),
    f("evidenceIds", "Evidence file IDs", "textarea", false),
    f("careOrderId", "Paid care order ID", "text", false),
  ], {
    planned: ["assigned", "cancelled"], assigned: ["accepted", "blocked", "cancelled"], accepted: ["in-progress", "blocked"],
    "in-progress": ["evidence-submitted", "delayed-by-weather", "blocked"], "delayed-by-weather": ["in-progress", "cancelled"],
    blocked: ["assigned", "cancelled"], "evidence-submitted": ["reviewed", "in-progress"], reviewed: ["completed"], completed: [], cancelled: [],
  }, farm, expert),
  definition("assessments", "Agronomy assessments", "Qualified observation and expert review; never autonomous prescribing.", expert, [
    f("farmId", "Farm record ID"), f("treeId", "Tree record ID"), f("assigneeId", "Assigned agronomist"),
    f("observedAt", "Assessment date", "date"),
    f("observations", "Observations and symptoms", "textarea"),
    f("qualification", "Assessor qualification / reference"), f("followUpDate", "Follow-up date", "date", false),
  ], review, [...admin, "agronomist"], [...admin, "agronomist"]),
  definition("recommendations", "Care recommendations", "Expert-reviewed care offers may be purchased only through a separate customer checkout with versioned consent.", expert, [
    f("farmId", "Farm record ID"), f("treeId", "Tree record ID"), f("assessmentId", "Approved assessment ID"),
    f("purpose", "Purpose", "textarea"), f("productId", "Approved product record ID"), f("approvedUseCode", "Approved-use code"),
    f("product", "Product / treatment"), f("dose", "Expert-approved dose and unit"),
    f("quantity", "Recommended quantity and unit"), f("quantityUnits", "Exact recommended quantity in smallest unit", "number"),
    f("unit", "Quantity unit", "select", true, ["g", "ml", "item"]), f("method", "Application method", "textarea"),
    f("timing", "Timing"), f("pricePaise", "Total optional care fee in paise", "number", false),
    f("validUntil", "Offer valid until", "date", false),
    f("customerTerms", "Customer care terms and service details", "textarea", false),
    f("purposeTa", "Purpose in Tamil", "textarea", false),
    f("methodTa", "Application method in Tamil", "textarea", false),
    f("timingTa", "Timing in Tamil", "textarea", false),
    f("safetyTa", "Safety precautions in Tamil", "textarea", false),
    f("customerTermsTa", "Customer care terms in Tamil", "textarea", false),
    f("safety", "Safety precautions and statutory restrictions", "textarea"),
  ], review, [...admin, "agronomist"], [...admin, "agronomist"]),
  definition("products", "Product catalogue", "Approved product and safety records; no unsupported organic claims.", expert, [
    f("category", "Category"), f("manufacturer", "Manufacturer / brand"), f("composition", "Composition", "textarea"),
    f("approvedUse", "Approved use", "textarea"), f("approvedUseCodes", "Approved-use codes, one per line", "textarea"),
    f("packSize", "Pack size and unit"), f("storage", "Storage requirements"),
    f("safety", "Safety documentation reference"),
  ], review, expert, [...admin, "agronomist"]),
  definition("suppliers", "Supplier directory", "Record business contacts and onboarding decisions. Internal approval does not verify legal status, product authorization or supplier claims.", admin, [
    f("supplierType", "Supplier category", "select", true, ["farm inputs", "packaging", "transport", "nursery", "other"]),
    f("businessName", "Legal or trading name"),
    f("contactName", "Business contact name"),
    f("contactMethod", "Business phone or email"),
    f("serviceArea", "Service area"),
    f("productsAndServices", "Products or services offered", "textarea"),
    f("verificationReference", "External verification reference", "text", false),
    f("onboardingNotes", "Internal onboarding notes", "textarea", false),
  ], review, admin, admin),
  definition("batches", "Inventory ledger", "Receive products into quarantine, release by independent review, and trace every adjustment, application and recall.", [...farm, "farm-worker", "agronomist"], [
    f("farmId", "Assigned farm"), f("productId", "Approved product"), f("batchNumber", "Supplier batch number"),
    f("supplier", "Supplier"), f("receivedDate", "Date received", "date"), f("expiresDate", "Expiry date", "date"),
    f("receivedUnits", "Received quantity in exact smallest unit", "number"), f("unit", "Unit", "select", true, ["g", "ml", "item"]),
    f("sourceReference", "Invoice / source reference"),
  ], { quarantined: ["available", "recalled"], available: ["recalled", "depleted"], recalled: [], depleted: [] },
  [...farm], [...farm]),
  definition("harvest", "Harvest ledger", "Measure seasonal lots, record grade and loss detail, and submit them for independent verification.", [...expert, "harvest-operator"], [
    f("farmId", "Farm record ID"), f("treeId", "Tree record ID"), f("harvestDate", "Harvest date", "date"),
    f("lotCode", "Lot reference"), f("season", "Harvest season"),
    f("grossGrams", "Gross weight in grams", "number"), f("retainedGrams", "Retained weight in grams", "number"),
    f("rejectedGrams", "Rejected weight in grams", "number"), f("gradeBreakdown", "Grade weights", "textarea"),
    f("lossBreakdown", "Loss categories, weights and reasons", "textarea"), f("measurementMethod", "Measurement method"),
    f("calibrationReference", "Calibration reference", "text", false), f("evidenceReference", "Source/evidence reference"),
  ], { draft: ["submitted"], submitted: ["verified", "rejected"], verified: ["draft"], rejected: ["draft"] },
  [...farm, "harvest-operator"], [...expert]),
  definition("enquiries", "Gifting & enquiries", "Customer enquiries, occasion details and follow-up; no fabricated delivery confirmations.", [...admin, "support"], [
    f("kind", "Enquiry type", "select", true, ["adoption", "wedding", "personal", "corporate", "contact", "visit"]),
    f("name", "Name"), f("email", "Email"), f("phone", "Phone", "text", false),
    f("message", "Message", "textarea"), f("quantity", "Quantity", "number", false),
    f("budgetPaise", "Budget in paise", "number", false), f("eventDate", "Event date", "date", false),
    f("location", "Delivery location", "text", false), f("language", "Language", "select", false, ["en", "ta"]),
  ], { new: ["contacted", "closed"], contacted: ["closed"], closed: [] }, []),
  definition("tickets", "Support cases", "Customer conversations, private staff notes, ownership, response targets and reasoned resolutions.", [...admin, "support", "customer"], [
    f("category", "Category", "select", true, ["adoption", "payment", "tree identity", "update", "harvest", "delivery", "nutrition", "gifting", "farm visit", "privacy", "complaint"]),
    f("severity", "Severity", "select", true, ["normal", "high", "urgent"]),
    f("description", "Describe your issue", "textarea"), f("resolution", "Staff resolution", "textarea", false),
  ], { open: ["in-progress", "escalated"], "in-progress": ["resolved", "escalated"], escalated: ["in-progress", "resolved"], resolved: ["reopened", "closed"], reopened: ["in-progress"], closed: [] }, [...admin, "support", "customer"], [...admin, "support"]),
  definition("articles", "Learning & content", "Publish reviewed educational articles without unsupported claims.", [...admin, "content-manager"], [
    f("category", "Category", "select", true, ["Seasons", "Soil", "Water", "Cultivation", "Responsible farming"]),
    f("titleTa", "Title in Tamil"), f("categoryTa", "Category in Tamil"),
    f("excerpt", "Short introduction in English", "textarea"), f("excerptTa", "Short introduction in Tamil", "textarea"),
    f("body", "Article content in English", "textarea"), f("bodyTa", "Article content in Tamil", "textarea"),
    f("readingMinutes", "Reading time in minutes", "number"),
  ], { draft: ["published", "archived"], published: ["archived"], archived: [] }),
  definition("faqs", "Frequently asked questions", "Publish English and Tamil answers reviewed for accuracy.", [...admin, "content-manager"], [
    f("category", "Topic", "select", true, ["Adoption", "Plans", "Harvest", "Payments", "Gifts", "Farm visits", "Privacy"]),
    f("questionEn", "Question in English"), f("answerEn", "Answer in English", "textarea"),
    f("questionTa", "Question in Tamil"), f("answerTa", "Answer in Tamil", "textarea"),
  ], { draft: ["published", "archived"], published: ["archived"], archived: [] }),
  definition("notification-templates", "Notification templates", "Versioned English and Tamil copy for in-app customer events. External messages are not sent from this editor.", admin, [
    f("templateKey", "Notification event", "select", true, [...notificationTemplateKeys]),
    f("titleEn", "Title in English"), f("bodyEn", "Message in English", "textarea"),
    f("titleTa", "Title in Tamil"), f("bodyTa", "Message in Tamil", "textarea"),
  ], { draft: ["published", "archived"], published: ["draft", "archived"], archived: ["draft"] }, admin, admin),
  definition("support-policies", "Support response targets", "Versioned business-hour targets for new support cases. Existing cases keep their saved deadlines.", admin, [
    f("businessDays", "Business days", "select", true, ["Mon-Fri", "Mon-Sat", "Every day"]),
    f("businessStart", "Local opening time, HH:MM"),
    f("businessEnd", "Local closing time, HH:MM"),
    f("normalResponseHours", "Normal first-response hours", "number"),
    f("normalResolutionHours", "Normal resolution hours", "number"),
    f("highResponseHours", "High first-response hours", "number"),
    f("highResolutionHours", "High resolution hours", "number"),
    f("urgentResponseHours", "Urgent first-response hours", "number"),
    f("urgentResolutionHours", "Urgent resolution hours", "number"),
  ], { draft: ["published", "archived"], published: ["draft", "archived"], archived: ["draft"] }, admin, admin),
  definition("home-banners", "Homepage hero", "Publish the current homepage headline and supporting copy in English and Tamil.", [...admin, "content-manager"], [
    f("eyebrowEn", "Eyebrow in English"), f("eyebrowTa", "Eyebrow in Tamil"),
    f("line1En", "Headline line 1 in English"), f("line2En", "Headline line 2 in English"), f("line3En", "Headline line 3 in English"),
    f("line1Ta", "Headline line 1 in Tamil"), f("line2Ta", "Headline line 2 in Tamil"), f("line3Ta", "Headline line 3 in Tamil"),
    f("descriptionEn", "Supporting copy in English", "textarea"), f("descriptionTa", "Supporting copy in Tamil", "textarea"),
  ], { draft: ["published", "archived"], published: ["archived"], archived: [] }),
  definition("privacy-requests", "Privacy requests", "Access, correction and closure requests subject to approved retention obligations.", [...admin, "support", "customer"], [
    f("kind", "Request type", "select", true, ["access", "correction", "account-closure", "deletion", "grievance"]),
    f("details", "Request details", "textarea"),
    f("relatedRequestId", "Related privacy request ID", "text", false, undefined, "Required when filing a grievance."),
    f("resolutionSummary", "Customer-facing resolution", "textarea", false),
    f("retentionBasis", "Reason information must be retained", "textarea", false),
    f("retentionReviewDate", "Retention review date", "date", false),
  ], { received: ["reviewing"], reviewing: ["completed", "retention-required"], "retention-required": ["reviewing"], completed: [] }, [...admin, "support", "customer"], admin),
];
export const moduleByKey = (key: string) => modules.find(m => m.key === key);
export const administratorRoles = admin;
