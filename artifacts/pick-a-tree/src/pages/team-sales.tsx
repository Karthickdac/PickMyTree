import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, BadgeIndianRupee, Copy, Loader2, ShieldCheck, Users } from "lucide-react";
import {
  getGetMeQueryKey, getGetSalesCommissionQueryKey, getGetSalesDashboardQueryKey, getListAdminSalesWithdrawalsQueryKey, getListSalesTeamCommissionsQueryKey,
  getListAccessUsersQueryKey, getListSalesBookingIntentsQueryKey, getListSalesBookingsQueryKey, getListSalesWithdrawalsQueryKey, getListSalesTeamsQueryKey,
  useAddSalesAgent, useClaimSalesAgentInvite, useCreateSalesAgentInvite, useCreateSalesBookingIntent, useCreateSalesTeam, useDecideSalesWithdrawal,
  useGetAdoptionCheckout, getGetAdoptionCheckoutQueryKey, useGetMe, useGetSalesCommission,
  useGetSalesDashboard, useGetSalesSettings, useListAdminSalesWithdrawals, useListAccessUsers,
  useListSalesBookingIntents, useListSalesBookings, useListSalesHistoryAgents, getListSalesHistoryAgentsQueryKey,
  useListSalesTeamCommissions, useListSalesWithdrawals, useListPublicTrees,
  useRequestSalesWithdrawal, useUpdateSalesAgent, useUpdateSalesSettings, useUpdateSalesTeam,
  type SalesHistoryAgent, type SalesTeam, type SalesWithdrawal,
  type ListSalesBookingIntentsParams, type ListSalesBookingsParams, type GetSalesCommissionParams,
  type ListSalesWithdrawalsParams, type ListAdminSalesWithdrawalsParams,
} from "@workspace/api-client-react";
import { AppHeading, AppShell, type NavItem } from "@/components/app-shell";
import { EmptyState, ErrorState } from "@/components/site/bits";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Form } from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";
import { basePath, errorMessage, formatDate, formatPaise, useSeo } from "@/lib/brand";
import { trackCommissionReversal, trackEvent } from "@/lib/analytics";

const NAV: NavItem[] = [
  { href: "/workspace", label: "Workspace", icon: Users },
  { href: "/manage/sales", label: "Sales & commissions", icon: BadgeIndianRupee },
];
const control = "w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground";
const primary = "inline-flex items-center justify-center gap-2 rounded-full bg-emerald px-5 py-2.5 text-sm font-semibold text-ivory disabled:opacity-50";
const secondary = "inline-flex items-center justify-center gap-2 rounded-full border border-emerald px-4 py-2 text-sm font-semibold text-emerald disabled:opacity-50";

function Card({ title, children }: { title: string; children: ReactNode }) {
  return <section className="rounded-2xl border border-border bg-card p-5 md:p-6"><h2 className="font-display text-xl text-emerald">{title}</h2><div className="mt-4">{children}</div></section>;
}

type HistoryFiltersState = { page: number; pageSize: number; from: string; to: string; status: string; agentId: string };
type AgentOption = SalesHistoryAgent;
const emptyHistoryFilters: HistoryFiltersState = { page: 1, pageSize: 25, from: "", to: "", status: "", agentId: "" };

function HistoryFilters({ filters, onChange, statuses, agents, prefix }: {
  filters: HistoryFiltersState;
  onChange: (patch: Partial<HistoryFiltersState>) => void;
  statuses: { value: string; label: string }[];
  agents?: AgentOption[];
  prefix: string;
}) {
  return <div className="mb-4 grid gap-3 rounded-xl bg-secondary/30 p-3 sm:grid-cols-2 xl:grid-cols-4" data-testid={`${prefix}-filters`}>
    <label className="grid gap-1 text-xs font-medium text-muted-foreground">From date
      <input className={control} type="date" value={filters.from} onChange={(event) => onChange({ from: event.target.value })} data-testid={`${prefix}-from`} />
    </label>
    <label className="grid gap-1 text-xs font-medium text-muted-foreground">To date
      <input className={control} type="date" value={filters.to} onChange={(event) => onChange({ to: event.target.value })} data-testid={`${prefix}-to`} />
    </label>
    <label className="grid gap-1 text-xs font-medium text-muted-foreground">Status
      <select className={control} value={filters.status} onChange={(event) => onChange({ status: event.target.value })} data-testid={`${prefix}-status`}>
        <option value="">Any status</option>{statuses.map((status) => <option value={status.value} key={status.value}>{status.label}</option>)}
      </select>
    </label>
    {agents && agents.length > 0 && <label className="grid gap-1 text-xs font-medium text-muted-foreground">Agent
      <select className={control} value={filters.agentId} onChange={(event) => onChange({ agentId: event.target.value })} data-testid={`${prefix}-agent`}>
        <option value="">All Agents</option>{agents.map((agent) => <option value={agent.id} key={agent.id}>{agent.displayName}</option>)}
      </select>
    </label>}
  </div>;
}

