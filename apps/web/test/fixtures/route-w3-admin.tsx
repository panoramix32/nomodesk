// Wave 3 renderer for the screens of administration and the legal pages. Same contract as route-w2.tsx (a page is found by
// its URL path under src/app/ and loaded by a computed specifier, so a missing page is `found: false` and not a failed
// import), with two additions: the four sections of Ευρετήριο are rendered inside `app/(app)/settings/layout` inside the
// signed-in layout (a missing layout counts as not found), and the legal pages are rendered without a session, inside the
// public layout only. Every other path goes to renderRouteW2. A test file mocks `next/navigation` as before:
//   vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);
import type { ComponentType, ReactNode } from "react";
import { renderWithProviders } from "../setup/render";
import { nav } from "./route";
import { renderRouteW2, type RenderRouteW2Options, type RouteRenderW2 } from "./route-w2";

type AnyComponent = ComponentType<Record<string, unknown>>;

async function importDefault(specifier: string): Promise<AnyComponent | null> {
  try {
    const loaded = (await import(/* @vite-ignore */ specifier)) as { default?: unknown };
    return typeof loaded.default === "function" ? (loaded.default as AnyComponent) : null;
  } catch {
    return null;
  }
}

async function toElement(component: AnyComponent, props: Record<string, unknown>): Promise<ReactNode> {
  if (component.constructor.name === "AsyncFunction") {
    return (await (component as unknown as (p: Record<string, unknown>) => Promise<ReactNode>)(props)) ?? null;
  }
  const Component = component;
  return <Component {...props} />;
}

const SETTINGS_SECTIONS = ["categories", "templates", "users", "audit"];
const LEGAL_PAGES = ["terms", "privacy", "cookies"];

/** `renderRouteW3("/settings/users")`, `renderRouteW3("/legal/privacy")`; anything else is rendered as in wave 2. */
export async function renderRouteW3(url: string, options: RenderRouteW2Options = {}): Promise<RouteRenderW2> {
  const target = new URL(url, "http://web.test");
  const [first, second] = target.pathname.split("/").filter(Boolean);
  const props = { params: Promise.resolve({}), searchParams: Promise.resolve(Object.fromEntries(target.searchParams)) };

  if (!options.child && first === "settings" && second && SETTINGS_SECTIONS.includes(second)) {
    const page = await importDefault(`@/app/(app)/settings/${second}/page`);
    const layout = await importDefault("@/app/(app)/settings/layout");
    if (!page || !layout) return { found: false };
    const inner = await toElement(layout, { children: await toElement(page, props) });
    return renderRouteW2(url, { ...options, child: <>{inner}</> });
  }

  if (!options.child && first === "legal" && second && LEGAL_PAGES.includes(second)) {
    nav.pathname = target.pathname;
    nav.search = target.searchParams;
    nav.params = {};
    nav.history = [];
    const page = await importDefault(`@/app/(public)/legal/${second}/page`);
    if (!page) return { found: false };
    let content = await toElement(page, props);
    const layout = await importDefault("@/app/(public)/layout");
    if (layout) content = await toElement(layout, { children: content });
    return { found: true, ...renderWithProviders(<>{content}</>, options.client ? { client: options.client } : {}) };
  }

  return renderRouteW2(url, options);
}

export { nav };
