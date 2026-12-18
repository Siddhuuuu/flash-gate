import axios, { type AxiosInstance, type InternalAxiosRequestConfig } from "axios";

const RAW_ENV_API_URL = (process.env.NEXT_PUBLIC_API_URL || "").trim().replace(/\/+$/, "");
const RAW_ENV_WS_URL = (process.env.NEXT_PUBLIC_WS_URL || "").trim().replace(/\/+$/, "");

const ENV_API_URL = RAW_ENV_API_URL || "http://localhost:8000";
const ENV_WS_URL = RAW_ENV_WS_URL || "ws://localhost:8000";

function isLocalhostUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url) ||
    /^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url);
}

/**
 * Resolves the API gateway base URL at runtime in the browser so remote HTTPS
 * backends (Render), `localhost:3000 -> localhost:8000` local dev, and
 * single-origin Nginx / HTTPS tunnels all work cleanly.
 */
export function getApiBaseUrl(): string {
  if (!isLocalhostUrl(ENV_API_URL)) {
    return ENV_API_URL;
  }
  if (typeof window === "undefined") return ENV_API_URL;
  const { hostname, port, protocol, origin } = window.location;
  if (port === "3000") {
    if (hostname !== "localhost" && hostname !== "127.0.0.1") {
      return `${protocol}//${hostname}:8000`;
    }
    return ENV_API_URL;
  }
  return origin;
}

export function getWsBaseUrl(): string {
  if (RAW_ENV_WS_URL && !isLocalhostUrl(RAW_ENV_WS_URL)) {
    return RAW_ENV_WS_URL.replace(/^http/i, "ws");
  }
  if (RAW_ENV_API_URL && !isLocalhostUrl(RAW_ENV_API_URL)) {
    return RAW_ENV_API_URL.replace(/^http/i, "ws");
  }
  if (typeof window === "undefined") {
    return ENV_WS_URL.replace(/^http/i, "ws");
  }
  const { hostname, port, protocol, host } = window.location;
  const wsProto = protocol === "https:" ? "wss:" : "ws:";
  if (port === "3000") {
    if (hostname !== "localhost" && hostname !== "127.0.0.1") {
      return `${wsProto}//${hostname}:8000`;
    }
    return ENV_WS_URL.replace(/^http/i, "ws");
  }
  return `${wsProto}//${host}`;
}

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

function clearAuthTokens() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("fg_token");
  localStorage.removeItem("fg_refresh");
  localStorage.removeItem("fg_role");
  localStorage.removeItem("fg_admission_token");
}

