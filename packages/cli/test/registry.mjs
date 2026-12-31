import { createServer } from "node:http";

const packages = new Map();
const tarballs = new Map();
const port = Number(process.argv[2] ?? 0);

const server = createServer(async (request, response) => {
	const path = decodeURIComponent(request.url ?? "/").slice(1);
	const said = (status, body) => {
		process.stdout.write(`${request.method} ${path} ${status}\n`);
		response.writeHead(status, {
			"content-type": Buffer.isBuffer(body)
				? "application/octet-stream"
				: "application/json",
		});
		response.end(Buffer.isBuffer(body) ? body : JSON.stringify(body));
	};
	const chunks = [];
	for await (const chunk of request) chunks.push(chunk);
	if (request.method === "GET") {
		const found = tarballs.get(path) ?? packages.get(path);
		return found === undefined
			? said(404, { error: "Not found" })
			: said(200, found);
	}
	if (request.method !== "PUT") return said(405, {});
	if (request.headers.authorization !== "Bearer a-fake-token")
		return said(401, { error: "sign in first" });
	const sent = JSON.parse(String(Buffer.concat(chunks)));
	const [version] = Object.keys(sent.versions);
	const held = packages.get(path);
	if (held?.versions[version] !== undefined)
		return said(403, {
			error: "You cannot publish over the previously published versions",
		});
	const [attachment] = Object.values(sent._attachments);
	const file = `${path}/-/${version}.tgz`;
	const manifest = sent.versions[version];
	manifest.dist.tarball = `http://${request.headers.host}/${file}`;
	tarballs.set(file, Buffer.from(attachment.data, "base64"));
	const now = new Date().toISOString();
	packages.set(path, {
		name: path,
		"dist-tags": { ...held?.["dist-tags"], ...sent["dist-tags"] },
		versions: { ...held?.versions, [version]: manifest },
		time: { created: now, ...held?.time, modified: now, [version]: now },
	});
	return said(201, { ok: true });
});

server.listen(port, "127.0.0.1", () =>
	process.stdout.write(`listening ${server.address().port}\n`),
);
