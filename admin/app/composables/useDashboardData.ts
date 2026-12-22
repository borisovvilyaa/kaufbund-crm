import type { AuditLog, Order } from "~/utils/api/types";

type MetricKey = "newOrders" | "draftOrders" | "confirmedOrders" | "products";
type LoadState = "loading" | "ready" | "failed";

export function useDashboardData() {
  const api = useApi();
  const auth = useAuthStore();
  const metrics = reactive<Record<MetricKey, number | null>>({
    newOrders: null,
    draftOrders: null,
    confirmedOrders: null,
    products: null,
  });
  const metricLoading = reactive<Record<MetricKey, boolean>>({
    newOrders: true,
    draftOrders: true,
    confirmedOrders: true,
    products: true,
  });
  const metricFailed = reactive<Record<MetricKey, boolean>>({
    newOrders: false,
    draftOrders: false,
    confirmedOrders: false,
    products: false,
  });
  const inventory = reactive({
    total: null as number | null,
    lowStock: null as number | null,
    outOfStock: null as number | null,
  });
  const inventoryState = ref<LoadState>("loading");
  const recentOrders = ref<Order[]>([]);
  const ordersState = ref<LoadState>("loading");
  const activity = ref<AuditLog[]>([]);
  const activityState = ref<LoadState>("loading");
  const refreshing = ref(false);
  let retryAt = 0;
  let delay = 5000;
  const stale = ref(false);
  const lastSuccess = ref("");
  const keys = Object.keys(metrics) as MetricKey[];
  async function refresh() {
    if (refreshing.value || Date.now() < retryAt) return;
    refreshing.value = true;
    try {
      const result = await api.overview();
      if (!("orders" in result)) throw new Error("Invalid overview");
      const { orders } = result;
      for (const key of keys) {
        metrics[key] =
          key === "products" ? result.products : (orders?.[key] ?? null);
        metricFailed[key] = false;
      }
      recentOrders.value = orders?.recent ?? [];
      activity.value = result.activity ?? [];
      Object.assign(
        inventory,
        result.inventory ?? { total: null, lowStock: null, outOfStock: null },
      );
      ordersState.value = inventoryState.value = activityState.value = "ready";
      stale.value = false;
      lastSuccess.value = new Date().toLocaleTimeString();
      delay = 5000;
    } catch (error) {
      stale.value = true;
      if (!lastSuccess.value) {
        for (const key of keys) metricFailed[key] = true;
        ordersState.value =
          inventoryState.value =
          activityState.value =
            "failed";
      }
      if ((error as { statusCode?: number })?.statusCode === 429) {
        delay = Math.min(delay * 2, 60000);
        retryAt = Date.now() + delay;
      }
    } finally {
      for (const key of keys) metricLoading[key] = false;
      refreshing.value = false;
    }
  }
  const reloadActivity = refresh,
    reloadInventory = refresh,
    reloadOrders = refresh;
  onNuxtReady(() => {
    if (auth.sessionChecked) void refresh();
  });
  return {
    stale,
    lastSuccess,
    metrics,
    metricLoading,
    metricFailed,
    inventory,
    inventoryState,
    recentOrders,
    ordersState,
    activity,
    activityState,
    refresh,
    reloadInventory,
    reloadOrders,
    reloadActivity,
    refreshing,
  };
}
