export type Filter = { cohortId: string; ownerId: string; status: string; route: string; from: string; to: string };
export const emptyFilter = (): Filter => ({ cohortId: '', ownerId: '', status: '', route: '', from: '', to: '' });
/** 비어 있지 않은 조건만 */
export function query(filter: Filter, extra: Record<string, string> = {}): string {
  const params = new URLSearchParams([...Object.entries(filter).filter(([, v]) => v), ...Object.entries(extra)]).toString();
  return params && `?${params}`;
}
