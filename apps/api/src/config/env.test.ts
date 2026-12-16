import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ConfigError,
  DEPLOY_EXAMPLE_AUTH_SECRET,
  ENV_EXAMPLE_AUTH_SECRET,
  MULTIPART_FRAMING_BYTES,
  SMTP_TIMEOUTS_MS,
  TEST_AUTH_SECRET,
  isOrigin,
  isPlaceholderSecret,
  isProxyRange,
  loadConfig,
  parseByteSize,
  withSmtpTimeouts,
} from "./env.js";

const strongSecret = "0123456789abcdefghijklmnopqrstuvwxyzABCD";

/** A complete, safe production environment; each refusal test changes one thing. */
const production = (): Record<string, string | undefined> => ({
  NODE_ENV: "production",
  DATABASE_URL: "postgres://app:app@db:5432/app",
  AUTH_SECRET: strongSecret,
  PUBLIC_WEB_URL: "https://app.example.gr",
  PUBLIC_API_URL: "https://api.example.gr",
  CORS_ORIGINS: "https://app.example.gr",
  STORAGE_DRIVER: "off",
});

function refusal(raw: Record<string, string | undefined>): ConfigError {
  try {
    loadConfig(raw);
  } catch (err) {
    if (err instanceof ConfigError) return err;
    throw err;
  }
  throw new Error("expected a ConfigError");
}

