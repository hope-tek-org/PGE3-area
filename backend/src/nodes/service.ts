/**
 * What the app knows about a service, next to its nodes: nodes/<name>/service.ts.
 * Every folder of nodes has one, except `core`, which is not a service.
 */
export interface ServiceInfo {
  /** Folder name and node id prefix: "github" for "github.new_issue". */
  name: string;
  displayName: string;
  description: string;
  /** Home page of the service. */
  url: string;
  /** Any answer below 500 from this address means the service is reachable. */
  healthUrl: string;
  /** CSS color of the service's tile, e.g. "#3c3c3c". */
  color: string;
  /** Absolute path of the logo (png, webp, svg or jpg), kept next to service.ts. */
  icon: string;
  docsUrl?: string;
  /** Where a user creates the token that connects their account. */
  tokenHelpUrl?: string;
}
