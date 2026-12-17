export type AccountStatus = "pending" | "active" | "suspended" | "deactivated";

export interface Account {
  readonly id: string;
  readonly status: AccountStatus;
  readonly credentialVersion: bigint;
}

export interface PrivateProfile {
  readonly userId: string;
  readonly displayName: string;
  readonly phone: string | null;
  readonly bio: string | null;
  readonly locality: string | null;
  readonly accountKind: "individual" | "organization";
}

export interface Session {
  readonly userId: string;
  readonly credentialVersion: bigint;
  readonly createdAt: Date;
  readonly idleExpiresAt: Date;
  readonly absoluteExpiresAt: Date;
  readonly revokedAt: Date | null;
}

export function isSessionCurrent(account: Account, session: Session, now: Date): boolean {
  return account.status === "active"
    && account.id === session.userId
    && account.credentialVersion > 0n
    && account.credentialVersion === session.credentialVersion
    && session.revokedAt === null
    && session.createdAt <= now
    && now < session.idleExpiresAt
    && session.idleExpiresAt <= session.absoluteExpiresAt;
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

export function bindPermissionCheck(repository: PermissionRepository, permission: string) {
  if (typeof permission !== "string" || !/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/.test(permission)) {
    throw new TypeError("Invalid permission code");
  }

  return async (proof: unknown): Promise<boolean> => {
    if (!(proof instanceof Uint8Array) || proof.byteLength !== 32) return false;
    try {
      return await repository.hasPermission(proof, permission) === true;
    } catch {
      // Fail closed without propagating database messages, proof or parameter values.
      throw new PermissionCheckUnavailable();
    }
  };
}
