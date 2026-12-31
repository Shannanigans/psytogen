import { xaiModel } from "../../src/xai.js";
import { holdsTheContract, keyIn } from "./contract.js";

holdsTheContract(xaiModel({ apiKey: keyIn("XAI_API_KEY") }));
