import type { RendererApi } from "../app/api.ts";

declare global {
  interface Window {
    api: RendererApi;
  }
}

export const api = window.api;
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
