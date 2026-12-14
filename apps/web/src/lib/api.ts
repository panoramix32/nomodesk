// The one ApiClient of the web app, bound to the API origin the browser talks to. NEXT_PUBLIC_API_URL is inlined at
// build time (one image per environment); the literal property access below is what lets the bundler do that.
import { createApiClient } from "@nomodesk/api-client";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080").replace(/\/+$/, "");

export const api = createApiClient({ baseUrl: API_URL });
