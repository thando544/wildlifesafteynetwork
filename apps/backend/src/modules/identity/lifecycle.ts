import { z } from "zod";

export const accountSchema = z.object({
  id: z.uuid(),
  status: z.enum(["pending", "active", "suspended", "disabled", "deactivated"]),
  credentialVersion: z.bigint().positive(),
});

export type Account = Readonly<z.infer<typeof accountSchema>>;
export type AccountStatus = Account["status"];

export interface Session {
  readonly userId: string;
  readonly credentialVersion: bigint;
  readonly createdAt: Date;
  readonly idleExpiresAt: Date;
  readonly absoluteExpiresAt: Date;
  readonly revokedAt: Date | null;
}

const transitions: Record<AccountStatus, readonly AccountStatus[]> = {
  pending: ["active", "disabled", "deactivated"],
  active: ["suspended", "disabled", "deactivated"],
  suspended: ["active", "disabled", "deactivated"],
  disabled: ["deactivated"],
  deactivated: [],
};

export function transitionAccount(account: Account, next: AccountStatus): Account {
  const current = accountSchema.safeParse(account);
  if (!current.success || !transitions[current.data.status].includes(next)) {
    throw new TypeError("Invalid account transition");
  }
  return Object.freeze({
    id: current.data.id, status: next, credentialVersion: current.data.credentialVersion + 1n,
  });
}

export function accountIneligibility(status: AccountStatus) {
  switch (status) {
    case "active": return null;
    case "suspended": return "account_suspended";
    case "disabled": return "account_disabled";
    default: return "account_ineligible";
  }
}

export function sessionIneligibility(account: Account, session: Session, now: Date) {
  const blocked = accountIneligibility(account.status);
  if (blocked) return blocked;
  if (!account.id || account.id !== session.userId
      || typeof account.credentialVersion !== "bigint" || account.credentialVersion <= 0n
      || typeof session.credentialVersion !== "bigint" || session.credentialVersion <= 0n) {
    return "invalid_session_proof";
  }
  const { createdAt, idleExpiresAt, absoluteExpiresAt } = session;
  if (!(now instanceof Date && createdAt instanceof Date && idleExpiresAt instanceof Date
      && absoluteExpiresAt instanceof Date && createdAt <= now && createdAt < idleExpiresAt
      && idleExpiresAt <= absoluteExpiresAt)) return "invalid_session_proof";
  if (session.revokedAt !== null) return "session_revoked";
  if (account.credentialVersion !== session.credentialVersion) return "session_invalidated";
  if (now >= idleExpiresAt || now >= absoluteExpiresAt) return "session_expired";
  return null;
}

export function isSessionCurrent(account: Account, session: Session, now: Date): boolean {
  return sessionIneligibility(account, session, now) === null;
}
