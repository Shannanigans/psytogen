import { connect } from "../../providers/database/client.ts";

export const start = (url: string) => connect(url);
