import type { Product } from "~/utils/api/types";

export function useCustomerPrice(clientId: Ref<string>) {
  const http = useApiClient();
  const { setError } = useFlash();
  const rates = ref<Record<string, string>>({});
  const pricingReady = ref(false);
  watch(
    clientId,
    async (id, _, invalidate) => {
      let current = true;
      invalidate(() => {
        current = false;
      });
      pricingReady.value = false;
      rates.value = {};
      if (!id) return;
      try {
        const result = await http.get<Record<string, string>>(
          "/operations/clients/" + id + "/quote",
        );
        if (current) {
          rates.value = result;
          pricingReady.value = true;
        }
      } catch (error) {
        if (current) setError(error);
      }
    },
    { flush: "sync" },
  );
  return {
    pricingReady,
    unitPriceFor: (product: Product) =>
      Number(rates.value[product.id] ?? product.businessPrice),
  };
}
