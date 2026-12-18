"use client";

import axios from "axios";
import { orgAPI, type EventTelemetry, type FlashEvent } from "@/lib/api";

/** Extract a human-readable error message from Axios or FastAPI error responses. */
export function getApiErrorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError<{ detail?: unknown }>(err)) {
    const detail = err.response?.data?.detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail;
    }
    if (Array.isArray(detail)) {
      const messages = detail
        .map((item) =>
          item && typeof item === "object" && "msg" in item && typeof item.msg === "string"
            ? item.msg
            : null
        )
        .filter((msg): msg is string => Boolean(msg));
      if (messages.length > 0) {
        return messages.join(", ");
      }
    }
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return fallback;
}

/** Extract HTTP status code from an Axios error if available. */
export function getApiErrorStatus(err: unknown): number | null {
  if (axios.isAxiosError(err)) {
    return err.response?.status ?? null;
  }
  return null;
}

/**
 * Fetch live telemetry for non-draft events in parallel so organizer overview
 * screens display strictly confirmed revenue & confirmed ticket counts.
 */
export async function fetchEventsTelemetryMap(
  events: FlashEvent[],
  maxEvents = 24
): Promise<Record<string, EventTelemetry>> {
  const activeTargets = events
    .filter((ev) => ev.status !== "draft")
    .slice(0, maxEvents);

  if (activeTargets.length === 0) {
    return {};
  }

  const results = await Promise.allSettled(
    activeTargets.map(async (ev) => {
      const res = await orgAPI.getTelemetry(ev.id);
      return [ev.id, res.data] as const;
    })
  );

  const map: Record<string, EventTelemetry> = {};
  for (const result of results) {
    if (result.status === "fulfilled") {
      const [eventId, telemetry] = result.value;
      map[eventId] = telemetry;
    }
  }
  return map;
}

/** Build the public buyer drop URL for clipboard sharing. */
export function buildDropUrl(slug: string): string {
  if (typeof window !== "undefined") {
    return `${window.location.origin}/e/${slug}`;
  }
  return `https://flashgate.live/e/${slug}`;
}

/** Execute Publish, Pause, or Resume transition for an organizer event. */
export async function runEventStatusAction(event: FlashEvent): Promise<string> {
  if (event.status === "draft") {
    await orgAPI.publishEvent(event.id);
    return `"${event.name}" is now live`;
  }
  if (event.status === "live") {
    await orgAPI.pauseEvent(event.id);
    return `"${event.name}" paused`;
  }
  if (event.status === "paused") {
    await orgAPI.resumeEvent(event.id);
    return `"${event.name}" resumed`;
  }
  return `"${event.name}" updated`;
}
