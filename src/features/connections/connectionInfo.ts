import type { Connection } from "./types";
import type { ConnectionInfo } from "@/platform/bindings/ConnectionInfo";

export const connectionInfo = (c: Connection): ConnectionInfo => ({
  id: c.id,
  url: c.url,
  authType: c.authType,
  username: c.username,
});
