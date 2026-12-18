// Consent covers the published recipe rules and retention of reported text.
export const RECIPE_TERMS = "1";
export const REPORT_REASONS = ["Abuse or harassment", "Sexual or violent content", "Private information", "Spam or other misuse"] as const;
export const MAX_RECIPE_BLOCKS = 128; // Room-specific digests fit in a 16 KiB join with the votes.
export const BLOCKED_RECIPE_MESSAGE = "You blocked this recipe author. Their recipes are hidden.";
