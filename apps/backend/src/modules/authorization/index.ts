import { z } from "zod";
import {
  authenticateSession, isPermissionCode, PermissionCheckUnavailable, type AuthenticationEvidence,
} from "../identity/index.js";

/** Trusted resolver output only. Never accept this structure as a request argument. */
export interface AuthorizationContext extends AuthenticationEvidence {
  readonly grants: readonly { readonly permission: string; readonly scopeId: string | null }[];
  readonly resource: {
    readonly id: string;
    readonly ownerId: string | null;
    readonly scopeId: string | null;
  } | null;
}

export interface AuthorizationSource {
  readonly knownPermissions: readonly string[];
  /** Authenticate the live proof and derive all facts together. Null denies; failures must throw. */
  resolve(
    proof: Uint8Array, permissions: readonly string[], resourceId: string | null,
  ): Promise<AuthorizationContext | null>;
}

export interface AuthorizationRequirements {
  readonly permissions: readonly string[];
  readonly resource: "none" | "owned" | "scoped" | "owned-and-scoped";
}

const id = z.uuid();
const optionalId = id.nullable();
const access = z.object({
  grants: z.array(z.object({ permission: z.string().refine(isPermissionCode), scopeId: optionalId })),
  resource: z.object({ id, ownerId: optionalId, scopeId: optionalId }).nullable(),
}) satisfies z.ZodType<Pick<AuthorizationContext, "grants" | "resource">>;

export function bindAuthorization(
  source: AuthorizationSource,
  requirements: AuthorizationRequirements,
  now: () => Date = () => new Date(),
): (proof: unknown, resourceId?: unknown) => Promise<boolean> {
  const mode = requirements?.resource;
  const owned = mode === "owned" || mode === "owned-and-scoped";
  const scoped = mode === "scoped" || mode === "owned-and-scoped";
  const permissions = requirements?.permissions;
  if ((!owned && !scoped && mode !== "none") || !Array.isArray(permissions) || !permissions.length) {
    return async () => false;
  }

  const required = Object.freeze([...new Set<string>(permissions)]);
  const known = new Set(source.knownPermissions);
  if (!required.every(code => isPermissionCode(code) && known.has(code))) return async () => false;

  return async (proof, resourceId) => {
    const target = optionalId.safeParse(resourceId ?? null);
    if (!target.success || (target.data === null) !== (mode === "none")) return false;

    try {
      // Both decisions use the same fresh lookup, scoped to this invocation only.
      let facts: AuthorizationContext | null = null;
      const decision = await authenticateSession(proof, async candidate => {
        facts = await source.resolve(candidate, required, target.data);
        return facts;
      }, now);
      if (!decision.authenticated) return false;
      const result = access.safeParse(facts);
      if (!result.success) return false;
      const { grants, resource } = result.data;
      if ((resource?.id ?? null) !== target.data) return false;
      if (owned && resource?.ownerId !== decision.subject.userId) return false;

      // A permission granted elsewhere cannot be combined with an unrelated assignment.
      const scope = resource?.scopeId ?? null;
      if (scoped !== (scope !== null)) return false;
      const matched = new Set<string>();
      for (const grant of grants) {
        if (grant.scopeId === scope) matched.add(grant.permission);
      }
      return required.every(code => matched.has(code));
    } catch {
      throw new PermissionCheckUnavailable();
    }
  };
}
