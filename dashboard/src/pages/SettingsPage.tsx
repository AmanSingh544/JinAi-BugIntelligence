import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Bell, Trash2, Plus, X, Archive, AlertCircle, CheckCircle2, GitBranch, Wrench, ExternalLink, Link2Off, ShieldCheck } from 'lucide-react';
import { api, apiErrorMessage, request, type Environment, type ProjectRepository, type ConnectRepositoryDto } from '../api';
import { useAuth } from '../hooks/useAuth';
import { Button } from '../components/ui/Button';
import { Input, Select } from '../components/ui/Input';
import { Card, CardHeader, CardTitle } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { cn } from '../lib/utils';

type Channel = { id: string; provider_id: string; name: string; is_active: boolean };

const PROVIDER_FIELDS: Record<string, Array<{ key: string; label: string; type?: string; placeholder?: string }>> = {
  slack: [{ key: 'webhook_url', label: 'Webhook URL', placeholder: 'https://hooks.slack.com/services/...' }],
  teams: [{ key: 'webhook_url', label: 'Webhook URL', placeholder: 'https://outlook.office.com/webhook/...' }],
  email: [
    { key: 'smtp_host', label: 'SMTP Host', placeholder: 'smtp.example.com' },
    { key: 'smtp_port', label: 'SMTP Port', type: 'number', placeholder: '587' },
    { key: 'smtp_user', label: 'SMTP Username', placeholder: 'user@example.com' },
    { key: 'smtp_pass', label: 'SMTP Password', type: 'password', placeholder: '••••••••' },
    { key: 'from', label: 'From Address', placeholder: 'alerts@example.com' },
    { key: 'to', label: 'To Address', placeholder: 'team@example.com' },
  ],
};

function getDefaultConfig(provider: string): Record<string, string> {
  return Object.fromEntries((PROVIDER_FIELDS[provider] ?? []).map((f) => [f.key, f.key === 'smtp_port' ? '587' : '']));
}

