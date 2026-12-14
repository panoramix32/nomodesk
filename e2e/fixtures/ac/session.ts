// Shared steps of the wave 1 journeys: signing in through the API or through the form, finding seeded rows, leaving
// through the account menu. Every call that depends on the auth and seed cards asserts on what it got, so a build that
// does not have them yet fails on that assertion and not on a thrown transport error.
import { expect, request as playwrightRequest, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { API_URL, resolveUser, SEED_PASSWORD, WEB_URL, type UserKey } from "../env";

export interface ApiSession {
  context: APIRequestContext;
  status: number;
}

/** Signs a seeded user in through the API in a context of its own (the browser never sees the cookie). */
export async function apiSession(key: UserKey, password: string = SEED_PASSWORD): Promise<ApiSession> {
  const context = await playwrightRequest.newContext({ baseURL: API_URL, extraHTTPHeaders: { origin: WEB_URL } });
  const response = await context.post("/auth/sign-in/email", { data: { email: resolveUser(key).email, password } });
  return { context, status: response.status() };
}

/** Signs a seeded user in through the API inside the browser's context, so the page starts signed in. */
export async function signInThroughApi(page: Page, key: UserKey, password: string = SEED_PASSWORD): Promise<void> {
  const response = await page.context().request.post(`${API_URL}/auth/sign-in/email`, {
    data: { email: resolveUser(key).email, password },
    headers: { origin: WEB_URL },
  });
  expect(response.status(), `API sign-in of ${key}`).toBe(200);
}

/** Records that a user has seen the ready screen, so the next sign-in of that user goes straight to Σήμερα. */
export async function markReadySeen(key: UserKey): Promise<void> {
  const session = await apiSession(key);
  try {
    expect(session.status, `API sign-in of ${key}`).toBe(200);
    const response = await session.context.post("/me/ready-seen");
    expect(response.status(), "POST /me/ready-seen").toBe(204);
  } finally {
    await session.context.dispose();
  }
}

export interface SeededIds {
  /** Matter id by code, for the active matters (the register lists no archived one). */
  matters: Record<string, string>;
  /** Client id by short name, for the clients with an active matter. */
  clients: Record<string, string>;
}

/** Reads the ids of the seeded rows from `GET /register`, as MT. */
export async function seededIds(): Promise<SeededIds> {
  const session = await apiSession("maria");
  try {
    expect(session.status, "API sign-in of maria").toBe(200);
    const response = await session.context.get("/register");
    expect(response.status(), "GET /register").toBe(200);
    const body = (await response.json()) as {
      groups: { matters: { id: string; code: string; clientId: string; clientShortName: string | null }[] }[];
    };
    const found: SeededIds = { matters: {}, clients: {} };
    for (const group of body.groups) {
      for (const line of group.matters) {
        found.matters[line.code] = line.id;
        if (line.clientShortName) found.clients[line.clientShortName] = line.clientId;
      }
    }
    return found;
  } finally {
    await session.context.dispose();
  }
}

/** Fills the sign-in form without pressing the button. */
export async function fillSignIn(page: Page, key: UserKey, password: string = SEED_PASSWORD): Promise<void> {
  await expect(page.getByLabel(/^Email/), "the sign-in form is on the page").toBeVisible();
  await page.getByLabel(/^Email/).fill(resolveUser(key).email);
  await page.getByLabel(/^Κωδικός/).fill(password);
}

export const signInButton = (page: Page): Locator => page.getByRole("button", { name: "Είσοδος" });

/** Opens the sign-in page, fills the form and submits it. */
export async function signInThroughForm(page: Page, key: UserKey, path = "/signin"): Promise<void> {
  await page.goto(path);
  await fillSignIn(page, key);
  await signInButton(page).click();
}

/** The control of any role with this accessible name (a menu item may be a button, a link or a menu item). */
export function control(page: Page, name: string | RegExp): Locator {
  return page
    .getByRole("menuitem", { name })
    .or(page.getByRole("button", { name }))
    .or(page.getByRole("link", { name }))
    .first();
}

/** The call to action of the ready screen. */
export const openToday = (page: Page): Locator => control(page, "Άνοιγμα του Σήμερα");

/** Chooses "Αποσύνδεση" from the account menu, opening the menu first when the item is not on screen yet. */
export async function signOutThroughMenu(page: Page): Promise<void> {
  const item = control(page, "Αποσύνδεση");
  if (!(await item.isVisible())) {
    await page.getByRole("button", { name: /λογαριασμ|Μαρία Θεοδωρίδου|Μενού/i }).first().click();
  }
  await item.click();
}

/** Horizontal overflow of the document in pixels (0 or less: the page is not wider than the viewport). */
export async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
