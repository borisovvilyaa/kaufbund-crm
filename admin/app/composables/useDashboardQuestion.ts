// One-time navigation handoff. Keep the question out of URLs and browser storage.
export function useDashboardQuestion() {
  return useState<{ id: string; ownerId: string; text: string } | null>(
    "dashboard-ai-question",
    () => null,
  );
}
