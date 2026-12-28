// CR-001, tests first: the pretesting stack behind an existing Traefik (docker/compose.pretesting.yml). The file is read
// as data from the checkout; an absent file reads as an empty document, so every expectation fails with its own message.
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { findRepoRoot, readText } from "../src/repo.js";

const root = findRepoRoot();
const COMPOSE_FILE = "docker/compose.pretesting.yml";

interface Service {
  image?: string;
  profiles?: string[];
  ports?: unknown;
  network_mode?: string;
  networks?: string[] | Record<string, { aliases?: string[] } | null>;
  environment?: string[] | Record<string, unknown>;
  build?: { args?: string[] | Record<string, unknown> };
  labels?: string[] | Record<string, unknown>;
}

interface Compose {
  services?: Record<string, Service>;
  networks?: Record<string, { external?: unknown; name?: string } | null>;
}

function compose(): Compose {
  if (!existsSync(path.join(root, COMPOSE_FILE))) return {};
  return (parse(readText(root, COMPOSE_FILE), { merge: true }) ?? {}) as Compose;
}

const services = (): Record<string, Service> => compose().services ?? {};
const service = (name: string): Service => services()[name] ?? {};

/** `KEY=value` lists and maps (labels, environment, build args) as one map of strings. */
function toMap(value: string[] | Record<string, unknown> | undefined): Record<string, string> {
  if (Array.isArray(value)) {
    return Object.fromEntries(
      value.map((line) => {
        const at = line.indexOf("=");
        return at === -1 ? [line, ""] : [line.slice(0, at), line.slice(at + 1)];
      }),
    );
  }
  return Object.fromEntries(Object.entries(value ?? {}).map(([key, entry]) => [key, String(entry)]));
}

/** Traefik option names are case-insensitive, so label keys are compared in lower case. */
function labelsOf(name: string): Record<string, string> {
  return Object.fromEntries(Object.entries(toMap(service(name).labels)).map(([key, value]) => [key.toLowerCase(), value]));
}

/** The labels of web and api together, as the proxy's docker provider sees them. */
const allLabels = (): Record<string, string> => ({ ...labelsOf("web"), ...labelsOf("api") });

/** The `traefik.http.<kind>.<name>.<option>` labels grouped by name. */
function declared(labels: Record<string, string>, kind: "routers" | "middlewares" | "services"): Record<string, Record<string, string>> {
  const found: Record<string, Record<string, string>> = {};
  const prefix = `traefik.http.${kind}.`;
  for (const [key, value] of Object.entries(labels)) {
    if (!key.startsWith(prefix)) continue;
    const [name = "", ...option] = key.slice(prefix.length).split(".");
    found[name] = { ...found[name], [option.join(".")]: value };
  }
  return found;
}

const namesIn = (value: string | undefined): string[] =>
  (value ?? "")
    .split(",")
    .map((entry) => entry.trim().replace(/@docker$/, "").toLowerCase())
    .filter((entry) => entry !== "");

interface Router {
  name: string;
  rule: string;
  entrypoints: string[];
  options: Record<string, string>;
  middlewares: string[];
}

function routersOf(serviceName: string): Router[] {
  return Object.entries(declared(labelsOf(serviceName), "routers")).map(([name, options]) => ({
    name,
    rule: options.rule ?? "",
    entrypoints: namesIn(options.entrypoints),
    options,
    middlewares: namesIn(options.middlewares),
  }));
}

const allRouters = (): Router[] => [...routersOf("web"), ...routersOf("api")];
const httpsRouters = (serviceName: string): Router[] => routersOf(serviceName).filter((r) => r.entrypoints.includes("https"));

/** The middlewares a router references, as their option maps. */
const middlewaresOf = (router: Router): Array<Record<string, string>> => {
  const known = declared(allLabels(), "middlewares");
  return router.middlewares.map((name) => known[name] ?? {});
};

const HOST_FROM_VARIABLE = /Host\(`\$\{WEB_DOMAIN(?::?\?[^}]*)?\}`\)/;
const BARE_API_PREFIX = /PathPrefix\(`\/api`\)/;
const GROUPED_API_PATHS = /\(\s*(?:Path\(`\/api`\)\s*\|\|\s*PathPrefix\(`\/api\/`\)|PathPrefix\(`\/api\/`\)\s*\|\|\s*Path\(`\/api`\))\s*\)/;
const matchesApi = (rule: string): boolean => BARE_API_PREFIX.test(rule) || GROUPED_API_PATHS.test(rule);

