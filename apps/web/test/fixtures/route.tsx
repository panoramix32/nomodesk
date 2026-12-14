// Renders a screen by its URL path, the way the app router would: it finds the page module of the route under
// src/app/, wraps it in the signed-in layout when the route is a signed-in one, and renders the result with the
// providers of the app. Page modules are loaded dynamically, by a computed specifier, so a test file never fails to
// load because a page does not exist yet: a missing page is reported as `found: false` and the test asserts on it.
//
// Contract for the pages under test: a page is a default export that renders in the browser (a client component,
// or an async server component that only composes client components) and takes the route parameters either from
// `useParams()` or from the `params` prop (a promise, as in Next 16). `next/navigation` is replaced by the state
// kept in `nav` below.
import type { RenderResult } from "@testing-library/react";
import type { ComponentType, ReactElement, ReactNode } from "react";
import { renderWithProviders } from "../setup/render";

export interface NavState {
  pathname: string;
  search: URLSearchParams;
  params: Record<string, string>;
  /** Every `router.push` / `router.replace` target, in order. */
  history: string[];
}

export const nav: NavState = { pathname: "/", search: new URLSearchParams(), params: {}, history: [] };

/** The `next/navigation` replacement: `vi.mock("next/navigation", async () => (await import("../fixtures/route")).navigationModule)`. */
export const navigationModule = {
  usePathname: () => nav.pathname,
  useSearchParams: () => nav.search,
  useParams: () => nav.params,
  useRouter: () => ({
    push: (to: string) => void nav.history.push(to),
    replace: (to: string) => void nav.history.push(to),
    back: () => {},
    forward: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  redirect: (to: string) => {
    nav.history.push(to);
    throw new Error(`redirect to ${to}`);
  },
  notFound: () => {
    throw new Error("not found");
  },
};

interface RouteMatch {
  /** Directories under src/app/ that may hold the page, first hit wins. */
  dirs: string[];
  signedIn: boolean;
  params: Record<string, string>;
}

function matchRoute(pathname: string): RouteMatch {
  const parts = pathname.split("/").filter(Boolean);
  const [first, second] = parts;
  if (parts.length === 1) {
    if (first && ["signin", "forgot-password", "reset-password"].includes(first)) {
      return { dirs: [`(public)/${first}`], signedIn: false, params: {} };
    }
    if (first && ["ready", "account", "today", "register"].includes(first)) {
      return { dirs: [`(app)/${first}`], signedIn: true, params: {} };
    }
  }
  if (parts.length === 2 && first === "clients" && second) {
    return { dirs: ["(app)/clients/[clientId]", "(app)/clients/[id]"], signedIn: true, params: { clientId: second, id: second } };
  }
  if (parts.length === 2 && first === "matters" && second) {
    return { dirs: ["(app)/matters/[matterId]", "(app)/matters/[id]"], signedIn: true, params: { matterId: second, id: second } };
  }
  throw new Error(`renderRoute does not know the path ${pathname}`);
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

/** Calls an async server component as a function, or returns a client component as an element. */
async function toElement(component: AnyComponent, props: Record<string, unknown>): Promise<ReactNode> {
  if (component.constructor.name === "AsyncFunction") {
    return (await (component as unknown as (p: Record<string, unknown>) => Promise<ReactNode>)(props)) ?? null;
  }
  const Component = component;
  return <Component {...props} />;
}

export type RouteRender = ({ found: true } & RenderResult) | { found: false };

export interface RenderRouteOptions {
  /** Replaces the page with this element inside the signed-in layout (shell-level tests). */
  child?: ReactElement;
}

/** `renderRoute("/today")`, `renderRoute("/clients/<id>")`. `found` is false when no page module exists for the path. */
export async function renderRoute(url: string, options: RenderRouteOptions = {}): Promise<RouteRender> {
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

  return { found: true, ...renderWithProviders(<>{content}</>) };
}