function HistoryPagination({ page, pageSize, total, onPage, prefix }: {
  page: number; pageSize: number; total: number; onPage: (page: number) => void; prefix: string;
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  return <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-xs text-muted-foreground" data-testid={`${prefix}-pagination`}>
    <span>{total} results · Page {page} of {pageCount}</span>
    <div className="flex gap-2">
      <button type="button" className={secondary} disabled={page <= 1} onClick={() => onPage(page - 1)} data-testid={`${prefix}-previous`}>Previous</button>
      <button type="button" className={secondary} disabled={page >= pageCount} onClick={() => onPage(page + 1)} data-testid={`${prefix}-next`}>Next</button>
    </div>
  </div>;
}

function applyHistoryFilterChange(setFilters: (value: React.SetStateAction<HistoryFiltersState>) => void, patch: Partial<HistoryFiltersState>) {
  setFilters((current) => ({ ...current, ...patch, page: 1 }));
}

function historyQuery(filters: HistoryFiltersState) {
  return {
    page: filters.page, pageSize: filters.pageSize,
    from: filters.from || undefined, to: filters.to || undefined,
    status: filters.status || undefined, agentId: filters.agentId || undefined,
  };
}

function useHistoryAgents(teamId?: string) {
  const params = teamId ? { teamId } : undefined;
  const { data } = useListSalesHistoryAgents(params, { query: { queryKey: getListSalesHistoryAgentsQueryKey(params) } });
  return data ?? [];
}

function SuperAdminControls({ onSaved, activeAgentIds, teamHeadIds, allowBootstrapHead }: {
  onSaved: () => void;
  activeAgentIds: Set<string>;
  teamHeadIds: Set<string>;
  allowBootstrapHead: boolean;
}) {
  const { toast } = useToast();
  const currentSettings = useGetSalesSettings();
  const [personSearch, setPersonSearch] = useState("");
  const peopleParams = { page: 1, search: personSearch.trim() || undefined };
  const people = useListAccessUsers(peopleParams, { query: { enabled: true, queryKey: getListAccessUsersQueryKey(peopleParams) } });
  const createTeam = useCreateSalesTeam(), updateSettings = useUpdateSalesSettings();
  const teamForm = useForm({ defaultValues: { name: "", teamHeadId: "", ratePercent: 5, reason: "" } });
  const settingsForm = useForm({ defaultValues: { minimumRupees: 500, availabilityDays: 7, reason: "" } });
  const resetSettings = settingsForm.reset;
  useEffect(() => {
    if (currentSettings.data?.configured) resetSettings({
      minimumRupees: (currentSettings.data.minimumWithdrawalPaise ?? 50000) / 100,
      availabilityDays: currentSettings.data.availabilityDays ?? 7, reason: "",
    });
  }, [currentSettings.data, resetSettings]);
  const submitTeam = teamForm.handleSubmit((values) => createTeam.mutate({
    data: { name: values.name.trim(), teamHeadId: values.teamHeadId, commissionRateBps: Math.round(values.ratePercent * 100), reason: values.reason.trim() },
  }, {
    onSuccess: () => { toast({ title: allowBootstrapHead ? "First Team Head created" : "Agent promoted to Team Head" }); teamForm.reset(); onSaved(); },
    onError: (error) => toast({ title: "Could not create Team Head", description: errorMessage(error), variant: "destructive" }),
  }));
  const submitSettings = settingsForm.handleSubmit((values) => updateSettings.mutate({
    data: { minimumWithdrawalPaise: Math.round(values.minimumRupees * 100), availabilityDays: values.availabilityDays, reason: values.reason.trim() },
  }, {
    onSuccess: () => { toast({ title: "Withdrawal rules saved" }); settingsForm.reset(values); onSaved(); },
    onError: (error) => toast({ title: "Could not save withdrawal rules", description: errorMessage(error), variant: "destructive" }),
  }));
  const eligibleHeads = (people.data?.items ?? []).filter((person) =>
    !teamHeadIds.has(person.id) && (allowBootstrapHead
      ? !person.grants.some((grant) => grant.role === "super-administrator")
      : activeAgentIds.has(person.id)));
  const bootstrapCopy = allowBootstrapHead
    ? "This is the one-time first-team setup. After setup, only an active Agent can be promoted to Team Head."
    : "Promotion creates a new team and keeps the person’s current Agent membership and commission history.";
  return <div className="grid gap-5 xl:grid-cols-2">
    <Card title={allowBootstrapHead ? "Set up the first Team Head" : "Promote an Agent to Team Head"}>
      <Form {...teamForm}><form onSubmit={submitTeam} className="space-y-3">
        <FormField label="Team name"><Input {...teamForm.register("name", { required: true, minLength: 2, maxLength: 120 })} data-testid="input-sales-team-name" /></FormField>
        <FormField label={allowBootstrapHead ? "Find a signed-in user" : "Find an active Agent"}>
          <Input value={personSearch} onChange={(event) => setPersonSearch(event.target.value)} placeholder="Search by name" data-testid="input-team-head-search" />
          <select className={control} {...teamForm.register("teamHeadId", { required: true })} data-testid="select-sales-team-head">
            <option value="">Choose {allowBootstrapHead ? "a user" : "an active Agent"}</option>
            {eligibleHeads.map((person) => <option key={person.id} value={person.id}>{person.displayName}</option>)}
          </select>
          <p className="text-xs text-muted-foreground">{bootstrapCopy}</p>
        </FormField>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Commission pool (%)"><Input type="number" min="0" max="100" step="0.01" {...teamForm.register("ratePercent", { valueAsNumber: true, min: 0, max: 100 })} data-testid="input-sales-team-rate" /></FormField>
          <FormField label="Reason for access"><Input {...teamForm.register("reason", { required: true, minLength: 10, maxLength: 1000 })} data-testid="input-sales-team-reason" /></FormField>
        </div>
        <button type="submit" disabled={createTeam.isPending || people.isLoading || eligibleHeads.length === 0} className={primary} data-testid="button-create-sales-team">
          {createTeam.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{allowBootstrapHead ? "Create first team" : "Promote and create team"}</button>
        {eligibleHeads.length === 0 && !people.isLoading && <p className="text-xs text-muted-foreground">{allowBootstrapHead ? "No eligible signed-in user was found." : "Search for a person who is already an active Agent."}</p>}
        {people.isError && <p className="text-sm text-destructive">{errorMessage(people.error)}</p>}
      </form></Form>
    </Card>
    <Card title="Withdrawal rules">
      <Form {...settingsForm}><form onSubmit={submitSettings} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Minimum withdrawal (₹)"><Input type="number" min="1" step="1" {...settingsForm.register("minimumRupees", { valueAsNumber: true, min: 1 })} data-testid="input-withdrawal-minimum" /></FormField>
          <FormField label="Days before funds are available"><Input type="number" min="0" max="365" {...settingsForm.register("availabilityDays", { valueAsNumber: true, min: 0, max: 365 })} data-testid="input-withdrawal-days" /></FormField>
        </div>
        <FormField label="Reason for rule change"><Input {...settingsForm.register("reason", { required: true, minLength: 10, maxLength: 1000 })} data-testid="input-withdrawal-reason" /></FormField>
        <button type="submit" disabled={updateSettings.isPending} className={primary} data-testid="button-save-withdrawal-rules">
          {updateSettings.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Save withdrawal rules</button>
      </form></Form>
    </Card>
  </div>;
}

function FormField({ label, children }: { label: string; children: ReactNode }) {
  return <div className="space-y-1.5"><Label>{label}</Label>{children}</div>;
}

function TeamCard({ team, onSaved, canManageTeamSettings, canManageAgents, canAddExistingAgents, existingAgentIds }: {
  team: SalesTeam;
  onSaved: () => void;
  canManageTeamSettings: boolean;
  canManageAgents: boolean;
  canAddExistingAgents: boolean;
  existingAgentIds: Set<string>;
}) {
  const { toast } = useToast();
  const updateTeam = useUpdateSalesTeam(), addAgent = useAddSalesAgent(), updateAgent = useUpdateSalesAgent();
  const [personSearch, setPersonSearch] = useState("");
  const peopleParams = { page: 1, search: personSearch.trim() || undefined };
  const people = useListAccessUsers(peopleParams, {
    query: { enabled: canAddExistingAgents, queryKey: getListAccessUsersQueryKey(peopleParams) },
  });
  const teamForm = useForm({ defaultValues: { ratePercent: team.commissionRateBps / 100, status: team.status, reason: "" } });
  const agentForm = useForm({ defaultValues: { userId: "", sharePercent: 30, reason: "" } });
  const submitTeam = teamForm.handleSubmit((values) => updateTeam.mutate({
    teamId: team.id,
    data: { commissionRateBps: Math.round(values.ratePercent * 100), status: values.status as "active" | "suspended", reason: values.reason.trim() },
  }, {
    onSuccess: () => { toast({ title: "Team settings updated" }); teamForm.reset({ ...values, reason: "" }); onSaved(); },
    onError: (error) => toast({ title: "Could not update team", description: errorMessage(error), variant: "destructive" }),
  }));
  const submitAgent = agentForm.handleSubmit((values) => addAgent.mutate({
    teamId: team.id,
    data: { userId: values.userId.trim(), shareBps: Math.round(values.sharePercent * 100), reason: values.reason.trim() },
  }, {
    onSuccess: () => { toast({ title: "Agent added to team" }); agentForm.reset({ userId: "", sharePercent: 30, reason: "" }); onSaved(); },
    onError: (error) => toast({ title: "Could not add Agent", description: errorMessage(error), variant: "destructive" }),
  }));
  const eligibleAgents = (people.data?.items ?? []).filter((person) => !existingAgentIds.has(person.id) && person.id !== team.teamHeadId);
  return <Card title={team.name}>
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span>Team Head: <strong>{team.teamHeadName}</strong></span>
      <span className={`rounded-full px-3 py-1 text-xs ${team.status === "active" ? "bg-leaf/15 text-emerald" : "bg-destructive/10 text-destructive"}`}>{team.status}</span>
    </div>
    {team.agents.length > 0 && <div className="mt-4 space-y-2">
      {team.agents.map((agent) => <AgentRow key={agent.id} agent={agent} updateAgent={updateAgent} onSaved={onSaved} canManage={canManageAgents} />)}
    </div>}
    {canManageAgents && <AgentInvitePanel teamId={team.id} onSaved={onSaved} />}
    {canAddExistingAgents && <Form {...agentForm}><form onSubmit={submitAgent} className="mt-5 grid gap-3 rounded-xl bg-secondary/40 p-4 sm:grid-cols-2">
      <FormField label="Find an existing user"><Input value={personSearch} onChange={(event) => setPersonSearch(event.target.value)} placeholder="Search by name" data-testid={`input-agent-search-${team.id}`} /></FormField>
      <FormField label="User to promote to Agent">
        <select className={control} {...agentForm.register("userId", { required: true })} data-testid={`select-agent-user-${team.id}`}>
          <option value="">Choose a person</option>
          {eligibleAgents.map((person) => <option key={person.id} value={person.id}>{person.displayName}</option>)}
        </select>
      </FormField>
      <FormField label="Agent share of team pool (%)"><Input type="number" min="0" max="100" step="0.01" {...agentForm.register("sharePercent", { valueAsNumber: true, min: 0, max: 100 })} data-testid={`input-agent-share-${team.id}`} /></FormField>
      <div className="sm:col-span-2"><FormField label="Reason"><Input {...agentForm.register("reason", { required: true, minLength: 10, maxLength: 1000 })} data-testid={`input-agent-reason-${team.id}`} /></FormField></div>
      <p className="text-xs text-muted-foreground sm:col-span-2">Only Super Admins can promote signed-in users. Team Heads can invite new Agents to their own team.</p>
      <button type="submit" disabled={addAgent.isPending || people.isLoading || team.status !== "active" || eligibleAgents.length === 0} className={`${secondary} sm:col-span-2`} data-testid={`button-add-agent-${team.id}`}>
        {addAgent.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Add Agent</button>
      {people.isError && <p className="text-sm text-destructive sm:col-span-2">{errorMessage(people.error)}</p>}
      {!people.isLoading && !people.isError && eligibleAgents.length === 0 && <p className="text-xs text-muted-foreground sm:col-span-2">No unassigned signed-in users match this search.</p>}
    </form></Form>}
    {canManageTeamSettings && <Form {...teamForm}><form onSubmit={submitTeam} className="mt-5 grid gap-3 border-t border-border pt-4 sm:grid-cols-3">
      <FormField label="Commission pool (%)"><Input type="number" min="0" max="100" step="0.01" {...teamForm.register("ratePercent", { valueAsNumber: true, min: 0, max: 100 })} data-testid={`input-team-rate-${team.id}`} /></FormField>
      <FormField label="Team status"><select className={control} {...teamForm.register("status")} data-testid={`select-team-status-${team.id}`}><option value="active">Active</option><option value="suspended">Suspended</option></select></FormField>
      <FormField label="Reason"><Input {...teamForm.register("reason", { required: true, minLength: 10, maxLength: 1000 })} data-testid={`input-team-update-reason-${team.id}`} /></FormField>
      <button type="submit" disabled={updateTeam.isPending} className={`${secondary} sm:col-span-3`} data-testid={`button-update-team-${team.id}`}>
        {updateTeam.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Save team settings</button>
    </form></Form>}
  </Card>;
}

function AgentInvitePanel({ teamId, onSaved }: { teamId: string; onSaved: () => void }) {
  const { toast } = useToast();
  const createInvite = useCreateSalesAgentInvite();
  const [inviteUrl, setInviteUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const form = useForm({ defaultValues: { sharePercent: 30, reason: "" } });
  const submit = form.handleSubmit((values) => createInvite.mutate({
    teamId,
    data: { shareBps: Math.round(values.sharePercent * 100), reason: values.reason.trim() },
  }, {
    onSuccess: (result) => {
      setInviteUrl(new URL(`${basePath}${result.inviteUrl}`, window.location.origin).toString());
      setCopied(false);
      toast({ title: "Agent invitation created", description: "Share it with the intended Agent. It expires in seven days." });
      form.reset({ sharePercent: 30, reason: "" });
      onSaved();
    },
    onError: (error) => toast({ title: "Could not create invitation", description: errorMessage(error), variant: "destructive" }),
  }));
  return <div className="mt-5 rounded-xl bg-secondary/40 p-4">
    <p className="mb-3 text-sm font-semibold text-emerald">Invite a new Agent</p>
    <Form {...form}><form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <FormField label="Agent share of team pool (%)"><Input type="number" min="0" max="100" step="0.01" {...form.register("sharePercent", { valueAsNumber: true, min: 0, max: 100 })} data-testid={`input-agent-invite-share-${teamId}`} /></FormField>
      <FormField label="Reason"><Input {...form.register("reason", { required: true, minLength: 10, maxLength: 1000 })} data-testid={`input-agent-invite-reason-${teamId}`} /></FormField>
      <p className="text-xs text-muted-foreground sm:col-span-2">The Agent opens the private link, signs in with mobile OTP and claims the team membership. The link expires after seven days.</p>
      <button type="submit" disabled={createInvite.isPending || teamId.length === 0} className={`${secondary} sm:col-span-2`} data-testid={`button-create-agent-invite-${teamId}`}>
        {createInvite.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Create Agent invitation</button>
    </form></Form>
    {inviteUrl && <div className="mt-3 rounded-lg border border-leaf/30 bg-background p-3" data-testid={`panel-agent-invite-${teamId}`}>
      <a href={inviteUrl} className="block break-all text-xs text-emerald underline" data-testid={`link-agent-invite-${teamId}`}>{inviteUrl}</a>
      <button type="button" className={`${secondary} mt-2`} onClick={async () => { await navigator.clipboard.writeText(inviteUrl); setCopied(true); }} data-testid={`button-copy-agent-invite-${teamId}`}>
        <Copy className="h-4 w-4" />{copied ? "Copied" : "Copy invitation link"}</button>
    </div>}
  </div>;
}

function AgentRow({ agent, updateAgent, onSaved, canManage }: {
  agent: SalesTeam["agents"][number];
  updateAgent: ReturnType<typeof useUpdateSalesAgent>; onSaved: () => void; canManage: boolean;
}) {
  const { toast } = useToast();
  const form = useForm({ defaultValues: { sharePercent: agent.shareBps / 100, status: agent.status, reason: "" } });
  const save = form.handleSubmit((values) => updateAgent.mutate({
    agentId: agent.id, data: { shareBps: Math.round(values.sharePercent * 100), status: values.status as "active" | "suspended", reason: values.reason.trim() },
  }, {
    onSuccess: () => { toast({ title: "Agent settings saved" }); form.reset({ ...values, reason: "" }); onSaved(); },
    onError: (error) => toast({ title: "Could not update Agent", description: errorMessage(error), variant: "destructive" }),
  }));
  return <div className="rounded-xl border border-border p-3" data-testid={`row-sales-agent-${agent.id}`}>
    <div className="mb-3 min-w-0"><p className="truncate text-sm font-semibold text-emerald">{agent.displayName}</p><p className="truncate font-mono text-[10px] text-muted-foreground">{agent.userId}</p></div>
    {canManage ? <Form {...form}><form onSubmit={save} className="grid gap-2 sm:grid-cols-[110px_130px_1fr_auto] sm:items-end">
      <FormField label="Pool share %"><Input type="number" min="0" max="100" step="0.01" {...form.register("sharePercent", { valueAsNumber: true, min: 0, max: 100 })} data-testid={`input-agent-share-edit-${agent.id}`} /></FormField>
      <FormField label="Status"><select className={control} {...form.register("status")} data-testid={`select-agent-status-${agent.id}`}><option value="active">Active</option><option value="suspended">Suspended</option></select></FormField>
      <FormField label="Reason"><Input {...form.register("reason", { required: true, minLength: 10, maxLength: 1000 })} data-testid={`input-agent-update-reason-${agent.id}`} /></FormField>
      <button type="submit" disabled={updateAgent.isPending} className={secondary} data-testid={`button-update-agent-${agent.id}`}>Save</button>
    </form></Form> : <p className="text-xs text-muted-foreground">{(agent.shareBps / 100).toFixed(2)}% of pool · {agent.status}</p>}
  </div>;
}

function AgentBookingPanel({ onSaved, active }: { onSaved: () => void; active: boolean }) {
  const [createdLink, setCreatedLink] = useState("");
  const { toast } = useToast();
  const form = useForm({ defaultValues: { treeId: "", offerId: "" } });
  const treeId = form.watch("treeId"), offerId = form.watch("offerId");
  const treesQuery = useListPublicTrees({});
  const checkout = useGetAdoptionCheckout(treeId, { query: { enabled: !!treeId, queryKey: getGetAdoptionCheckoutQueryKey(treeId) } });
  const create = useCreateSalesBookingIntent();
  const trees = treesQuery.data ?? [];
  const offers = checkout.data?.offers ?? [];
  const [copied, setCopied] = useState(false);
  const submit = form.handleSubmit(({ treeId: selectedTree, offerId: selectedOffer }) => {
    setCreatedLink(""); setCopied(false);
    create.mutate({ data: { treeId: selectedTree, offerId: selectedOffer } }, {
      onSuccess: (result) => {
        const link = new URL(`${basePath}${result.checkoutUrl}`, window.location.origin).toString();
        setCreatedLink(link); onSaved();
        const paymentMode = checkout.data?.payment.mode;
        if (paymentMode === "live" || paymentMode === "test") {
          trackEvent("agent_sales_link_created", { payment_mode: paymentMode });
        }
      },
      onError: (error) => toast({ title: "Could not create booking link", description: errorMessage(error), variant: "destructive" }),
    });
  });
  return <Card title="Book for a customer">
    <p className="mb-4 text-sm text-muted-foreground">Choose an approved plan and share the private checkout link. The customer signs in, reviews the agreement and pays directly. The link expires after seven days.</p>
    {!active && <p className="mb-4 rounded-xl border border-harvest/40 bg-harvest/10 p-3 text-xs text-soil">This Agent membership or team is inactive. Booking links are disabled; your past commission history remains available.</p>}
    {checkout.data?.payment.mode === "test" && <p className="mb-4 rounded-xl border border-harvest/40 bg-harvest/10 p-3 text-xs text-soil" data-testid="sales-link-test-note">Test Mode links let you verify customer consent and checkout. Test payments never create commissions.</p>}
    {!checkout.data?.payment.acceptingPayments && <p className="mb-4 rounded-xl border border-harvest/40 bg-harvest/10 p-3 text-xs text-soil" data-testid="sales-link-payment-gate">Booking links are unavailable until customer checkout is enabled.</p>}
    <Form {...form}><form onSubmit={submit} className="space-y-3">
      <FormField label="Tree"><select className={control} disabled={!active} {...form.register("treeId", { required: true })} onChange={(event) => { form.setValue("treeId", event.target.value); form.setValue("offerId", ""); setCreatedLink(""); }} data-testid="select-sales-tree"><option value="">Choose a listed tree</option>{trees.map((tree) => <option value={tree.id} key={tree.id}>{tree.name} · {tree.farmName}</option>)}</select></FormField>
      <FormField label="Approved scheme"><select className={control} {...form.register("offerId", { required: true })} disabled={!active || !treeId || checkout.isLoading} data-testid="select-sales-offer"><option value="">Choose a current plan</option>{offers.map((offer) => <option value={offer.id} key={offer.id}>{offer.name}</option>)}</select></FormField>
      <button type="submit" disabled={!active || !treeId || !offerId || create.isPending || !checkout.data?.payment.acceptingPayments} className={primary} data-testid="button-create-sales-link">
        {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Create customer checkout link</button>
    </form></Form>
    {createdLink && <div className="mt-4 rounded-xl border border-leaf/40 bg-leaf/5 p-4" data-testid="panel-sales-link">
      <p className="text-sm font-semibold text-emerald">Customer checkout link created</p>
      <a className="mt-2 block break-all text-xs text-emerald underline" href={createdLink} target="_blank" rel="noreferrer" data-testid="link-sales-checkout">{createdLink}</a>
      <button type="button" className={`${secondary} mt-3`} onClick={async () => { await navigator.clipboard.writeText(createdLink); setCopied(true); }} data-testid="button-copy-sales-link"><Copy className="h-4 w-4" />{copied ? "Copied" : "Copy link"}</button>
    </div>}
  </Card>;
}

function TeamHeadBookingPanel({ team, onSaved }: { team: SalesTeam; onSaved: () => void }) {
  const { toast } = useToast();
  const form = useForm({ defaultValues: { agentId: "", treeId: "", offerId: "" } });
  const agentId = form.watch("agentId"), treeId = form.watch("treeId"), offerId = form.watch("offerId");
  const treesQuery = useListPublicTrees({});
  const checkout = useGetAdoptionCheckout(treeId, { query: { enabled: !!treeId, queryKey: getGetAdoptionCheckoutQueryKey(treeId) } });
  const create = useCreateSalesBookingIntent();
  const [createdLink, setCreatedLink] = useState("");
  const [copied, setCopied] = useState(false);
  const activeAgents = team.agents.filter((agent) => agent.status === "active");
  const submit = form.handleSubmit((values) => {
    setCreatedLink(""); setCopied(false);
    create.mutate({ data: { treeId: values.treeId, offerId: values.offerId, agentId: values.agentId } }, {
      onSuccess: (result) => {
        setCreatedLink(new URL(`${basePath}${result.checkoutUrl}`, window.location.origin).toString());
        toast({ title: "Agent-attributed checkout link created", description: "Share it with the intended customer." });
        onSaved();
      },
      onError: (error) => toast({ title: "Could not create checkout link", description: errorMessage(error), variant: "destructive" }),
    });
  });
  return <Card title={`Create a link for ${team.name}`}>
    <p className="mb-4 text-sm text-muted-foreground">Choose one active Agent for this customer checkout. The customer signs in, accepts the agreement and pays online. No payment is collected by the team.</p>
    {team.status !== "active" && <p className="mb-4 rounded-xl border border-harvest/35 bg-harvest/10 p-3 text-sm text-soil">This team is inactive. New customer links are unavailable.</p>}
    <Form {...form}><form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <FormField label="Active Agent"><select className={control} {...form.register("agentId", { required: true })} data-testid={`select-team-head-agent-${team.id}`}><option value="">Choose one Agent</option>{activeAgents.map((agent) => <option key={agent.id} value={agent.id}>{agent.displayName}</option>)}</select></FormField>
      <FormField label="Tree"><select className={control} {...form.register("treeId", { required: true })} onChange={(event) => { form.setValue("treeId", event.target.value); form.setValue("offerId", ""); setCreatedLink(""); }} data-testid={`select-team-head-tree-${team.id}`}><option value="">Choose a listed tree</option>{(treesQuery.data ?? []).map((tree) => <option key={tree.id} value={tree.id}>{tree.name} · {tree.farmName}</option>)}</select></FormField>
      <FormField label="Current offer"><select className={control} {...form.register("offerId", { required: true })} disabled={!treeId || checkout.isLoading || checkout.isError} data-testid={`select-team-head-offer-${team.id}`}><option value="">Choose a current offer</option>{(checkout.data?.offers ?? []).map((offer) => <option key={offer.id} value={offer.id}>{offer.name}</option>)}</select></FormField>
      {checkout.isError && <p className="self-center text-sm text-destructive">{errorMessage(checkout.error)}</p>}
      <button type="submit" disabled={team.status !== "active" || activeAgents.length === 0 || !agentId || !treeId || !offerId || create.isPending} className={`${primary} sm:col-span-2`} data-testid={`button-team-head-create-link-${team.id}`}>{create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Create Agent checkout link</button>
      {activeAgents.length === 0 && <p className="text-xs text-muted-foreground sm:col-span-2">There are no active Agents in this team.</p>}
    </form></Form>
    {createdLink && <div className="mt-4 rounded-xl border border-leaf/35 bg-leaf/5 p-4" data-testid={`panel-team-head-link-${team.id}`}><p className="text-sm font-semibold text-emerald">Customer checkout link created</p><a className="mt-2 block break-all font-mono text-xs text-emerald underline" href={createdLink} target="_blank" rel="noreferrer" data-testid={`link-team-head-checkout-${team.id}`}>{createdLink}</a><button type="button" className={`${secondary} mt-3`} onClick={async () => { await navigator.clipboard.writeText(createdLink); setCopied(true); }} data-testid={`button-copy-team-head-link-${team.id}`}><Copy className="h-4 w-4" />{copied ? "Copied" : "Copy link"}</button></div>}
  </Card>;
}

function CommissionPanel({ memberships }: { memberships: { teamId: string; teamName: string }[] }) {
  const [selectedTeamId, setSelectedTeamId] = useState(memberships[0]?.teamId ?? "");
  useEffect(() => {
    if (!memberships.some((membership) => membership.teamId === selectedTeamId)) {
      setSelectedTeamId(memberships[0]?.teamId ?? "");
    }
  }, [memberships, selectedTeamId]);
  const selectedTeam = memberships.find((membership) => membership.teamId === selectedTeamId);
  const agents = useHistoryAgents(selectedTeamId || undefined);
  const [ledgerFilters, setLedgerFilters] = useState(emptyHistoryFilters);
  const [withdrawalFilters, setWithdrawalFilters] = useState(emptyHistoryFilters);
  const ledgerParams = {
    page: ledgerFilters.page, pageSize: ledgerFilters.pageSize,
    from: ledgerFilters.from || undefined, to: ledgerFilters.to || undefined,
    status: (ledgerFilters.status || undefined) as GetSalesCommissionParams["status"],
    teamId: selectedTeamId,
  } satisfies GetSalesCommissionParams;
  const withdrawalParams = {
    ...historyQuery(withdrawalFilters),
    status: (withdrawalFilters.status || undefined) as ListSalesWithdrawalsParams["status"],
    teamId: selectedTeamId,
  } satisfies ListSalesWithdrawalsParams;
  const { data, isLoading, isError, error, refetch } = useGetSalesCommission(ledgerParams, {
    query: { queryKey: getGetSalesCommissionQueryKey(ledgerParams), refetchInterval: 30000 },
  });
  const { data: withdrawals, refetch: refetchWithdrawals } = useListSalesWithdrawals(withdrawalParams, {
    query: { queryKey: getListSalesWithdrawalsQueryKey(withdrawalParams) },
  });
  const { data: dashboard } = useGetSalesDashboard();
  const createWithdrawal = useRequestSalesWithdrawal(), qc = useQueryClient(), { toast } = useToast();
  const form = useForm({ defaultValues: { amountRupees: 0, requestReason: "" } });
  const submit = form.handleSubmit((values) => createWithdrawal.mutate({
    data: { teamId: selectedTeamId, amountPaise: Math.round(values.amountRupees * 100), idempotencyKey: crypto.randomUUID(), requestReason: values.requestReason.trim() },
  }, {
    onSuccess: () => {
      trackEvent("sales_withdrawal_requested", { payment_mode: "live", outcome: "requested" });
      toast({ title: "Withdrawal request submitted" }); form.reset(); void refetchWithdrawals();
      void qc.invalidateQueries({ queryKey: getGetSalesCommissionQueryKey() });
    },
    onError: (e) => toast({ title: "Could not request withdrawal", description: errorMessage(e), variant: "destructive" }),
  }));
  const available = data?.availablePaise ?? 0;
  useEffect(() => {
    for (const entry of data?.entries ?? []) {
      if (entry.kind === "reversal") trackCommissionReversal(entry.id);
    }
  }, [data?.entries]);
  const minimumWithdrawal = dashboard?.settings.minimumWithdrawalPaise ?? null;
  const withdrawalEligible = dashboard?.settings.configured === true && minimumWithdrawal !== null && available >= minimumWithdrawal;
  if (isLoading) return <Card title="Commission balance"><Skeleton className="h-40 rounded-xl" /></Card>;
  if (isError) return <Card title="Commission balance"><ErrorState message={errorMessage(error)} onRetry={() => refetch()} /></Card>;
  return <div className="grid gap-5 xl:grid-cols-2">
    <Card title="Commission balance">
      {memberships.length > 1 && <FormField label="Commission role and team">
        <select className={control} value={selectedTeamId} onChange={(event) => setSelectedTeamId(event.target.value)} data-testid="select-commission-team">
          {memberships.map((membership) => <option key={membership.teamId} value={membership.teamId}>{membership.teamName}</option>)}
        </select>
      </FormField>}
      {selectedTeam && <p className="mb-3 text-xs text-muted-foreground">Showing your balance and payout history for {selectedTeam.teamName} only.</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Balance label="Earned" value={data?.earnedPaise ?? 0} />
        <Balance label="Waiting" value={data?.pendingPaise ?? 0} />
        <Balance label="Available" value={available} />
        <Balance label="Already paid" value={data?.paidPaise ?? 0} />
      </div>
      {dashboard?.settings.configured && <p className="mt-4 text-xs text-muted-foreground">Minimum withdrawal {formatPaise(dashboard.settings.minimumWithdrawalPaise ?? 0)} · Funds available after {dashboard.settings.availabilityDays} days.</p>}
      {!withdrawalEligible && <p className="mt-2 text-xs text-muted-foreground" data-testid="text-sales-withdrawal-unavailable">
        {dashboard?.settings.configured
          ? `A request unlocks when at least ${formatPaise(minimumWithdrawal ?? 0)} is available after the waiting period.`
          : "Withdrawal rules are not configured yet."}
      </p>}
      <Form {...form}><form onSubmit={submit} className="mt-5 space-y-3 border-t border-border pt-4">
        <FormField label="Request amount (₹)"><Input type="number" min={minimumWithdrawal ? minimumWithdrawal / 100 : 1} max={available / 100} step="0.01" {...form.register("amountRupees", { valueAsNumber: true, min: minimumWithdrawal ? minimumWithdrawal / 100 : 1, max: available / 100 })} data-testid="input-sales-withdrawal-amount" /></FormField>
        <FormField label="Reason (optional)"><Input {...form.register("requestReason", { maxLength: 500 })} data-testid="input-sales-withdrawal-reason" /></FormField>
        <button type="submit" disabled={createWithdrawal.isPending || !withdrawalEligible} className={primary} data-testid="button-request-sales-withdrawal">
          {createWithdrawal.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Request manual payout</button>
      </form></Form>
      <div className="mt-5 border-t border-border pt-4">
        <p className="mb-2 text-sm font-semibold text-emerald">Commission ledger</p>
        <HistoryFilters filters={ledgerFilters} onChange={(patch) => applyHistoryFilterChange(setLedgerFilters, patch)}
          statuses={[{ value: "earned", label: "Earned" }, { value: "reversal", label: "Reversed" }, { value: "withdrawn", label: "Paid out" }]}
          prefix="commission-ledger" />
        <div className="max-h-72 space-y-2 overflow-y-auto">
          {(data?.entries ?? []).map((entry) => <div key={entry.id} className="flex justify-between gap-2 rounded-lg bg-secondary/40 px-3 py-2 text-xs" data-testid={`row-commission-${entry.id}`}>
            <div><p>{entry.reason}</p><p className="mt-1 text-muted-foreground">{formatDate(entry.createdAt)} · {entry.kind === "reversal" ? "Reversed" : entry.kind === "withdrawn" ? "Paid out" : new Date(entry.availableAt).getTime() > Date.now() ? `Available ${formatDate(entry.availableAt)}` : "Available"}</p></div>
            <strong className={entry.amountPaise < 0 ? "text-destructive" : "text-emerald"}>{formatPaise(entry.amountPaise)}</strong>
          </div>)}
          {data?.entries.length === 0 && <p className="text-xs text-muted-foreground">No verified live sales have earned commission yet.</p>}
        </div>
        {data && <HistoryPagination page={data.page} pageSize={data.pageSize} total={data.total} prefix="commission-ledger"
          onPage={(page) => setLedgerFilters((current) => ({ ...current, page }))} />}
      </div>
    </Card>
    <Card title="Withdrawal history">
      <a className={`${secondary} mb-3`} href={`${basePath}/api/v1/sales/withdrawals.csv?teamId=${encodeURIComponent(selectedTeamId)}`} download data-testid="link-export-sales-withdrawals">Export history CSV</a>
      <HistoryFilters filters={withdrawalFilters} onChange={(patch) => applyHistoryFilterChange(setWithdrawalFilters, patch)}
        statuses={[{ value: "requested", label: "Requested" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }, { value: "paid", label: "Paid" }]}
        agents={agents} prefix="withdrawal-history" />
      <div className="space-y-2">{(withdrawals?.items ?? []).map((item) => <div key={item.id} className="rounded-xl border border-border p-3" data-testid={`row-sales-withdrawal-${item.id}`}>
        <div className="flex justify-between gap-3"><strong className="text-emerald">{formatPaise(item.amountPaise)}</strong><StatusBadge status={item.status} /></div>
        <p className="mt-1 text-xs text-muted-foreground">{formatDate(item.requestedAt)} · {item.teamName}</p>
        {item.decisionReason && <p className="mt-2 text-xs">{item.decisionReason}</p>}
        {item.payoutReference && <p className="mt-1 text-xs font-mono">Payout reference: {item.payoutReference}</p>}
      </div>)}
      {withdrawals?.items.length === 0 && <p className="text-sm text-muted-foreground">No withdrawal requests yet.</p>}
      {withdrawals && <HistoryPagination page={withdrawals.page} pageSize={withdrawals.pageSize} total={withdrawals.total} prefix="withdrawal-history"
        onPage={(page) => setWithdrawalFilters((current) => ({ ...current, page }))} />}
      </div>
    </Card>
  </div>;
}

function Balance({ label, value }: { label: string; value: number }) {
  return <div className="rounded-xl bg-secondary/50 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-sm font-semibold text-emerald">{formatPaise(value)}</p></div>;
}

function TeamCommissionPanel() {
  const { data, isLoading, isError, error, refetch } = useListSalesTeamCommissions({
    query: { queryKey: getListSalesTeamCommissionsQueryKey(), refetchInterval: 30000 },
  });
  return <Card title="Team commission balances">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">Balances include pending funds, reversals and amounts reserved for manual payouts.</p>
      <a className={secondary} href={`${basePath}/api/v1/sales/team-commissions.csv`} download data-testid="link-export-team-commissions">Export balances CSV</a>
    </div>
    {isLoading ? <Skeleton className="h-24 rounded-xl" /> : isError ? <ErrorState message={errorMessage(error)} onRetry={() => refetch()} /> : <div className="space-y-2">
      {(data ?? []).map((member) => <article key={`${member.teamId}-${member.userId}`} className="rounded-xl border border-border p-4" data-testid={`row-team-commission-${member.userId}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><p className="font-semibold text-emerald">{member.userName}</p><p className="text-xs text-muted-foreground">{member.teamName} · {member.role.replaceAll("-", " ")} · {member.status}</p></div>
          <p className="text-sm font-semibold text-emerald">Available {formatPaise(member.availablePaise)}</p>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
          <p>Earned <strong>{formatPaise(member.earnedPaise)}</strong></p>
          <p>Waiting <strong>{formatPaise(member.pendingPaise)}</strong></p>
          <p>Reserved <strong>{formatPaise(member.reservedPaise)}</strong></p>
          <p>Paid <strong>{formatPaise(member.paidPaise)}</strong></p>
        </div>
      </article>)}
      {data?.length === 0 && <p className="text-sm text-muted-foreground">No Team Head or Agent balances are available yet.</p>}
    </div>}
  </Card>;
}

function StatusBadge({ status }: { status: string }) {
  const color = status === "paid" ? "bg-leaf/15 text-emerald" : status === "rejected" ? "bg-destructive/10 text-destructive" : "bg-harvest/15 text-soil";
  return <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${color}`}>{status}</span>;
}

function WithdrawalReview({ onSaved }: { onSaved: () => void }) {
  const agents = useHistoryAgents();
  const [filters, setFilters] = useState(emptyHistoryFilters);
  const params = {
    ...historyQuery(filters),
    status: (filters.status || undefined) as ListAdminSalesWithdrawalsParams["status"],
  } satisfies ListAdminSalesWithdrawalsParams;
  const { data, isLoading, isError, error, refetch } = useListAdminSalesWithdrawals(params, {
    query: { enabled: true, queryKey: getListAdminSalesWithdrawalsQueryKey(params) },
  });
  const decide = useDecideSalesWithdrawal();
  if (isLoading) return <Card title="Manual payout review"><Skeleton className="h-40 rounded-xl" /></Card>;
  if (isError) return <Card title="Manual payout review"><ErrorState message={errorMessage(error)} onRetry={() => refetch()} /></Card>;
  return <Card title="Manual payout review">
    <HistoryFilters filters={filters} onChange={(patch) => applyHistoryFilterChange(setFilters, patch)}
      statuses={[{ value: "requested", label: "Requested" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }, { value: "paid", label: "Paid" }]}
      agents={agents} prefix="admin-withdrawals" />
    <div className="space-y-3">{(data?.items ?? []).map((item) => <WithdrawalReviewRow key={item.id} item={item} decide={decide} onSaved={onSaved} refetch={refetch} />)}
    {data?.items.length === 0 && <p className="text-sm text-muted-foreground">No withdrawal requests.</p>}
    {data && <HistoryPagination page={data.page} pageSize={data.pageSize} total={data.total} prefix="admin-withdrawals"
      onPage={(page) => setFilters((current) => ({ ...current, page }))} />}</div>
  </Card>;
}

function WithdrawalReviewRow({ item, decide, onSaved, refetch }: {
  item: SalesWithdrawal;
  decide: ReturnType<typeof useDecideSalesWithdrawal>;
  onSaved: () => void;
  refetch: () => Promise<unknown>;
}) {
  const { toast } = useToast();
  const [reason, setReason] = useState(""), [reference, setReference] = useState("");
  const act = (action: "approve" | "reject" | "paid") => decide.mutate({
    withdrawalId: item.id,
    data: { action, reason: reason.trim(), ...(action === "paid" ? { payoutReference: reference.trim() } : {}) },
  }, {
    onSuccess: () => {
      trackEvent("sales_withdrawal_outcome", {
        payment_mode: "live",
        outcome: action === "paid" ? "paid" : action === "approve" ? "approved" : "rejected",
      });
      toast({ title: action === "paid" ? "Manual payout recorded" : `Withdrawal ${action}d` });
      setReason(""); setReference(""); onSaved(); void refetch();
    },
    onError: (error) => toast({ title: "Could not update withdrawal", description: errorMessage(error), variant: "destructive" }),
  });
  return <div className="rounded-xl border border-border p-4" data-testid={`card-withdrawal-review-${item.id}`}>
    <div className="flex flex-wrap justify-between gap-2"><strong className="text-emerald">{item.userName} · {item.teamName}</strong><StatusBadge status={item.status} /></div>
    <p className="mt-1 text-sm">{formatPaise(item.amountPaise)} requested {formatDate(item.requestedAt)}</p>
    <p className="mt-1 text-xs text-muted-foreground">{item.requestReason || "No reason supplied."}</p>
    {item.status === "requested" || item.status === "approved" ? <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
      <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for decision (10+ characters)" maxLength={1000} data-testid={`input-withdrawal-decision-reason-${item.id}`} />
      {item.status === "approved" && <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Manual payout reference" maxLength={160} data-testid={`input-withdrawal-reference-${item.id}`} />}
      <div className="flex flex-wrap gap-2">
        {item.status === "requested" && <>
          <button type="button" disabled={reason.trim().length < 10 || decide.isPending} className={secondary} onClick={() => act("approve")} data-testid={`button-approve-withdrawal-${item.id}`}>Approve</button>
          <button type="button" disabled={reason.trim().length < 10 || decide.isPending} className="rounded-full border border-destructive px-4 py-2 text-sm text-destructive disabled:opacity-40" onClick={() => act("reject")} data-testid={`button-reject-withdrawal-${item.id}`}>Reject</button>
        </>}
        {item.status === "approved" && <button type="button" disabled={reason.trim().length < 10 || reference.trim().length < 3 || decide.isPending} className={primary} onClick={() => act("paid")} data-testid={`button-mark-withdrawal-paid-${item.id}`}>Mark paid</button>}
      </div>
    </div> : item.payoutReference && <p className="mt-2 text-xs font-mono">Payout reference: {item.payoutReference}</p>}
  </div>;
}

function BookingHistory({ teamId, title = "Customer booking links", prefix = "booking-links" }: {
  teamId?: string; title?: string; prefix?: string;
}) {
  const agents = useHistoryAgents(teamId);
  const [filters, setFilters] = useState(emptyHistoryFilters);
  const [search, setSearch] = useState("");
  const params = {
    ...historyQuery(filters),
    status: (filters.status || undefined) as ListSalesBookingIntentsParams["status"],
    teamId,
    search: search.trim() || undefined,
  } satisfies ListSalesBookingIntentsParams;
  const { data, isLoading, isError, error, refetch } = useListSalesBookingIntents(params, {
    query: { queryKey: getListSalesBookingIntentsQueryKey(params), refetchInterval: 30000 },
  });
  return <Card title={title}>
    {isLoading ? <Skeleton className="h-24 rounded-xl" /> : isError ? <ErrorState message={errorMessage(error)} onRetry={() => refetch()} /> : <div className="space-y-2">
      <HistoryFilters filters={filters} onChange={(patch) => applyHistoryFilterChange(setFilters, patch)}
        statuses={[{ value: "open", label: "Open" }, { value: "claimed", label: "Claimed" }, { value: "expired", label: "Expired" }, { value: "cancelled", label: "Cancelled" }]}
        agents={agents} prefix={prefix} />
      <label className="mb-3 grid max-w-xl gap-1 text-xs font-medium text-muted-foreground">Tree or scheme
        <Input value={search} onChange={(event) => {
          setSearch(event.target.value.slice(0, 120));
          setFilters((current) => ({ ...current, page: 1 }));
        }} placeholder="Search tree or scheme name" maxLength={120} data-testid={`${prefix}-search`} />
      </label>
      {(data?.items ?? []).map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3" data-testid={`row-sales-intent-${item.id}`}>
        <div><p className="text-sm font-semibold text-emerald">{item.treeName} · {item.schemeName}</p><p className="mt-1 text-xs text-muted-foreground">{formatDate(item.createdAt)} · expires {formatDate(item.expiresAt)}</p></div>
        <StatusBadge status={item.status} />
      </div>)}
      {data?.items.length === 0 && <p className="text-sm text-muted-foreground">{search.trim() ? "No booking links match this tree or scheme." : "No booking links created yet."}</p>}
      {data && <HistoryPagination page={data.page} pageSize={data.pageSize} total={data.total} prefix={prefix}
        onPage={(page) => setFilters((current) => ({ ...current, page }))} />}
    </div>}
  </Card>;
}

function SalesBookingsPanel({ teamId, title = "Attributed bookings", prefix = "attributed-bookings" }: {
  teamId?: string; title?: string; prefix?: string;
}) {
  const agents = useHistoryAgents(teamId);
  const [filters, setFilters] = useState(emptyHistoryFilters);
  const [search, setSearch] = useState("");
  const params = {
    ...historyQuery(filters),
    status: (filters.status || undefined) as ListSalesBookingsParams["status"],
    teamId,
    search: search.trim() || undefined,
  } satisfies ListSalesBookingsParams;
  const { data, isLoading, isError, error, refetch } = useListSalesBookings(params, {
    query: { queryKey: getListSalesBookingsQueryKey(params), refetchInterval: 30000 },
  });
  const exportHref = `${basePath}/api/v1/sales/bookings.csv${teamId ? `?teamId=${encodeURIComponent(teamId)}` : ""}`;
  return <Card title={title}>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">Customer names and contact details are not included. Commission shares use the booking-time snapshot.</p>
      <a className={secondary} href={exportHref} download data-testid="link-export-sales-bookings">Export CSV</a>
    </div>
    {isLoading ? <Skeleton className="h-24 rounded-xl" /> : isError ? <ErrorState message={errorMessage(error)} onRetry={() => refetch()} /> : <div className="space-y-2">
      <HistoryFilters filters={filters} onChange={(patch) => applyHistoryFilterChange(setFilters, patch)}
        statuses={[
          { value: "reserved", label: "Reserved" }, { value: "creating-payment", label: "Creating payment" },
          { value: "payment-pending", label: "Payment pending" }, { value: "active", label: "Active" },
          { value: "expired", label: "Expired" }, { value: "payment-review", label: "Payment review" },
        ]}
        agents={agents} prefix={prefix} />
      <label className="mb-3 grid max-w-xl gap-1 text-xs font-medium text-muted-foreground">Tree or scheme
        <Input value={search} onChange={(event) => {
          setSearch(event.target.value.slice(0, 120));
          setFilters((current) => ({ ...current, page: 1 }));
        }} placeholder="Search tree or scheme name" maxLength={120} data-testid={`${prefix}-search`} />
      </label>
      {(data?.items ?? []).map((booking) => <article key={booking.orderId} className="rounded-xl border border-border p-4" data-testid={`row-sales-booking-${booking.orderId}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><p className="font-semibold text-emerald">{booking.treeName} · {booking.schemeName}</p><p className="mt-1 text-xs text-muted-foreground">{booking.teamName} · {booking.agentName} · {formatDate(booking.createdAt)}</p></div>
          <StatusBadge status={booking.status} />
        </div>
        <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <p>Collected total <strong>{formatPaise(booking.totalPaise)}</strong></p>
          <p>Commission pool <strong>{formatPaise(booking.poolPaise)}</strong> ({(booking.commissionRateBps / 100).toFixed(2)}%)</p>
          <p>Agent share <strong>{formatPaise(booking.agentPaise)}</strong> ({(booking.agentShareBps / 100).toFixed(2)}% of pool)</p>
          {booking.teamHeadPaise !== null && <p>Team Head share <strong>{formatPaise(booking.teamHeadPaise)}</strong></p>}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">Payment environment: {booking.paymentMode === "live" ? "Live" : "Test"}</p>
      </article>)}
      {data?.items.length === 0 && <p className="text-sm text-muted-foreground">{search.trim() ? "No bookings match this tree or scheme." : "No customer bookings have used this team’s links yet."}</p>}
      {data && <HistoryPagination page={data.page} pageSize={data.pageSize} total={data.total} prefix={prefix}
        onPage={(page) => setFilters((current) => ({ ...current, page }))} />}
    </div>}
  </Card>;
}

export default function TeamSalesPage() {
  useSeo("Sales teams and commissions", "Manage Team Heads, Agents, commission rules and manual withdrawals.");
  const [, setLocation] = useLocation();
  const qc = useQueryClient(), dashboard = useGetSalesDashboard({ query: { queryKey: getGetSalesDashboardQueryKey(), refetchOnMount: "always" } });
  const me = useGetMe({ query: { queryKey: getGetMeQueryKey() } });
  const claimInvite = useClaimSalesAgentInvite();
  const { toast } = useToast();
  const invitationToken = new URLSearchParams(window.location.search).get("invite");
  const isSuperAdmin = dashboard.data?.canCreateTeam ?? false;
  const canReview = dashboard.data?.canReviewWithdrawals ?? false;
  const roles = dashboard.data?.roles ?? [];
  const isTeamHead = roles.includes("team-head");
  const isSalesAgent = roles.includes("sales-agent");
  const teamHeadIds = useMemo(() => new Set((dashboard.data?.teams ?? []).map((team) => team.teamHeadId)), [dashboard.data?.teams]);
  const activeAgentIds = useMemo(() => new Set((dashboard.data?.teams ?? []).flatMap((team) =>
    team.agents.filter((agent) => agent.status === "active").map((agent) => agent.userId))), [dashboard.data?.teams]);
  const existingAgentIds = useMemo(() => new Set((dashboard.data?.teams ?? []).flatMap((team) =>
    team.agents.map((agent) => agent.userId))), [dashboard.data?.teams]);
  const teamCards = useMemo(() => {
    const teams = [...(dashboard.data?.teams ?? [])];
    const agentTeam = dashboard.data?.agentTeam;
    if (agentTeam && !teams.some((team) => team.id === agentTeam.id)) teams.push(agentTeam);
    return teams;
  }, [dashboard.data?.teams, dashboard.data?.agentTeam]);
  const commissionMemberships = useMemo(() => {
    if (!dashboard.data) return [];
    const memberships = isTeamHead
      ? dashboard.data.teams.filter((team) => team.teamHeadId === me.data?.id).map((team) => ({ teamId: team.id, teamName: team.name }))
      : [];
    if (isSalesAgent && dashboard.data.agentTeam && !memberships.some((team) => team.teamId === dashboard.data!.agentTeam!.id)) {
      memberships.push({ teamId: dashboard.data.agentTeam.id, teamName: dashboard.data.agentTeam.name });
    }
    return memberships;
  }, [dashboard.data, isTeamHead, isSalesAgent, me.data?.id]);
  const nav = useMemo(() => isSuperAdmin ? [...NAV, { href: "/manage/access", label: "Access", icon: ShieldCheck }] : NAV, [isSuperAdmin]);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: getGetSalesDashboardQueryKey() });
    void qc.invalidateQueries({ queryKey: getListSalesTeamsQueryKey() });
    void qc.invalidateQueries({ queryKey: getListAdminSalesWithdrawalsQueryKey() });
    void qc.invalidateQueries({ queryKey: getListSalesWithdrawalsQueryKey() });
    void qc.invalidateQueries({ queryKey: getGetSalesCommissionQueryKey() });
    void qc.invalidateQueries({ queryKey: getListSalesBookingsQueryKey() });
    void qc.invalidateQueries({ queryKey: getListSalesBookingIntentsQueryKey() });
    void qc.invalidateQueries({ queryKey: getListSalesTeamCommissionsQueryKey() });
    void qc.invalidateQueries({ queryKey: getListAccessUsersQueryKey() });
    void qc.invalidateQueries({ queryKey: getListSalesHistoryAgentsQueryKey() });
  };
  if (invitationToken) {
    return <AppShell nav={NAV} zone="Sales">
      <AppHeading eyebrow="Team invitation" title="Join a sales team" />
      <Card title="Claim your Agent invitation">
        <p className="text-sm text-muted-foreground">Confirm this invitation with the mobile account you want to use for team bookings and commissions.</p>
        <button type="button" className={`${primary} mt-5`} disabled={claimInvite.isPending} data-testid="button-claim-agent-invite"
          onClick={() => claimInvite.mutate({ data: { token: invitationToken } }, {
            onSuccess: () => {
              void qc.invalidateQueries({ queryKey: getGetSalesDashboardQueryKey() });
              setLocation("/manage/sales");
            },
            onError: (error) => toast({ title: "Could not claim invitation", description: errorMessage(error), variant: "destructive" }),
          })}>
          {claimInvite.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Join team
        </button>
      </Card>
    </AppShell>;
  }
  const dashboardError = dashboard.error;
  if (dashboard.isLoading) return <AppShell nav={NAV} zone="Sales"><Skeleton className="h-64 rounded-2xl" /></AppShell>;
  if (dashboard.isError || !dashboard.data) return <AppShell nav={NAV} zone="Sales"><ErrorState message={errorMessage(dashboardError)} onRetry={() => dashboard.refetch()} /></AppShell>;
  if (dashboard.data.role === "none") return <AppShell nav={NAV} zone="Sales">
    <EmptyState icon={<Users className="h-6 w-6" />} title="Sales access is required." body="Ask a Super Admin to promote your account to Agent, or a Team Head to send you an invitation.">
      <Link href="/portal" className={primary}>Return to account</Link>
    </EmptyState>
  </AppShell>;
  return <AppShell nav={nav} zone="Sales">
    <AppHeading eyebrow="Team operations" title="Sales & commissions" />
    <div className="-mt-6 mb-8 flex items-start gap-3 rounded-xl border border-leaf/25 bg-leaf/5 p-4 text-sm text-emerald">
      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
      <p>Commission is earned only from verified live customer payments. Agents do not accept customer terms or handle payment. Withdrawals are reviewed and paid manually.</p>
    </div>
    {dashboard.data.canCreateTeam && <SuperAdminControls
      onSaved={refresh} activeAgentIds={activeAgentIds} teamHeadIds={teamHeadIds}
      allowBootstrapHead={dashboard.data.teams.length === 0}
    />}
    {teamCards.map((team) => <div key={team.id} className="mt-5"><TeamCard
      team={team} onSaved={refresh} canManageTeamSettings={dashboard.data.canManageSettings}
      canManageAgents={isSuperAdmin || team.teamHeadId === me.data?.id}
      canAddExistingAgents={isSuperAdmin} existingAgentIds={existingAgentIds}
    /></div>)}
    {(isTeamHead || isSuperAdmin) && <div className="mt-5"><TeamCommissionPanel /></div>}
    {isTeamHead && dashboard.data.teams.filter((team) => team.teamHeadId === me.data?.id).map((team) => <div className="mt-5" key={`head-booking-${team.id}`}><TeamHeadBookingPanel team={team} onSaved={refresh} /></div>)}
    {isSalesAgent && dashboard.data.agentTeam && <div className="mt-5"><AgentBookingPanel
      onSaved={refresh}
      active={dashboard.data.agentTeam.status === "active" && dashboard.data.agentTeam.agents.some((agent) => agent.status === "active" && agent.userId === me.data?.id)}
    /></div>}
    {dashboard.data.canRequestWithdrawal && commissionMemberships.length > 0 && <div className="mt-5"><CommissionPanel memberships={commissionMemberships} /></div>}
    {(isTeamHead || isSuperAdmin) && <div className="mt-5"><SalesBookingsPanel /></div>}
    {(isTeamHead || isSuperAdmin) && <div className="mt-5"><BookingHistory /></div>}
    {isSalesAgent && dashboard.data.agentTeam && (isTeamHead || isSuperAdmin) && <>
      <div className="mt-5"><SalesBookingsPanel teamId={dashboard.data.agentTeam.id} title="My Agent bookings" prefix="agent-bookings" /></div>
      <div className="mt-5"><BookingHistory teamId={dashboard.data.agentTeam.id} title="My Agent booking links" prefix="agent-booking-links" /></div>
    </>}
    {isSalesAgent && dashboard.data.agentTeam && !isTeamHead && !isSuperAdmin && <>
      <div className="mt-5"><SalesBookingsPanel teamId={dashboard.data.agentTeam.id} /></div>
      <div className="mt-5"><BookingHistory teamId={dashboard.data.agentTeam.id} /></div>
    </>}
    {canReview && <div className="mt-5"><WithdrawalReview onSaved={refresh} /></div>}
    {dashboard.data.role === "finance" && dashboard.data.teams.length === 0 && <p className="mt-5 text-sm text-muted-foreground">Finance users can review manual withdrawals without seeing customer or Team Head contact information.</p>}
    <Link href="/portal" className="mt-8 inline-flex items-center gap-2 text-sm font-semibold text-emerald underline" data-testid="link-sales-customer-portal">Customer portal <ArrowUpRight className="h-4 w-4" /></Link>
  </AppShell>;
}
