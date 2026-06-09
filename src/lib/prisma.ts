import { PrismaClient } from "@prisma/client";

/**
 * Increment whenever `schema.prisma` changes in a way that requires a regenerated client.
 * Clears the dev global Prisma singleton so `project`, `projectId`, etc. are never stale.
 */
const PRISMA_SCHEMA_STAMP = "20260420-initial-setup-lock";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  prismaSchemaStamp?: string;
};

function makePrismaClient() {
  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

/**
 * Next.js dev keeps `globalThis.prisma` across hot reloads. After `prisma generate` adds a
 * model, that cached instance is still the OLD client — delegates like `ollamaPullJob` or
 * `project` are undefined and you get: "Cannot read properties of undefined (reading 'findMany')".
 *
 * A Proxy re-resolves the client on each access so the first touch after a generate picks up
 * a fresh PrismaClient without restarting the dev server.
 */
function isStaleClient(client: PrismaClient): boolean {
  const c = client as unknown as {
    ollamaPullJob?: { findFirst?: unknown };
    project?: { findMany?: unknown };
    modelContextCalibration?: { findFirst?: unknown };
    developerOllamaProxyRequest?: { findMany?: unknown };
    loginFailure?: { deleteMany?: unknown };
    initialSetupLock?: { create?: unknown };
  };
  if (typeof c.ollamaPullJob?.findFirst !== "function") return true;
  if (typeof c.project?.findMany !== "function") return true;
  if (typeof c.modelContextCalibration?.findFirst !== "function") return true;
  if (typeof c.developerOllamaProxyRequest?.findMany !== "function") return true;
  if (typeof c.loginFailure?.deleteMany !== "function") return true;
  if (typeof c.initialSetupLock?.create !== "function") return true;
  return false;
}

function resolvePrismaClient(): PrismaClient {
  const cached = globalForPrisma.prisma;
  const stampOk = globalForPrisma.prismaSchemaStamp === PRISMA_SCHEMA_STAMP;
  if (cached && stampOk && !isStaleClient(cached)) return cached;
  if (cached) {
    void cached.$disconnect().catch(() => {});
  }
  const fresh = makePrismaClient();
  globalForPrisma.prisma = fresh;
  globalForPrisma.prismaSchemaStamp = PRISMA_SCHEMA_STAMP;
  void import("./sqlite-pragmas").then(({ applySqlitePragmasOnce }) => applySqlitePragmasOnce(fresh));
  return fresh;
}

/**
 * Prisma exposes model delegates via getters on the client prototype. Those getters rely on
 * `this` being the real PrismaClient instance. Using `Reflect.get(client, prop, receiver)` with
 * `receiver` = the Proxy breaks that contract and delegates like `developerOllamaProxyRequest`
 * become `undefined` ("Cannot read properties of undefined (reading 'findMany')").
 * Always pass `client` as the receiver when reading properties from the resolved instance.
 */
export const prisma = new Proxy({} as PrismaClient, {
  get(_target, prop, _receiver) {
    void _receiver;
    const client = resolvePrismaClient();
    const value = Reflect.get(client, prop, client) as unknown;
    if (typeof value === "function") {
      return (value as (...args: unknown[]) => unknown).bind(client);
    }
    return value;
  },
});

export default prisma;
