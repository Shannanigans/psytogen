import { ResetPassword } from "../ResetPassword.tsx";
import { headersFor, pageMeta } from "../seo/site.ts";

export const meta = pageMeta(
	"Reset your password",
	"Ask for a link by email and choose a new password.",
);

export const headers = headersFor("anyone");

export default function ResetPasswordPage() {
	return <ResetPassword />;
}
