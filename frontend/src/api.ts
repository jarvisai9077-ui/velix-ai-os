import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Platform } from "react-native";

import { storage } from "@/src/utils/storage";

export const BASE = process.env.EXPO_PUBLIC_BACKEND_URL as string;
const TOKEN_KEY = "velix_ws_token";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let tokenP: Promise<string> | null = null;
let offlineListeners: ((o: boolean) => void)[] = [];
export let isOffline = false;

function setOffline(o: boolean) {
  if (o === isOffline) return;
  isOffline = o;
  offlineListeners.forEach((l) => l(o));
}
export function onOffline(l: (o: boolean) => void) {
  offlineListeners.push(l);
  return () => {
    offlineListeners = offlineListeners.filter((x) => x !== l);
  };
}

// Device-bound private workspace: created silently on first launch, token kept in the secure keystore.
export function getToken(): Promise<string> {
  if (!tokenP) {
    tokenP = (async () => {
      const saved = await storage.secureGet(TOKEN_KEY, null);
      if (typeof saved === "string" && saved) return saved;
      const r = await fetch(`${BASE}/api/workspace/bootstrap`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ device_name: `${Platform.OS} device` }),
      });
      if (!r.ok) throw new ApiError("Could not prepare your workspace", r.status);
      const j = await r.json();
      await storage.secureSet(TOKEN_KEY, j.token);
      return j.token as string;
    })().catch((e) => {
      tokenP = null;
      throw e;
    });
  }
  return tokenP;
}

async function resetToken() {
  tokenP = null;
  await storage.secureRemove(TOKEN_KEY);
}

function detail(j: any, fallback: string) {
  const d = j?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d) && d[0]?.msg) return `${d[0].loc?.slice(-1)[0] ?? "field"}: ${d[0].msg}`;
  return fallback;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any } = {}, retried = false): Promise<T> {
  const method = opts.method ?? "GET";
  const cacheKey = `cache_${path.replace(/[^A-Za-z0-9._-]/g, "_")}`;
  let r: Response;
  try {
    const token = await getToken();
    r = await fetch(`${BASE}/api${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    setOffline(true);
    if (method === "GET") {
      const cached = await storage.getItem(cacheKey, null);
      if (typeof cached === "string") return JSON.parse(cached) as T;
    }
    throw new ApiError("You're offline. Check your connection and try again.", 0);
  }
  setOffline(false);
  if (r.status === 401 && !retried) {
    await resetToken();
    return api<T>(path, opts, true);
  }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(detail(j, `Request failed (${r.status})`), r.status);
  if (method === "GET") storage.setItem(cacheKey, JSON.stringify(j));
  return j as T;
}

export function useQ<T = any>(path: string | null, refetchInterval?: number) {
  return useQuery<T>({
    queryKey: [path],
    queryFn: () => api<T>(path as string),
    enabled: !!path,
    refetchInterval,
  });
}

// Mutation that refreshes every cached screen afterwards (local-first lists stay consistent).
export function useM<V = any, T = any>(fn: (v: V) => Promise<T>) {
  const qc = useQueryClient();
  return useMutation<T, ApiError, V>({ mutationFn: fn, onSettled: () => qc.invalidateQueries() });
}

export const post = (p: string, body: any = {}) => api(p, { method: "POST", body });
export const put = (p: string, body: any) => api(p, { method: "PUT", body });
export const del = (p: string) => api(p, { method: "DELETE" });
