import { buildApp } from "./app.ts";

const app = buildApp({ handler: async () => new Response() });
app.route({ method: "GET", url: "/only-in-a-test", handler: () => "test" });
