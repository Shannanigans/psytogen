import { agentTool } from "@psytogen/flow";
import { gatedTool } from "@psytogen/runtime";
import { roleOf } from "{{roleOf}}";
import { search } from "../services/search.ts";

export const TOOLS = [gatedTool(agentTool(search, roleOf))];
