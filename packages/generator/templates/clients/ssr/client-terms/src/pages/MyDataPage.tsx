import {
	type LoaderFunctionArgs,
	useLoaderData,
	useRevalidator,
} from "react-router";
import { MyData } from "../MyData.tsx";
import { headersFor, pageMeta } from "../seo/site.ts";
import { loadStanding } from "./MyDataPage.server.ts";

export function loader({ context }: LoaderFunctionArgs) {
	return loadStanding(context);
}

export const meta = pageMeta("My data", "What is held about you.");

export const headers = headersFor("signed-in");

export default function MyDataPage() {
	const standing = useLoaderData<typeof loader>();
	const { revalidate } = useRevalidator();
	return <MyData standing={standing} onChanged={() => void revalidate()} />;
}
