import assert from "node:assert/strict";
import test from "node:test";
import { PlatformError } from "../lib/platform/errors";
import {
  canReviewGlobalSalesWithdrawals,
  resolveRequestedSalesAgent,
  salesHistoryPagination,
} from "./sales-history-access";
import {
  ListSalesBookingIntentsQueryParams,
  ListSalesBookingsQueryParams,
} from "@workspace/api-zod";

test("Agents cannot use an agentId filter to access another Agent's history", () => {
  const ownAgentId = "agent-own";
  assert.equal(resolveRequestedSalesAgent(ownAgentId, ownAgentId, "own history only"), ownAgentId);
  assert.throws(
    () => resolveRequestedSalesAgent("agent-other", ownAgentId, "own history only"),
    (error: unknown) => error instanceof PlatformError && error.status === 403,
  );
});

test("Team-scoped history accepts an authorized Agent and rejects an outside Agent", () => {
  const teamAgentId = "team-agent";
  assert.equal(resolveRequestedSalesAgent(teamAgentId, teamAgentId, "team scope only"), teamAgentId);
  assert.throws(
    () => resolveRequestedSalesAgent("other-team-agent", teamAgentId, "team scope only"),
    (error: unknown) => error instanceof PlatformError && error.status === 403,
  );
  assert.throws(
    () => resolveRequestedSalesAgent("unknown-agent", undefined, "team scope only"),
    (error: unknown) => error instanceof PlatformError && error.status === 403,
  );
});

test("Only Finance and Super Admin roles can review global withdrawals", () => {
  assert.equal(canReviewGlobalSalesWithdrawals([{ role: "finance", scope: "*" }]), true);
  assert.equal(canReviewGlobalSalesWithdrawals([{ role: "super-administrator", scope: "*" }]), true);
  assert.equal(canReviewGlobalSalesWithdrawals([{ role: "finance", scope: "team-1" }]), false);
  assert.equal(canReviewGlobalSalesWithdrawals([{ role: "team-head", scope: "*" }]), false);
  assert.equal(canReviewGlobalSalesWithdrawals([{ role: "sales-agent", scope: "*" }]), false);
  assert.equal(canReviewGlobalSalesWithdrawals([]), false);
});

test("Sales exports use no pagination while history pages retain their requested bounds", () => {
  assert.equal(salesHistoryPagination(), undefined);
  assert.deepEqual(salesHistoryPagination({ page: 4, pageSize: 1 }), { limit: 1, offset: 3 });
});

test("Booking history search is bounded to 120 characters on both lists", () => {
  for (const schema of [ListSalesBookingIntentsQueryParams, ListSalesBookingsQueryParams]) {
    assert.equal(schema.safeParse({ search: "x".repeat(120) }).success, true);
    assert.equal(schema.safeParse({ search: "x".repeat(121) }).success, false);
  }
});
