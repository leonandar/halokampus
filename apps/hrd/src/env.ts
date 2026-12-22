import { fileURLToPath } from "node:url";
export const DB_PATH = process.env.HRD_DB_PATH ?? fileURLToPath(new URL("../data/hrd.sqlite", import.meta.url));
