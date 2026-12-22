import {
  adminDashboardDao,
  type DailySalesPoint,
  type LatestOrderRow,
  type LowStockVariantRow,
  type OrderStatusCounts,
  type TopFabricRow,
} from "../dao/adminDashboard.dao";

export interface DashboardDailyBucket {
  date: string;
  label: string;
  orders: number;
  revenuePaise: number;
}

export interface DashboardSummaryResponse {
  today: {
    orders: number;
    revenuePaise: number;
  };
  last7Days: {
    orders: number;
    revenuePaise: number;
    dailySeries: DashboardDailyBucket[];
  };
  last30Days: {
    orders: number;
    revenuePaise: number;
    dailySeries: DashboardDailyBucket[];
  };
  pendingOrdersCount: number;
  orderStatusCounts: OrderStatusCounts;
  lowStockThreshold: number;
  lowStockProducts: LowStockVariantRow[];
  latestOrders: Array<
    Omit<LatestOrderRow, "createdAt"> & { createdAt: string }
  >;
  topSellingFabrics: TopFabricRow[];
}

const formatIsoDateUtc = (date: Date): string =>
  date.toISOString().slice(0, 10);

const formatShortLabel = (isoDate: string): string => {
  const parsed = new Date(`${isoDate}T00:00:00.000Z`);
  return parsed.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
};

const buildDenseSeries = (
  days: number,
  rawPoints: DailySalesPoint[],
  now: Date
): DashboardDailyBucket[] => {
  const byDate = new Map<string, DailySalesPoint>();
  for (const pt of rawPoints) {
    byDate.set(pt.date, pt);
  }

  const buckets: DashboardDailyBucket[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const d = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset)
    );
    const iso = formatIsoDateUtc(d);
    const match = byDate.get(iso);
    buckets.push({
      date: iso,
      label: formatShortLabel(iso),
      orders: match?.orders ?? 0,
      revenuePaise: match?.revenuePaise ?? 0,
    });
  }
  return buckets;
};

const sumSeries = (
  series: DashboardDailyBucket[]
): { orders: number; revenuePaise: number } =>
  series.reduce(
    (acc, item) => ({
      orders: acc.orders + item.orders,
      revenuePaise: acc.revenuePaise + item.revenuePaise,
    }),
    { orders: 0, revenuePaise: 0 }
  );

export const adminDashboardService = {
  async getSummary(): Promise<DashboardSummaryResponse> {
    const now = new Date();
    const startOf30Days = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 29)
    );

    const lowStockThreshold = await adminDashboardDao.getLowStockThreshold();

    const [
      raw30Days,
      pendingOrdersCount,
      orderStatusCounts,
      lowStockProducts,
      latestOrders,
      topSellingFabrics,
    ] = await Promise.all([
      adminDashboardDao.getDailySalesSince(startOf30Days),
      adminDashboardDao.getPendingOrdersCount(),
      adminDashboardDao.getOrderStatusCounts(),
      adminDashboardDao.getLowStockVariants(lowStockThreshold),
      adminDashboardDao.getLatestOrders(6),
      adminDashboardDao.getTopSellingFabrics(5),
    ]);

    const series30 = buildDenseSeries(30, raw30Days, now);
    const series7 = series30.slice(-7);
    const todayBucket = series30[series30.length - 1] ?? {
      orders: 0,
      revenuePaise: 0,
    };

    const totals7 = sumSeries(series7);
    const totals30 = sumSeries(series30);

    return {
      today: {
        orders: todayBucket.orders,
        revenuePaise: todayBucket.revenuePaise,
      },
      last7Days: {
        orders: totals7.orders,
        revenuePaise: totals7.revenuePaise,
        dailySeries: series7,
      },
      last30Days: {
        orders: totals30.orders,
        revenuePaise: totals30.revenuePaise,
        dailySeries: series30,
      },
      pendingOrdersCount,
      orderStatusCounts,
      lowStockThreshold,
      lowStockProducts,
      latestOrders: latestOrders.map((order) => ({
        ...order,
        createdAt: order.createdAt.toISOString(),
      })),
      topSellingFabrics,
    };
  },
};
