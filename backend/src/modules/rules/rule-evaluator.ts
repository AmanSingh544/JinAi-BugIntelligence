import type { Prisma } from '@prisma/client';

export type Severity = 'low' | 'medium' | 'high' | 'critical';

export interface RuleCondition {
  field: 'error.severity' | 'error.status_code' | 'cluster.occurrences' | 'session.unique_users';
  op: '=' | '>=' | '<=' | '>';
  value: string | number;
}

export interface RuleConditionGroup {
  operator: 'all' | 'any';
  conditions: (RuleCondition | RuleConditionGroup)[];
}

interface EvalContext {
  severity: Severity;
  statusCode: number | null;
  clusterOccurrences: number;
  uniqueUsers: number;
}

const SEVERITY_ORDER: Record<Severity, number> = { low: 0, medium: 1, high: 2, critical: 3 };

export function evaluateRule(conditions: RuleConditionGroup, ctx: EvalContext): boolean {
  return evaluateGroup(conditions, ctx);
}

function evaluateGroup(group: RuleConditionGroup, ctx: EvalContext): boolean {
  const results = group.conditions.map((c) =>
    'operator' in c ? evaluateGroup(c, ctx) : evalCondition(c, ctx),
  );

  if (group.operator === 'all') {
    return results.length === 0 ? true : results.every(Boolean);
  }
  return results.length === 0 ? false : results.some(Boolean);
}

function evalCondition(c: RuleCondition, ctx: EvalContext): boolean {
  const { field, op, value } = c;

  switch (field) {
    case 'error.severity': {
      const condLevel = SEVERITY_ORDER[value as Severity] ?? -1;
      const actual = SEVERITY_ORDER[ctx.severity];
      return compare(actual, op, condLevel);
    }
    case 'error.status_code': {
      if (ctx.statusCode === null) return false;
      return compare(ctx.statusCode, op, Number(value));
    }
    case 'cluster.occurrences':
      return compare(ctx.clusterOccurrences, op, Number(value));
    case 'session.unique_users':
      return compare(ctx.uniqueUsers, op, Number(value));
    default:
      return false;
  }
}

function compare(actual: number, op: string, expected: number): boolean {
  switch (op) {
    case '=': return actual === expected;
    case '>=': return actual >= expected;
    case '<=': return actual <= expected;
    case '>': return actual > expected;
    default: return false;
  }
}

export function parseConditions(raw: Prisma.JsonValue): RuleConditionGroup {
  const parsed = raw as { all?: unknown[]; any?: unknown[]; operator?: string; conditions?: unknown[] };

  // Backward compatibility: flat { all: [...] }
  if (parsed?.all && Array.isArray(parsed.all)) {
    return {
      operator: 'all',
      conditions: parsed.all as RuleCondition[],
    };
  }

  if (parsed?.any && Array.isArray(parsed.any)) {
    return {
      operator: 'any',
      conditions: parsed.any as RuleCondition[],
    };
  }

  // Nested format
  if (parsed?.operator && Array.isArray(parsed.conditions)) {
    return {
      operator: parsed.operator as 'all' | 'any',
      conditions: parsed.conditions as (RuleCondition | RuleConditionGroup)[],
    };
  }

  return { operator: 'all', conditions: [] };
}

export const RULE_ACTIONS = [
  'auto_dispatch',
  'notify',
  'ignore',
  'auto_fix',
  'auto_fix_require_approval',
] as const;

const RULE_FIELDS = new Set<string>([
  'error.severity',
  'error.status_code',
  'cluster.occurrences',
  'session.unique_users',
]);
const RULE_OPS = new Set<string>(['=', '>=', '<=', '>']);
const MAX_GROUP_DEPTH = 3;

/**
 * Returns a human-readable reason the conditions are invalid, or null if they
 * are well-formed. Without this, a typo (e.g. `operator` instead of `op`) is
 * saved and the rule silently never matches.
 */
export function validateRuleConditions(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return 'conditions must be an object';
  }
  const parsed = raw as Record<string, unknown>;
  let group: unknown;
  if (Array.isArray(parsed.all)) group = { operator: 'all', conditions: parsed.all };
  else if (Array.isArray(parsed.any)) group = { operator: 'any', conditions: parsed.any };
  else group = parsed;
  return validateGroup(group, 'conditions', 1);
}

function validateGroup(raw: unknown, path: string, depth: number): string | null {
  if (depth > MAX_GROUP_DEPTH) {
    return `${path}: groups can be nested at most ${MAX_GROUP_DEPTH} levels deep`;
  }
  const g = raw as { operator?: unknown; conditions?: unknown };
  if (g.operator !== 'all' && g.operator !== 'any') {
    return `${path}.operator must be "all" or "any"`;
  }
  if (!Array.isArray(g.conditions) || g.conditions.length === 0) {
    return `${path}.conditions must be a non-empty array`;
  }
  for (let i = 0; i < g.conditions.length; i++) {
    const item = g.conditions[i] as Record<string, unknown> | null;
    const itemPath = `${path}.conditions[${i}]`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return `${itemPath} must be an object`;
    }
    const err =
      'conditions' in item
        ? validateGroup(item, itemPath, depth + 1)
        : validateCondition(item, itemPath);
    if (err) return err;
  }
  return null;
}

function validateCondition(c: Record<string, unknown>, path: string): string | null {
  if (typeof c.field !== 'string' || !RULE_FIELDS.has(c.field)) {
    return `${path}.field must be one of ${[...RULE_FIELDS].join(', ')}`;
  }
  if (typeof c.op !== 'string' || !RULE_OPS.has(c.op)) {
    return `${path}.op must be one of ${[...RULE_OPS].join(', ')}`;
  }
  if (c.field === 'error.severity') {
    if (typeof c.value !== 'string' || !(c.value in SEVERITY_ORDER)) {
      return `${path}.value must be one of ${Object.keys(SEVERITY_ORDER).join(', ')}`;
    }
  } else if (c.value === '' || c.value === null || !Number.isFinite(Number(c.value))) {
    return `${path}.value must be a number`;
  }
  return null;
}
