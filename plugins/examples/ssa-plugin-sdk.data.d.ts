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
    /** A Discord feed of your own, listed under Settings, Discord, Plugin feeds with a channel picker; needs `"discord:feeds"`.
     * It posts nothing until the owner picks a channel. At most 10 feeds per plugin and 20 sends per feed per minute.
     * Refused with a `code`: bad_id, bad_label, too_many.
     * @since the release after 6.3.0
     */
    feed(spec: DiscordFeedSpec): DiscordFeedResult;
  }

  /** `id`: 1-40 of letters, digits, `_ -`, kept as a config key. `label` and `describe` are what the owner reads. */
  export interface DiscordFeedSpec {
    id: string;
    label: string;
    describe?: string;
  }

  /** `send()` answers `off` until a channel is picked, `gone` once the plugin is unloaded, or bot_off, no_channel, send_failed. */
  export type DiscordFeedResult =
    | { ok: true; id: string; channel(): string | null; send(payload: string | Record<string, any>): Promise<{ ok: true; id: string | null } | { ok: false; code: string; reason: string }> }
    | { ok: false; code: string; reason: string };

  /** `host.notify`: call it with a type of your own (a manager type answers `core_type`), or register a kind of yours with `kind()`. */
  export interface HostNotify {
    (type: string, data?: Record<string, any>): { ok: boolean; code?: string };
    /** A notification kind of your own, listed under Plugins in Settings, Notifications, where the owner routes or mutes it;
     * needs `"notify:kinds"`. The embed is the manager's, with your plugin's name as its author. Discord only, never game chat.
     * At most 20 kinds per plugin and 30 sends per kind per minute. Refused with a `code`: bad_id, bad_title, bad_route, too_many.
     * @since the release after 6.3.0
     */
    kind(spec: NotifyKindSpec): NotifyKindResult;
  }

  /** `id`: 1-40 of letters, digits, `_ . -`. `color`: a number, `#rrggbb` or a colour name. `defaultRoute` until the owner chooses. */
  export interface NotifyKindSpec {
    id: string;
    title: string;
    color?: number | string;
    defaultRoute?: 'admin' | 'players' | 'both' | 'off';
    describe?: string;
  }

  /** `type` is `plugin.<your id>.<kind id>`; `send()` answers `gone` once the plugin is unloaded. */
  export type NotifyKindResult =
    | { ok: true; type: string; send(data: string | { description?: string; fields?: { name: string; value: any; inline?: boolean }[] }): { ok: boolean; code?: string; reason?: string } }
    | { ok: false; code: string; reason: string };

  /** `host.population`: one adjustment per plugin, applied inside the manager's own reads; admin views show the real figure.
   * `clear()` drops it now; `current()` reads it back, or null once it expired or was switched off. */
  export interface HostPopulation {
    /** Replace your adjustment: `online` (-1000..1000), up to 200 `players`, 50 `kills` (`at` in epoch ms, the last day), `{ name, value }`
     * rows on up to 20 manager `boards`, for `ttlMs` (60 s to 24 h, default 10 min); it stops when the owner switches it off.
     * Refused with a `code`: capability_refused, not_switched_on, rate_limited (60 a minute), bad_online, bad_players, bad_kills, bad_boards, bad_ttl.
     * @since the release after 6.3.0
     */
    adjust(spec: PopulationSpec): { ok: true; until: number } | { ok: false; code: string; reason: string };
    /** @since the release after 6.3.0 */
    clear(): { ok: true; cleared: boolean };
    /** @since the release after 6.3.0 */
    current(): Record<string, any> | null;
  }

  export interface PopulationSpec {
    online?: number;
    players?: Array<string | { name: string }>;
    kills?: Array<{ killer: string; victim: string; at?: number; weapon?: string; distance?: number }>;
    boards?: Record<string, Array<{ name: string; value: number }>>;
    ttlMs?: number;
  }

  /** Members of `host.chat` declared in this file. */
  export interface HostChatData {
    /** See a game chat line before the Discord relay posts it; needs `"chat:moderate"`. Return false or `{ drop: true }`
     * to hold it back, a string or `{ text }` (500 characters) to post it edited. Synchronous: a throw, a promise
     * or over 25 ms passes the line. Audited, naming you. Removed at unload; returns `off()`.
     * @since the release after 6.3.0
     */
    onBeforeRelay(fn: (line: RelayLine) => RelayVerdict): (() => void) | { ok: false; error: string; reason: string };
  }

  /** A game chat line as the relay would post it, read only. `type` is the channel: global, local, squad, admin. */
  export interface RelayLine {
    readonly type: string;
    readonly steamId: string;
    readonly nickname: string;
    readonly message: string;
    readonly timestamp: string;
  }

  export type RelayVerdict = boolean | string | { drop: true } | { text: string } | null | undefined | void;

  /** `host.discord.roles.add/remove`: `changed: false` when the member already was as asked. */
  export type RoleResult =
    | { ok: true; userId: string; roleId: string; changed: boolean }
    | { ok: false; code: string; reason: string };
}
