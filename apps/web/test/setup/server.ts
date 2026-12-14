// One MSW server for the whole unit run. Tests add handlers with `server.use(...)`; every request without a handler
// errors (no test ever reaches a real network).
import { setupServer } from "msw/node";

export const server = setupServer();
