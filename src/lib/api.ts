const rawBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || '';
const normalizedBaseUrl = rawBaseUrl.replace(/\/+$/, '');

export function getApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (!normalizedBaseUrl) {
    return normalizedPath;
  }
  return `${normalizedBaseUrl}${normalizedPath}`;
}

export function getConfiguredApiBaseUrl(): string {
  return normalizedBaseUrl;
}

export async function parseApiJson<T = Record<string, unknown>>(
  res: Response,
  endpointLabel: string
): Promise<T> {
  const rawText = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
  } catch {
    throw new Error(`${endpointLabel} returned non-JSON response (HTTP ${res.status}).`);
  }
  if (!res.ok) {
    throw new Error(
      String(data.message || data.error || `${endpointLabel} failed (HTTP ${res.status}).`)
    );
  }
  return data as T;
}
