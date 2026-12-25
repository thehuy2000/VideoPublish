import { contextBridge, ipcRenderer, webUtils } from "electron";
import { MAIN_METHODS, type Reply } from "./api.ts";

const call = async (method: string, args: unknown[]) => {
  const reply = (await ipcRenderer.invoke(`api:${method}`, ...args)) as Reply;
  if (!reply.ok) throw new Error(reply.message);
  return reply.value;
};

const listen = (channel: string) => (listener: (value: unknown) => void) => {
  const handler = (_event: unknown, value: unknown) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => void ipcRenderer.off(channel, handler);
};

contextBridge.exposeInMainWorld("api", {
  ...Object.fromEntries(
    MAIN_METHODS.map((method) => [method, (...args: unknown[]) => call(method, args)]),
  ),
  pathOf: (file: File) => webUtils.getPathForFile(file),
  onState: listen("state"),
  onNavigate: listen("navigate"),
});
