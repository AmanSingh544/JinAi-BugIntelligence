import { describe, it, expect } from 'vitest';
import {
  appendAt,
  describeGroup,
  emptyGroup,
  normalizeConditions,
  removeAt,
  toPayload,
  updateAt,
  validateGroup,
  type RuleConditionGroup,
} from './ruleConditions';

const nested: RuleConditionGroup = {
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
};

describe('normalizeConditions', () => {
  it('reads the older flat { all: [...] } format', () => {
    const g = normalizeConditions({ all: [{ field: 'error.severity', op: '=', value: 'critical' }] });
    expect(g).toEqual({ operator: 'all', conditions: [{ field: 'error.severity', op: '=', value: 'critical' }] });
  });

  it('reads the older flat { any: [...] } format', () => {
    expect(normalizeConditions({ any: [] }).operator).toBe('any');
  });

  it('keeps nested groups', () => {
    expect(normalizeConditions(nested)).toEqual(nested);
  });

  it('falls back to an empty group for junk', () => {
    expect(normalizeConditions(null)).toEqual({ operator: 'all', conditions: [] });
  });
});

describe('describeGroup', () => {
  it('reads a nested rule as a sentence with brackets', () => {
    expect(describeGroup(nested)).toBe(
      'severity is at least High and (number of times it happened is more than 50 or number of users affected is more than 10)',
    );
  });
});

describe('validateGroup', () => {
  it('accepts a valid nested rule', () => {
    expect(validateGroup(nested)).toEqual([]);
  });

  it('flags an empty group and a missing number', () => {
    const bad: RuleConditionGroup = {
      operator: 'all',
      conditions: [
        { field: 'cluster.occurrences', op: '>', value: '' },
        { operator: 'any', conditions: [] },
      ],
    };
    const issues = validateGroup(bad);
    expect(issues.map((i) => i.path)).toEqual([[0], [1]]);
  });

  it('rejects groups deeper than the backend allows', () => {
    const deep: RuleConditionGroup = {
      operator: 'all',
      conditions: [{ operator: 'all', conditions: [{ operator: 'all', conditions: [emptyGroup()] }] }],
    };
    expect(validateGroup(deep).some((i) => /levels deep/.test(i.message))).toBe(true);
  });
});

describe('tree edits', () => {
  it('updates, appends and removes by path without mutating', () => {
    const changed = updateAt(nested, [1, 0], () => ({ field: 'error.status_code', op: '=', value: 500 }));
    expect((changed.conditions[1] as RuleConditionGroup).conditions[0]).toEqual({ field: 'error.status_code', op: '=', value: 500 });
    expect((nested.conditions[1] as RuleConditionGroup).conditions[0]).toEqual({ field: 'cluster.occurrences', op: '>', value: 50 });

    const added = appendAt(nested, [1], { field: 'error.severity', op: '=', value: 'low' });
    expect((added.conditions[1] as RuleConditionGroup).conditions).toHaveLength(3);

    const removed = removeAt(nested, [1]);
    expect(removed.conditions).toHaveLength(1);
  });
});

describe('toPayload', () => {
  it('sends numbers as numbers', () => {
    const p = toPayload({ operator: 'all', conditions: [{ field: 'error.status_code', op: '>=', value: '500' }] });
    expect(p.conditions[0]).toEqual({ field: 'error.status_code', op: '>=', value: 500 });
  });
});
