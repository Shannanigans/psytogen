import { gateway } from "@psytogen/flow";
import { exportTelemetry } from "@psytogen/runtime";
import {
	OTEL_EXPORTER_OTLP_ENDPOINT,
	OTEL_EXPORTER_OTLP_HEADERS,
	OTEL_EXPORTER_OTLP_TRACES_ENDPOINT,
	OTEL_TRACES_SAMPLER_ARG,
	readConfig,
} from "../../../providers/env/env.ts";

export const telemetry = gateway(
	() =>
		exportTelemetry({
			service: `{{name}}`,
			endpoint: readConfig(OTEL_EXPORTER_OTLP_ENDPOINT),
			headers: readConfig(OTEL_EXPORTER_OTLP_HEADERS),
			traces: readConfig(OTEL_EXPORTER_OTLP_TRACES_ENDPOINT),
			tracesSent: readConfig(OTEL_TRACES_SAMPLER_ARG),
		}),
	{ sends: false, reaches: "the metrics and traces collector" },
);
