// Wave 2 screen renderer. Same contract as route.tsx (a page is found by its URL path under src/app/, loaded by a
// computed specifier so a missing page is `found: false` and not a failed import) with three additions: the routes of
// wave 2 (`/clients/new`, `/matters/new`), an optional shared QueryClient (client-side navigation keeps one cache, so a
// test can render the next screen with the cache of the previous one), and a record of every navigation.
// The `next/navigation` replacement is the one of route.tsx; a test file mocks it as before:
//   vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule);
import type { QueryClient } from "@tanstack/react-query";
import type { RenderResult } from "@testing-library/react";
import type { ComponentType, ReactElement, ReactNode } from "react";
import { renderWithProviders } from "../setup/render";
import { nav } from "./route";

interface RouteMatch {
  dirs: string[];
  signedIn: boolean;
  params: Record<string, string>;
}

function matchRoute(pathname: string): RouteMatch {
  const parts = pathname.split("/").filter(Boolean);
  const [first, second] = parts;
  if (parts.length === 1 && first) {
    if (["signin", "forgot-password", "reset-password"].includes(first)) {
      return { dirs: [`(public)/${first}`], signedIn: false, params: {} };
    }
    if (["ready", "account", "today", "register"].includes(first)) {
      return { dirs: [`(app)/${first}`], signedIn: true, params: {} };
    }
  }
  if (parts.length === 2 && first === "clients" && second === "new") {
    return { dirs: ["(app)/clients/new"], signedIn: true, params: {} };
  }
  if (parts.length === 2 && first === "matters" && second === "new") {
    return { dirs: ["(app)/matters/new"], signedIn: true, params: {} };
  }
  if (parts.length === 2 && first === "clients" && second) {
    return { dirs: ["(app)/clients/[clientId]", "(app)/clients/[id]"], signedIn: true, params: { clientId: second, id: second } };
  }
  if (parts.length === 2 && first === "matters" && second) {
    return { dirs: ["(app)/matters/[matterId]", "(app)/matters/[id]"], signedIn: true, params: { matterId: second, id: second } };
  }
  throw new Error(`renderRouteW2 does not know the path ${pathname}`);
}

type AnyComponent = ComponentType<Record<string, unknown>>;

async function importDefault(specifier: string): Promise<AnyComponent | null> {
  try {
    const loaded = (await import(/* @vite-ignore */ specifier)) as { default?: unknown };
    return typeof loaded.default === "function" ? (loaded.default as AnyComponent) : null;
  } catch {
    return null;
  }
}

async function firstPage(dirs: string[]): Promise<AnyComponent | null> {
  for (const dir of dirs) {
    const page = await importDefault(`@/app/${dir}/page`);
    if (page) return page;
  }
  return null;
}

async function toElement(component: AnyComponent, props: Record<string, unknown>): Promise<ReactNode> {
  if (component.constructor.name === "AsyncFunction") {
    return (await (component as unknown as (p: Record<string, unknown>) => Promise<ReactNode>)(props)) ?? null;
  }
  const Component = component;
  return <Component {...props} />;
}

export type RouteRenderW2 = ({ found: true } & RenderResult) | { found: false };

export interface RenderRouteW2Options {
  /** Replaces the page with this element inside the signed-in layout. */
  child?: ReactElement;
  /** The cache to render with; pass the same one to the next screen to model client-side navigation. */
  client?: QueryClient;
}

/** `renderRouteW2("/matters/new?clientId=<id>")`: `found` is false when no page module exists for the path. */
export async function renderRouteW2(url: string, options: RenderRouteW2Options = {}): Promise<RouteRenderW2> {
  const target = new URL(url, "http://web.test");
  const route = options.child ? { dirs: [], signedIn: true, params: {} } : matchRoute(target.pathname);
  nav.pathname = target.pathname;
  nav.search = target.searchParams;
  nav.params = route.params;
  nav.history = [];

  const props = {
    params: Promise.resolve(route.params),
    searchParams: Promise.resolve(Object.fromEntries(target.searchParams)),
  };

  let content: ReactNode;
  if (options.child) {
    content = options.child;
  } else {
    const page = await firstPage(route.dirs);
    if (!page) return { found: false };
    content = await toElement(page, props);
  }

  if (route.signedIn) {
    const layout = await importDefault("@/app/(app)/layout");
    if (!layout) return { found: false };
    content = await toElement(layout, { children: content });
  } else {
    const layout = await importDefault("@/app/(public)/layout");
    if (layout) content = await toElement(layout, { children: content });
  }

  return { found: true, ...renderWithProviders(<>{content}</>, options.client ? { client: options.client } : {}) };
}

export { nav };
