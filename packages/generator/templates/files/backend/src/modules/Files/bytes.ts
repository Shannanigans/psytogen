import { tellLog } from "@psytogen/runtime";
import type { FastifyInstance } from "fastify";
import { MAX_FILE_BYTES, NONE } from "../Journal/limits.ts";
import { overOf } from "./objects.ts";

export const FILES_PATH = "/api/files";

export const UPLOAD_ROUTE = { method: "POST", url: FILES_PATH } as const;

const refused = (statusCode: number, message: string) =>
	Object.assign(new Error(message), { statusCode });

export function takeFiles(app: FastifyInstance): void {
	const most: number | typeof NONE = MAX_FILE_BYTES;
	app.addContentTypeParser(
		"application/octet-stream",
		(request, payload, done) => {
			const { method, url, bodyLimit } = request.routeOptions;
			if (method !== UPLOAD_ROUTE.method || url !== UPLOAD_ROUTE.url) {
				done(refused(415, "Unsupported Media Type"), undefined);
				return;
			}
			const limit = most === NONE ? bodyLimit : most;
			const large = () => {
				tellLog(overOf(limit));
				return refused(
					413,
					`the file is over the most one may be, ${limit} bytes; next: send a smaller file`,
				);
			};
			if (Number(request.headers["content-length"]) > limit) {
				done(large(), undefined);
				return;
			}
			const chunks: Buffer[] = [];
			let length = 0;
			const settle = (error: Error | null, body?: Buffer) => {
				payload.off("data", take);
				payload.off("end", end);
				payload.off("error", fail);
				done(error, body);
			};
			const take = (chunk: Buffer) => {
				length += chunk.length;
				if (length > limit) settle(large());
				else chunks.push(chunk);
			};
			const end = () => settle(null, Buffer.concat(chunks, length));
			const fail = (error: Error) =>
				settle(Object.assign(error, { statusCode: 400 }));
			payload.on("data", take);
			payload.on("end", end);
			payload.on("error", fail);
		},
	);
}
