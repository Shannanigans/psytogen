import { urls } from "{{paths}}";
import { useParams } from "react-router";
import { type ChatFlow, ChatPanel } from "../ChatPanel.tsx";
import { trpc } from "../trpc.ts";

const flows = trpc.{{key}};

const FLOW: ChatFlow = {
	start: flows.{{flow}}Start,
	follow: flows.{{flow}}Follow,
	signal: flows.{{flow}}Signal,
};

const TITLE = "{{Name}}";

const PAGE = urls.{{name}}(":id");

export async function clientLoader() {
	return null;
}

export function HydrateFallback() {
	return <p>loading</p>;
}

export function meta() {
	return [{ title: "{{Name}}" }, { name: "robots", content: "noindex" }];
}

export default function {{Name}}Page() {
	const { id = "" } = useParams();
	return <ChatPanel title={TITLE} id={id} page={PAGE} flow={FLOW} />;
}
