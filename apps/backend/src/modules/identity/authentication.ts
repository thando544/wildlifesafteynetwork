import { z } from "zod";
import {
  accountIneligibility, accountSchema, sessionIneligibility, type Account, type Session,
} from "./lifecycle.js";

export interface AuthenticationSubject {
  readonly userId: string;
}

export interface AuthenticationEvidence {
  readonly account: Account;
  readonly session: Session;
}

export type AuthenticationDecision =
  | { readonly authenticated: true; readonly subject: AuthenticationSubject }
  | { readonly authenticated: false; readonly reason: "invalid_credentials"
      | NonNullable<ReturnType<typeof sessionIneligibility>> };

export function publicAuthenticationStatus(decision: AuthenticationDecision) {
  return decision.authenticated === true ? "authenticated" : "rejected";
}

export class AuthenticationUnavailable extends Error {
  constructor() {
    super("Authentication unavailable");
    this.name = "AuthenticationUnavailable";
  }
}

export type CredentialVerifier = () => Promise<Account | null>;
export type SessionResolver = (proof: Uint8Array) => Promise<AuthenticationEvidence | null>;

export interface SessionStore {
  readonly resolve: SessionResolver;
  create(session: Session): Promise<boolean>;
  revoke(sessionId: string, at: Date): Promise<boolean>;
  invalidateAll(userId: string, cause: "account" | "credential_change", at: Date): Promise<boolean>;
}

const evidence = z.object({
  account: accountSchema,
  session: z.object({
    userId: z.uuid(), credentialVersion: z.bigint().positive(), createdAt: z.date(),
    idleExpiresAt: z.date(), absoluteExpiresAt: z.date(), revokedAt: z.date().nullable(),
  }),
}) satisfies z.ZodType<AuthenticationEvidence>;

export function isAccessProof(value: unknown): value is Uint8Array {
  return value instanceof Uint8Array && value.byteLength === 32;
}

function authenticated(userId: string): AuthenticationDecision {
  return { authenticated: true, subject: Object.freeze({ userId }) };
}

async function dependency<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch {
    throw new AuthenticationUnavailable();
  }
}

function timestamp(now: () => Date) {
  try {
    const at = now();
    if (at instanceof Date && Number.isFinite(at.getTime())) return new Date(at);
  } catch {
  }
  throw new AuthenticationUnavailable();
}

async function verifiedAccount(verify: CredentialVerifier) {
  const result = accountSchema.safeParse(await dependency(verify));
  return result.success ? result.data : null;
}

export async function authenticateCredentials(verify: CredentialVerifier): Promise<AuthenticationDecision> {
  const account = await verifiedAccount(verify);
  if (!account) return { authenticated: false, reason: "invalid_credentials" };
  const reason = accountIneligibility(account.status);
  return reason ? { authenticated: false, reason } : authenticated(account.id);
}

export async function authenticateSession(
  proof: unknown, resolve: SessionResolver, now: () => Date = () => new Date(),
): Promise<AuthenticationDecision> {
  if (!isAccessProof(proof)) return { authenticated: false, reason: "invalid_session_proof" };
  const result = evidence.safeParse(await dependency(() => resolve(new Uint8Array(proof))));
  if (!result.success) return { authenticated: false, reason: "invalid_session_proof" };
  const { account, session } = result.data;
  const reason = sessionIneligibility(account, session, timestamp(now));
  return reason ? { authenticated: false, reason } : authenticated(account.id);
}

export function createSessionLifecycle(store: SessionStore, now: () => Date = () => new Date()) {
  const deadlines = z.object({ idleExpiresAt: z.date(), absoluteExpiresAt: z.date() });
  const id = z.uuid();
  return {
    async create(
      verify: CredentialVerifier, expires: Pick<Session, "idleExpiresAt" | "absoluteExpiresAt">,
    ): Promise<AuthenticationDecision> {
      const account = await verifiedAccount(verify);
      if (!account) return { authenticated: false, reason: "invalid_credentials" };
      const bounds = deadlines.safeParse(expires);
      if (!bounds.success) return { authenticated: false, reason: "invalid_session_proof" };
      const createdAt = timestamp(now);
      const session: Session = {
        userId: account.id, credentialVersion: account.credentialVersion, createdAt,
        idleExpiresAt: new Date(bounds.data.idleExpiresAt),
        absoluteExpiresAt: new Date(bounds.data.absoluteExpiresAt), revokedAt: null,
      };
      const reason = sessionIneligibility(account, session, createdAt);
      if (reason) return { authenticated: false, reason };
      return await dependency(() => store.create(session)) === true
        ? authenticated(account.id) : { authenticated: false, reason: "session_invalidated" };
    },
    validate: (proof: unknown) => authenticateSession(proof, candidate => store.resolve(candidate), now),
    async revoke(sessionId: string): Promise<boolean> {
      return id.safeParse(sessionId).success && await dependency(() => store.revoke(sessionId, timestamp(now))) === true;
    },
    async invalidateAll(userId: string, cause: "account" | "credential_change"): Promise<boolean> {
      return id.safeParse(userId).success && (cause === "account" || cause === "credential_change")
        && await dependency(() => store.invalidateAll(userId, cause, timestamp(now))) === true;
    },
  };
}
