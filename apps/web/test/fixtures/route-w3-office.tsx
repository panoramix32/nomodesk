// Wave 3 renderer for the office screens: `/calendar` and `/finance` are rendered by their page module under src/app/(app)/
// inside the signed-in layout; every other path goes to renderRouteW3 (administration, legal pages) and from there to
// renderRouteW2. A page that does not exist is `found: false`, never a failed import. A test file mocks `next/navigation` as
// before:
//   vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);
import type { ComponentType, ReactElement } from "react";
import { nav } from "./route";
import { renderRouteW2, type RenderRouteW2Options, type RouteRenderW2 } from "./route-w2";
import { renderRouteW3 } from "./route-w3-admin";

type AnyComponent = ComponentType<Record<string, unknown>>;

async function importDefault(specifier: string): Promise<AnyComponent | null> {
  try {
    const loaded = (await import(/* @vite-ignore */ specifier)) as { default?: unknown };
    return typeof loaded.default === "function" ? (loaded.default as AnyComponent) : null;
  } catch {
    return null;
  }
}

const OFFICE_PAGES = ["calendar", "finance"];

/** `renderRouteW3Office("/calendar")`, `renderRouteW3Office("/finance")`, `renderRouteW3Office("/matters/<id>")`. */
export async function renderRouteW3Office(url: string, options: RenderRouteW2Options = {}): Promise<RouteRenderW2> {
  const target = new URL(url, "http://web.test");
  const parts = target.pathname.split("/").filter(Boolean);
  const [first] = parts;
  if (!options.child && parts.length === 1 && first && OFFICE_PAGES.includes(first)) {
    const Page = await importDefault(`@/app/(app)/${first}/page`);
    if (!Page) return { found: false };
    const props = { params: Promise.resolve({}), searchParams: Promise.resolve(Object.fromEntries(target.searchParams)) };
    const content =
      Page.constructor.name === "AsyncFunction"
        ? await (Page as unknown as (p: Record<string, unknown>) => Promise<ReactElement>)(props)
        : <Page {...props} />;
    return renderRouteW2(url, { ...options, child: content });
  }
  return renderRouteW3(url, options);
}

export { nav };
