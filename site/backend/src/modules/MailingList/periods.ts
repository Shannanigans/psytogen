const DAY = 24 * 60 * 60 * 1000;

/** Between two mails that confirm one address. */
export const MAILED_AGAIN_AFTER_MS = DAY;

/** Mails that confirm an address, to everybody together, in any 24 hours. */
export const CONFIRMATIONS_A_DAY = 200;

export const LINK_LASTS_MS = 7 * DAY;

/** The flow deletes an unconfirmed address at seven days; this catches one whose flow was held or ended. */
export const UNCONFIRMED_AT_MOST_MS = 8 * DAY;

/** Between two looks of the flow that deletes what is past its time. */
export const LOOKS_EVERY_MS = DAY;

export const SILENT_AT_MOST_MS = 365 * DAY;

/** Resend drops a repeat of a message's key for 24 hours; past that a repeat is a second mail. */
export const REPEAT_DROPPED_MS = 23 * 60 * 60 * 1000;
