import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import type pg from "pg";

let visitors = 0;

export async function signedUp(
	app: FastifyInstance,
	pool: Pick<pg.Pool, "query">,
	person: {
		readonly email: string;
		readonly password: string;
		readonly name: string;
	},
): Promise<LightMyRequestResponse> {
	visitors += 1;
	const remoteAddress = `203.0.113.${visitors % 256}`;
	const ask = (path: string, payload: object) =>
		app.inject({
			method: "POST",
			url: `/api/auth/${path}`,
			remoteAddress,
			payload,
		});
	const made = await ask("sign-up/email", person);
	if (made.statusCode !== 200) throw new Error(`sign-up: ${made.body}`);
	await pool.query(
		`UPDATE "user" SET "emailVerified" = true WHERE email = $1`,
		[person.email],
	);
	const { email, password } = person;
	const answer = await ask("sign-in/email", { email, password });
	if (answer.statusCode !== 200) throw new Error(`sign-in: ${answer.body}`);
	return answer;
}
