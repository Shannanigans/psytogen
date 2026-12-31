export const maySetRole = rule(hasRole(ADMIN));

export const SET_ROLE_REFUSED = {
	reason: "giving a user a role is for an admin",
	next: "ask an admin to give it",
};
