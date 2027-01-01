import type { Definition } from "../dashboard/definition";
import { RENEWALS_MANIFEST } from "./renewals.generated";

export { API_CALLS_FILES } from "./api-calls";
export { RENEWALS_FILES } from "./renewals.generated";
export { SUPPORT_DESK_FILES, supportDeskManifest } from "./support-desk";

/** The renewals example's manifest, reading this connection's copy of the demo company. */
export const renewalsManifest = (connection: string): Definition =>
  JSON.parse(JSON.stringify(RENEWALS_MANIFEST).replaceAll("<connection>", connection));
