import { handleAi } from "./handler";

/** Entry point bundled into api/ai.mjs by scripts/build-api.mjs. Do not import app code from here. */
const env = () => process.env as Record<string, string | undefined>;
const log = (line: Record<string, unknown>) => console.info(JSON.stringify({ at: "ai", ...line }));

export const GET = (request: Request) => handleAi(request, env(), { log });
export const POST = (request: Request) => handleAi(request, env(), { log });
