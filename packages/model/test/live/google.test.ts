import { googleModel } from "../../src/google.js";
import { holdsTheContract, keyIn } from "./contract.js";

holdsTheContract(
	googleModel({ apiKey: keyIn("GOOGLE_GENERATIVE_AI_API_KEY") }),
);
