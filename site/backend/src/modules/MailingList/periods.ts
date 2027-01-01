const DAY = 24 * 60 * 60 * 1000;

/** Between two mails that confirm one address. */
export const MAILED_AGAIN_AFTER_MS = DAY;

/** Mails that confirm an address, to everybody together, in any 24 hours. */
export const CONFIRMATIONS_A_DAY = 200;

export const LINK_LASTS_MS = 7 * DAY;

/** The flow deletes an unconfirmed address at seven days; this catches one whose flow was held or ended. */
export const UNCONFIRMED_AT_MOST_MS = 8 * DAY;

export const SILENT_AT_MOST_MS = 365 * DAY;