const effectiveNetworks = (name: string): string[] => {
  const networks = service(name).networks;
  if (networks === undefined) return ["default"];
  return Array.isArray(networks) ? networks : Object.keys(networks);
};

/** The variables of the API's environment schema: the keys of the raw schema object (same reading as the prod check). */
function schemaVariables(): string[] {
  const text = readText(root, "apps/api/src/config/env.ts");
  const start = text.indexOf("const RawEnvSchema = z.object({");
  const end = text.indexOf("\n});", start);
  expect(start, "the environment schema is in apps/api/src/config/env.ts").toBeGreaterThan(-1);
  return [...text.slice(start, end).matchAll(/^ {2}([A-Z][A-Z0-9_]*):/gm)].map((m) => m[1] as string);
}

/** `${X:-default}` and `${X-default}` read as their default; other text as written. */
const withDefault = (value: string | undefined): string => (value ?? "").replace(/^\$\{[A-Z0-9_]+:?-(.*)\}$/, "$1");

/** One `${…}` expression that carries no literal value of its own: no default, an empty one or another variable. */
const FROM_VARIABLE = /^\$\{[A-Z0-9_]+(?::?\?[^}]*|:?-(?:\$\{[A-Z0-9_]+(?::?-)?\})?)?\}$/;

describe("AC-OPS-11: the pretesting stack is published only through the existing Traefik", () => {
  it("AC-OPS-11: the file defines api, web, db and the profile storage service, no caddy service, and no service publishes a port", () => {
    const all = services();
    expect(Object.keys(all), `services of ${COMPOSE_FILE}`).toEqual(expect.arrayContaining(["api", "web", "db", "storage"]));
    expect(service("storage").profiles, "profiles of storage").toEqual(["storage"]);
    const caddy = Object.entries(all).filter(([name, s]) => /caddy/i.test(name) || /caddy/i.test(s.image ?? ""));
    expect(caddy.map(([name]) => name), "caddy services").toEqual([]);
    const published = Object.entries(all).filter(([, s]) => s.ports !== undefined || s.network_mode === "host");
    expect(published.map(([name]) => name), "services with ports or host networking").toEqual([]);
  });

  it("AC-OPS-11: web and api alone join the external coolify network, keep a private network to each other and to db and storage, and only they are enabled for Traefik on it", () => {
    const coolify = compose().networks?.coolify;
    expect(coolify?.external, "networks.coolify.external").toBe(true);
    expect(coolify?.name ?? "coolify", "the Docker name of that network").toBe("coolify");

    const members = Object.keys(services()).filter((name) => effectiveNetworks(name).includes("coolify"));
    expect(members.sort(), "services on coolify").toEqual(["api", "web"]);

    const privateOf = (name: string) => effectiveNetworks(name).filter((network) => network !== "coolify");
    for (const [from, to] of [["web", "api"], ["api", "db"], ["api", "storage"]] as const) {
      expect(privateOf(from).filter((network) => privateOf(to).includes(network)), `private networks shared by ${from} and ${to}`).not.toEqual([]);
    }

    for (const name of ["web", "api"]) {
      expect(labelsOf(name)["traefik.enable"], `traefik.enable on ${name}`).toBe("true");
      expect(labelsOf(name)["traefik.docker.network"], `traefik.docker.network on ${name}`).toBe("coolify");
    }
    const others = Object.keys(services()).filter((name) => name !== "web" && name !== "api" && labelsOf(name)["traefik.enable"] === "true");
    expect(others, "other services enabled for Traefik").toEqual([]);
  });

  it("AC-OPS-11: every router matches the host of WEB_DOMAIN, and the api https router takes /api ahead of the web router and strips that prefix", () => {
    const api = httpsRouters("api").filter((r) => matchesApi(r.rule));
    const web = httpsRouters("web");
    expect(api.map((r) => r.name), "api https routers matching /api").not.toEqual([]);
    expect(web.map((r) => r.name), "web https routers").not.toEqual([]);

    for (const router of allRouters()) {
      const hosts = router.rule.match(/Host\w*\([^)]*\)/g) ?? [];
      expect(hosts.length, `router ${router.name} has a Host matcher`).toBeGreaterThan(0);
      expect(hosts.filter((host) => !HOST_FROM_VARIABLE.test(host)), `literal or other hosts in router ${router.name}`).toEqual([]);
    }
    for (const router of web) {
      expect(router.rule, `web router ${router.name} takes every path`).not.toMatch(/Path(?:Regexp)?\(|PathPrefix\(`(?!\/`)/);
    }

    const priority = (r: Router) => Number(r.options.priority ?? r.rule.length);
    expect(Math.min(...api.map(priority)), "api router priority is above the web router's").toBeGreaterThan(Math.max(...web.map(priority)));

    for (const router of api) {
      const prefixes = middlewaresOf(router).flatMap((m) => namesIn(m["stripprefix.prefixes"]));
      expect(prefixes, `prefixes stripped by router ${router.name}`).toEqual(["/api"]);
    }
    for (const router of web) {
      const prefixes = middlewaresOf(router).flatMap((m) => namesIn(m["stripprefix.prefixes"]));
      expect(prefixes, `prefixes stripped by router ${router.name}`).toEqual([]);
    }
  });

  it("AC-OPS-11: the https routers use the letsencrypt resolver on the https entrypoint and the http entrypoint only redirects to https", () => {
    const secure = [...httpsRouters("web"), ...httpsRouters("api")];
    expect(httpsRouters("web").length, "web https routers").toBeGreaterThan(0);
    expect(httpsRouters("api").length, "api https routers").toBeGreaterThan(0);
    for (const router of secure) {
      expect(router.entrypoints, `entrypoints of ${router.name}`).toEqual(["https"]);
      expect(router.options["tls.certresolver"], `certificate resolver of ${router.name}`).toBe("letsencrypt");
    }

    const plain = allRouters().filter((r) => !r.entrypoints.includes("https"));
    expect(plain.map((r) => r.name), "http routers").not.toEqual([]);
    for (const router of plain) {
      expect(router.entrypoints, `entrypoints of ${router.name}`).toEqual(["http"]);
      const schemes = middlewaresOf(router).map((m) => m["redirectscheme.scheme"]);
      expect(schemes, `redirect scheme of ${router.name}`).toContain("https");
    }
    const wholeHost = plain.filter((r) => !/Path(?:Regexp)?\(|PathPrefix\(`(?!\/`)/.test(r.rule));
    expect(wholeHost.map((r) => r.name), "an http router that redirects every path of the host").not.toEqual([]);
  });

  it("AC-OPS-11: every https router sets HSTS with subdomains, nosniff, Referrer-Policy, Permissions-Policy and frame deny, and no label sets a Content-Security-Policy", () => {
    const secure = [...httpsRouters("web"), ...httpsRouters("api")];
    expect(httpsRouters("web").length, "web https routers").toBeGreaterThan(0);
    expect(httpsRouters("api").length, "api https routers").toBeGreaterThan(0);

    for (const router of secure) {
      const headers: Record<string, string> = Object.assign(
        {},
        ...middlewaresOf(router).map((m) => Object.fromEntries(Object.entries(m).filter(([key]) => key.startsWith("headers.")))),
      );
      const where = `headers of router ${router.name}`;
      expect(Number(headers["headers.stsseconds"] ?? 0), `${where}: stsSeconds`).toBeGreaterThanOrEqual(31_536_000);
      expect(headers["headers.stsincludesubdomains"], `${where}: stsIncludeSubdomains`).toBe("true");
      expect(headers["headers.contenttypenosniff"], `${where}: contentTypeNosniff`).toBe("true");
      const referrer = headers["headers.referrerpolicy"] ?? headers["headers.customresponseheaders.referrer-policy"] ?? "";
      expect(referrer, `${where}: Referrer-Policy`).not.toBe("");
      const permissions = headers["headers.permissionspolicy"] ?? headers["headers.customresponseheaders.permissions-policy"] ?? "";
      expect(permissions, `${where}: Permissions-Policy`).not.toBe("");
      const frameDeny = headers["headers.framedeny"] === "true" || headers["headers.customframeoptionsvalue"] === "DENY";
      expect(frameDeny, `${where}: frame deny`).toBe(true);
    }

    const csp = Object.keys(allLabels()).filter((key) => /content-?security-?policy/.test(key));
    expect(csp, "labels that set a Content-Security-Policy").toEqual([]);
  });

  it("AC-OPS-11: the api https router limits the request body with a buffering middleware", () => {
    const api = httpsRouters("api");
    expect(api.map((r) => r.name), "api https routers").not.toEqual([]);
    for (const router of api) {
      const limits = middlewaresOf(router).map((m) => Number(m["buffering.maxrequestbodybytes"] ?? 0));
      expect(Math.max(0, ...limits), `maxRequestBodyBytes on router ${router.name}`).toBeGreaterThan(0);
    }
  });

  it("AC-OPS-11: every router, middleware and service name starts with nomodesk-, every reference is declared, and the load balancer ports are 3000 for web and 8080 for api", () => {
    for (const [name, port] of [["web", "3000"], ["api", "8080"]] as const) {
      const balancers = Object.values(declared(labelsOf(name), "services"));
      expect(balancers.map((s) => s["loadbalancer.server.port"]), `load balancer ports of ${name}`).toEqual([port]);
    }
    const labels = allLabels();
    for (const kind of ["routers", "middlewares", "services"] as const) {
      const names = Object.keys(declared(labels, kind));
      expect(names, `${kind} declared`).not.toEqual([]);
      expect(names.filter((name) => !name.startsWith("nomodesk-")), `${kind} without the nomodesk- prefix`).toEqual([]);
    }
    const middlewares = Object.keys(declared(labels, "middlewares"));
    const balancers = Object.keys(declared(labels, "services"));
    expect(allRouters().flatMap((r) => r.middlewares).filter((name) => !middlewares.includes(name)), "undeclared middlewares").toEqual([]);
    expect(allRouters().flatMap((r) => namesIn(r.options.service)).filter((name) => !balancers.includes(name)), "undeclared services").toEqual([]);
  });
});

describe("AC-OPS-12: the pretesting stack is configured like production", () => {
  it("AC-OPS-12: the api service receives each variable of the environment schema, with TRUST_PROXY and PROXY_NETWORK taken from variables", () => {
    const skipped = new Set(["FIXED_NOW", "DATABASE_URL", "STORAGE_FS_DIR"]);
    const variables = schemaVariables().filter((name) => !skipped.has(name));
    expect(variables.length, "the schema has variables").toBeGreaterThan(20);
    const passed = toMap(service("api").environment);
    expect(variables.filter((name) => !(name in passed)), "variables the api service does not receive").toEqual([]);
    for (const name of ["TRUST_PROXY", "PROXY_NETWORK"]) {
      expect(passed[name], `${name} comes from a variable`).toMatch(FROM_VARIABLE);
    }
  });

  it("AC-OPS-12: the api's MAX_BODY_SIZE and the proxy's maxRequestBodyBytes describe the same 25 MB limit, the proxy's not below the api's", async () => {
    const config = (await import(path.join(root, "apps/api/src/config/env.ts"))) as { parseByteSize: (value: string) => number | null };
    const apiValue = withDefault(toMap(service("api").environment).MAX_BODY_SIZE);
    const apiBytes = config.parseByteSize(apiValue);
    const router = httpsRouters("api")[0];
    const limits = router ? middlewaresOf(router).flatMap((m) => m["buffering.maxrequestbodybytes"] ?? []) : [];
    const proxyBytes = config.parseByteSize(withDefault(limits[0]));
    const twentyFiveMegabytes = [25 * 1000 ** 2, 25 * 1024 ** 2];
    expect(twentyFiveMegabytes, `MAX_BODY_SIZE of the api in bytes (value "${apiValue}")`).toContain(apiBytes);
    expect(twentyFiveMegabytes, "maxRequestBodyBytes of the api router").toContain(proxyBytes);
    expect(proxyBytes as number, "the proxy accepts what the api expects it to").toBeGreaterThanOrEqual(apiBytes as number);
  });

  it("AC-OPS-12: the web build and the api take the public API URL, with its /api path, from PUBLIC_API_URL", () => {
    const fromPublicApiUrl = /^\$\{PUBLIC_API_URL(?::?\?[^}]*|:?-https:\/\/\$\{WEB_DOMAIN[^}]*\}\/api)?\}$/;
    expect(toMap(service("web").build?.args).NEXT_PUBLIC_API_URL ?? "", "web build arg NEXT_PUBLIC_API_URL").toMatch(fromPublicApiUrl);
    const apiValue = toMap(service("api").environment).PUBLIC_API_URL ?? "";
    const underWebDomain = /^https:\/\/\$\{WEB_DOMAIN(?::?\?[^}]*)?\}\/api$/;
    expect(fromPublicApiUrl.test(apiValue) || underWebDomain.test(apiValue), `PUBLIC_API_URL of the api ("${apiValue}")`).toBe(true);
  });

  it("AC-OPS-12: the db service has a network alias of this project and the api's PGHOST points at it", () => {
    const networks = service("db").networks;
    const attached = Array.isArray(networks) || networks === undefined ? [] : Object.entries(networks);
    const aliases = attached.filter(([network]) => effectiveNetworks("api").includes(network)).flatMap(([, settings]) => settings?.aliases ?? []);
    const own = aliases.filter((alias) => alias.startsWith("nomodesk-"));
    expect(own, "nomodesk- aliases of db on a network the api is on").not.toEqual([]);
    expect(own, "PGHOST of the api").toContain(withDefault(toMap(service("api").environment).PGHOST));
  });
});
