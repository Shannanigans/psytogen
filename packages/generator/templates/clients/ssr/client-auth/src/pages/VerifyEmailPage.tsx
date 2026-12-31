import { headersFor, pageMeta } from "../seo/site.ts";
import { VerifyEmail } from "../VerifyEmail.tsx";

export const meta = pageMeta(
	"Confirm your address",
	"Confirm the email address you signed up with.",
);

export const headers = headersFor("anyone");

export default function VerifyEmailPage() {
	return <VerifyEmail />;
}
