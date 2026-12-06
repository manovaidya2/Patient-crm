import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

// Both backends use the same environment file, regardless of their working directory.
dotenv.config({ path: fileURLToPath(new URL("../../.env", import.meta.url)) });
