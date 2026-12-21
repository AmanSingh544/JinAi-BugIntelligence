import { useState } from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { RuleBuilder } from './RuleBuilder';
import { emptyGroup, type RuleConditionGroup } from '../lib/ruleConditions';

let latest: RuleConditionGroup;
function Harness() {
  const [value, setValue] = useState<RuleConditionGroup>(() => (latest = emptyGroup()));
  return (
    <RuleBuilder
      value={value}
      onChange={(next) => {
        latest = next;
        setValue(next);
      }}
    />
  );
}

describe('RuleBuilder', () => {
  it('builds "severity AND (occurrences OR users)" with a nested group', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /add group/i }));

    const group = screen.getByRole('group', { name: /level 2/i });
    // New groups default to the opposite of their parent, so this one is ANY.
    expect(within(group).getByRole('radio', { name: 'ANY' })).toHaveAttribute('aria-checked', 'true');

    fireEvent.change(within(group).getByLabelText('What to check'), { target: { value: 'cluster.occurrences' } });
    fireEvent.click(within(group).getByRole('button', { name: /add condition/i }));
    const fields = within(group).getAllByLabelText('What to check');
    fireEvent.change(fields[1], { target: { value: 'session.unique_users' } });

    expect(latest).toEqual({
      operator: 'all',
      conditions: [
        { field: 'error.severity', op: '>=', value: 'high' },
        {
          operator: 'any',
          conditions: [
            { field: 'cluster.occurrences', op: '>=', value: 10 },
            { field: 'session.unique_users', op: '>=', value: 10 },
          ],
        },
      ],
    });
    expect(screen.getByTestId('rule-summary')).toHaveTextContent(
      'severity is at least High and (number of times it happened is at least 10 or number of users affected is at least 10)',
    );
  });

  it('removes a group', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /add group/i }));
    fireEvent.click(screen.getByRole('button', { name: /remove this group/i }));
    expect(latest.conditions).toHaveLength(1);
  });

  it('stops offering groups at the deepest level', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /add group/i }));
    const level2 = screen.getByRole('group', { name: /level 2/i });
    fireEvent.click(within(level2).getByRole('button', { name: /add group/i }));
    const level3 = screen.getByRole('group', { name: /level 3/i });
    expect(within(level3).queryByRole('button', { name: /add group/i })).toBeNull();
  });
});
