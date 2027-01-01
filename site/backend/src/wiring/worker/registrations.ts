// Every module's registration, listed once, its two lines written by the add
// that first gives it facts, a flow or a read model. The server, the worker it
// mounts and the command runner take this list, so a module leaves them here.
import { registration as mailingListRegistration } from "../../modules/MailingList/registration.ts";
// psytogen:registration-imports

export const registrations = [
	mailingListRegistration,
	// psytogen:registrations
];
