import { urls } from "@demo/backend/paths/web";
import { useParams } from "react-router";
import { type ChatFlow, ChatPanel } from "../ChatPanel.tsx";
import { trpc } from "../trpc.ts";

const flows = trpc.order;

const FLOW: ChatFlow = {
	start: flows.shipStart,
	follow: flows.shipFollow,
	signal: flows.shipSignal,
};

const TITLE = "Chat";

const PAGE = urls.chat(":id");

export function ChatPage() {
	const { id = "" } = useParams();
	return <ChatPanel title={TITLE} id={id} page={PAGE} flow={FLOW} />;
}
