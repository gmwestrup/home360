export type Values = Record<string, string | number | undefined>;
export type Row = Values & { id: string; type: string; propertyId?: string; name?: string };
export type Field = { key: string; label: string; type: string; required?: boolean; options?: string[] | string };
export type User = { id: string; login: string; name: string; role: 'owner' | 'member' };
export type Data = {
  user: User; household: { name: string; accent?: string }; records: Row[];
  schemas: Record<string, Field[]>; members: User[]; version: string;
};
export type Status = { setup: boolean; requiresSetupCode: boolean; version: string };

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
export async function api<T = void>(path: string, method = 'GET', input?: object): Promise<T> {
  const file = input instanceof FormData;
  const headers: Record<string, string> = { 'X-Home360': '1' };
  if (input && !file) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api' + path, { method, headers, body: file ? input : input ? JSON.stringify(input) : undefined });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new ApiError(body.error || 'Home360 could not complete this request.', response.status);
  }
  if (response.status === 204 || response.headers.get('content-length') === '0') return undefined as T;
  return response.json();
}

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
export const money = (amount: string | number | undefined) => amount == null || amount === '' ? '—' : dollars.format(Number(amount));
export const pretty = (date: string | number | undefined) => typeof date !== 'string' || !date ? '—' :
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'));
export const day = () => {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((num, i) => String(num).padStart(i ? 2 : 4, '0')).join('-');
};
export const daysLeft = (date: unknown) => typeof date === 'string' ? Math.round((Date.parse(date) - Date.parse(day())) / 86400000) : Infinity;
export const monthly = (row: Row) => Number(row.amount ?? 0) * ({ Weekly: 52 / 12, Quarterly: 1 / 3, Yearly: 1 / 12 }[String(row.frequency)] ?? 1);
export const add = (rows: Row[], key: string) => rows.reduce((sum, row) => sum + Number(row[key] ?? 0), 0);
export const byType = (rows: Row[], type: string) => rows.filter(row => row.type === type);
export const displayName = (row: Row) => row.name || String(row.category ?? 'Record');
export const scheduled = (row: Row, rows: Row[]) => {
  const vehicle = rows.find(v => v.type === 'vehicles' && v.assetId === row.assetId);
  return !row.closed && (daysLeft(row.due) <= 7 || (row.dueMileage != null && Number(vehicle?.odometer) >= Number(row.dueMileage)));
};

