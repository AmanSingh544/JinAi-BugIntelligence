import { Plus, X, FolderPlus, Info } from 'lucide-react';
import { Button } from './ui/Button';
import { Input, Select } from './ui/Input';
import { cn } from '../lib/utils';
import {
  FIELDS,
  FIELD_META,
  OPS,
  OP_LABELS,
  SEVERITIES,
  MAX_GROUP_DEPTH,
  appendAt,
  defaultCondition,
  describeGroup,
  emptyGroup,
  isGroup,
  removeAt,
  updateAt,
  validateCondition,
  type GroupOperator,
  type RuleCondition,
  type RuleConditionGroup,
  type RuleField,
} from '../lib/ruleConditions';

interface RuleBuilderProps {
  value: RuleConditionGroup;
  onChange: (next: RuleConditionGroup) => void;
  /** Show per-condition problems (after the admin tries to save). */
  showErrors?: boolean;
}

/**
 * Visual editor for nested rule conditions. Each box is a group whose items
 * must ALL or ANY match; a group can contain conditions and smaller groups,
 * so "severity is High and (it happened 50 times or hit 10 users)" is a
 * condition plus a group. A plain-English sentence under the editor reads
 * the whole rule back.
 */
export function RuleBuilder({ value, onChange, showErrors = false }: RuleBuilderProps) {
  return (
    <div className="space-y-3">
      <GroupEditor
        group={value}
        path={[]}
        depth={1}
        showErrors={showErrors}
        onUpdate={(path, fn) => onChange(updateAt(value, path, fn))}
        onRemove={(path) => onChange(removeAt(value, path))}
        onAppend={(path, node) => onChange(appendAt(value, path, node))}
      />
      <RuleSummary group={value} />
    </div>
  );
}

export function RuleSummary({ group }: { group: RuleConditionGroup }) {
  return (
    <div
      className="flex items-start gap-2 rounded-md border border-th-accent/30 bg-th-accent/5 px-3 py-2 text-xs text-th-2"
      aria-live="polite"
      data-testid="rule-summary"
    >
      <Info size={13} className="mt-0.5 flex-shrink-0 text-th-accent" />
      <p>
        <span className="font-semibold text-th">In plain words: </span>
        this rule runs when {describeGroup(group)}.
      </p>
    </div>
  );
}

type Updater = (path: number[], fn: (node: RuleConditionGroup | RuleCondition) => RuleConditionGroup | RuleCondition) => void;

interface GroupEditorProps {
  group: RuleConditionGroup;
  path: number[];
  depth: number;
  showErrors: boolean;
  onUpdate: Updater;
  onRemove: (path: number[]) => void;
  onAppend: (path: number[], node: RuleCondition | RuleConditionGroup) => void;
}

// One tint per nesting level so admins can see which box a condition is in.
const LEVEL_STYLES = [
  '',
  'border-l-4 border-l-th-accent bg-th-accent/[0.04]',
  'border-l-4 border-l-amber-500 bg-amber-500/[0.05]',
];

function GroupEditor({ group, path, depth, showErrors, onUpdate, onRemove, onAppend }: GroupEditorProps) {
  const isRoot = depth === 1;
  const joiner = group.operator === 'all' ? 'AND' : 'OR';
  const canNest = depth < MAX_GROUP_DEPTH;
  const setOperator = (op: GroupOperator) => onUpdate(path, (g) => ({ ...(g as RuleConditionGroup), operator: op }));

  return (
    <div
      role="group"
      aria-label={isRoot ? 'Rule conditions' : `Group of conditions, level ${depth}`}
      className={cn(
        'rounded-lg border border-th p-3 space-y-2',
        isRoot ? 'bg-th-surface' : LEVEL_STYLES[depth - 1],
      )}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs text-th-2">
        <span>{isRoot ? 'Run this rule when' : 'Where'}</span>
        <OperatorToggle value={group.operator} onChange={setOperator} />
        <span>of these are true:</span>
        {!isRoot && (
          <Button
            size="xs"
            variant="ghost"
            className="ml-auto"
            aria-label="Remove this group"
            onClick={() => onRemove(path)}
          >
            <X size={11} /> Remove group
          </Button>
        )}
      </div>

      <ul className="space-y-2">
        {group.conditions.map((node, i) => {
          const childPath = [...path, i];
          return (
            <li key={childPath.join('.')} className="space-y-2">
              {i > 0 && (
                <div className="flex items-center gap-2" aria-hidden="true">
                  <span
                    className={cn(
                      'rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wider',
                      joiner === 'AND' ? 'bg-th-accent/15 text-th-accent' : 'bg-amber-500/15 text-amber-500',
                    )}
                  >
                    {joiner}
                  </span>
                  <span className="h-px flex-1 bg-[var(--th-border-sub)]" />
                </div>
              )}
              {isGroup(node) ? (
                <GroupEditor
                  group={node}
                  path={childPath}
                  depth={depth + 1}
                  showErrors={showErrors}
                  onUpdate={onUpdate}
                  onRemove={onRemove}
                  onAppend={onAppend}
                />
              ) : (
                <ConditionRow
                  condition={node}
                  showErrors={showErrors}
                  canRemove={!(isRoot && group.conditions.length === 1)}
                  onChange={(next) => onUpdate(childPath, () => next)}
                  onRemove={() => onRemove(childPath)}
                />
              )}
            </li>
          );
        })}
      </ul>

      {showErrors && group.conditions.length === 0 && (
        <p className="text-[11px] text-red-400">This group is empty. Add a condition or remove the group.</p>
      )}

      <div className="flex flex-wrap gap-2 pt-1">
        <Button size="xs" variant="ghost" onClick={() => onAppend(path, defaultCondition())}>
          <Plus size={11} /> Add condition
        </Button>
        {canNest && (
          <Button
            size="xs"
            variant="ghost"
            title="A group lets you mix AND and OR, e.g. High severity AND (many users OR many occurrences)"
            onClick={() => onAppend(path, emptyGroup(group.operator === 'all' ? 'any' : 'all'))}
          >
            <FolderPlus size={11} /> Add group
          </Button>
        )}
      </div>
    </div>
  );
}

