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

export function {{Name}}Page() {
	const { id = "" } = useParams();
	return <ChatPanel title={TITLE} id={id} page={PAGE} flow={FLOW} />;
}
