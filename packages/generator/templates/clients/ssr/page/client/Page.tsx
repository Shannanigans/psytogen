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
	return (
		<main>
			<h1>{{Name}}</h1>
		</main>
	);
}
