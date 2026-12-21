import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Users } from 'lucide-react';
import { JinniLogo } from '../components/JinniLogo';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { api, apiErrorMessage, type InvitationPreview } from '../api';
import { useAuth } from '../hooks/useAuth';
import { formatDate } from '../lib/utils';
import { ROLE_INFO } from '../lib/roles';

type State =
  | { kind: 'loading' }
  | { kind: 'invalid'; message: string }
  | { kind: 'ready'; invite: InvitationPreview };

export default function InvitePage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const nav = useNavigate();
  const { user, loading: authLoading, refresh } = useAuth();
  const [fetched, setFetched] = useState<State>({ kind: 'loading' });
  const state: State = token
    ? fetched
    : { kind: 'invalid', message: 'This invitation link is incomplete. Open the link from your email again.' };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api.invitations
      .preview(token)
      .then((invite) => { if (!cancelled) setFetched({ kind: 'ready', invite }); })
      .catch((err) => {
        if (!cancelled) {
          setFetched({ kind: 'invalid', message: apiErrorMessage(err, 'This invitation link is not valid.') });
        }
      });
    return () => { cancelled = true; };
  }, [token]);

  const here = `/invite?token=${encodeURIComponent(token)}`;
  const signedIn = Boolean(localStorage.getItem('token')) && Boolean(user);

  async function accept() {
    setBusy(true);
    setError('');
    try {
      const res = await api.invitations.accept(token);
      await refresh();
      const first = res.projectIds[0];
      nav(first ? `/projects/${first}/overview` : '/', { replace: true });
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not accept the invitation.'));
    } finally {
      setBusy(false);
    }
  }

  async function switchAccount() {
    try { await api.auth.logout(); } catch { /* best effort */ }
    localStorage.removeItem('token');
    if (state.kind === 'ready') {
      window.location.href = `/login?next=${encodeURIComponent(here)}&email=${encodeURIComponent(state.invite.email)}`;
    }
  }

  function body() {
    if (state.kind === 'loading' || authLoading) {
      return <p className="text-sm text-th-3">Checking your invitation…</p>;
    }
    if (state.kind === 'invalid') {
      return (
        <div className="space-y-4">
          <div role="alert" className="flex items-start gap-2 text-sm text-red-400">
            <AlertCircle size={16} className="mt-0.5 shrink-0" /> {state.message}
          </div>
          <p className="text-xs text-th-3">Ask a workspace admin to send you a new invitation.</p>
          <Link to="/" className="text-xs text-th-accent hover:underline">Go to jinAi</Link>
        </div>
      );
    }
    const inv = state.invite;
    const emailMatches = signedIn && user!.email.toLowerCase() === inv.email.toLowerCase();
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-lg font-bold text-th flex items-center gap-2">
            <Users size={18} /> Join {inv.workspaceName}
          </h1>
          <p className="text-sm text-th-2 mt-2">
            {inv.invitedBy ? <strong>{inv.invitedBy}</strong> : 'A workspace admin'} invited{' '}
            <strong>{inv.email}</strong> as <strong>{ROLE_INFO[inv.role].label}</strong>.
          </p>
          <p className="text-xs text-th-3 mt-1">{ROLE_INFO[inv.role].description}</p>
          <p className="text-xs text-th-3 mt-1">This invitation expires on {formatDate(inv.expiresAt)}.</p>
        </div>

        {error && (
          <div role="alert" className="flex items-center gap-2 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-md px-3 py-2">
            <AlertCircle size={12} /> {error}
          </div>
        )}

        {!signedIn && (
          <div className="space-y-2">
            <p className="text-xs text-th-3">
              {inv.hasAccount
                ? `Sign in as ${inv.email} to accept.`
                : `Create an account with ${inv.email} to accept.`}
            </p>
            <div className="flex gap-2">
              {inv.hasAccount ? (
                <Button onClick={() => nav(`/login?next=${encodeURIComponent(here)}&email=${encodeURIComponent(inv.email)}`)}>
                  Sign in
                </Button>
              ) : (
                <Button onClick={() => nav(`/login?mode=register&next=${encodeURIComponent(here)}&email=${encodeURIComponent(inv.email)}`)}>
                  Create account
                </Button>
              )}
            </div>
          </div>
        )}

        {signedIn && emailMatches && (
          <div className="flex gap-2">
            <Button onClick={accept} disabled={busy} loading={busy}>
              <CheckCircle2 size={14} /> Accept invitation
            </Button>
            <Button variant="ghost" onClick={() => nav('/')}>Not now</Button>
          </div>
        )}

        {signedIn && !emailMatches && (
          <div className="space-y-2">
            <div role="alert" className="flex items-start gap-2 text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-md px-3 py-2">
              <AlertCircle size={12} className="mt-0.5 shrink-0" />
              You're signed in as {user!.email}, but this invitation is for {inv.email}.
            </div>
            <div className="flex gap-2">
              <Button onClick={switchAccount}>Sign in as {inv.email}</Button>
              <Button variant="ghost" onClick={() => nav('/')}>Not now</Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-th-bg flex flex-col">
      <header className="border-b border-th bg-th-sidebar">
        <div className="mx-auto px-4 sm:px-6 h-14 flex items-center">
          <JinniLogo size={28} variant="wordmark" />
        </div>
      </header>
      <div className="flex-1 flex items-start justify-center px-4 sm:px-6 py-16">
        <Card hover={false} className="w-full max-w-md">
          {body()}
        </Card>
      </div>
    </div>
  );
}
