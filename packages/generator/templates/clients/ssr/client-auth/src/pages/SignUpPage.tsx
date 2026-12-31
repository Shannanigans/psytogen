import { SignUp } from "../SignUp.tsx";
import { headersFor, pageMeta } from "../seo/site.ts";

export const meta = pageMeta("Sign up", "Sign up with email and password.");

export const headers = headersFor("anyone");

export default function SignUpPage() {
	return <SignUp />;
}