function makeClient(): AxiosInstance {
  const client = axios.create({ baseURL: ENV_API_URL, timeout: 30000 });
  client.defaults.headers.common["X-FG-Client"] = "api";

  client.interceptors.request.use((config) => {
    config.baseURL = getApiBaseUrl();
    config.headers.set("X-FG-Client", "api");
    if (typeof window !== "undefined") {
      const token = localStorage.getItem("fg_token");
      if (token) config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });

  client.interceptors.response.use(
    (r) => r,
    async (error) => {
      const originalConfig = error.config as RetryableRequestConfig | undefined;
      if (
        error.response?.status === 401 &&
        typeof window !== "undefined" &&
        originalConfig &&
        !originalConfig._retry
      ) {
        const refresh = localStorage.getItem("fg_refresh");
        if (refresh) {
          originalConfig._retry = true;
          try {
            const role = localStorage.getItem("fg_role") || "buyer";
            const endpoint = role === "organizer" ? "/org/auth/refresh" : "/auth/refresh";
            const res = await axios.post(
              `${getApiBaseUrl()}${endpoint}`,
              { refresh_token: refresh },
              { headers: { "X-FG-Client": "api" } }
            );
            localStorage.setItem("fg_token", res.data.access_token);
            localStorage.setItem("fg_refresh", res.data.refresh_token);
            originalConfig.headers.Authorization = `Bearer ${res.data.access_token}`;
            return client.request(originalConfig);
          } catch {
            clearAuthTokens();
            window.location.href = "/";
          }
        }
      }
      return Promise.reject(error);
    }
  );
  return client;
}

export const api = makeClient();

// ── Auth ──────────────────────────────────────────────────────────────────────
export const authAPI = {
  buyerRegister: (data: { email: string; name?: string; password: string }) =>
    api.post<TokenResponse>("/auth/register", data),
  buyerLogin: (data: { email: string; password: string }) =>
    api.post<TokenResponse>("/auth/login", data),
  buyerMe: () => api.get("/auth/me"),

  orgRegister: (data: { email: string; password: string; name: string }) =>
    api.post<TokenResponse>("/org/auth/register", data),
  orgLogin: (data: { email: string; password: string }) =>
    api.post<TokenResponse>("/org/auth/login", data),
  orgMe: () => api.get("/org/me"),

  demoLogin: (role: "buyer" | "organizer") =>
    api.post<TokenResponse>("/auth/demo-login", { role }),
};

// ── Events (public) ───────────────────────────────────────────────────────────
export const eventsAPI = {
  list: () => api.get<FlashEvent[]>("/events"),
  getBySlug: (slug: string) => api.get<FlashEvent>(`/e/${slug}`),
  checkSlug: (slug: string) => api.get(`/slug/check?slug=${slug}`),
};

// ── Organizer ─────────────────────────────────────────────────────────────────
export const orgAPI = {
  listEvents: () => api.get<FlashEvent[]>("/org/events"),
  createEvent: (data: EventCreate) => api.post("/org/events", data),
  getEvent: (id: string) => api.get<FlashEvent>(`/org/events/${id}`),
  updateEvent: (id: string, data: Partial<EventCreate>) =>
    api.patch(`/org/events/${id}`, data),
  publishEvent: (id: string) => api.post(`/org/events/${id}/publish`),
  pauseEvent: (id: string) => api.post(`/org/events/${id}/pause`),
  resumeEvent: (id: string) => api.post(`/org/events/${id}/resume`),
  exportBuyers: (id: string) =>
    api.get(`/org/events/${id}/buyers`, { responseType: "blob" }),
  getTelemetry: (eventId: string) =>
    api.get<EventTelemetry>(`/org/events/${eventId}/telemetry`),
  simulateStampede: (eventId: string, data: StampedeSimulationRequest) =>
    api.post<StampedeSimulationResponse>(`/org/events/${eventId}/simulate-stampede`, data),
};

// ── Queue ─────────────────────────────────────────────────────────────────────
export const queueAPI = {
  join: (eventId: string) => api.post(`/queue/${eventId}/join`),
  status: (eventId: string) => api.get(`/queue/${eventId}/status`),
};

// ── Orders ────────────────────────────────────────────────────────────────────
export const ordersAPI = {
  create: (data: { event_id: string; name: string; email: string }) =>
    api.post("/orders", data),
  get: (id: string) => api.get<Order>(`/orders/${id}`),
  list: () => api.get<Order[]>("/orders"),
  createPaymentIntent: (orderId: string) =>
    api.post<PaymentIntentResponse>(`/orders/${orderId}/payment-intent`),
  pay: (
    id: string,
    data: {
      idempotency_key: string;
      stripe_payment_method_id?: string;
      payment_intent_id?: string;
    }
  ) => api.post(`/orders/${id}/pay`, data),
  cancel: (id: string) => api.post(`/orders/${id}/cancel`),
};

// ── Inventory ─────────────────────────────────────────────────────────────────
export const inventoryAPI = {
  hold: (eventId: string, admissionToken: string) =>
    api.post(`/inventory/${eventId}/hold`, { admission_token: admissionToken }),
  release: (eventId: string) => api.delete(`/inventory/${eventId}/hold`),
};

// ── WebSocket factory ─────────────────────────────────────────────────────────
export function createQueueWebSocket(eventId: string, token: string): WebSocket {
  const wsBase = getWsBaseUrl();
  return new WebSocket(`${wsBase}/queue/${eventId}/ws?token=${token}`);
}

// ── Types ──────────────────────────────────────────────────────────────────────
export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
}

export interface EventCreate {
  name: string;
  slug?: string;
  venue?: string;
  description?: string;
  banner_url?: string;
  starts_at?: string;
  total_inventory: number;
  price_paise?: number;
}

export interface FlashEvent {
  id: string;
  name: string;
  slug: string;
  venue?: string;
  description?: string;
  banner_url?: string;
  starts_at?: string;
  total_inventory: number;
  price_paise: number;
  status: "draft" | "live" | "paused" | "sold_out" | "ended";
  organizer_id: string;
  organizer_name?: string;
  available_count?: number;
  queue_depth?: number;
  sold_count?: number;
  created_at?: string;
}

export interface Order {
  id: string;
  order_ref: string;
  event_id: string;
  event_name?: string;
  event_venue?: string;
  event_starts_at?: string;
  price_paise?: number;
  status: "PENDING" | "CONFIRMED" | "EXPIRED" | "FAILED" | "CANCELLED";
  user_email?: string;
  user_name?: string;
  created_at?: string;
  confirmed_at?: string;
  expires_at?: string;
  idempotency_key?: string;
}

export interface EventTelemetry {
  event_id: string;
  total_inventory: number;
  redis_available: number;
  postgres_available: number;
  in_sync: boolean;
  confirmed_count: number;
  pending_holds_count: number;
  expired_reclaimed_count: number;
  cancelled_count: number;
  queue_depth: number;
  active_checkout_slots: number;
  oversell_count: number;
  revenue_paise: number;
  reaper_last_run_iso: string | null;
  timestamp: string;
}

export interface StampedeSimulationRequest {
  virtual_users: number;
  abandon_rate: number;
}

export interface StampedeSimulationResponse {
  simulation_id: string;
  started: boolean;
  virtual_users: number;
}

export interface PaymentIntentResponse {
  client_secret: string;
  publishable_key_hint: string | null;
  mode: "stripe" | "demo_fallback";
}
