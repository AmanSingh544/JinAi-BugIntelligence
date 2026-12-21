import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { JinniLogo } from '../components/JinniLogo';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Card, CardHeader, CardTitle } from '../components/ui/Card';
import { api, apiErrorMessage, type PlatformAdmin, type PlatformAuditEntry } from '../api';
import { useAuth } from '../hooks/useAuth';
import { formatDate, formatDateTime } from '../lib/utils';

const ACTION_LABELS: Record<string, string> = {
  'platform_admin.granted': 'granted admin to',
  'platform_admin.revoked': 'removed admin from',
  'platform_admin.bootstrapped': 'bootstrapped from PLATFORM_ADMIN_EMAILS:',
};

export default function PlatformAdminsPage() {
  const { user, loading: authLoading, refresh } = useAuth();
  const [admins, setAdmins] = useState<PlatformAdmin[]>([]);
  const [audit, setAudit] = useState<PlatformAuditEntry[]>([]);
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [a, log] = await Promise.all([api.platform.admins(), api.platform.auditLog(50)]);
      setAdmins(a.admins);
      setAudit(log.entries);
      setError('');
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load platform admins.'));
    } finally {
      setLoading(false);
    }
  }, []);

  const isAdmin = user?.isPlatformAdmin === true;

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  if (authLoading) return null;
  if (!isAdmin) return <Navigate to="/" replace />;

  async function grant(e: React.FormEvent) {
    e.preventDefault();
    const value = email.trim();
    if (!value) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const added = await api.platform.grantAdmin(value);
      setEmail('');
      setNotice(`${added.email} is now a platform admin.`);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not add this admin.'));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(admin: PlatformAdmin) {
    const self = admin.id === user?.id;
    const question = self
      ? 'Remove your own platform admin access? You will lose access to this page immediately.'
      : `Remove platform admin access from ${admin.email}?`;
    if (!window.confirm(question)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api.platform.revokeAdmin(admin.id);
      if (self) {
        await refresh();
        return;
      }
      setNotice(`${admin.email} is no longer a platform admin.`);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not remove this admin.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-th-bg">
      <header className="border-b border-th bg-th-sidebar">
        <div className="mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <JinniLogo size={28} variant="wordmark" />
          <Link to="/" className="flex items-center gap-1 text-xs text-th-3 hover:text-th-2">
            <ArrowLeft size={13} /> Projects
          </Link>
        </div>
      </header>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
        <div>
          <h1 className="text-lg font-bold text-th flex items-center gap-2">
            <ShieldCheck size={18} /> Platform admins
          </h1>
          <p className="text-xs text-th-3 mt-1">
            Platform admins can run cross-tenant operations such as retention cleanup and platform metrics.
            This is separate from project roles. Changes take effect immediately.
          </p>
        </div>

        {error && (
          <div role="alert" className="flex items-center gap-2 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-md px-3 py-2">
            <AlertCircle size={12} /> {error}
          </div>
        )}
        {notice && (
          <div role="status" className="text-xs text-green-400 bg-green-500/10 border border-green-500/20 rounded-md px-3 py-2">
            {notice}
          </div>
        )}

        <Card hover={false}>
          <CardHeader>
            <CardTitle>Add an admin</CardTitle>
          </CardHeader>
          <form onSubmit={grant} className="flex gap-2">
            <Input
              type="email"
              aria-label="Email of the user to make admin"
              placeholder="teammate@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="flex-1"
            />
            <Button type="submit" size="sm" loading={busy} disabled={!email.trim()}>
              <UserPlus size={13} /> Add
            </Button>
          </form>
          <p className="text-xs text-th-3 mt-2">
            The person must already have an account with a verified email.
          </p>
        </Card>

        <Card hover={false}>
          <CardHeader>
            <CardTitle>Current admins ({admins.length})</CardTitle>
          </CardHeader>
          {loading ? (
            <p className="text-xs text-th-3">Loading…</p>
          ) : (
            <ul className="anim-stagger divide-y divide-[var(--th-border)]">
              {admins.map((a) => (
                <li key={a.id} className="flex items-center justify-between py-2 gap-3">
                  <div className="min-w-0">
                    <div className="text-sm text-th truncate">
                      {a.email} {a.id === user?.id && <span className="text-xs text-th-3">(you)</span>}
                    </div>
                    {a.since && <div className="text-xs text-th-3">Admin since {formatDate(a.since)}</div>}
                  </div>
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={busy || admins.length <= 1}
                    title={admins.length <= 1 ? 'The last platform admin cannot be removed' : 'Remove admin'}
                    onClick={() => void revoke(a)}
                  >
                    <Trash2 size={12} /> Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card hover={false}>
          <CardHeader>
            <CardTitle>Recent changes</CardTitle>
          </CardHeader>
          {audit.length === 0 ? (
            <p className="text-xs text-th-3">No changes yet.</p>
          ) : (
            <ul className="anim-stagger space-y-1.5">
              {audit.map((entry) => (
                <li key={entry.id} className="text-xs text-th-2">
                  <span className="text-th-3">{formatDateTime(entry.created_at)}</span>{' '}
                  {entry.actor_email ?? 'System'} {ACTION_LABELS[entry.action] ?? entry.action}{' '}
                  {entry.target_email ?? entry.target_user_id}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
