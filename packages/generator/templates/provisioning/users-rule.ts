export const mayListUsers = rule(hasRole(ADMIN));

export const LIST_USERS_REFUSED = {
	reason: "listing the users is for an admin",
	next: "ask an admin",
};