export default function SettingsPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const pendingInstallationId = useRef<number | null>(null);
  const { canManage } = useAuth();
  const [envs, setEnvs] = useState<Environment[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [showChannelForm, setShowChannelForm] = useState(false);
  const [channelProvider, setChannelProvider] = useState('slack');
  const [channelName, setChannelName] = useState('');
  const [channelFields, setChannelFields] = useState<Record<string, string>>(() => getDefaultConfig('slack'));
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);
  const [repo, setRepo] = useState<ProjectRepository | null>(null);
  const [repoLoading, setRepoLoading] = useState(false);
  const [repoSaving, setRepoSaving] = useState(false);
  const [showRepoForm, setShowRepoForm] = useState(false);
  const [validating, setValidating] = useState(false);
  const [repoForm, setRepoForm] = useState<ConnectRepositoryDto>({
    github_owner: '',
    github_repo: '',
    default_branch: 'main',
    installation_id: 0,
    merge_strategy: 'squash',
    auto_merge_enabled: false,
    min_severity: 'high',
    fix_confidence_min: 0.75,
    source_root_prefix: '',
  });

  useEffect(() => { if (projectId) void loadData(); }, [projectId]);
  useEffect(() => { setChannelFields(getDefaultConfig(channelProvider)); }, [channelProvider]);

  // Auto-fill installation_id and open the connect form when GitHub App redirects back.
  // The callback no longer saves anything itself; the admin saves it here. Keep
  // the new id in a ref so loading the saved repository doesn't overwrite it.
  useEffect(() => {
    if (searchParams.get('github_installed') === '1') {
      const installationId = parseInt(searchParams.get('installation_id') ?? '0', 10);
      if (installationId) {
        pendingInstallationId.current = installationId;
        setRepoForm((prev) => ({ ...prev, installation_id: installationId }));
        setShowRepoForm(true);
      }
      // Remove the query params so a page refresh doesn't re-trigger this
      setSearchParams({}, { replace: true });
    }
  }, [searchParams]);

  async function loadData() {
    if (!projectId) return;
    setLoading(true);
    setRepoLoading(true);
    try {
      const [e, c] = await Promise.all([
        api.environments.list(projectId),
        request<Channel[]>(`/projects/${projectId}/channels`),
      ]);
      setEnvs(e);
      setChannels(c);
    } catch { /* quiet */ }
    finally { setLoading(false); }

    try {
      const r = await api.repository.get(projectId);
      setRepo(r);
      if (r) setRepoForm({
        github_owner: r.github_owner,
        github_repo: r.github_repo,
        default_branch: r.default_branch,
        installation_id: pendingInstallationId.current ?? r.installation_id,
        merge_strategy: r.merge_strategy,
        auto_merge_enabled: r.auto_merge_enabled,
        min_severity: r.min_severity,
        fix_confidence_min: r.fix_confidence_min,
        source_root_prefix: r.source_root_prefix,
      });
    } catch { setRepo(null); }
    finally { setRepoLoading(false); }
  }

  async function saveRepo() {
    if (!projectId) return;
    setRepoSaving(true);
    try {
      if (repo) {
        const updated = await api.repository.update(projectId, repoForm);
        setRepo(updated);
        showFeedback('success', 'Repository settings saved');
      } else {
        const created = await api.repository.connect(projectId, repoForm);
        setRepo(created);
        setShowRepoForm(false);
        showFeedback('success', 'Repository connected');
      }
      pendingInstallationId.current = null;
    } catch (err) { showFeedback('error', (err as Error).message); }
    finally { setRepoSaving(false); }
  }

  async function disconnectRepo() {
    if (!projectId || !confirm('Disconnect this repository? Existing fix attempts will not be affected.')) return;
    try {
      await api.repository.disconnect(projectId);
      setRepo(null);
      setRepoForm({ github_owner: '', github_repo: '', default_branch: 'main', installation_id: 0, merge_strategy: 'squash', auto_merge_enabled: false, min_severity: 'high', fix_confidence_min: 0.75, source_root_prefix: '' });
      showFeedback('success', 'Repository disconnected');
    } catch (err) { showFeedback('error', (err as Error).message); }
  }

  async function validateRepo() {
    if (!projectId) return;
    setValidating(true);
    try {
      const result = await api.repository.validate(projectId);
      showFeedback(result.valid ? 'success' : 'error', result.message);
    } catch (err) { showFeedback('error', (err as Error).message); }
    finally { setValidating(false); }
  }

  function showFeedback(type: 'success' | 'error', msg: string) {
    setFeedback({ type, msg });
    setTimeout(() => setFeedback(null), 3000);
  }

  async function updateEnv(envId: string, dto: Partial<Environment>) {
    if (!projectId) return;
    setSaving((prev) => ({ ...prev, [envId]: true }));
    try {
      const updated = await api.environments.update(projectId, envId, dto);
      setEnvs((prev) => prev.map((e) => (e.id === envId ? updated : e)));
    } catch { showFeedback('error', 'Failed to update environment'); }
    finally { setSaving((prev) => ({ ...prev, [envId]: false })); }
  }

  async function addChannel() {
    if (!projectId || !channelName) return;
    const config: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(channelFields)) {
      config[k] = k === 'smtp_port' ? (parseInt(v, 10) || 587) : v;
    }
    try {
      await request(`/projects/${projectId}/channels`, {
        method: 'POST',
        body: JSON.stringify({ provider_id: channelProvider, name: channelName, config }),
      });
      setShowChannelForm(false);
      setChannelName('');
      setChannelProvider('slack');
      setChannelFields(getDefaultConfig('slack'));
      await loadData();
      showFeedback('success', 'Channel added');
    } catch (err) { showFeedback('error', apiErrorMessage(err, 'Failed to add channel')); }
  }

  async function deleteChannel(id: string) {
    if (!projectId || !confirm('Delete this channel?')) return;
    try {
      await request(`/projects/${projectId}/channels/${id}`, { method: 'DELETE' });
      setChannels((prev) => prev.filter((c) => c.id !== id));
      showFeedback('success', 'Channel deleted');
    } catch { showFeedback('error', 'Failed to delete channel'); }
  }

  async function testChannel(id: string) {
    if (!projectId) return;
    try {
      const res = await request<{ success: boolean; error?: string }>(`/projects/${projectId}/channels/${id}/test`, { method: 'POST' });
      showFeedback(res.success ? 'success' : 'error', res.success ? 'Test passed!' : `Test failed: ${res.error ?? 'Unknown'}`);
    } catch (err) { showFeedback('error', apiErrorMessage(err, 'Test failed')); }
  }

  async function toggleChannelActive(id: string, isActive: boolean) {
    if (!projectId) return;
    try {
      await request(`/projects/${projectId}/channels/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !isActive }),
      });
      setChannels((prev) => prev.map((c) => c.id === id ? { ...c, is_active: !isActive } : c));
    } catch { showFeedback('error', 'Failed to update channel'); }
  }

  const canEdit = projectId ? canManage(projectId) : false;

  return (
    <div className="flex flex-col h-full">
      <div className="sticky top-0 z-10 bg-th-bg px-4 sm:px-6 pt-2 pb-1 border-th-sub flex items-center justify-between gap-3">
        <h1 className="text-base font-bold text-th">Settings</h1>
        <p className="text-xs text-th-3 mt-0.5">Configure your project</p>
      </div>
      <div className="p-4 sm:p-6 max-w-100% mx-auto w-full">

        {/* Feedback toast */}
        <AnimatePresence>
          {feedback && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className={cn(
                'flex items-center gap-2 px-4 py-2.5 rounded-lg mb-4 text-xs font-medium',
                feedback.type === 'success' ? 'bg-green-500/10 border border-green-500/20 text-green-400' : 'bg-red-500/10 border border-red-500/20 text-red-400'
              )}
            >
              {feedback.type === 'success' ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
              {feedback.msg}
            </motion.div>
          )}
        </AnimatePresence>

        {loading ? (
          <div className="space-y-4">
            {[1, 2, 3].map(i => <div key={i} className="h-24 skeleton rounded-lg" />)}
          </div>
        ) : (
          <div className="space-y-6">
            {/* Notification channels */}
            <section>
              <div className="flex items-center justify-between gap-3 mb-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-th">Notification Channels</h2>
                  <p className="text-[11px] text-th-3 mt-0.5">Receive alerts via Slack, email, or Teams</p>
                </div>
                {canEdit && (
                  <Button size="sm" variant="secondary" onClick={() => setShowChannelForm((v) => !v)}>
                    {showChannelForm ? <X size={12} /> : <Plus size={12} />}
                    {showChannelForm ? 'Cancel' : 'Add'}
                  </Button>
                )}
              </div>

              <AnimatePresence>
                {showChannelForm && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden mb-3"
                  >
                    <Card>
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="text-[11px] font-medium text-th-3 block mb-1.5">Provider</label>
                            <Select value={channelProvider} onChange={(e) => setChannelProvider(e.target.value)} className="w-full">
                              <option value="slack">Slack</option>
                              <option value="email">Email</option>
                              <option value="teams">Microsoft Teams</option>
                            </Select>
                          </div>
                          <div>
                            <label className="text-[11px] font-medium text-th-3 block mb-1.5">Name</label>
                            <Input
                              placeholder="#alerts or team@example.com"
                              value={channelName}
                              onChange={(e) => setChannelName(e.target.value)}
                            />
                          </div>
                        </div>
                        {(PROVIDER_FIELDS[channelProvider] ?? []).map((field) => (
                          <div key={field.key}>
                            <label className="text-[11px] font-medium text-th-3 block mb-1.5">{field.label}</label>
                            <Input
                              type={field.type ?? 'text'}
                              value={channelFields[field.key] ?? ''}
                              onChange={(e) => setChannelFields((prev) => ({ ...prev, [field.key]: e.target.value }))}
                              placeholder={field.placeholder}
                            />
                          </div>
                        ))}
                        <Button size="sm" onClick={() => void addChannel()} disabled={!channelName}>
                          Save Channel
                        </Button>
                      </div>
                    </Card>
                  </motion.div>
                )}
              </AnimatePresence>

              {channels.length === 0 ? (
                <EmptyState
                  icon={<Bell size={16} />}
                  title="No notification channels"
                  description="Add Slack, Teams, or email channels to receive bug alerts."
                />
              ) : (
                <div className="anim-stagger space-y-2">
                  {channels.map((ch) => (
                    <div key={ch.id} className="flex items-center justify-between gap-3 bg-th-surface border border-th rounded-lg px-4 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={cn('w-2 h-2 rounded-full', ch.is_active ? 'bg-green-400' : 'bg-th-3')} />
                        <div>
                          <div className="text-xs font-medium text-th truncate">{ch.name}</div>
                          <div className="text-[10px] text-th-3 capitalize">{ch.provider_id}</div>
                        </div>
                      </div>
                      {canEdit && (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => void toggleChannelActive(ch.id, ch.is_active)}
                            className={cn(
                              'text-[11px] font-medium px-2 py-0.5 pointer-coarse:py-1.5 rounded border transition-colors duration-150',
                              ch.is_active
                                ? 'bg-green-500/10 text-green-400 border-green-500/20 hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/20'
                                : 'bg-th-surface-2 text-th-3 border-th hover:bg-green-500/10 hover:text-green-400 hover:border-green-500/20'
                            )}
                          >
                            {ch.is_active ? 'Active' : 'Inactive'}
                          </button>
                          <Button size="xs" variant="ghost" onClick={() => void testChannel(ch.id)}>Test</Button>
                          <Button size="xs" variant="danger" onClick={() => void deleteChannel(ch.id)} aria-label={`Delete channel ${ch.name}`}>
                            <Trash2 size={10} />
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Data retention */}
            <section>
              <div className="mb-3">
                <h2 className="text-sm font-semibold text-th">Data Retention</h2>
                <p className="text-[11px] text-th-3 mt-0.5">Manage storage of historical bug data</p>
              </div>
              <Card>
                <div className="flex flex-col sm:flex-row items-start justify-between gap-3 sm:gap-4">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center flex-shrink-0">
                      <Archive size={14} className="text-amber-400" />
                    </div>
                    <div>
                      <div className="text-sm font-medium text-th mb-1">Archive Old Bugs</div>
                      <p className="text-xs text-th-3 max-w-sm">
                        Move resolved and ignored bugs older than 90 days to cold storage. They remain restorable but are hidden from default views.
                      </p>
                    </div>
                  </div>
                  {canEdit && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={async () => {
                        if (!projectId || !confirm('Archive resolved/ignored bugs older than 90 days?')) return;
                        try {
                          const res = await api.bugs.archiveOld(projectId);
                          showFeedback('success', `${res.message} (Job: ${res.jobId})`);
                        } catch (err) {
                          showFeedback('error', (err as Error).message);
                        }
                      }}
                    >
                      Archive Now
                    </Button>
                  )}
                </div>
              </Card>
            </section>

            {/* Autofix Repository */}
            <section>
              <div className="flex items-center justify-between gap-3 mb-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-th flex items-center gap-2">
                    <Wrench size={13} className="text-emerald-400" /> Autofix Repository
                  </h2>
                  <p className="text-[11px] text-th-3 mt-0.5">Connect a GitHub repository to enable AI-generated fix PRs</p>
                </div>
                {canEdit && !repo && (
                  <Button size="sm" variant="secondary" onClick={() => setShowRepoForm((v) => !v)}>
                    {showRepoForm ? <X size={12} /> : <Plus size={12} />}
                    {showRepoForm ? 'Cancel' : 'Connect'}
                  </Button>
                )}
              </div>

              {repoLoading ? (
                <div className="h-16 skeleton rounded-lg" />
              ) : repo ? (
                <Card>
                  <div className="flex flex-col sm:flex-row items-start justify-between gap-3 sm:gap-4 mb-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center flex-shrink-0">
                        <GitBranch size={14} className="text-emerald-400" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-th font-mono break-all">{repo.github_owner}/{repo.github_repo}</div>
                        <div className="text-[10px] text-th-3">branch: {repo.default_branch} · installation: {repo.installation_id}</div>
                      </div>
                    </div>
                    {canEdit && (
                      <div className="flex items-center gap-2">
                        <Button size="xs" variant="ghost" onClick={() => void validateRepo()} loading={validating}>
                          <ShieldCheck size={11} /> Validate
                        </Button>
                        <Button size="xs" variant="danger" onClick={() => void disconnectRepo()}>
                          <Link2Off size={11} /> Disconnect
                        </Button>
                      </div>
                    )}
                  </div>

                  {/* Editable settings */}
                  <div className="space-y-3 pt-3 border-t border-th-sub">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-medium text-th-3 block mb-1.5">Min Severity for Autofix</label>
                        <Select
                          value={repoForm.min_severity ?? 'high'}
                          onChange={(e) => setRepoForm((p) => ({ ...p, min_severity: e.target.value }))}
                          disabled={!canEdit}
                          className="w-full"
                        >
                          <option value="low">Low</option>
                          <option value="medium">Medium</option>
                          <option value="high">High</option>
                          <option value="critical">Critical</option>
                        </Select>
                      </div>
                      <div>
                        <label className="text-[11px] font-medium text-th-3 block mb-1.5">Merge Strategy</label>
                        <Select
                          value={repoForm.merge_strategy ?? 'squash'}
                          onChange={(e) => setRepoForm((p) => ({ ...p, merge_strategy: e.target.value }))}
                          disabled={!canEdit}
                          className="w-full"
                        >
                          <option value="squash">Squash</option>
                          <option value="merge">Merge commit</option>
                          <option value="rebase">Rebase</option>
                        </Select>
                      </div>
                      <div>
                        <label className="text-[11px] font-medium text-th-3 block mb-1.5">Min AI Confidence</label>
                        <input
                          type="number" min={0} max={1} step={0.05}
                          value={repoForm.fix_confidence_min ?? 0.75}
                          onChange={(e) => setRepoForm((p) => ({ ...p, fix_confidence_min: parseFloat(e.target.value) }))}
                          disabled={!canEdit}
                          className="w-full h-8 bg-th-surface-2 border border-th rounded-md px-2 text-xs text-th-2 focus:outline-none focus:border-th-accent disabled:opacity-40"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-medium text-th-3 block mb-1.5">Source Root Prefix</label>
                        <Input
                          placeholder="e.g. packages/web"
                          value={repoForm.source_root_prefix ?? ''}
                          onChange={(e) => setRepoForm((p) => ({ ...p, source_root_prefix: e.target.value }))}
                          disabled={!canEdit}
                        />
                      </div>
                    </div>
                    <div>
                      <ToggleRow
                        label="Auto-merge on approval"
                        description="Automatically merge the PR when a reviewer approves it"
                        checked={repoForm.auto_merge_enabled ?? false}
                        onChange={(v) => setRepoForm((p) => ({ ...p, auto_merge_enabled: v }))}
                        disabled={!canEdit}
                      />
                    </div>
                    {canEdit && (
                      <Button size="sm" onClick={() => void saveRepo()} loading={repoSaving}>
                        Save Changes
                      </Button>
                    )}
                  </div>
                </Card>
              ) : (
                <>
                  {!showRepoForm && (
                    <EmptyState
                      icon={<GitBranch size={16} />}
                      title="No repository connected"
                      description="Connect a GitHub repository to enable autofix PRs."
                      action={
                        <a
                          href={`https://github.com/apps/${import.meta.env.VITE_GITHUB_APP_NAME ?? ''}/installations/new`}
                          target="_blank" rel="noreferrer"
                          className="text-th-accent-3 hover:text-th inline-flex items-center gap-1 text-xs"
                        >
                          Install GitHub App first to get an installation ID <ExternalLink size={10} />
                        </a>
                      }
                    />
                  )}
                  <AnimatePresence>
                    {showRepoForm && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <Card>
                          <div className="space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="text-[11px] font-medium text-th-3 block mb-1.5">GitHub Owner</label>
                                <Input placeholder="acme-corp" value={repoForm.github_owner} onChange={(e) => setRepoForm((p) => ({ ...p, github_owner: e.target.value }))} />
                              </div>
                              <div>
                                <label className="text-[11px] font-medium text-th-3 block mb-1.5">Repository</label>
                                <Input placeholder="my-app" value={repoForm.github_repo} onChange={(e) => setRepoForm((p) => ({ ...p, github_repo: e.target.value }))} />
                              </div>
                              <div>
                                <label className="text-[11px] font-medium text-th-3 block mb-1.5">Default Branch</label>
                                <Input placeholder="main" value={repoForm.default_branch ?? 'main'} onChange={(e) => setRepoForm((p) => ({ ...p, default_branch: e.target.value }))} />
                              </div>
                              <div>
                                <label className="text-[11px] font-medium text-th-3 block mb-1.5">Installation ID</label>
                                <Input
                                  type="number"
                                  placeholder="12345678"
                                  value={repoForm.installation_id || ''}
                                  onChange={(e) => setRepoForm((p) => ({ ...p, installation_id: parseInt(e.target.value, 10) || 0 }))}
                                />
                              </div>
                              <div>
                                <label className="text-[11px] font-medium text-th-3 block mb-1.5">Min Severity</label>
                                <Select value={repoForm.min_severity ?? 'high'} onChange={(e) => setRepoForm((p) => ({ ...p, min_severity: e.target.value }))} className="w-full">
                                  <option value="low">Low</option>
                                  <option value="medium">Medium</option>
                                  <option value="high">High</option>
                                  <option value="critical">Critical</option>
                                </Select>
                              </div>
                              <div>
                                <label className="text-[11px] font-medium text-th-3 block mb-1.5">Merge Strategy</label>
                                <Select value={repoForm.merge_strategy ?? 'squash'} onChange={(e) => setRepoForm((p) => ({ ...p, merge_strategy: e.target.value }))} className="w-full">
                                  <option value="squash">Squash</option>
                                  <option value="merge">Merge commit</option>
                                  <option value="rebase">Rebase</option>
                                </Select>
                              </div>
                            </div>
                            <Button
                              size="sm"
                              onClick={() => void saveRepo()}
                              loading={repoSaving}
                              disabled={!repoForm.github_owner || !repoForm.github_repo || !repoForm.installation_id}
                            >
                              Connect Repository
                            </Button>
                          </div>
                        </Card>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </>
              )}
            </section>

            {/* Environments */}
            <section>
              <div className="mb-3">
                <h2 className="text-sm font-semibold text-th">Environments</h2>
                <p className="text-[11px] text-th-3 mt-0.5">Configure capture and replay settings per environment</p>
              </div>
              <div className="anim-stagger space-y-3">
                {envs.map((env) => (
                  <Card key={env.id}>
                    <CardHeader>
                      <div>
                        <CardTitle className="capitalize">{env.name}</CardTitle>
                        <span className="text-[10px] text-th-3">v{env.config_version}</span>
                      </div>
                      {saving[env.id] && (
                        <svg className="animate-spin h-3.5 w-3.5 text-th-3" fill="none" viewBox="0 0 24 24" aria-label="Saving">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                      )}
                    </CardHeader>

                    <div className="space-y-4">
                      {/* Toggles */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <ToggleRow
                          label="Session Replay"
                          description="Record user sessions"
                          checked={env.replay_enabled}
                          onChange={(v) => void updateEnv(env.id, { replay_enabled: v })}
                          disabled={saving[env.id] || !canEdit}
                        />
                        <ToggleRow
                          label="Screenshot on Error"
                          description="Capture screenshots"
                          checked={env.screenshot_on_error}
                          onChange={(v) => void updateEnv(env.id, { screenshot_on_error: v })}
                          disabled={saving[env.id] || !canEdit}
                        />
                      </div>

                      {/* Sampling */}
                      <div>
                        <div className="text-[10px] font-semibold text-th-3 uppercase tracking-widest mb-2">Sampling Rates</div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {[
                            { key: 'sampling_click', label: 'Click', value: env.sampling_click },
                            { key: 'sampling_navigation', label: 'Navigation', value: env.sampling_navigation },
                            { key: 'sampling_console', label: 'Console', value: env.sampling_console },
                            { key: 'sampling_api', label: 'API', value: env.sampling_api },
                            { key: 'sampling_error', label: 'Error', value: env.sampling_error },
                          ].map((s) => (
                            <div key={s.key}>
                              <label className="text-[10px] text-th-3 block mb-1">{s.label}</label>
                              <input
                                type="number"
                                min={0} max={1} step={0.01}
                                value={s.value}
                                onChange={(e) => void updateEnv(env.id, { [s.key]: parseFloat(e.target.value) })}
                                disabled={saving[env.id] || !canEdit}
                                className="w-full h-7 bg-th-surface-2 border border-th rounded-md px-2 text-xs text-th-2 focus:outline-none focus:border-th-accent disabled:opacity-40"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

function ToggleRow({ label, description, checked, onChange, disabled }: {
  label: string; description: string; checked: boolean;
  onChange: (v: boolean) => void; disabled?: boolean;
}) {
  return (
    <label className={cn('flex items-start gap-3 cursor-pointer', disabled && 'opacity-50 cursor-not-allowed')}>
      <div
        onClick={() => !disabled && onChange(!checked)}
        className={cn(
          'relative w-8 h-4 rounded-full transition-colors duration-200 flex-shrink-0 mt-0.5',
          checked ? 'bg-th-accent' : 'bg-th-3'
        )}
      >
        <div className={cn(
          'absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform duration-200',
          checked ? 'translate-x-4' : 'translate-x-0.5'
        )} />
      </div>
      <div>
        <div className="text-xs font-medium text-th-2">{label}</div>
        <div className="text-[10px] text-th-3">{description}</div>
      </div>
    </label>
  );
}
