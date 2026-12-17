import { isAccessProof } from "./authentication.js";

export {
  accountIneligibility, isSessionCurrent, sessionIneligibility, transitionAccount,
  type Account, type AccountStatus, type Session,
} from "./lifecycle.js";
export {
  authenticateCredentials, authenticateSession, AuthenticationUnavailable, createSessionLifecycle, isAccessProof,
  publicAuthenticationStatus,
  type AuthenticationDecision, type AuthenticationEvidence, type AuthenticationSubject,
  type CredentialVerifier, type SessionResolver, type SessionStore,
} from "./authentication.js";

export interface PrivateProfile {
  readonly userId: string;
  readonly displayName: string;
  readonly phone: string | null;
  readonly bio: string | null;
  readonly locality: string | null;
  readonly accountKind: "individual" | "organization";
}

export interface PermissionRepository {
  hasPermission(proof: Uint8Array, permission: string): Promise<boolean>;
}

export class PermissionCheckUnavailable extends Error {
  constructor() {
    super("Permission check unavailable");
    this.name = "PermissionCheckUnavailable";
  }
}

export function isPermissionCode(value: unknown): value is string {
  return typeof value === "string" && /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/.test(value);
}

export function bindPermissionCheck(repository: PermissionRepository, permission: string) {
  if (!isPermissionCode(permission)) throw new TypeError("Invalid permission code");

  return async (proof: unknown): Promise<boolean> => {
    if (!isAccessProof(proof)) return false;
    try {
      return await repository.hasPermission(proof, permission) === true;
    } catch {
      throw new PermissionCheckUnavailable();
    }
  };
}
