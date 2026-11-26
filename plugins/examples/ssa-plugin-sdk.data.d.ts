// SCUM Server Automation — Plugin SDK typings, the data companion.
// `ssa-plugin-sdk.d.ts` references this file, so an editor that opens one reads both. The interfaces
// below add members to the ones of the same name in that file (TypeScript declaration merging).
// Keep the two files side by side.
export {};

declare module './ssa-plugin-sdk' {
  /** `host.discord.roles.add/remove`: `changed: false` when the member already was as asked. */
  export type RoleResult = { ok: true; userId: string; roleId: string; changed: boolean } | { ok: false; code: string; reason: string };
}
