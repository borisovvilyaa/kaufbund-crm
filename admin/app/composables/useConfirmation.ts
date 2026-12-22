import type { InjectionKey } from "vue";

type Confirm = (message: string, label?: string) => Promise<boolean>;
export const confirmKey: InjectionKey<Confirm> = Symbol("confirmation");
export function useConfirmation() {
  const confirm = inject(confirmKey);
  if (!confirm) throw new Error("Missing confirmation dialog");
  return confirm;
}
