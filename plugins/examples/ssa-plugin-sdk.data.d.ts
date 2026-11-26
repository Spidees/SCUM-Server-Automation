// SCUM Server Automation, Plugin SDK typings: the companion of `ssa-plugin-sdk.d.ts`, which references it.
// Its interfaces add members to the ones of the same name in that file; keep the two files side by side.
export {};

declare module './ssa-plugin-sdk' {
  /** Members of `host.discord` declared in this file. */
  export interface HostDiscordData {
    /** Give, take or test one role of one member of the owner's Discord server; needs `"discord:roles"`. Refused with a `code`:
     * a role at or above the bot's own, @everyone, a managed role, no member, no bot. Audited, naming you; 30 per minute.
     * @since the release after 6.3.0
     */
    roles: {
      add(userId: string, roleId: string, opts?: { reason?: string }): Promise<RoleResult>;
      remove(userId: string, roleId: string, opts?: { reason?: string }): Promise<RoleResult>;
      has(userId: string, roleId: string): Promise<boolean | { ok: false; code: string; reason: string }>;
    };
  }

  /** `host.discord.roles.add/remove`: `changed: false` when the member already was as asked. */
  export type RoleResult =
    | { ok: true; userId: string; roleId: string; changed: boolean }
    | { ok: false; code: string; reason: string };
}
