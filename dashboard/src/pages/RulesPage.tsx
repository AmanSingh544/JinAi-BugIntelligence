import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Shield, Plus, X, Trash2, Play, Pause, AlertCircle, Pencil } from 'lucide-react';
import { request } from '../api';
import { useAuth } from '../hooks/useAuth';
import { Button } from '../components/ui/Button';
import { Input, Select } from '../components/ui/Input';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { cn } from '../lib/utils';
import { RuleBuilder } from '../components/RuleBuilder';
import {
  RULE_TEMPLATES,
  describeGroup,
  emptyGroup,
  normalizeConditions,
  toPayload,
  validateGroup,
  type RuleConditionGroup,
} from '../lib/ruleConditions';

interface Rule {
  id: string;
  project_id: string;
  name: string;
  // Nested `{ operator, conditions }`, or the older flat `{ all: [...] }` / `{ any: [...] }`.
  conditions: unknown;
  action: string;
  is_active: boolean;
  created_at: string;
}

const ACTIONS = ['auto_dispatch', 'notify', 'ignore', 'auto_fix', 'auto_fix_require_approval'];

const ACTION_HINTS: Record<string, string> = {
  auto_dispatch: 'Create a ticket in your connected integration',
  notify: 'Send a notification to the team',
  ignore: 'Hide matching bugs from triage',
  auto_fix: 'Let the AI open a fix straight away',
  auto_fix_require_approval: 'Let the AI prepare a fix that someone approves first',
};

const ACTION_LABELS: Record<string, string> = {
  auto_dispatch: 'Auto-dispatch',
  notify: 'Notify',
  ignore: 'Ignore',
  auto_fix: 'Auto-fix (no approval)',
  auto_fix_require_approval: 'Auto-fix (require approval)',
};