describe("loadConfig", () => {
  it("accepts a complete production environment", () => {
    const env = loadConfig(production());
    expect(env.NODE_ENV).toBe("production");
    expect(env.CORS_ORIGINS).toEqual(["https://app.example.gr"]);
    expect(env.TRUST_PROXY).toEqual([]);
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.HOST).toBe("0.0.0.0");
    expect(env.PORT).toBe(8080);
  });

  it("treats empty and blank strings as unset", () => {
    const env = loadConfig({ NODE_ENV: "test", PORT: "", SMTP_URL: "  ", FIXED_NOW: "", TRUST_PROXY: "" });
    expect(env.PORT).toBe(8080);
    expect(env.SMTP_URL).toBeUndefined();
    expect(env.FIXED_NOW).toBeUndefined();
    expect(env.TRUST_PROXY).toEqual([]);
  });

  it.each([
    ["AUTH_SECRET missing", { AUTH_SECRET: undefined }, "AUTH_SECRET"],
    ["AUTH_SECRET empty", { AUTH_SECRET: "" }, "AUTH_SECRET"],
    ["AUTH_SECRET of 31 characters", { AUTH_SECRET: "a".repeat(31) }, "AUTH_SECRET"],
    ["AUTH_SECRET equal to the .env.example value", { AUTH_SECRET: ENV_EXAMPLE_AUTH_SECRET }, "AUTH_SECRET"],
    ["AUTH_SECRET equal to the test default", { AUTH_SECRET: TEST_AUTH_SECRET }, "AUTH_SECRET"],
    ["FIXED_NOW set", { FIXED_NOW: "2026-12-14T09:00:00+02:00" }, "FIXED_NOW"],
    ["STORAGE_DRIVER=fs", { STORAGE_DRIVER: "fs" }, "STORAGE_DRIVER"],
    ["PUBLIC_WEB_URL missing", { PUBLIC_WEB_URL: undefined }, "PUBLIC_WEB_URL"],
    ["CORS_ORIGINS missing", { CORS_ORIGINS: undefined }, "CORS_ORIGINS"],
    ["no database", { DATABASE_URL: undefined }, "DATABASE_URL"],
  ])("refuses production with %s and names the variable", (_label, change, variable) => {
    const err = refusal({ ...production(), ...change });
    expect(err.variables).toContain(variable);
    expect(err.message).toContain(variable);
  });

  it("never echoes a secret value in the refusal", () => {
    const err = refusal({ ...production(), AUTH_SECRET: "short-secret-value" });
    expect(err.message).not.toContain("short-secret-value");
  });

  it("accepts the PG* variables instead of DATABASE_URL in production", () => {
    const env = loadConfig({ ...production(), DATABASE_URL: "", PGHOST: "db", PGUSER: "app", PGDATABASE: "app" });
    expect(env.PGHOST).toBe("db");
  });

  it("allows the .env.example secret and FIXED_NOW in development and tests", () => {
    expect(loadConfig({ NODE_ENV: "development", AUTH_SECRET: ENV_EXAMPLE_AUTH_SECRET }).AUTH_SECRET).toBe(
      ENV_EXAMPLE_AUTH_SECRET,
    );
    const test = loadConfig({ NODE_ENV: "test", FIXED_NOW: "2026-12-14T09:00:00+02:00", STORAGE_DRIVER: "fs" });
    expect(test.AUTH_SECRET).toBe(TEST_AUTH_SECRET);
    expect(test.LOG_LEVEL).toBe("silent");
  });

  it("requires AUTH_SECRET in development", () => {
    expect(refusal({ NODE_ENV: "development" }).variables).toEqual(["AUTH_SECRET"]);
  });

  it("refuses TRUST_PROXY=true and host names", () => {
    expect(refusal({ NODE_ENV: "test", TRUST_PROXY: "true" }).variables).toEqual(["TRUST_PROXY"]);
    expect(refusal({ NODE_ENV: "test", TRUST_PROXY: "caddy" }).variables).toEqual(["TRUST_PROXY"]);
    expect(loadConfig({ NODE_ENV: "test", TRUST_PROXY: "172.18.0.0/16, 10.0.0.2" }).TRUST_PROXY).toEqual([
      "172.18.0.0/16",
      "10.0.0.2",
    ]);
  });

  it("reads PROXY_NETWORK as a list of ranges, empty by default, and refuses /0 and host names", () => {
    expect(loadConfig({ NODE_ENV: "test" }).PROXY_NETWORK).toEqual([]);
    expect(loadConfig({ NODE_ENV: "test", PROXY_NETWORK: "172.31.250.0/24, fd00::/64" }).PROXY_NETWORK).toEqual([
      "172.31.250.0/24",
      "fd00::/64",
    ]);
    expect(loadConfig({ NODE_ENV: "test", PROXY_NETWORK: "uniquelocal" }).PROXY_NETWORK).toEqual(["uniquelocal"]);
  });

  it.each(["0.0.0.0/0", "0.0.0.0/00", "::/0", "::ffff:0.0.0.0/96", "::ffff:0:0/64", "10.0.0.0/7", "fd00::/8", "caddy"])(
    "refuses %s in PROXY_NETWORK and in TRUST_PROXY, naming the variable but not the value",
    (value) => {
      for (const variable of ["PROXY_NETWORK", "TRUST_PROXY"]) {
        const err = refusal({ NODE_ENV: "test", [variable]: `172.31.250.0/24, ${value}` });
        expect(err.variables).toEqual([variable]);
        expect(err.message).not.toContain(value);
      }
    },
  );

  it("refuses a CORS origin with a path or a trailing slash", () => {
    expect(refusal({ NODE_ENV: "test", CORS_ORIGINS: "http://localhost:3000/" }).variables).toEqual(["CORS_ORIGINS"]);
  });

  it("requires the S3 settings with STORAGE_DRIVER=s3", () => {
    const err = refusal({ NODE_ENV: "test", STORAGE_DRIVER: "s3" });
    expect(err.variables).toEqual(["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]);
  });

  describe("storage driver default", () => {
    const s3 = {
      S3_ENDPOINT: "http://storage:3900",
      S3_BUCKET: "app",
      S3_ACCESS_KEY_ID: "GK-fake-key-id",
      S3_SECRET_ACCESS_KEY: "fake-secret-for-unit-tests-only",
    };

    it("resolves s3 when S3_ENDPOINT is set and the driver is not, also in production", () => {
      expect(loadConfig({ NODE_ENV: "test", ...s3 }).STORAGE_DRIVER).toBe("s3");
      const strong = { ...s3, S3_SECRET_ACCESS_KEY: "fake-strong-secret-value-for-unit-tests" };
      expect(loadConfig({ ...production(), STORAGE_DRIVER: undefined, ...strong }).STORAGE_DRIVER).toBe("s3");
    });

    it("treats an empty STORAGE_DRIVER as unset and an empty S3_ENDPOINT as no endpoint", () => {
      expect(loadConfig({ NODE_ENV: "test", STORAGE_DRIVER: "", ...s3 }).STORAGE_DRIVER).toBe("s3");
      expect(loadConfig({ NODE_ENV: "test", S3_ENDPOINT: "" }).STORAGE_DRIVER).toBe("off");
    });

    it("lets an explicit driver win over the endpoint", () => {
      expect(loadConfig({ NODE_ENV: "test", STORAGE_DRIVER: "fs", ...s3 }).STORAGE_DRIVER).toBe("fs");
      expect(loadConfig({ NODE_ENV: "test", STORAGE_DRIVER: "off", S3_ENDPOINT: s3.S3_ENDPOINT }).STORAGE_DRIVER).toBe("off");
    });

    it("refuses an endpoint without the bucket and keys, naming each and how to switch storage off", () => {
      const err = refusal({ NODE_ENV: "test", S3_ENDPOINT: s3.S3_ENDPOINT, S3_ACCESS_KEY_ID: s3.S3_ACCESS_KEY_ID });
      expect(err.variables).toEqual(["S3_BUCKET", "S3_SECRET_ACCESS_KEY"]);
      expect(err.message).toContain("STORAGE_DRIVER=off");
      expect(err.message).not.toContain(s3.S3_ACCESS_KEY_ID);
    });

    it("refuses placeholder S3 secrets in production only", () => {
      for (const secret of ["0".repeat(64), "change-me-openssl-rand-hex-32"]) {
        const err = refusal({ ...production(), STORAGE_DRIVER: undefined, ...s3, S3_SECRET_ACCESS_KEY: secret });
        expect(err.variables).toEqual(["S3_SECRET_ACCESS_KEY"]);
        expect(err.message).not.toContain(secret);
      }
      expect(loadConfig({ NODE_ENV: "test", ...s3, S3_SECRET_ACCESS_KEY: "0".repeat(64) }).STORAGE_DRIVER).toBe("s3");
    });
  });

  it("refuses a placeholder PGPASSWORD in production", () => {
    const err = refusal({ ...production(), DATABASE_URL: "", PGHOST: "db", PGPASSWORD: "change-me-openssl-rand-hex-32" });
    expect(err.variables).toEqual(["PGPASSWORD"]);
    expect(loadConfig({ ...production(), DATABASE_URL: "", PGHOST: "db", PGPASSWORD: "a-real-password" }).PGPASSWORD).toBe(
      "a-real-password",
    );
  });

  describe("upload limit against the proxy body limit", () => {
    it("reads Caddy's size notation", () => {
      expect(parseByteSize("25MB")).toBe(25_000_000);
      expect(parseByteSize("25 mb")).toBe(25_000_000);
      expect(parseByteSize("30MiB")).toBe(30 * 1024 * 1024);
      expect(parseByteSize("26214400")).toBe(26_214_400);
      expect(parseByteSize("1.5GB")).toBe(1_500_000_000);
      for (const bad of ["", "25XB", "-1MB", "MB", "0"]) expect(parseByteSize(bad)).toBeNull();
    });

    it("accepts the defaults: 20 MiB uploads behind Caddy's 25MB", () => {
      const env = loadConfig({ NODE_ENV: "test", MAX_BODY_SIZE: "25MB" });
      expect(env.MAX_BODY_SIZE).toBe(25_000_000);
      expect(env.UPLOAD_MAX_BYTES + MULTIPART_FRAMING_BYTES).toBeLessThanOrEqual(25_000_000);
      expect(loadConfig({ NODE_ENV: "test" }).MAX_BODY_SIZE).toBeUndefined();
    });

    it("refuses to boot when an accepted upload would not pass the proxy, naming both variables", () => {
      const err = refusal({ NODE_ENV: "test", MAX_BODY_SIZE: "20MiB" });
      expect(err.variables).toEqual(["UPLOAD_MAX_BYTES"]);
      expect(err.message).toContain("MAX_BODY_SIZE");
      expect(refusal({ NODE_ENV: "test", MAX_BODY_SIZE: "25MB", UPLOAD_MAX_BYTES: "25000000" }).variables).toEqual([
        "UPLOAD_MAX_BYTES",
      ]);
      expect(refusal({ NODE_ENV: "test", MAX_BODY_SIZE: "lots" }).variables).toEqual(["MAX_BODY_SIZE"]);
    });
  });

  describe("SMTP timeouts", () => {
    it("adds the four timeouts to an SMTP_URL without a query, keeping user, password and host as written", () => {
      const env = loadConfig({ NODE_ENV: "test", SMTP_URL: "smtp://user:p%40ss@mail.example.test:587" });
      expect(env.SMTP_URL).toBe(
        "smtp://user:p%40ss@mail.example.test:587?connectionTimeout=10000&greetingTimeout=10000&socketTimeout=15000&dnsTimeout=10000",
      );
    });

    it("keeps timeouts the URL sets itself and adds only the missing ones", () => {
      expect(withSmtpTimeouts("smtps://mail.example.test?socketTimeout=60000&pool=true")).toBe(
        "smtps://mail.example.test?socketTimeout=60000&pool=true&connectionTimeout=10000&greetingTimeout=10000&dnsTimeout=10000",
      );
      const complete = "smtp://h?connectionTimeout=1&greetingTimeout=2&socketTimeout=3&dnsTimeout=4";
      expect(withSmtpTimeouts(complete)).toBe(complete);
      expect(SMTP_TIMEOUTS_MS.socketTimeout).toBeLessThanOrEqual(15_000);
    });

    it("hands nodemailer the timeouts as numeric transport options", async () => {
      const nodemailer = (await import("nodemailer")).default;
      const url = loadConfig({ NODE_ENV: "test", SMTP_URL: "smtp://127.0.0.1:2525" }).SMTP_URL as string;
      const options = (nodemailer.createTransport(url) as unknown as { transporter: { options: Record<string, unknown> } })
        .transporter.options;
      expect(options).toMatchObject({ host: "127.0.0.1", port: 2525, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 });
    });

    it("leaves mail off when SMTP_URL is empty", () => {
      expect(loadConfig({ NODE_ENV: "test", SMTP_URL: "" }).SMTP_URL).toBeUndefined();
      expect(loadConfig({ NODE_ENV: "test" }, { SMTP_URL: "" }).SMTP_URL).toBe("");
    });
  });

  it("parses booleans and numbers", () => {
    const env = loadConfig({ NODE_ENV: "test", DEMO_MODE: "true", S3_FORCE_PATH_STYLE: "false", PORT: "9000" });
    expect(env.DEMO_MODE).toBe(true);
    expect(env.S3_FORCE_PATH_STYLE).toBe(false);
    expect(env.PORT).toBe(9000);
    expect(refusal({ NODE_ENV: "test", DEMO_MODE: "maybe" }).variables).toEqual(["DEMO_MODE"]);
  });

  it("applies typed overrides, including an explicit undefined", () => {
    const env = loadConfig({ NODE_ENV: "test" }, { DEMO_MODE: true, CORS_ORIGINS: ["http://localhost:3000"] });
    expect(env.DEMO_MODE).toBe(true);
    expect(() => loadConfig(production(), { AUTH_SECRET: undefined })).toThrow(ConfigError);
  });
});

describe("placeholder detection", () => {
  it("keeps the .env.example and deploy/.env.example placeholders in step with the files", () => {
    const root = new URL("../../../../", import.meta.url);
    const envExample = readFileSync(new URL(".env.example", root), "utf8");
    const deployExample = readFileSync(new URL("deploy/.env.example", root), "utf8");
    expect(envExample).toContain(`AUTH_SECRET=${ENV_EXAMPLE_AUTH_SECRET}\n`);
    expect(deployExample).toContain(`AUTH_SECRET=${DEPLOY_EXAMPLE_AUTH_SECRET}\n`);
  });

  it("flags placeholder markers whatever the length", () => {
    expect(isPlaceholderSecret("x".repeat(40) + "changeme")).toBe(true);
    expect(isPlaceholderSecret(strongSecret)).toBe(false);
  });
});

describe("origin and proxy formats", () => {
  it("recognises origins", () => {
    expect(isOrigin("http://localhost:3000")).toBe(true);
    expect(isOrigin("https://app.example.gr")).toBe(true);
    expect(isOrigin("https://app.example.gr/path")).toBe(false);
    expect(isOrigin("ftp://example.gr")).toBe(false);
    expect(isOrigin("null")).toBe(false);
  });

  it("recognises proxy ranges", () => {
    expect(isProxyRange("172.18.0.0/16")).toBe(true);
    expect(isProxyRange("::1")).toBe(true);
    expect(isProxyRange("fd00::/8")).toBe(true);
    expect(isProxyRange("loopback")).toBe(true);
    expect(isProxyRange("10.0.0.0/33")).toBe(false);
    expect(isProxyRange("true")).toBe(false);
  });
});
