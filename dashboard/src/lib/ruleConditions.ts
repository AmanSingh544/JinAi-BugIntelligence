// Rule conditions as the backend stores and evaluates them
// (backend/src/modules/rules/rule-evaluator.ts). A rule is a group of
// conditions; a group can hold other groups, up to MAX_GROUP_DEPTH levels.

export type RuleField =
  | 'error.severity'
  | 'error.status_code'
  | 'cluster.occurrences'
  | 'session.unique_users';
export type RuleOp = '=' | '>=' | '<=' | '>';
export type GroupOperator = 'all' | 'any';

export interface RuleCondition {
  field: RuleField;
  op: RuleOp;
  value: string | number;
}

export interface RuleConditionGroup {
  operator: GroupOperator;
  conditions: RuleNode[];
}

export type RuleNode = RuleCondition | RuleConditionGroup;

/** Same limit the backend enforces: the rule itself is level 1. */
export const MAX_GROUP_DEPTH = 3;

export const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;

export const FIELD_META: Record<RuleField, { label: string; noun: string; kind: 'severity' | 'number'; hint: string }> = {
  'error.severity': {
    label: 'Severity',
    noun: 'severity',
    kind: 'severity',
    hint: 'How serious the AI judged the error to be',
  },
  'error.status_code': {
    label: 'HTTP status code',
    noun: 'HTTP status code',
    kind: 'number',
    hint: 'Status code of the failed request, e.g. 500',
  },
  'cluster.occurrences': {
    label: 'Times it happened',
    noun: 'number of times it happened',
    kind: 'number',
    hint: 'How often this error (and similar ones) has occurred',
  },
  'session.unique_users': {
    label: 'Users affected',
    noun: 'number of users affected',
    kind: 'number',
    hint: 'How many different user sessions hit this error',
  },
};

export const FIELDS = Object.keys(FIELD_META) as RuleField[];

export const OP_LABELS: Record<RuleOp, string> = {
  '=': 'is exactly',
  '>=': 'is at least',
  '>': 'is more than',
  '<=': 'is at most',
};
export const OPS = Object.keys(OP_LABELS) as RuleOp[];

export function isGroup(node: RuleNode): node is RuleConditionGroup {
  return typeof node === 'object' && node !== null && 'conditions' in node;
}

export function defaultCondition(field: RuleField = 'error.severity'): RuleCondition {
  return field === 'error.severity'
    ? { field, op: '>=', value: 'high' }
    : { field, op: '>', value: 10 };
}

export function emptyGroup(operator: GroupOperator = 'all'): RuleConditionGroup {
  return { operator, conditions: [defaultCondition()] };
}

/**
 * Turns whatever is stored on a rule into the nested shape. Older rules were
 * saved as `{ all: [...] }` or `{ any: [...] }`; the backend still accepts and
 * evaluates those, and so does the editor.
 */
export function normalizeConditions(raw: unknown): RuleConditionGroup {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { operator: 'all', conditions: [] };
  const r = raw as { all?: unknown; any?: unknown; operator?: unknown; conditions?: unknown };
  if (Array.isArray(r.all)) return { operator: 'all', conditions: r.all.map(normalizeNode) };
  if (Array.isArray(r.any)) return { operator: 'any', conditions: r.any.map(normalizeNode) };
  return {
    operator: r.operator === 'any' ? 'any' : 'all',
    conditions: Array.isArray(r.conditions) ? r.conditions.map(normalizeNode) : [],
  };
}

function normalizeNode(raw: unknown): RuleNode {
  if (raw && typeof raw === 'object' && ('conditions' in raw || 'all' in raw || 'any' in raw)) {
    return normalizeConditions(raw);
  }
  return raw as RuleCondition;
}

/** Copy with number fields sent as numbers, the way the backend stores them. */
export function toPayload(group: RuleConditionGroup): RuleConditionGroup {
  return {
    operator: group.operator,
    conditions: group.conditions.map((n) => {
      if (isGroup(n)) return toPayload(n);
      const kind = FIELD_META[n.field]?.kind;
      return { field: n.field, op: n.op, value: kind === 'number' ? Number(n.value) : n.value };
    }),
  };
}

// ─── Plain-English description ────────────────────────────────────────────────

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function describeCondition(c: RuleCondition): string {
  const meta = FIELD_META[c.field];
  if (!meta) return `${c.field} ${c.op} ${c.value}`;
  const value = meta.kind === 'severity' ? capitalize(String(c.value)) : String(c.value === '' ? '(a number)' : c.value);
  return `${meta.noun} ${OP_LABELS[c.op] ?? c.op} ${value}`;
}