export default function RulesPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { canManage } = useAuth();
  const [rules, setRules] = useState<Rule[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [conditions, setConditions] = useState<RuleConditionGroup>(() => emptyGroup());
  const [action, setAction] = useState('auto_dispatch');
  const [saving, setSaving] = useState(false);
  const [triedSave, setTriedSave] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { if (projectId) void loadRules(); }, [projectId]);

  async function loadRules() {
    if (!projectId) return;
    setLoading(true);
    try { setRules(await request<Rule[]>(`/projects/${projectId}/rules`)); }
    catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }

  function resetForm() {
    setShowAdd(false);
    setEditingId(null);
    setName('');
    setConditions(emptyGroup());
    setAction('auto_dispatch');
    setTriedSave(false);
  }

  function startEdit(rule: Rule) {
    setEditingId(rule.id);
    setName(rule.name);
    setConditions(normalizeConditions(rule.conditions));
    setAction(rule.action);
    setTriedSave(false);
    setError('');
    setShowAdd(true);
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  }

  function applyTemplate(t: (typeof RULE_TEMPLATES)[number]) {
    setName(t.name);
    setAction(t.action);
    setConditions(structuredClone(t.conditions));
  }

  const issues = validateGroup(conditions);
  const formValid = name.trim() !== '' && issues.length === 0;

  async function saveRule() {
    setTriedSave(true);
    if (!projectId || !formValid) return;
    setSaving(true);
    setError('');
    try {
      const body = JSON.stringify({ name: name.trim(), conditions: toPayload(conditions), action });
      if (editingId) {
        await request(`/projects/${projectId}/rules/${editingId}`, { method: 'PATCH', body });
      } else {
        await request(`/projects/${projectId}/rules`, { method: 'POST', body });
      }
      resetForm();
      await loadRules();
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  }

  async function toggleRule(id: string) {
    if (!projectId) return;
    try { await request(`/projects/${projectId}/rules/${id}/toggle`, { method: 'POST' }); await loadRules(); }
    catch { /* quiet */ }
  }

  async function deleteRule(id: string) {
    if (!projectId || !confirm('Delete this rule?')) return;
    try { await request(`/projects/${projectId}/rules/${id}`, { method: 'DELETE' }); await loadRules(); }
    catch { /* quiet */ }
  }

  const canEdit = projectId ? canManage(projectId) : false;

  return (
    <div className="flex flex-col h-full">
      <div className="sticky top-0 z-10 bg-th-bg px-4 sm:px-6 pt-2 pb-1 border-th-sub flex items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-th">Rules</h1>
          <p className="text-xs text-th-3 mt-0.5">Automate actions based on error conditions</p>
        </div>
        {canEdit && (
          <Button size="sm" variant="secondary" onClick={() => (showAdd ? resetForm() : setShowAdd(true))}>
            {showAdd ? <X size={12} /> : <Plus size={12} />}
            {showAdd ? 'Cancel' : 'Add Rule'}
          </Button>
        )}
      </div>
      <div className="p-4 sm:p-6 max-w-100% mx-auto w-full">

      {error && (
        <div className="flex items-center gap-2 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-md px-3 py-2 mb-4">
          <AlertCircle size={12} /> {error}
        </div>
      )}

      <AnimatePresence>
        {showAdd && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden mb-4"
          >
            <Card>
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-th">{editingId ? 'Edit rule' : 'New rule'}</h2>
                </div>

                {!editingId && (
                  <div>
                    <div className="text-[11px] font-medium text-th-3 mb-1.5">Start from an example (optional)</div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {RULE_TEMPLATES.map((t) => (
                        <button
                          key={t.name}
                          type="button"
                          onClick={() => applyTemplate(t)}
                          className="text-left rounded-md border border-th px-3 py-2 hover:border-th-accent/50 hover:bg-th-accent/5 transition-colors"
                        >
                          <div className="text-xs font-medium text-th">{t.name}</div>
                          <div className="text-[11px] text-th-3 mt-0.5">{t.description}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="rule-name" className="text-[11px] font-medium text-th-3 block mb-1.5">1. Name the rule</label>
                  <Input
                    id="rule-name"
                    placeholder="e.g. Critical checkout errors"
                    value={name}
                    aria-invalid={triedSave && !name.trim()}
                    onChange={(e) => setName(e.target.value)}
                    className="sm:max-w-md"
                  />
                  {triedSave && !name.trim() && <p className="mt-1 text-[11px] text-red-400">Give the rule a name.</p>}
                </div>

                <div>
                  <div className="text-[11px] font-medium text-th-3 mb-1.5">2. Choose when it runs</div>
                  <RuleBuilder value={conditions} onChange={setConditions} showErrors={triedSave} />
                </div>

                <div>
                  <label htmlFor="rule-action" className="text-[11px] font-medium text-th-3 block mb-1.5">3. Choose what happens</label>
                  <Select id="rule-action" value={action} onChange={(e) => setAction(e.target.value)} className="w-full sm:w-64">
                    {ACTIONS.map((a) => <option key={a} value={a}>{ACTION_LABELS[a] ?? a}</option>)}
                  </Select>
                  {ACTION_HINTS[action] && <p className="mt-1 text-[11px] text-th-3">{ACTION_HINTS[action]}</p>}
                </div>

                {triedSave && !formValid && (
                  <p className="text-[11px] text-red-400">Fix the highlighted fields before saving.</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" loading={saving} onClick={() => void saveRule()}>
                    {editingId ? 'Save changes' : 'Save rule'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={resetForm}>Cancel</Button>
                </div>
              </div>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {loading ? (
        <div className="space-y-2">
          {[1,2,3].map(i => <div key={i} className="h-16 skeleton rounded-lg" />)}
        </div>
      ) : rules.length === 0 ? (
        <EmptyState
          icon={<Shield size={18} />}
          title="No rules configured"
          description="Rules auto-dispatch, notify, or ignore bugs based on conditions you define."
          action={canEdit ? <Button size="sm" variant="secondary" onClick={() => setShowAdd(true)}><Plus size={12} /> Add first rule</Button> : undefined}
        />
      ) : (
        <div className="anim-stagger space-y-2">
          {rules.map((r) => (
            <motion.div
              key={r.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex items-center justify-between gap-3 bg-th-surface border border-th rounded-lg px-4 py-3"
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className={cn('w-2 h-2 mt-1.5 rounded-full flex-shrink-0', r.is_active ? 'bg-green-400' : 'bg-th-3')} />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-th">{r.name}</div>
                  <div className="text-[11px] text-th-2 mt-0.5">
                    <span className="font-medium">{ACTION_LABELS[r.action] ?? r.action}</span> when {describeGroup(normalizeConditions(r.conditions))}
                  </div>
                </div>
              </div>
              {canEdit && (
                <div className="flex items-center gap-2 flex-shrink-0">
                  <Button size="xs" variant="ghost" onClick={() => startEdit(r)} aria-label={`Edit ${r.name}`}>
                    <Pencil size={10} /> Edit
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => void toggleRule(r.id)}>
                    {r.is_active ? <Pause size={11} /> : <Play size={11} />}
                    {r.is_active ? 'Pause' : 'Activate'}
                  </Button>
                  <Button size="xs" variant="danger" onClick={() => void deleteRule(r.id)}>
                    <Trash2 size={10} />
                  </Button>
                </div>
              )}
            </motion.div>
          ))}
        </div>
      )}
      </div>
    </div>
  );
}