function OperatorToggle({ value, onChange }: { value: GroupOperator; onChange: (v: GroupOperator) => void }) {
  const options: Array<{ v: GroupOperator; label: string; title: string }> = [
    { v: 'all', label: 'ALL', title: 'Every item below must be true (AND)' },
    { v: 'any', label: 'ANY', title: 'At least one item below must be true (OR)' },
  ];
  return (
    <div role="radiogroup" aria-label="Match all or any" className="inline-flex rounded-md border border-th overflow-hidden">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          role="radio"
          aria-checked={value === o.v}
          title={o.title}
          onClick={() => onChange(o.v)}
          className={cn(
            'px-2.5 h-6 text-[11px] font-semibold transition-colors pointer-coarse:h-9 pointer-coarse:px-3.5',
            value === o.v ? 'bg-th-accent text-white' : 'text-th-3 hover:text-th-2',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

interface ConditionRowProps {
  condition: RuleCondition;
  showErrors: boolean;
  canRemove: boolean;
  onChange: (next: RuleCondition) => void;
  onRemove: () => void;
}

function ConditionRow({ condition, showErrors, canRemove, onChange, onRemove }: ConditionRowProps) {
  const meta = FIELD_META[condition.field];
  const error = showErrors ? validateCondition(condition) : null;

  function changeField(field: RuleField) {
    // Severity and numbers take different values, so reset to a sensible one.
    if (FIELD_META[field].kind !== meta?.kind) onChange({ ...defaultCondition(field), op: condition.op });
    else onChange({ ...condition, field });
  }

  return (
    <div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Select
          aria-label="What to check"
          title={meta?.hint}
          value={condition.field}
          onChange={(e) => changeField(e.target.value as RuleField)}
          className="w-full sm:w-52 sm:flex-none"
        >
          {FIELDS.map((f) => <option key={f} value={f}>{FIELD_META[f].label}</option>)}
        </Select>
        <div className="flex gap-2 items-center">
          <Select
            aria-label="Comparison"
            value={condition.op}
            onChange={(e) => onChange({ ...condition, op: e.target.value as RuleCondition['op'] })}
            className="flex-1 sm:w-32 sm:flex-none"
          >
            {OPS.map((o) => <option key={o} value={o}>{OP_LABELS[o]}</option>)}
          </Select>
          {meta?.kind === 'severity' ? (
            <Select
              aria-label="Severity"
              value={String(condition.value)}
              onChange={(e) => onChange({ ...condition, value: e.target.value })}
              className="flex-1 sm:w-28 sm:flex-none"
            >
              {SEVERITIES.map((s) => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
            </Select>
          ) : (
            <Input
              aria-label="Value"
              aria-invalid={!!error}
              type="number"
              inputMode="numeric"
              min={0}
              placeholder={condition.field === 'error.status_code' ? '500' : '10'}
              value={String(condition.value)}
              onChange={(e) => onChange({ ...condition, value: e.target.value })}
              className={cn('flex-1 sm:w-28 sm:flex-none', error && 'border-red-500/60')}
            />
          )}
          <Button
            size="sm"
            variant="ghost"
            aria-label="Remove condition"
            title={canRemove ? 'Remove condition' : 'A rule needs at least one condition'}
            disabled={!canRemove}
            onClick={onRemove}
          >
            <X size={12} />
          </Button>
        </div>
      </div>
      {error && <p className="mt-1 text-[11px] text-red-400">{error}</p>}
    </div>
  );
}