/** e.g. "severity is at least High and (HTTP status code is exactly 500 or …)" */
export function describeGroup(group: RuleConditionGroup, nested = false): string {
  const parts = group.conditions.map((n) => (isGroup(n) ? describeGroup(n, true) : describeCondition(n)));
  if (parts.length === 0) return 'no conditions yet';
  const text = parts.join(group.operator === 'all' ? ' and ' : ' or ');
  return nested && parts.length > 1 ? `(${text})` : text;
}

// ─── Validation (mirrors the backend so the admin sees problems before saving) ─

export interface ValidationIssue {
  /** Index path from the root group, e.g. [1, 0] = first item of the second item. */
  path: number[];
  message: string;
}

export function validateGroup(group: RuleConditionGroup, path: number[] = [], depth = 1): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (depth > MAX_GROUP_DEPTH) {
    issues.push({ path, message: `Groups can only go ${MAX_GROUP_DEPTH} levels deep.` });
    return issues;
  }
  if (group.conditions.length === 0) {
    issues.push({
      path,
      message: path.length === 0 ? 'Add at least one condition.' : 'This group is empty. Add a condition or remove the group.',
    });
  }
  group.conditions.forEach((n, i) => {
    const p = [...path, i];
    if (isGroup(n)) issues.push(...validateGroup(n, p, depth + 1));
    else {
      const msg = validateCondition(n);
      if (msg) issues.push({ path: p, message: msg });
    }
  });
  return issues;
}

export function validateCondition(c: RuleCondition): string | null {
  const meta = FIELD_META[c.field];
  if (!meta) return 'Pick what to check.';
  if (!OPS.includes(c.op)) return 'Pick a comparison.';
  if (meta.kind === 'severity') {
    return (SEVERITIES as readonly string[]).includes(String(c.value)) ? null : 'Pick a severity.';
  }
  if (c.value === '' || c.value === null || !Number.isFinite(Number(c.value))) {
    return `Enter a number for ${meta.noun}.`;
  }
  if (Number(c.value) < 0) return 'Use a number of 0 or more.';
  return null;
}

/** Number of leaf conditions in the tree. */
export function countConditions(group: RuleConditionGroup): number {
  return group.conditions.reduce((n, c) => n + (isGroup(c) ? countConditions(c) : 1), 0);
}

// ─── Immutable tree edits by index path ───────────────────────────────────────

export function updateAt(group: RuleConditionGroup, path: number[], fn: (node: RuleNode) => RuleNode): RuleConditionGroup {
  if (path.length === 0) return fn(group) as RuleConditionGroup;
  const [head, ...rest] = path;
  return {
    ...group,
    conditions: group.conditions.map((n, i) => {
      if (i !== head) return n;
      return rest.length === 0 ? fn(n) : updateAt(n as RuleConditionGroup, rest, fn);
    }),
  };
}

export function removeAt(group: RuleConditionGroup, path: number[]): RuleConditionGroup {
  const parent = path.slice(0, -1);
  const index = path[path.length - 1];
  return updateAt(group, parent, (g) => ({
    ...(g as RuleConditionGroup),
    conditions: (g as RuleConditionGroup).conditions.filter((_, i) => i !== index),
  }));
}

export function appendAt(group: RuleConditionGroup, path: number[], node: RuleNode): RuleConditionGroup {
  return updateAt(group, path, (g) => ({
    ...(g as RuleConditionGroup),
    conditions: [...(g as RuleConditionGroup).conditions, node],
  }));
}

// ─── Starting points for admins who don't want to start from blank ────────────

export const RULE_TEMPLATES: Array<{ name: string; description: string; action: string; conditions: RuleConditionGroup }> = [
  {
    name: 'Critical errors',
    description: 'Send every critical error straight to your tracker',
    action: 'auto_dispatch',
    conditions: { operator: 'all', conditions: [{ field: 'error.severity', op: '=', value: 'critical' }] },
  },
  {
    name: 'Serious and spreading',
    description: 'High severity, and either happening a lot or hitting many users',
    action: 'auto_dispatch',
    conditions: {
      operator: 'all',
      conditions: [
        { field: 'error.severity', op: '>=', value: 'high' },
        {
          operator: 'any',
          conditions: [
            { field: 'cluster.occurrences', op: '>', value: 50 },
            { field: 'session.unique_users', op: '>', value: 10 },
          ],
        },
      ],
    },
  },
  {
    name: 'Server errors',
    description: 'Notify the team about any 500-level server failure',
    action: 'notify',
    conditions: { operator: 'all', conditions: [{ field: 'error.status_code', op: '>=', value: 500 }] },
  },
];
