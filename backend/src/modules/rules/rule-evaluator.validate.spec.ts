import { validateRuleConditions } from './rule-evaluator';

describe('validateRuleConditions', () => {
  it('accepts the dashboard (nested) format', () => {
    expect(
      validateRuleConditions({
        operator: 'all',
        conditions: [
          { field: 'error.severity', op: '>=', value: 'high' },
          {
            operator: 'any',
            conditions: [{ field: 'cluster.occurrences', op: '>', value: 5 }],
          },
        ],
      }),
    ).toBeNull();
  });

  it('accepts the legacy flat format', () => {
    expect(
      validateRuleConditions({
        all: [{ field: 'error.status_code', op: '=', value: '500' }],
      }),
    ).toBeNull();
  });

  it('rejects `operator` used in place of `op` on a condition', () => {
    expect(
      validateRuleConditions({
        all: [{ field: 'error.severity', operator: '>=', value: 'low' }],
      }),
    ).toMatch(/op must be one of/);
  });

  it.each([
    [{ all: [] }, /non-empty/],
    [{ all: [{ field: 'nope', op: '=', value: 1 }] }, /field must be one of/],
    [
      { all: [{ field: 'error.severity', op: '>=', value: 'urgent' }] },
      /value must be one of/,
    ],
    [
      { all: [{ field: 'cluster.occurrences', op: '>', value: 'many' }] },
      /value must be a number/,
    ],
    [{ operator: 'some', conditions: [] }, /operator must be/],
    [null, /must be an object/],
  ])('rejects %j', (input, message) => {
    expect(validateRuleConditions(input)).toMatch(message);
  });

  it('limits nesting depth', () => {
    const leaf = { field: 'error.severity', op: '>=', value: 'low' };
    const deep = {
      operator: 'all',
      conditions: [
        {
          operator: 'all',
          conditions: [
            {
              operator: 'all',
              conditions: [{ operator: 'all', conditions: [leaf] }],
            },
          ],
        },
      ],
    };
    expect(validateRuleConditions(deep)).toMatch(/nested at most/);
  });
});
