// Fake session resolvers for tests: no Better Auth, no cookie. `asPerson(fixture)` signs every request in as the
// fixture; `asPeople({ alice, bob })` picks the caller by the `x-test-person` header (no header = signed out).
import type { FastifyRequest } from "fastify";
import type { AuthContext, SessionResolver } from "../../src/lib/types.js";

/** A person row or an AuthContext: `id` or `personId`, `practiceId`, optional `isAdmin` and `authUserId`. */
export interface PersonFixture {
  id?: string;
  personId?: string;
  practiceId: string;
  isAdmin?: boolean;
  authUserId?: string | null;
}

export const TEST_PERSON_HEADER = "x-test-person";

export function authContextOf(fixture: PersonFixture): AuthContext {
  const personId = fixture.personId ?? fixture.id;
  if (!personId) throw new Error("person fixture needs an id or personId");
  return {
    personId,
    practiceId: fixture.practiceId,
    isAdmin: fixture.isAdmin ?? false,
    authUserId: fixture.authUserId ?? `auth-${personId}`,
  };
}

/** Every request is made by this person. */
export function asPerson(fixture: PersonFixture): SessionResolver {
  const auth = authContextOf(fixture);
  return async () => ({ ...auth });
}

/** The caller is the fixture named by the `x-test-person` header; no header or an unknown name = no session. */
export function asPeople(fixtures: Record<string, PersonFixture>): SessionResolver {
  const contexts = new Map(Object.entries(fixtures).map(([name, f]) => [name, authContextOf(f)]));
  return async (request: FastifyRequest) => {
    const header = request.headers[TEST_PERSON_HEADER];
    const name = Array.isArray(header) ? header[0] : header;
    const auth = name ? contexts.get(name) : undefined;
    return auth ? { ...auth } : null;
  };
}
