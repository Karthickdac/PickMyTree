import { PlatformError } from "../lib/platform/errors";

export function resolveRequestedSalesAgent(
  requestedAgentId: string | undefined,
  eligibleAgentId: string | undefined,
  forbiddenMessage: string,
): string | undefined {
  if (!requestedAgentId) return undefined;
  if (eligibleAgentId !== requestedAgentId) throw new PlatformError(403, forbiddenMessage);
  return requestedAgentId;
}

export function canReviewGlobalSalesWithdrawals(grants: { role: string; scope: string }[]): boolean {
  return grants.some((grant) =>
    grant.scope === "*" && (grant.role === "super-administrator" || grant.role === "finance"),
  );
}

export function salesHistoryPagination(query?: { page: number; pageSize: number }) {
  return query
    ? { limit: query.pageSize, offset: (query.page - 1) * query.pageSize }
    : undefined;
}
