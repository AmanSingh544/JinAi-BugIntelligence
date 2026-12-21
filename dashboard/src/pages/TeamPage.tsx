import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, Check, Copy, LogOut, Mail, Pencil, RefreshCw, Trash2, UserPlus, Users, X } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Card, CardHeader, CardTitle } from '../components/ui/Card';
import {
  api,
  apiErrorMessage,
  type CreatedInvitation,
  type PendingInvitation,
  type TeamMember,
  type TenantRole,
} from '../api';
import { useAuth } from '../hooks/useAuth';
import { formatDate } from '../lib/utils';
import { ROLE_INFO, ROLE_RANK } from '../lib/roles';

const ROLES: TenantRole[] = ['viewer', 'developer', 'admin', 'owner'];

function emailStatusText(inv: CreatedInvitation): string {
  if (inv.emailStatus === 'sent') return `Invitation emailed to ${inv.email}.`;
  if (inv.emailStatus === 'not_configured') {
    return `Email isn't set up on this server, so nothing was sent. Share this link with ${inv.email}:`;
  }
  return `The email to ${inv.email} could not be sent. Share this link with them instead:`;
}

export default function TeamPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { user, memberships, loading: authLoading, refresh } = useAuth();
  const nav = useNavigate();

  const membership = useMemo(
    () => memberships.find((m) => projectId && m.projectIds.includes(projectId)),
    [memberships, projectId],
  );
  const tenantId = membership?.tenantId;
  const myRole = membership?.role;
  const isAdmin = myRole === 'owner' || myRole === 'admin';
  const isOwner = myRole === 'owner';

  const [workspaceName, setWorkspaceName] = useState('');
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invites, setInvites] = useState<PendingInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [shareLink, setShareLink] = useState<CreatedInvitation | null>(null);
  const [copied, setCopied] = useState(false);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<TenantRole>('developer');

  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');

  const fetchTeam = useCallback(async () => {
    if (!tenantId) return null;
    return Promise.all([
      api.team.workspace(tenantId),
      api.team.members(tenantId),
      isAdmin ? api.team.invitations(tenantId) : Promise.resolve([] as PendingInvitation[]),
    ]);
  }, [tenantId, isAdmin]);

  const apply = useCallback((res: Awaited<ReturnType<typeof fetchTeam>>) => {
    if (!res) return;
    const [ws, m, inv] = res;
    setWorkspaceName(ws.name);
    setMembers(m);
    setInvites(inv);
  }, []);

  const load = useCallback(async () => {
    try {
      apply(await fetchTeam());
      setError('');
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load the team.'));
    }
  }, [fetchTeam, apply]);

  useEffect(() => {
    let cancelled = false;
    fetchTeam()
      .then((res) => { if (!cancelled) apply(res); })
      .catch((err) => { if (!cancelled) setError(apiErrorMessage(err, 'Could not load the team.')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [fetchTeam, apply]);

  const ownerCount = members.filter((m) => m.role === 'owner').length;

  function reset() {
    setError('');
    setNotice('');
  }

  async function run(action: () => Promise<void>, fallback: string) {
    setBusy(true);
    reset();
    try {
      await action();
    } catch (err) {
      setError(apiErrorMessage(err, fallback));
    } finally {
      setBusy(false);
    }
  }

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    if (!tenantId) return;
    const email = inviteEmail.trim();
    if (!email) return;
    await run(async () => {
      setShareLink(null);
      const created = await api.team.invite(tenantId, email, inviteRole);
      setInviteEmail('');
      setNotice(emailStatusText(created));
      if (created.emailStatus !== 'sent') setShareLink(created);
      await load();
    }, 'Could not send the invitation.');
  }

  async function resend(inv: PendingInvitation) {
    if (!tenantId) return;
    if (!window.confirm(`Send ${inv.email} a new invitation link? The old link will stop working.`)) return;
    await run(async () => {
      setShareLink(null);
      const created = await api.team.resendInvitation(tenantId, inv.id);
      setNotice(emailStatusText(created));
      if (created.emailStatus !== 'sent') setShareLink(created);
      await load();
    }, 'Could not resend the invitation.');
  }

  async function revoke(inv: PendingInvitation) {
    if (!tenantId) return;
    if (!window.confirm(`Revoke the invitation for ${inv.email}? Their link will stop working.`)) return;
    await run(async () => {
      await api.team.revokeInvitation(tenantId, inv.id);
      if (shareLink?.id === inv.id) setShareLink(null);
      setNotice(`Invitation for ${inv.email} revoked.`);
      await load();
    }, 'Could not revoke the invitation.');
  }

  async function changeRole(member: TeamMember, role: TenantRole) {
    if (!tenantId || role === member.role) return;
    const self = member.userId === user?.id;
    const lowering = ROLE_RANK[role] < ROLE_RANK[member.role];
    const question = self && lowering
      ? `Change your own role to ${ROLE_INFO[role].label}? You may lose access to this page.`
      : `Change ${member.email} from ${ROLE_INFO[member.role].label} to ${ROLE_INFO[role].label}?`;
    if (!window.confirm(question)) {
      // Re-render so the select snaps back to the saved role.
      setMembers((prev) => [...prev]);
      return;
    }
    await run(async () => {
      await api.team.changeRole(tenantId, member.userId, role);
      setNotice(`${member.email} is now ${ROLE_INFO[role].label.toLowerCase()}.`);
      if (self) await refresh();
      await load();
    }, 'Could not change the role.');
  }

  async function remove(member: TeamMember) {
    if (!tenantId) return;
    if (!window.confirm(`Remove ${member.email} from ${workspaceName}? They lose access to all its projects immediately.`)) return;
    await run(async () => {
      await api.team.removeMember(tenantId, member.userId);
      setNotice(`${member.email} was removed from the workspace.`);
      await load();
    }, 'Could not remove this member.');
  }

  async function leave() {
    if (!tenantId || !user) return;
    if (!window.confirm(`Leave ${workspaceName}? You lose access to all its projects. Someone will have to invite you again to come back.`)) return;
    await run(async () => {
      await api.team.removeMember(tenantId, user.id);
      await refresh();
      nav('/', { replace: true });
    }, 'Could not leave the workspace.');
  }

  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    if (!tenantId) return;
    const name = nameDraft.trim();
    if (!name || name === workspaceName) {
      setEditingName(false);
      return;
    }
    await run(async () => {
      const updated = await api.team.rename(tenantId, name);
      setWorkspaceName(updated.name);
      setEditingName(false);
      setNotice('Workspace renamed.');
      await refresh();
    }, 'Could not rename the workspace.');
  }

  async function copyLink() {
    if (!shareLink) return;
    try {
      await navigator.clipboard.writeText(shareLink.inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the link is selectable in the box.
    }
  }

  /** Roles this user may pick for someone: owners can grant anything, admins up to admin. */
  const assignableRoles = ROLES.filter((r) => isOwner || r !== 'owner');

  function canEditMember(m: TeamMember): boolean {
    if (!isAdmin) return false;
    if (m.role === 'owner' && !isOwner) return false;
    if (m.role === 'owner' && ownerCount <= 1) return false;
    return true;
  }

  if (authLoading) return null;
  if (!membership) {
    return <div className="p-8 text-sm text-th-3">You don't have access to this project's workspace.</div>;
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row items-start justify-between gap-2 sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-lg font-bold text-th flex items-center gap-2">
            <Users size={18} /> Team
          </h1>
          {editingName ? (
            <form onSubmit={saveName} className="flex flex-wrap items-center gap-2 mt-2">
              <Input
                aria-label="Workspace name"
                value={nameDraft}
                maxLength={100}
                onChange={(e) => setNameDraft(e.target.value)}
                autoFocus
                className="w-full sm:w-64"
              />
              <Button type="submit" size="sm" disabled={busy || !nameDraft.trim()}>Save</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditingName(false)}>Cancel</Button>
            </form>
          ) : (
            <>
              <p className="text-xs text-th-3 mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                Workspace <span className="text-th-2 font-medium">{workspaceName || membership.tenantName}</span>
                {isAdmin && (
                  <button
                    type="button"
                    title="Rename workspace"
                    aria-label="Rename workspace"
                    onClick={() => { setNameDraft(workspaceName); setEditingName(true); }}
                    className="text-th-3 hover:text-th-2 p-0.5"
                  >
                    <Pencil size={12} />
                  </button>
                )}
                <span>· your role: {ROLE_INFO[myRole!].label}</span>
              </p>
              <p className="text-[11px] text-th-3 mt-1">
                Everyone here can access every project in this workspace, with the permissions of their role.
              </p>
            </>
          )}
        </div>
        <Button variant="ghost" size="sm" onClick={leave} disabled={busy} className="shrink-0 whitespace-nowrap -ml-2.5 sm:ml-0">
          <LogOut size={13} /> Leave workspace
        </Button>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-md px-3 py-2">
          <AlertCircle size={12} /> {error}
        </div>
      )}
      {notice && (
        <div role="status" className="text-xs text-green-400 bg-green-500/10 border border-green-500/20 rounded-md px-3 py-2 space-y-2">
          <div>{notice}</div>
          {shareLink && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <input
                readOnly
                aria-label="Invitation link"
                value={shareLink.inviteUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 bg-th-surface-2 border border-th rounded px-2 py-1 text-th-2 font-mono text-[11px]"
              />
              <Button type="button" size="sm" variant="secondary" onClick={copyLink}>
                {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Copied' : 'Copy link'}
              </Button>
            </div>
          )}
          {shareLink && (
            <div className="text-th-3">
              This link is shown only once. It works only for {shareLink.email} and expires on {formatDate(shareLink.expiresAt)}.
            </div>
          )}
        </div>
      )}

      {isAdmin && (
        <Card hover={false}>
          <CardHeader>
            <CardTitle>Invite someone</CardTitle>
          </CardHeader>
          <form onSubmit={invite} className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                type="email"
                aria-label="Email to invite"
                placeholder="teammate@company.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                required
                maxLength={254}
                className="flex-1"
              />
              <select
                aria-label="Role for the invitation"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as TenantRole)}
                className="bg-th-surface-2 border border-th rounded-md px-2 h-11 sm:h-auto text-xs text-th-2"
              >
                {assignableRoles.map((r) => (
                  <option key={r} value={r}>{ROLE_INFO[r].label}</option>
                ))}
              </select>
              <Button type="submit" disabled={busy || !inviteEmail.trim()}>
                <UserPlus size={13} /> Invite
              </Button>
            </div>
            <p className="text-[11px] text-th-3">{ROLE_INFO[inviteRole].description} The link expires in 7 days and only works for this email address.</p>
          </form>
        </Card>
      )}

      <Card hover={false}>
        <CardHeader>
          <CardTitle>Members ({members.length})</CardTitle>
        </CardHeader>
        {loading && members.length === 0 ? (
          <p className="text-xs text-th-3">Loading…</p>
        ) : (
          <ul className="divide-y divide-[var(--th-border)] anim-stagger">
            {members.map((m) => {
              const self = m.userId === user?.id;
              const editable = canEditMember(m);
              return (
                <li key={m.userId} className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-2 py-2.5">
                  <div className="flex-1 min-w-0 basis-full sm:basis-auto">
                    <div className="text-sm text-th truncate">
                      {m.email} {self && <span className="text-th-3 text-xs">(you)</span>}
                    </div>
                    <div className="text-[11px] text-th-3">
                      Joined {formatDate(m.joinedAt)}{!m.emailVerified && ' · email not verified'}
                    </div>
                  </div>
                  {editable ? (
                    <select
                      aria-label={`Role for ${m.email}`}
                      value={m.role}
                      disabled={busy}
                      onChange={(e) => void changeRole(m, e.target.value as TenantRole)}
                      className="bg-th-surface-2 border border-th rounded-md px-2 py-1 h-10 sm:h-auto text-xs text-th-2"
                    >
                      {assignableRoles.map((r) => (
                        <option key={r} value={r}>{ROLE_INFO[r].label}</option>
                      ))}
                    </select>
                  ) : (
                    <span
                      className="text-xs text-th-2 px-2 py-1"
                      title={m.role === 'owner' && ownerCount <= 1 ? 'The only owner. Make someone else an owner first.' : undefined}
                    >
                      {ROLE_INFO[m.role].label}
                    </span>
                  )}
                  {editable && !self && (
                    <button
                      type="button"
                      onClick={() => void remove(m)}
                      disabled={busy}
                      title={`Remove ${m.email}`}
                      aria-label={`Remove ${m.email}`}
                      className="p-1.5 rounded text-th-3 hover:text-red-400 hover:bg-red-500/10 ml-auto sm:ml-0"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {isAdmin && (
        <Card hover={false}>
          <CardHeader>
            <CardTitle>Pending invitations ({invites.length})</CardTitle>
          </CardHeader>
          {invites.length === 0 ? (
            <p className="text-xs text-th-3">No pending invitations.</p>
          ) : (
            <ul className="divide-y divide-[var(--th-border)] anim-stagger">
              {invites.map((inv) => {
                const manageable = isOwner || inv.role !== 'owner';
                return (
                  <li key={inv.id} className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1 py-2.5">
                    <Mail size={13} className="text-th-3 shrink-0" />
                    <div className="flex-1 min-w-0 basis-[calc(100%-2rem)] sm:basis-auto">
                      <div className="text-sm text-th truncate">{inv.email}</div>
                      <div className="text-[11px] text-th-3">
                        {ROLE_INFO[inv.role].label}
                        {inv.invitedBy && ` · invited by ${inv.invitedBy}`}
                        {' · '}
                        {inv.expired
                          ? <span className="text-amber-400">expired {formatDate(inv.expiresAt)}</span>
                          : `expires ${formatDate(inv.expiresAt)}`}
                      </div>
                    </div>
                    {manageable && (
                      <>
                        <Button type="button" size="sm" variant="ghost" onClick={() => void resend(inv)} disabled={busy} className="ml-5 sm:ml-0">
                          <RefreshCw size={12} /> Resend
                        </Button>
                        <button
                          type="button"
                          onClick={() => void revoke(inv)}
                          disabled={busy}
                          title={`Revoke invitation for ${inv.email}`}
                          aria-label={`Revoke invitation for ${inv.email}`}
                          className="p-1.5 rounded text-th-3 hover:text-red-400 hover:bg-red-500/10"
                        >
                          <X size={13} />
                        </button>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      <Card hover={false}>
        <CardHeader>
          <CardTitle>Roles</CardTitle>
        </CardHeader>
        <dl className="grid grid-cols-[90px_1fr] gap-y-2 text-xs">
          {(['owner', 'admin', 'developer', 'viewer'] as TenantRole[]).map((r) => (
            <div key={r} className="contents">
              <dt className="text-th-2 font-medium">{ROLE_INFO[r].label}</dt>
              <dd className="text-th-3">{ROLE_INFO[r].description}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}
