// biome-ignore-all lint/suspicious/noTemplateCurlyInString: Railway fills them
import {
	defineRailway,
	postgres,
	preserve,
	project,
	service,
} from "railway/iac";

// Applied by `railway config apply`, which deletes a variable of the server
// this file does not name: one set by hand is kept by `preserve()`.
export default defineRailway(() => {
	const db = postgres("postgres", {});
	const server = service("server", {
		build: { builder: "DOCKERFILE", dockerfilePath: "Dockerfile" },
		preDeploy: "sh /app/deploy/pre-deploy.sh",
		healthcheck: "/health",
		healthcheckTimeout: 120,
		deploy: {
			restartPolicyType: "ON_FAILURE",
			restartPolicyMaxRetries: 3,
			drainingSeconds: 65,
		},
		env: {
			DATABASE_URL: db.env.DATABASE_URL,
			TRUST_PROXY: "true",
			OTEL_EXPORTER_OTLP_ENDPOINT: preserve(),
			OTEL_EXPORTER_OTLP_HEADERS: preserve(),
			OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: preserve(),
			OTEL_TRACES_SAMPLER_ARG: preserve(),
			MAILING_LIST_MAIL: "resend",
			MAILING_LIST_SECRET: preserve(),
			RESEND_API_KEY: preserve(),
			MAIL_FROM: preserve(),
			SITE_ORIGIN: "https://${{RAILWAY_PUBLIC_DOMAIN}}",
		},
	});
	return project("psytogen-site", {
		resources: [db, server],
	});
});
