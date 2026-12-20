import { DashboardAnalyticsService } from './dashboard-analytics.service';

describe('DashboardAnalyticsService.getOverview', () => {
  it('counts dispatched bugs as open and returns the split', async () => {
    const counts: Record<string, number> = {
      all: 20,
      new: 4,
      tracker: 8,
      regr: 1,
    };
    const prisma = {
      bug: {
        count: jest.fn(({ where }: any) => {
          if (where.regression_detected_at) return counts.regr;
          if (where.status === 'dispatched') return counts.tracker;
          if (where.status?.in) return counts.new;
          return counts.all;
        }),
      },
      projectIntegration: { count: jest.fn().mockResolvedValue(2) },
    };
    const service = new (DashboardAnalyticsService as any)(prisma);

    const result = await service.getOverview('p1');

    expect(result).toEqual({
      totalBugs: 20,
      openBugs: 12,
      newBugs: 4,
      inTrackerBugs: 8,
      regressions: 1,
      activeIntegrations: 2,
    });
    const newCall = prisma.bug.count.mock.calls.find(
      ([a]: any) => a.where.status?.in,
    );
    expect(newCall?.[0].where.status.in).toEqual(['open', 'ai_failed']);
  });
});
