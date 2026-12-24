/**
 * SCUM Server Automation — Plugin SDK typings (apiVersion 1).
 * Public contract for plugins. Backend: `host`. Admin frontend: `window.SSA`. Field Console: `window.FC`.
 * Full guide: https://scumsa.com/docs. This describes the API only — not the manager's internals.
 * release measured, so a call tagged with it may be older still.
 * `@since` on a declaration is the first manager version that has it. Set `minManagerVersion` to the
 * highest `@since` your plugin calls without a feature test. The oldest version named is the oldest
 * release measured, so a call tagged with it may be older still. A member that shares its line with
 * others and has no tag of its own has the version of the namespace it is in.
 */

/**
 * One linked account — a Discord user and the SCUM character they registered.
 *
 * The store's own column names travel alongside these (`steam_id`, `player_name`, …): they are the
 * same values under the database's spelling, and they are kept so nothing that already reads them
 * breaks. Write new code against the named fields.
 */
export interface LinkedPlayer {
  steamId: string;
  /** Their in-game character name, or `null` if the link was made before they were ever seen. */
  playerName: string | null;
  /** An alias of `playerName`, for the common case of just wanting somebody to address. */
  name: string | null;
  discordId: string;
  discordUserId: string;
  discordUsername: string;
  discordAvatar: string | null;
  linkedAt: string;
  [column: string]: unknown;
}

/**
 * One player who is online right now, as `host.players.online()` returns it.
 *
 * `steamId`, `name` and `playerName` are the named fields, the same ones `LinkedPlayer` has. The
 * columns of the query behind them travel alongside (`PlayerName`, `SteamID`, `last_login_time`, …):
 * they are kept so nothing that already reads them breaks. Write new code against the named fields.
 */
export interface OnlinePlayer {
  /** The player's Steam ID as a string, or `null` if the row carried none. */
  steamId: string | null;
  /** The in-game character name, or `null`. */
  name: string | null;
  /** An alias of `name`, to match `LinkedPlayer`. */
  playerName: string | null;
  [column: string]: unknown;
}

/** A family of player or squad signals your plugin defines once: `flag` filters as bool, `number` as a range, `text` with `enum` as a list. */
export interface PlayerSignalDef {
  /** Lower case letters, digits, `-` or `_`, up to 32, starting with a letter. */ id: string;
  /** English, up to 48 characters. `labelKey` (default `pl.<plugin>.signal.<id>`, `pl.<plugin>.squadSignal.<id>` for a squad) names its translation in your locales. */ label: string; labelKey?: string;
  kind: 'flag' | 'number' | 'text';
  severity?: 'info' | 'watch' | 'high';
  /** Set it to give the family a filter on the Players or Squads screen; omit it for a chip and a card line only. */ filter?: 'bool' | 'range' | 'enum';
  enum?: Array<{ value: string; label: string; labelKey?: string }>;
}

/** One player's value of one family, with what the card shows beside it. `expiresAt` is a future time; past it the value is not shown. */
export interface PlayerSignalValue {
  value: boolean | number | string;
  severity?: 'info' | 'watch' | 'high';
  text?: string | null;
  details?: Array<{ label: string; value: string | number }> | null;
  expiresAt?: number | string | Date | null;
}

/** Every signal call answers this and never throws. `code` names a refusal (`unknown_signal`, `rate_limited`, `too_many_families`, …). */
export type PlayerSignalResult = { ok: true; id?: string; cleared?: boolean; removed?: number } | { ok: false; code: string; reason: string };

/** One finished backup, as `host.backups.list()` returns it. */
export interface BackupInfo {
  /** The file (or, for an uncompressed backup, folder) name inside the backup folder. */
  name: string;
  /** Bytes on disk. */
  size: number;
  /** When it was taken, in milliseconds since 1970; `null` if the file system did not say. */
  createdAt: number | null;
  /** `true` for a .zip, `false` for a plain folder copy. */
  compressed: boolean;
  /** `true` when the manager could open it and found a save inside, so Restore would work. */
  restorable: boolean;
}

// ── Backend: the `host` facade passed to register(host) ──────────────────────
export interface Host {
  /**
   * `apiVersion` is the contract your manifest asked for. The manager loads a plugin only when that
   * number is one it implements (today: 1). New calls arrive WITHOUT raising it, so test for a call
   * before you use one that is newer than your `minManagerVersion`: `if (host.time && host.time.isOpen)`.
   * @since 5.0.3
   */
  info: { id: string; dir: string; libDir: string; dataDir: string; version: string; apiVersion: number };
  /**
   * This plugin's own `credential` settings values: `get(name)` a string or `null`, `has(name)`. Backend only.
   * @since 7.0.3
   */
  credentials?: { get(name: string): string | null; has(name: string): boolean };

  /** @since 5.0.3 */
  logger: { info(m: string): void; warn(m: string): void; error(m: string): void; debug(m: string): void };

  /** @since 5.0.3 */
  events: {
    /** Returns `off()`. A listener that throws is caught and logged. A `fn` that is not a function registers nothing.
     * @since 5.0.3
     */
    on(evt: PluginEvent | string, fn: (payload: any) => void): () => void;
    /** @since 5.0.3 */
    once(evt: PluginEvent | string, fn: (payload: any) => void): () => void;
    /** Broadcast your own event. Names without a ':' are auto-namespaced `<yourId>:<evt>`.
     * @since 5.0.3
     */
    emit(evt: string, payload?: any): void;
    /**
     * The `kind` values a `kill` event carries: `player`, `npc`, `cause`, `nokiller`, `suicide`, `event`.
     * Build a per-kind switch list from this rather than from a copy. Manager after 5.56.0; feature-test it.
     * @since 5.57.0
     */
    killKinds?(): KillKind[];
  };

  /** @since 5.0.3 */
  config: {
    /** The owner's config, parsed. `{}` when the file is missing or unreadable: merge your DEFAULTS by key presence.
     * @since 5.0.3
     */
    get<T = Record<string, any>>(): T;
    /**
     * Merge `patch` onto the stored config, save it, tell `onChange` listeners, and return the result.
     * Anything other than an object changes nothing and returns the current config. THROWS when the
     * save fails (no `config` file in your manifest), or with `err.code === 'config_unreadable'` when the stored file cannot be read. A throw means nothing was written.
     * @since 5.0.3
     */
    set<T = Record<string, any>>(patch: Partial<T>): T;
    /** @since 5.0.3 */
    text(): string;
    /** @since 5.0.3 */
    onChange(fn: (cfg: any) => void): () => void;
    /** A copy of one manager setting from a fixed list (never a credential, URL or address); `null` off the list or unset; without a key, the list.
     * @since 7.0.3
     */
    manager(key?: string): any;
  };

  /** @since 5.0.3 */
  db: {
    /**
     * SCUM.db. The reads use better-sqlite3 semantics and return null/[] while the server is
     * stopped. `write()` is the other way round: it runs only while the server is stopped.
     * @since 5.0.3
     */
    scum: {
      available(): boolean;
      get<T = any>(sql: string, ...params: any[]): T | null;
      all<T = any>(sql: string, ...params: any[]): T[];
      /**
       * Rewrite a query so soft-deleted profiles drop out, the way the manager's own reads do.
       *
       * It rewrites `FROM user_profile` and nothing else. Behind a JOIN it is a SILENT no-op — the
       * SQL comes back untouched and the deleted rows come back with it. Write the query so
       * `user_profile` is the FROM table if you need the filter to apply.
       */
      excludeDeleted(sql: string): string;
      /**
       * A big read a page at a time, yielding to the event loop between pages, so a plugin never holds the
       * manager up for one long query. Each page is its own query (`SELECT * FROM (sql) LIMIT ? OFFSET ?`),
       * so ORDER BY a unique column or rows can repeat or go missing between pages. `size` is 1 to 1000
       * (200 by default). A save that cannot be read, or bad SQL, yields no page. Feature-detect it.
       *
       *     for await (const rows of host.db.scum.page('SELECT id, name FROM user_profile ORDER BY id')) { … }
       */
      page?<T = any>(sql: string, params?: any[], opts?: { size?: number }): AsyncGenerator<T[], void, unknown>;
      /**
       * Write the game save while the game server is STOPPED. Needs `"save:write"` in your
       * plugin.json `capabilities` (never covered by `"*"`) and the owner's **May edit the game
       * save** switch on your card. The statements run in ONE transaction after a checked backup of
       * the whole save (the newest 10 are kept); any refusal or failure writes nothing. It looks for
       * a running server again right before writing. Never throws or rejects.
       * Manager after 6.0.0: feature-test it (`typeof host.db.scum.write === 'function'`).
       */
      write?(request: SaveWriteRequest): Promise<SaveWriteResult>;
      /** The same checks as `write()` without writing anything, so a screen can say why not. */
      writable?(opts?: { allowUserVersion?: number }): Promise<SaveWriteResult>;
      /**
       * One character's save-only fields, each checked against the game's own range, written through
       * `write()` (the same two consents and gate). A value out of range is refused in `refusals` and
       * nothing is written. `before` holds what the save had. Feature-test it.
       */
      prisonerWrite?(steamId: string, fields: PrisonerWriteFields, opts?: { reason?: string; dryRun?: boolean }):
        Promise<SaveWriteResult & { refusals?: string[]; before?: Record<string, any> }>;
    };
    /** Curated read helpers over the manager's own data.
     * @since 5.0.3
     */
    manager: { kills(limit?: number): any[]; trades(limit?: number): any[] };
  };

  /** Linked players (Discord ↔ SCUM character) + player data.
   * @since 5.0.3
   */
  players: {
    /**
     * Who this Discord user is in-game, or `null` if they have not linked an account.
     *
     * `steamId` is the field to test and the field to act on. `playerName` is nullable — a link
     * made before that player was ever seen in-game has no name yet — so fall back to
     * `discordUsername` when you need something to print, never when you need to know who they are.
     * @since 5.0.3
     */
    linked(discordUserId: string): LinkedPlayer | null;
    /** The same record from the other end: which Discord account owns this Steam ID.
     * @since 5.0.3
     */
    bySteamId(steamId: string): LinkedPlayer | null;
    /**
     * Every linked account, shaped like `linked()`, newest first; `[]` when none. Keep it current with
     * the `player:linked` / `player:unlinked` events instead of reading it on every message.
     * @since 7.0.3
     */
    links(): LinkedPlayer[];
    /** Link a Discord account to a character through `/link`'s own code. Declare `"players:link"` so your card names it (an undeclared call works and is marked there); never overwrites a link (`steam_already_linked`, `discord_already_linked`).
     * @since 7.0.3
     */
    link(discordId: string, steamId: string, opts?: { source?: string; discordUsername?: string; playerName?: string }): PlayerLinkResult;
    /** @since 7.0.3 */
    unlink(discordId: string, opts?: { source?: string }): PlayerLinkResult;
    /** @since 7.0.3 */
    importLinks(rows: {
      discordId: string;
      steamId: string;
      discordUsername?: string;
      playerName?: string;
    }[], opts?: { dryRun?: boolean; source?: string }): PlayerLinkResult;
    /** @since 5.0.3 */
    stats(steamId: string): any | null;
    /** @since 5.0.3 */
    statsByName(name: string): any | null;
    /** { cash, bank, gold, accountNumber, cards } — `bank` is the pool the Bridge charges.
     * @since 5.0.3
     */
    finances(steamId: string): any | null;
    /** @since 5.0.3 */
    skills(steamId: string): any | null;
    /**
     * That player's squad, with its members' names and ranks.
     *
     * The member list WITHHOLDS Steam IDs by design, so this is not the call to build a chat
     * `targets` array from. Read `squad_member` out of the game database yourself when you need to
     * address a squad in-game.
     * @since 5.0.3
     */
    squad(steamId: string): any | null;
    /** @since 5.0.3 */
    byName(name: string): any | null;
    /**
     * Every player in the save, a page at a time by the save's user id, as the management API's roster
     * reads it. `limit` is 1 to 200 (50 by default); pass `next` back as `after`, `null` on the last page.
     * A cursor that is not a whole number answers `code: 'bad_cursor'` with no rows.
     * @since 7.0.3
     */
    list(opts?: { limit?: number; after?: number }): PlayerPage;
    /**
     * The panel's search box: a 17-digit Steam ID exactly, an IP fragment (`kind: 'ip'`, which reads
     * addresses and so is named by `"players:ip"`), or a partial name. Empty text answers `kind: 'none'`.
     * @since 7.0.3
     */
    search(q: string): PlayerSearch;
    /**
     * Everyone online right now. Each row has the named fields `steamId`, `name` and `playerName`; the raw
     * columns (`SteamID`, `PlayerName`, …) are still on it. The named fields exist from 6.2.0,
     * so on an older manager read `SteamID` and `PlayerName`.
     * @since 5.0.3
     */
    online(): OnlinePlayer[];
    /** The language this player reads the server in — same answer as `host.i18n.playerLang()`.
     * @since 5.56.0
     */
    lang?(steamId: string): string;
    /** @since 5.0.3 */
    vehicles(steamId: string): any[];
    /** @since 5.0.3 */
    stuff(steamId: string): any | null;
    /** @since 5.0.3 */
    weeklyDeltas(steamId: string): any | null;
    /** Player Intelligence (Premium) risk verdict, or null if never assessed. Pair with `player:intel`.
     * @since 5.0.3
     */
    intel(steamId: string): any | null;
    /** Live join/leave straight from the SSA Bridge — no log-tail lag. Returns an off() (auto-removed).
     * @since 5.0.3
     */
    onJoin(cb: (e: { steamId: string; playerName: string }) => void): () => void;
    /** @since 5.0.3 */
    onLeave(cb: (e: { steamId: string; playerName: string }) => void): () => void;
    /**
     * A player's state, LIVE first and the database second.
     *
     * Everything else in this namespace reads `SCUM.db`, which is the SAVED state — it lags by the
     * game's save interval. That gap is not academic: a player can send their money to a friend and
     * buy a kit before the save catches up, so a plugin that charges against the database charges
     * against a balance that no longer exists.
     *
     * `source` says which answered. `null` means neither could — refuse rather than guess.
     * @since 5.0.3
     */
    live(steamId: string): Promise<({ source: 'live' | 'db'; steamId: string } & Record<string, any>) | null>;
    /** Every online player as the running game has them, or null. No database substitution.
     * @since 5.0.3
     */
    liveAll(): Promise<Array<Record<string, any>> | null>;
    /** What your plugin says about a player, on the Players screen under your plugin's name: a chip in the roster, a line on the card and, for a family with `filter`, a tile and a filter. The manager stores it and the roster never calls your plugin. Over a cap a call is refused, never cut to fit; you read only your own rows; a flag set to `false` is cleared; `get` on an unreadable store answers `[]` carrying `unavailable`. Limits: `limits()`. */ /** @since 7.0.3 */ signals: {
      define(def: PlayerSignalDef): PlayerSignalResult;
      set(steamId: string, id: string, value: boolean | number | string | PlayerSignalValue): PlayerSignalResult;
      clear(steamId: string, id: string): PlayerSignalResult;
      clearAll(id: string): PlayerSignalResult;
      get(steamId: string): Array<PlayerSignalValue & { id: string; updatedAt: number }> & { unavailable?: string };
      defined(): PlayerSignalDef[];
      limits(): Record<string, number>;
    };
  };

  /** What your plugin says about a squad, on the Squads screen under your plugin's name: chips under its row, a filter per family with `filter`, and a "From plugins" section on its card. */ /** @since 7.0.3 */ squads: {
    /** `players.signals` keyed by the squad's id (a positive integer), with the same answers, caps and rate limit. A squad that is gone keeps its rows until they expire or are cleared. */ signals: {
      define(def: PlayerSignalDef): PlayerSignalResult;
      set(squadId: number, id: string, value: boolean | number | string | PlayerSignalValue): PlayerSignalResult;
      clear(squadId: number, id: string): PlayerSignalResult;
      clearAll(id: string): PlayerSignalResult;
      get(squadId: number): Array<PlayerSignalValue & { id: string; updatedAt: number }> & { unavailable?: string };
      defined(): PlayerSignalDef[];
      limits(): Record<string, number>;
    };
    /** The squad event names this manager raises (`squad:joined`, `squad:left`, `squad:created`, `squad:disbanded`). Absent on an older manager, which never raises them: feature-detect the events with it.
     * @since 7.0.3
     */
    events: readonly PluginEvent[];
    /** Every squad in the save, a page at a time by squad id, as the Squads screen lists them; `{ limit?, after? }` as `players.list`.
     * @since 7.0.3
     */
    list?(opts?: { limit?: number; after?: number }): SquadPage;
    /** One squad with its members, or `null` when the id is not a whole number or the squad is gone.
     * @since 7.0.3
     */
    get?(squadId: number): (Record<string, any> & { id: number; members: Array<Record<string, any>> }) | null;
  };

  /** Game-code database — items AND vehicles/animals/zombies/NPCs by class code. Images are Premium.
   * @since 5.0.3
   */
  items: {
    /** @since 5.0.3 */
    resolve(id: string): any | null;
    /** @since 5.0.3 */
    name(id: string): string | null;
    /** @since 5.0.3 */
    image(id: string, variant?: 'vicinity' | string): string | null;
    /** @since 5.0.3 */
    imageUrl(file: string): string | null;
    /**
     * A world ACTOR's name — what to print for `event.killerName` / `event.victimName`.
     *
     * `name()` answers about an ITEM code and is wrong for these: a kill event carries either a
     * PLAYER's name or a spawn class with its runtime instance number
     * (`BP_Guard_Lvl_5_C_2146943462`), and only one rule can tell those apart. This is that rule,
     * and it is the same one the manager's own kill feed uses — so a plugin's feed and the built-in
     * feed name the same kill the same way.
     *
     * A player's name comes back untouched; a class becomes "Guard (Lvl 5)".
     *
     * Added in manager 5.2. Call it defensively (`host.items.actorName ? … : name`) if your
     * `minManagerVersion` is lower — an older host does not have it.
     * @since 5.3.0
     */
    actorName(name: string): string | null;
  };

  /** Live world data.
   * @since 5.0.3
   */
  map: {
    /** @since 5.0.3 */
    world(): any | null;
    /** @since 5.0.3 */
    container(entityId: any): any | null;
    /** @since 5.0.3 */
    vehicleParts(entityId: any): any[];
    /** The scheduled abandoned bunkers and their active/locked state. Never the secret ones.
     * @since 5.0.3
     */
    bunkers(): any[];
    /**
     * The SECRET bunkers a player has opened with a keycard, still inside their keycard window.
     *
     * A different list from `bunkers()` on purpose: that one is the scheduled abandoned rota, and
     * the game gives a secret bunker no schedule at all — the line that opens one names a sector
     * the rota's own state dump never mentions. Rows carry `secret: true`, the same
     * `state` / `activationUnix` / `activeUntilUnix` shape, and no `location`.
     *
     * An empty list also means "none has been opened since the manager started", so treat the
     * first reading as a baseline rather than as "nothing is open".
     * @since 5.14.8
     */
    secretBunkers(): any[];
    /**
     * Is this world point inside the flag rectangle of that player's — or their squad's — bases?
     * `margin` widens the rectangle, in centimetres (default 0 = the exact flag).
     *
     * `null` means the question could NOT be answered (the game database is unreadable, or the
     * player is not resolvable in it yet). That is not the same as `false`. It is falsy, so an
     * `if (...)` behaves as it always did, but anything that punishes a player on a `false` has to
     * rule out `null` first.
     * @since 5.0.3
     */
    isInOwnerArea(steamId: string, x: number, y: number, margin?: number): boolean | null;
    /**
     * Can custom zones be written into the save right now, and if not, why not.
     *
     * Reads only — no backup is taken and nothing is written. Ask this before offering a button:
     * `reason` is a sentence meant to be shown, and a disabled control with no explanation is the
     * failure the zone writer is careful about.
     * @since 5.15.3
     */
    zonesWritable(opts?: { allowUserVersion?: number }): Promise<{
      ok: boolean;
      code?: string;
      reason?: string;
      userVersion?: number;
      writes?: string[];
      refuses?: string[];
      /**
       * The zones the save holds (manager 5.42.0+). Absent on an older manager, which means
       * "not reported", never "the save is empty". Filter a delete against it: a delete of a
       * name that is not there refuses the whole write.
       */
      regions?: Array<{ id: number; name: string; x: number; y: number; sizeX: number; sizeY: number; configIndex: number }>;
      /** The configurations, in the game's order; `index` is the position `configIndex` refers to (5.42.0+). */
      configs?: Array<{ id: number; name: string; index: number }>;
      [k: string]: unknown;
    }>;
    /**
     * Write the server's custom zones into `SCUM.db`, **with the game stopped**.
     *
     * The one route in this product that writes an owner's save. It exists because the bridge
     * cannot do this at all when nobody is on: the game hands over its zone list only through a
     * player. Takes a verified backup every time, refuses while anything might be using the save,
     * and refuses rather than repairing anything it did not expect.
     *
     * `{ ok: false, code, reason }` is a real answer rather than an error.
     * @since 5.15.3
     */
    writeZones(
      plan: {
        regions?: { create?: unknown[]; update?: unknown[]; delete?: unknown[] };
        configs?: { create?: unknown[]; update?: unknown[]; delete?: unknown[] };
      },
      opts?: { dryRun?: boolean; allowUserVersion?: number },
    ): Promise<{ ok: boolean; code?: string; reason?: string; applied?: unknown; backup?: string }>;
    /**
     * World→map calibration from the host, or null when it has none. ASYNC.
     * Never substitute your own bounds — a wrong calibration places things
     * confidently in the wrong spot. Show nothing instead.
     * @since 5.0.3
     */
    calibration(): Promise<{ world: { minX: number; maxX: number; minY: number; maxY: number }; width?: number; height?: number } | null>;
    /**
     * A world point → its SCUM grid sector ("B3"), or null when uncalibrated. ASYNC.
     * Uses the same grid the live map draws, so a plugin never invents a second coordinate system.
     * @since 5.0.3
     */
    sector(x: number, y: number): Promise<string | null>;
    /**
     * The island as an image, placed by the live map's calibration. ASYNC. `image()` is the whole map,
     * `image({ z, x, y })` one tile, and `image({ x, y, radius })` or a world box (optional `z` cap) the
     * tiles covering it (at most 2 by 2), each at `left`/`top` on one canvas, plus `crop`, the box's own
     * pixels. The tiles are not stitched. A world x lands at pixel
     * `(x - world.minX) / (world.maxX - world.minX) * width`, likewise y. Every buffer is your own copy;
     * `null` without a map or off the map.
     * @since 7.0.3
     */
    image(opts?: MapImageRequest): Promise<MapImage | null>;
  };

  /**
   * `span`: `true` is this week; `false` (or nothing) is the overall board, which the owner may run
   * per month; `'all'`, `'week'` or `'month'` asks for that span outright, so `'all'` is always all time.
   * `category(def)` declares a board of your own ("leaderboards:provide"; up to 8) and `setScores(id, rows)` pushes its rows
   * (up to 100): shown with the others under your plugin's name, overall only, never scored into Top Players.
   * @since 5.0.3
   */
  leaderboards: {
    /** @since 5.0.3 */
    get(cat: string, limit?: number, span?: boolean | 'all' | 'week' | 'month'): any[];
    /** @since 5.0.3 */
    all(limit?: number, span?: boolean | 'all' | 'week' | 'month'): any;
    /** @since 5.0.3 */
    categories(): any[];
    /** @since 7.0.3 */
    category(def: {
      id: string;
      label: string;
      unit?: string;
      order?: 'desc' | 'asc';
    }): { ok: boolean; key?: string; code?: string; reason?: string };
    /** @since 7.0.3 */
    setScores(id: string, rows: Array<{ name: string; value: number }>): {
      ok: boolean;
      count?: number;
      code?: string;
      reason?: string;
    };
  };
  /** @since 7.0.3 */
  bans: {
    /** @since 7.0.3 */
    list(): BanEntry[];
    /** @since 7.0.3 */
    add(steamId: string, opts?: { reason?: string; publicReason?: string | Record<string, string>; until?: number | string; by?: string }): BanResult;
    /** @since 7.0.3 */
    lift(steamId: string, opts?: { reason?: string; by?: string }): BanResult;
  };
  /**
   * Every value the manager knows, addressable as a {token}: server state, a player's gold, a
   * leaderboard, an item image, map counts — and whatever other plugins publish.
   * Declare a token once; the catalog and the resolver are the same list, so a picker always shows
   * the real current value rather than a sample that can drift.
   * @since 5.0.3
   */
  data: {
    /** All tokens with their CURRENT values. ctx `{ steamId }` / `{ playerName }` scopes player ones.
     * @since 5.0.3
     */
    catalog(ctx?: DataCtx): DataToken[];
    /** One token's value, or null if no such token exists.
     * @since 5.0.3
     */
    value(key: string, ctx?: DataCtx): string | null;
    /** Replace every {token} in a string. Unknown tokens are left as-is.
     * @since 5.0.3
     */
    render(text: string, ctx?: DataCtx): string;
    /** Same, for every string inside an object or array.
     * @since 5.0.3
     */
    renderDeep<T>(obj: T, ctx?: DataCtx): T;
    /** Publish your own tokens; keys are namespaced with your plugin id. Returns the final keys. They are announcement tokens too:
     * a send never waits, so a slow (25 ms) or pending getter gives its last value; `example` shows until the first one.
     * @since 5.0.3
     */
    provide(tokens: Array<{ key: string; label?: string; group?: string; example?: string; get(ctx: DataCtx): unknown | Promise<unknown> }>): string[];
  };
  /** @since 5.0.3 */
  economy: {
    /** @since 5.0.3 */
    traderFunds(): any;
    /** @since 5.0.3 */
    outpost(): any;
    /** @deprecated Always returns []. Special deals belong to individual players
     *  (economy_special_deals is keyed by user_profile_id), so there is no server-wide list.
     * @since 5.0.3
     */
    specialDeals(limit?: number): any[];
    /** @since 5.0.3 */
    goldCapacity(): any;
    /** The newest trade the game LOGGED per item, counter and direction (economy_*.log): a counter has its last
     *  purchase and its last sale as two entries. Newest first, inside the trade
     *  retention. Never a quote: the game keeps a trader's current price nowhere readable. `price` is per unit;
     *  for `direction: 'sell'` it is what the trader PAID a player, own worth only, and it falls with condition.
     *  `code` filters by item code (one or several), `outpost` by sector (`'C2'`).
     * @since 7.0.6
     */
    lastTraded(opts?: { code?: string | string[]; outpost?: string }): Array<{ code: string; outpost: string | null; traderType: string | null; typeSlug: string; lastTraded: { price: number; at: number; direction: 'buy' | 'sell'; usersOnline?: number } }>;
  };
  /** @since 5.0.3 */
  stats: { server(): any; counts(): any; onlineCount(): number; gameTime(): any; weather(): any; vehicleCount(): number; baseCount(): number; squadCount(): number; /** From the manager after 7.0.4: `null` where the save could not give a count. */ /** @since 7.0.6 */ saveCounts(): { squads: number | null; players: number | null; vehicles: number | null; bases: number | null; at: string } };

  /**
   * Persistent key/value store — a JSON file in the plugin's dataDir, written atomically.
   *
   * A file that exists but will not parse is treated as DAMAGED, not empty: a copy is kept beside
   * it and the manager logs loudly, and your plugin is handed an empty store. Don't let it save over
   * that until somebody has looked, or a rentals or economy plugin reports total loss as a fresh
   * start. Debounce your writes — every `set()` rewrites the whole file.
   * @since 5.0.3
   */
  store: {
    /** @since 5.0.3 */
    get<T = any>(key: string, dflt?: T): T | null;
    /** @since 5.0.3 */
    set<T = any>(key: string, value: T): T;
    /** @since 5.0.3 */
    delete(key: string): void;
    /** @since 5.0.3 */
    all(): Record<string, any>;
    /** @since 5.0.3 */
    clear(): void;
    /** Bring the data to `version`: the steps after its stamp run once each, in order, on a copy written once with the new
     * version, so a throw leaves the file as it was. Call it first in register(); its throw refuses the start.
     * @since 7.0.3
     */
    migrate(version: number, steps: MigrationSteps<Record<string, any>>): MigrationResult;
  };
  /** Open a real better-sqlite3 database in the plugin's dataDir (closed for you on unload). `migrate` brings it to a version
   * (PRAGMA user_version): the steps after it run once each, in order, in ONE transaction that also writes the version.
   * @since 5.0.3
   */
  sqlite: ((name?: string) => any | null) & { /** @since 7.0.3 */ migrate(version: number, steps: MigrationSteps<any>, name?: string): MigrationResult & { db: any } };

  /** @since 5.0.3 */
  server: {
    /** @since 5.0.3 */
    status(): any | null;
    /** Read-only address/name/port/version/next-restart.
     * @since 5.0.3
     */
    info(): { name: string | null; publicIP: string | null; port: number | null; connectPort: number | null; address: string; version: string | null; nextRestartUnix: number | null };
    /**
     * The restart schedule, read-only: the daily `times` (`"HH:MM"` on the manager's clock, which is
     * `utcOffsetMinutes` from UTC), `next` (as `info().nextRestartUnix`, `manual` when an admin set it),
     * `skipNext`, and the `pending` manual restarts, stops and updates. `null` when it cannot be read.
     * @since 7.0.3
     */
    restarts(): ServerRestarts | null;
    /** @since 5.0.3 */
    isRunning(): boolean;
    /**
     * The server's vote page on scumsa.com, as scumsa's heartbeat last named it and the manager kept it across
     * restarts: `link` is the short address (`https://scumsa.com/v/<code>`), `votes` and `rank` this month's
     * counts when scumsa sent them. `null` while the manager does not know the page (no scumsa account, no
     * listing yet, or scumsa keeps the listing apart). Read-only, needs no capability. Feature-detect:
     * `typeof host.server.vote === 'function'`.
     * @since 7.0.3
     */
    vote(): ServerVote | null;
    /**
     * The server's own admin list, read from `AdminUsers.ini` on every call, in file order. `flags`
     * are the names inside the brackets after an id (`[]` for a bare id). Returns `[]` when the file
     * does not exist and `null` when it exists and could not be read: those are different answers.
     * Read-only and needs no capability. The game treats any listed id as a full admin whatever the
     * brackets name, so `flags` is what the file says, not a permission set to rely on.
     * @since 6.2.0
     */
    admins(): Array<{ steamId: string; flags: string[] }> | null;
    /**
     * Add or remove in-game admins, through the same list writer the management API and the panel use: one
     * line per id, `[flags]` and a `;comment` kept as written, the file's own line ending kept. `list` is
     * `"admin-users"` (AdminUsers.ini, the default) or `"server-admin-users"` (ServerSettingsAdminUsers.ini).
     * Needs the strict `"game:admins"` ("*" does not include it) AND the owner's switch "May change in-game
     * admins" on your card. Each change raises the admin-list alert with the ids and writes an audit row naming
     * your plugin. Never throws: `{ ok: false, code, reason }` with `not_permitted`, `switched_off`, `list_unknown`,
     * `bad_entries` (empty, malformed, or one id in both), `list_not_readable` or `write_failed`.
     * `already` lists the ids that were there before an add, `notFound` the ids a remove did not find.
     * @since 7.0.6
     */
    changeAdmins?(opts: { list?: 'admin-users' | 'server-admin-users'; add?: string[]; remove?: string[] }): Promise<{ ok: true; list: string; added: string[]; removed: string[]; already: string[]; notFound: string[]; count: number } | { ok: false; code: string; reason: string }>;
    /**
     * The game server's `ServerSettings.ini`, read-only, through the manager's own reader: `True`/`False` are
     * booleans, numbers are numbers, the rest strings. Declare `"server:settings"` (informational: an undeclared
     * call still answers and is marked on the card). Never throws. A missing or unreadable file answers
     * `ok: false` with a `code`, never the last good values. `modifiedAt` is the file's mtime and `readAt` when
     * the manager parsed it (ms). The join password is never handed out (`secret_withheld`). Hear a change of the
     * file as `server:settingsChanged` (the manager's own save, or an edit outside it with `source: 'file'`).
     * Feature-detect: `typeof host.server.settings?.get`.
     * @since 7.0.3
     */
    settings?: {
      /** One setting, by `scum.MaxAllowedNPCs`, `MaxAllowedNPCs` or `Section||scum.MaxAllowedNPCs`. */
      get(key: string): ServerSettingResult;
      /** Every setting by its bare key, with the section each sits in and the keys withheld. */
      all(): ServerSettingsAll;
    };
    /**
     * The game server's loot override folder (`Saved/Config/WindowsServer/Loot/Spawners/Presets/Override`). A plugin
     * writes and removes only folders named with its own prefix (`loot-zones` writes `LOOT_ZONES_…`), a whole folder at
     * a time: staged, checked as JSON, then renamed into place, never through a link. Declare `"server:loot"`
     * (informational: an undeclared call still works and is marked on the card). Allowed while the game runs, which
     * reads the folder at start and on a loot reload. Every change is in the audit log and heard as
     * `server:lootOverrideChanged`. Never throws. Feature-detect: `typeof host.server.loot?.write`.
     * @since 7.0.3
     */
    loot?: {
      /** Where the folder is and the prefix this plugin owns. */
      dir(): ServerLootDir;
      /** This plugin's folders, with their `.json` file count and mtime (ms). */
      list(): ServerLootList;
      /** Put a whole folder in place of the old one. `files` is `{ name: text | Buffer | object }` or `[{ name, content }]`. */
      write(folder: string, files: Record<string, string | Buffer | object> | Array<{ name: string; content: string | Buffer | object }>): ServerLootWrite;
      /** Remove one of this plugin's folders; `removed: false` when it was not there. */
      remove(folder: string): ServerLootRemove;
    };
    /**
     * Act on the game server now. Declare `"server:control"`: it is named on your card, warned once and
     * let through in this version, as `before()` is.
     * @since 5.0.3
     */
    start(reason?: string): Promise<boolean>;
    /** @since 5.0.3 */
    stop(reason?: string): Promise<boolean>;
    /** @since 5.0.3 */
    restart(reason?: string): Promise<boolean>;
    /**
     * Update the game server now, as the panel's Update now: the server stops, SteamCMD updates it and it
     * starts again. Needs `"server:control"` AND the strict `"server:update"` in `capabilities` ("*" does not
     * include it), AND the owner's switch "May update the game server" on your card. Never throws:
     *  • `not_permitted`   `"server:update"` is not declared
     *  • `switched_off`    the owner has not switched it on for your plugin
     *  • `update_running`  an update is already running
     *  • `too_soon`        a plugin asked for an update (now or scheduled) less than 30 minutes ago
     *  • `update_failed`   the update did not complete; the manager log says why
     * `reason` is one line of your own for the manager log. Each update a plugin asks for is in the panel's audit trail.
     * @since 7.0.3
     */
    update?(reason?: string): Promise<{ ok: true } | { ok: false; code: string; reason: string; error?: string }>;
    /**
     * A restart, stop or update in `minutes` (1 or more), the same schedule the panel's Restart in… and
     * Discord's `/server-restart` set: players are warned on the owner's warning times, and it shows on the
     * dashboard. `cancel(action)` drops a pending one, `skipNext()` skips the next DAILY restart as the
     * dashboard's switch does, and `pending()` is `restarts().pending`. Declare `"server:control"`;
     * `update(minutes)` also needs what `update()` needs (`"server:update"` and the owner's switch).
     * Refusals: `bad_args` (minutes under 1), `unknown_action`, and for an update `not_permitted`,
     * `switched_off`, `too_soon`. Feature-detect it.
     * @since 7.0.3
     */
    schedule?: {
      restart(minutes: number): Promise<ServerScheduleResult>;
      stop(minutes: number): Promise<ServerScheduleResult>;
      update(minutes: number): Promise<ServerScheduleResult>;
      cancel(action: 'restart' | 'stop' | 'update'): { ok: true; cancelled: boolean } | { ok: false; code: string; reason: string };
      skipNext(skip?: boolean): { ok: true; skip: boolean; cancelledManual: boolean } | { ok: false; code: string; reason: string };
      pending(): Array<{ type: string; unix: number }>;
    };
    /**
     * Manager 5.42.0+. Work the manager waits for right before EVERY server start (manual, restart,
     * scheduled, crash recovery, update), with the server stopped, so the save can be written with
     * `host.map.writeZones()`. A restart otherwise leaves the save free for about five seconds.
     * All plugins run in parallel and the wait is capped at 60 s; a throw is logged and never stops
     * the start. Returns a function that unregisters. Feature-detect it on older managers.
     * @since 5.42.0
     */
    beforeStart?(fn: (info: { reason: string | null }) => void | Promise<void>): () => void;
    /** @since 7.0.3 */
    before?(kind: 'stop' | 'restart' | 'update', fn: (info: { kind: string; reason: string | null }) => void | Promise<void>): () => void;
    /** @since 7.0.3 */
    beforeStop?(fn: (info: { kind: string; reason: string | null }) => void | Promise<void>): () => void;
    /** @since 7.0.3 */
    beforeRestart?(fn: (info: { kind: string; reason: string | null }) => void | Promise<void>): () => void;
    /** @since 7.0.3 */
    beforeUpdate?(fn: (info: { kind: string; reason: string | null }) => void | Promise<void>): () => void;
    /**
     * Run an in-game admin command through the SSA Bridge (Premium). Fails by RETURNING `{ ok: false,
     * error }`, so a try/catch catches nothing. `opts.executor` (a SteamID) runs it THROUGH that online
     * player, needed where a command lands on whoever ran it (`#SpawnInventoryFullOf`); `opts.hide`
     * (default `true`) keeps its echo out of their chat. The bridge logs it as `plugin:<your-id>`, with
     * `opts.caller` as `label`. Without `cmd` / `cmd:<Verb>` under enforced capabilities it answers
     * `{ ok: false, code: 'not_permitted', error: 'capability_refused', reason }` and sends nothing.
     * **`ok: true` is not always success.** On an EMPTY server (owner's switch) the game's entry point
     * returns void: `{ executor: 'none', dispatched: true, confirmed: false, output: null }`. Anything
     * that CHARGES checks `confirmed !== false`: `ok: false` did not run, `confirmed: false` was handed
     * over and nobody can say. **`status`** (SpawnItem / SpawnVehicle only, so absence is no verdict and
     * `status !== 'spawned'` is the wrong test): `'spawned'`, `'refused'` (the game declined; do not
     * charge or retry) or `'unknown'`. `as` (a 17-digit Steam ID, no `executor`) runs it as an online
     * admin in the admin drone, on their rights, answering `as: true`; refusals `bad_as`, `as_and_executor`,
     * `as_not_online`, `as_not_in_drone`, `as_admin_unknown`, `as_not_admin`, `as_limited`,
     * `as_needs_newer_bridge`. Not yet seen in the game; a manager up to 6.3.0 ignores `as`.
     * @since 5.0.3
     */
    command(cmd: string, opts?: { executor?: string; as?: string; caller?: string; hide?: boolean }): Promise<
      { ok: true; executor: string; output: string[] | null; dispatched?: boolean; confirmed?: boolean;
        status?: 'spawned' | 'refused' | 'unknown';
        item?: string;
        spawned?: number;
        requested?: number;
        as?: boolean }
      | { ok: false; error: string; code?: 'not_permitted'; reason?: string; reasonCode?: string }>;
    /**
     * SSA Bridge health for a pre-flight check before spawning or charging.
     *
     * `players` is a COUNT, not a list. Never throws — an unreachable bridge answers
     * `{ available: false, licensed: false, players: 0, error }`.
     * @since 5.0.3
     */
    bridge(): Promise<{ available: boolean; licensed: boolean; players: number; version?: string; error?: string }>;
  };

  /**
   * The SSA Bridge's in-game modules — state that only the RUNNING game knows.
   *
   * Every call is async and answers `null` (or `[]`) on failure rather than throwing. That is a
   * deliberate difference from `host.chat.*`: a bridge that is off is the ordinary state on a server
   * without Premium, not an exceptional one, so `if (!d) …fall back…` is the shape to write. Wrapping
   * the normal case in a try/catch is how the fallback gets forgotten.
   *
   * A key MISSING from a payload means "this build cannot answer it", never zero. An empty fuel tank
   * and an unreadable one need opposite handling.
   * @since 5.0.3
   */
  bridge: {
    /** Is the bridge up? Cheap pre-check before anything that depends on it. It does NOT ask about
     *  the licence: the bridge runs every call with or without one, and a licence decides only
     *  whether joining players are shown a line naming it. Use `health().licensed` if you want that.
     * @since 5.0.3
     */
    available(): Promise<boolean>;
    /** `{ available, licensed, players, version }` — `players` is a COUNT. Never throws.
     * @since 5.0.3
     */
    health(): Promise<{ available: boolean; licensed: boolean; players: number; version?: string; error?: string; reach?: BridgeReachCode }>;
    /**
     * Can this plugin use the bridge, and one module of it, right now? `{ ok, code, reason, module }`. Never throws.
     *
     * `code` is the one cause: `ready`, `server_stopped`, `bridge_silent`, `unserved` (no scumsa.com licence),
     * `protocol` (a wire this manager cannot read), `module_off` or `module_missing`. `reason` is one sentence for the
     * owner in the admin language `lang` (English by default), `''` when `ok`. Say it instead of a generic "unavailable".
     * @since the release after 7.0.6
     */
    reach(moduleId?: string | null, opts?: { lang?: string }): Promise<{ ok: boolean; code: BridgeReachCode; reason: string; module: string | null }>;
    /** Every module the running bridge has. `[]` when it cannot be asked. Each row of the running bridge carries `online: true`.
     *
     * `{ configured: true }` answers the manager's own list instead, which never comes back empty: every module the owner
     * configured, with `online` (does the bridge answer right now), `running` (what the bridge itself reported, `null`
     * when it was not asked) and `restartPending`. That is how a plugin tells "switched on" from "confirmed running".
     * @since 5.0.3
     */
    modules(opts?: { configured?: boolean }): Promise<Array<{ id: string; name: string; enabled: boolean; config: Record<string, any>; status: Record<string, any>; online: boolean; running?: boolean | null; restartPending?: boolean }>>;
    /**
     * Is one module switched on? `null` when the bridge itself could not be reached.
     *
     * If a module your plugin needs is off, say so BY NAME in your own UI. A feature that silently
     * does nothing is indistinguishable from a broken one.
     * @since 5.0.3
     */
    moduleEnabled(moduleId: string): Promise<boolean | null>;
    /**
     * The general form. `null` when the bridge is off, the module is off, or it refused that key.
     * Keep writing `if (!d) …fall back…`; use `query()` when you need to know which of those it was.
     * @since 5.0.3
     */
    data(moduleId: string, what: string): Promise<any | null>;
    /**
     * `data()` with the reason attached instead of only `null` — for showing an admin why, or for
     * telling "the module is off" apart from "the module said no".
     *
     * On a refusal `reason` is the module's OWN sentence, written for a human and safe to print
     * ("someone is driving it", "nothing within 800 cm of that point"), or `null` when it refused
     * without saying. Logs nothing, unlike `data()`.
     *
     * A spawn write (`spawn:`, `persistent:`) is a command since bridge 3.0. Asked here, it is sent by
     * the command route for a plugin with the module's write access, and refused `not_permitted` for a
     * read-only one. The spawn module's `load:` and `loadcheck:` answer `reasonCode: 'load_retired'`.
     * @since 5.0.3
     */
    query(moduleId: string, what: string): Promise<BridgeResult>;
    /**
     * Did this payload come back a REFUSAL? `{ error, reason }`, or `null` when it is an answer.
     *
     * A module whose `data()` always returns something cannot refuse the way the others do — the
     * bridge only turns a refusal into a failed reply when the payload is EMPTY. So `despawn`, and the
     * spawn payload `spawnAt()` hands back, refuse INSIDE a successful answer:
     *
     *     const made = await host.bridge.spawnAt(kind, x, y, z, 0, 0, 0, cls);
     *     const no = made && host.bridge.refusalIn(made);
     *     if (no) return say(no.reason || no.error);
     *
     * Read `error` — the CODE — and treat `reason` as words for a screen. `class_not_loaded` means
     * the game has to make one of these first and the next round will work; `not_spawned` means the
     * engine turned the spot down. Both answer `spawned:false` and both carry a sentence.
     *
     * Synchronous, and it makes no call. `null` for an array, a number, `null`, and anything with no `error` on it.
     * @since 5.23.0
     */
    refusalIn(payload: any): { error: string; reason: string | null } | null;
    /**
     * A one-shot instruction to a module. Failure by return, not by throw.
     *
     * `code` says which of the four things went wrong and `reason` carries the module's own words on
     * a refusal. `error` is the raw wire string and is unchanged from earlier manager versions.
     * @since 5.0.3
     */
    command(moduleId: string, what: string, opts?: { persist?: boolean }): Promise<BridgeCommandResult & PersistOutcome>;
    /**
     * The changes the bridge keeps across a game restart (`command(…, { persist: true })`), every
     * caller's, or `null` when the bridge cannot be read.
     * @since 7.0.3
     */
    persisted?(): Promise<PersistedList | null>;
    /**
     * Stop replaying one of YOUR kept changes at the next boot (it does not undo it in this run). Another
     * caller's record answers `not_yours`; others: `bad_args`, `not_found`, `failed`.
     * @since 7.0.3
     */
    forgetPersisted?(recordId: number): Promise<{ ok: true; forgotten?: number; left?: number } | { ok: false; code: string; reason?: string; error?: string }>;
    /**
     * The panel's curated actions (Bridge, Actions) in its groups, each action with its `risk`:
     * `safe` (reads or changes nothing lasting), `reversible` or `destructive`.
     * @since 7.0.3
     */
    actions?(): { groups: Array<{ id: string; label: string; actions: Array<{ id: string; risk: 'safe' | 'reversible' | 'destructive' } & Record<string, any>> }>; ungrouped?: any[] };
    /**
     * Run one of those actions by id, as the panel's button and the management API do, with the
     * module's own capability check. A `destructive` one answers `code: 'destructive_stage_4'` and runs
     * nothing, and so does a reversible one whose arguments cannot be put back (`lock.health` with a value
     * of 0, `squad.removeMember` of a squad's last member); an unknown id `unknown_action`; a bridge that
     * is off the usual four refusal codes.
     * @since 7.0.3
     */
    action?(actionId: string, args?: Record<string, any>): Promise<BridgeCommandResult & { action?: string; module?: string; wire?: string }>;
    /**
     * What THIS plugin declared it needs switched on (`bridge` in plugin.json), resolved against the
     * bridge that is actually there.
     *
     * READ-ONLY, and that is the design rather than an omission. Everything in the bridge ships off
     * deliberately, so a plugin declares and the OWNER approves in one click on the plugin's card;
     * nothing a plugin can call turns anything on. Use it to say, in the owner's own words, which
     * switch is missing — `switches[].label` is the module's own label for it.
     *
     * `{ declared: false }` when the manifest has no `bridge` block.
     *
     * `{ lang }` (an admin language code, such as the one your panel tab was opened in) answers `moduleName` and
     * `switches[].label` in that language from the panel's own words, and says which language it used in `lang`
     * (English for a code the panel does not have). Without it they stay English. Either way every group carries
     * `moduleNameKey` and every switch `labelKey`, so a plugin can key on `module` and `key` and translate itself.
     * @since 5.3.0
     */
    needs(opts?: { lang?: string }): Promise<BridgeNeeds>;
    /** Money, gold, fame, vitals and body state per online player — whichever groups the owner enabled.
     * @since 5.0.3
     */
    livePlayers(): Promise<Array<Record<string, any>> | null>;
    /** Time of day, sun, rain/snow/fog/wind/lightning, cloud decks, temperatures, humidity.
     * @since 5.0.3
     */
    world(): Promise<Record<string, number> | null>;
    /**
     * What the GAME thinks about the session: player/spectator/bot counts, squads, bunkers, and
     * `uptimeSeconds` from the match clock.
     *
     * The manager counts players by tailing the log and measures uptime from when it started the
     * service — both are inferences and both drift. `uptimeSeconds` here survives a manager restart
     * because it is the game's own match clock, not ours.
     * @since 5.0.3
     */
    serverState(): Promise<Record<string, any> | null>;
    /** Fuel, battery, engine state, RPM, condition, mileage, driver — per loaded vehicle.
     * @since 5.0.3
     */
    vehicles(): Promise<Array<Record<string, any>> | null>;
    /**
     * The vehicle manager's own settings — the numbers behind "where did all the cars go": the four
     * autosave intervals, how long a spawner remembers a vehicle before the map may put a fresh one
     * there, and the forbidden-zone pair. One lookup rather than a sweep, so it is cheap on a timer.
     * @since 5.1.0
     */
    vehicleManager(): Promise<any>;
    /**
     * Squads: roster, ranks, and who is online, alive and IN DANGER.
     *
     * `inDanger` has no database equivalent at all — it is the flag the game's own squad UI uses to
     * redden a member's name, i.e. the nearest thing to "a squadmate is being shot at right now"
     * that exists outside the game process.
     * @since 5.0.3
     */
    squads(): Promise<Array<Record<string, any>> | null>;
    /**
     * Chests and lockers: owner, access level, locks, protecting flag, buried and by whom, and
     * whether it holds anything.
     *
     * NOT what it holds. The game reflects a `hasItems` bool and no item list anywhere on the
     * inventory component; `host.map.container(entityId)` answers the contents from `SCUM.db`.
     * @since 5.0.3
     */
    storage(): Promise<Array<Record<string, any>> | null>;
    /**
     * Bases taking fire right now: hits, structures destroyed, damage, where, how long.
     *
     * Pass `true` to include raids that have gone quiet — "was this base raided recently" is asked
     * AFTER the shooting stops, which is exactly when an offline-protection rule needs it.
     * @since 5.0.3
     */
    raids(includeFinished?: boolean): Promise<Array<Record<string, any>> | null>;
    /**
     * Game events: kills, trades, squad joins and leaves, flag takeovers, vehicles destroyed, item
     * pickups and drops. Every plugin sees every event.
     *
     * With no argument: an array of what is new since THIS plugin's last call. `[]` when nothing
     * happened; `null` when the bridge could not answer and nothing new was waiting.
     *
     * With `{ since: n }` (or a bare number): the cursor shape, {@link BridgeEventsSince}. Keep
     * `latest` and pass it next time; `0` takes everything the manager still holds. An older
     * manager ignores the argument and answers the array, so test `Array.isArray(r)` before reading `r.latest`.
     *
     * Several have no log line at all: trades, squad changes, and a flag changing hands are invisible to `SCUM.log`.
     *
     * Every slot but `kind` and `agoMs` is optional: a kind carries only some of them, and a slot
     * is left out when the read could not be made. Read `eventKinds()` for what each kind puts where.
     * @since 5.0.3
     */
    events(): Promise<Array<BridgeGameEvent> | null>;
    /** @since 5.0.3 */
    events(opts: { since: number } | number): Promise<BridgeEventsSince<BridgeGameEvent> | Array<BridgeGameEvent> | null>;
    /** The same list WITHOUT draining it — for a diagnostic screen, never for a consumer.
     * @since 5.0.3
     */
    peekEvents(): Promise<Array<Record<string, any>> | null>;
    /**
     * What each event kind actually puts in `a`, `b`, `c`, `d`, `s1`, `s2`, `s3`.
     *
     * **Read this before reading an event.** Every kind travels on the same seven slots and **what
     * each one holds changes with the kind**: a flag changing hands arrives as `{a: 60, b: 997}`, and
     * nothing in that payload says those are the old and the new owner. The map used to live only in
     * the module's C++ comments.
     *
     * Validated against `SCUM.db` rather than against those comments — on a player event `a` is
     * `user_profile.id`, on a squad event `b` is `squad.id`, `s3` is the inventory's owning actor.
     * Static text, all fifteen kinds, so read it once at start-up.
     *
     * **A key a kind does not carry is ABSENT, not zero.** `0` is a real-looking profile id.
     * @since 5.7.1
     */
    eventKinds(): Promise<Record<string, any> | null>;
    /**
     * Whether each watch is actually wired to the game, and what it has seen.
     *
     * **This module's only failure mode is silence.** A watch resolves the game's parameters by name;
     * a name the build has renamed resolves to nothing, and the watch then fires and records nothing —
     * one line in the bridge log and no other symptom. From outside that is indistinguishable from
     * "nobody has done that thing yet" and from "the group is switched off", and those three want
     * completely different actions.
     *
     * Per watch: `fired` (counted **before** the group switch, so it is a fact about the build rather
     * than about the owner's settings), `recorded`, `resolved`, `attempts`, and one sentence naming
     * which of the three states it is in.
     * @since 5.7.1
     */
    eventWatches(): Promise<Record<string, any> | null>;
    /**
     * Is a vote running, about what, the game's own line for it, and the topics this build holds.
     *
     * **The yes/no counts are not readable**, and the payload says so in `tallyReadable` rather than
     * leaving you to wonder where they went. `message` is the game's own notification line and
     * carries them as text for a screen.
     * @since 5.20.0
     */
    votes(): Promise<Record<string, any> | null>;
    /**
     * Tournament mode: whether one is set up, whether it is running, and its scoreboard.
     *
     * **The server writes no log line for a tournament at all**, so this is the only way to see one.
     * `running: false` beside `everStarted: true` is a real state — a tournament started with a
     * delay has not begun yet.
     * @since 5.20.0
     */
    tournament(): Promise<Record<string, any> | null>;
    /**
     * The two loot table files the game can write out, with the measured path of each.
     *
     * Read `path` rather than building one: the game's own command descriptions name a directory
     * that does not exist on any server.
     * @since 5.20.0
     */
    lootFiles(): Promise<Array<Record<string, any>> | null>;
    /** Bases, the server-wide flag rules, and the flags the game holds a raid-protection entry for.
     * @since 5.0.3
     */
    bases(): Promise<Record<string, any> | null>;
    /**
     * The flag ids the game is holding a raid-protection entry for. No other source has this.
     *
     * Being on that list is not the same as protection that is running: a flag can sit on it with a
     * zero window. It answers whether the game holds an entry, never for how long, and the packed
     * number beside each id has no documented layout, so it is reported raw and is not a duration in
     * any unit. For "is protection running right now", read `base_raid_protection` in the save.
     *
     * These are base ELEMENT ids, a different id space from the `baseId` values `bases()` carries.
     * Joining the two needs the database.
     *
     * `[]` means the game is holding no entries at all; `null` means the question could not be
     * answered. A rule that reads the second as the first will let somebody raid a protected base.
     * @since 5.0.3
     */
    protectedFlags(): Promise<number[] | null>;
    /**
     * What state a player is in: spawned, god mode, and the body effects they carry by class name.
     *
     * Death and knockout are separate states with separate exits, and the effect classes are how
     * the game tells them apart — read this BEFORE `act(id, 'revive')` rather than guessing which
     * one you are undoing.
     * @since 5.0.3
     */
    playerState(steamId: string): Promise<Record<string, any> | null>;
    /**
     * Do something to an online player: `act(id, 'revive')`, `act(id, 'godmode', 'off')`, `act(id, 'money', '1000')`.
     *
     * WRITES to live player state, which the game then saves. The verbs are grouped into families
     * (revive, currency, fame, flags, messages, kick, gear, squads, effects, …), each its own owner
     * switch in the panel, and **all of them are off by default** — so a fresh install answers
     * `{ ok: false, code: 'refused' }` to every one of these until an owner turns the family on.
     *
     * `{ ok: false }` whenever it did not happen — the family switched off, the player offline, the
     * field absent from this build. It never reports success for something it could not do.
     *
     * Pass the literal `'all'` instead of a SteamID to reach everyone at once. Only `hud`, `warn`,
     * `killfeed`, `fade`, `dbmoney`, `dbgold` and `dbfame` accept it; every other verb needs one
     * player and refuses `'all'` by name. A broadcast reports success if it reached ANYBODY.
     *
     * `hud`, `warn`, `kick` and the squad verbs have dedicated wrappers below — prefer those.
     * @since 5.0.3
     */
    act(steamId: string | 'all', verb: BridgeActVerb, value?: string | number): Promise<BridgeCommandResult>;
    /**
     * An on-screen HUD message to one player, or to everyone with `'all'`.
     *
     * Chat cannot do this: a HUD message is unmissable, does not scroll away, and reaches somebody
     * who has chat closed or filtered.
     * @since 5.0.3
     */
    hud(steamId: string | 'all', text: string): Promise<BridgeCommandResult>;
    /**
     * The old warning banner route. **THIS ALWAYS REFUSES, on every build, at every setting**: this
     * route builds a banner for nobody, so it says no rather than report a success, and the refusal
     * `reason` says why. `seconds` and any `#rrggbb:` prefix in `text` are accepted and ignored.
     *
     * What DOES reach a player:
     *   - `host.bridge.bannerTo()` / `bannerAll()` — the banner, with a colour and a time.
     *   - `hud()` — a line in the message feed at the left. Plain white, and it scrolls away.
     *   - `killFeedTo()` / `killFeed()` — an entry that STAYS on screen instead of fading.
     * @since 5.0.3
     */
    warn(steamId: string | 'all', seconds: number, text: string): Promise<BridgeCommandResult>;
    /** Kick through the game's own `KickPlayer`, so the REASON reaches the player.
     * @since 5.0.3
     */
    kick(steamId: string, reason?: string): Promise<BridgeCommandResult>;
    /**
     * Squad membership, server-side — it takes effect without the player doing anything.
     * **`join` takes a SQUAD id** (`host.bridge.squads()`); `leave`, `promote` and `demote` take a
     * **PROFILE id**, the SCUM user profile id (`host.players.bySteamId()`), never a Steam ID. Both are
     * numbers, so the wrong one is no type error; bridges after 2.6.0 refuse an unknown squad id.
     * @since 5.0.3
     */
    squad(steamId: string, verb: 'join' | 'leave' | 'promote' | 'demote' | 'create',
          squadOrProfileId?: number | string): Promise<BridgeCommandResult>;
    /**
     * Put an admin's camera on another player, kept there by the bridge ('off' puts it back); the admin's
     * screen is not read back. Needs the spectate switch on the actions card; an older bridge is refused
     * with `error: 'spectate_needs_newer_bridge'`. The views other than `pawn` need "Spectate camera
     * views" switched on (`views_off` otherwise); an admin may watch himself only with behind, shoulder
     * or above. `nums` place the camera, in metres and degrees; a gap before a given number is refused.
     * @since 7.0.3
     */
    spectate(viewerSteamId: string, targetSteamId: string | 'off', mode?: 'eyes' | 'behind' | 'shoulder' | 'above' | 'pawn' | 'default' | 'thirdperson' | 'firstperson',
             nums?: { distance?: number; height?: number; side?: number; pitch?: number }): Promise<BridgeCommandResult>;
    /** Change the camera of a running spectate. Refused `not_watching` when they watch nobody.
     * @since 7.0.3
     */
    spectateMode(viewerSteamId: string, mode: 'eyes' | 'behind' | 'shoulder' | 'above' | 'pawn'): Promise<BridgeCommandResult>;
    /** Move one number of the running view: distance -1..30, height -3..30, side -5..5 (metres), pitch -89..60 (degrees).
     * @since 7.0.3
     */
    spectateSet(viewerSteamId: string, key: 'distance' | 'height' | 'side' | 'pitch', value: number): Promise<BridgeCommandResult>;
    /** Put the running view's numbers back to the server's.
     * @since 7.0.3
     */
    spectateReset(viewerSteamId: string): Promise<BridgeCommandResult>;
    /** Who is watching whom: `{ on, views, followMax, following: [...] }`, or null.
     * @since 7.0.3
     */
    spectating(): Promise<any | null>;

    /**
     * What is happening in the world: `{ cargo, events }`.
     *
     * Cargo drops as they STAND — where the crate will land (known while it is still falling, which
     * is when an announcement is worth anything), whether it has landed, seconds until it detonates,
     * how many lockers. The log line says a drop happened and nothing after.
     *
     * `events` is the competitive side — deathmatch, team deathmatch, CTF, drop zone — with state,
     * round, time left, participants and team scores. There is no other route to any of it.
     *
     * That is the SHARED scoreboard, and it is a TOTAL. What decides the match lives one class
     * further down and differs per mode, so the module's **`modes`** switch adds that half **inside
     * this same payload — there is no second call**: a drop zone's phase, phase clock, capture
     * progress, capturing team and key carrier; capture the flag's two flags, who holds each, the
     * return timers and the winning score; both deathmatches' round score limit. A mode your map does
     * not run produces no block at all, and an unreadable value is omitted rather than sent as a zero.
     * @since 5.0.3
     */
    worldEvents(): Promise<{ cargo?: Array<Record<string, any>>; events?: Array<Record<string, any>> } | null>;
    /**
     * The event ledger (SSA Bridge 2.41.0, the world-events module's "Event players and deaths"
     * switch, on by default): every game event that is running or taking sign-ups, and every one that
     * ended in the last 30 minutes, with its participants and the spans of time each was in play.
     * The one answer to "who is in an event"; the kill feeds read the same one. null when unavailable.
     * @since 5.55.0
     */
    eventLedger(): Promise<{
      pollEveryMs: number;
      coverSince?: number;
      lastPoll?: number;
      runs: Array<{
        id: string;
        run: number;
        class: string;
        name?: string;
        locationName?: string;
        x?: number;
        y?: number;
        z?: number;
        phase: 'signup' | 'running' | 'ended';
        firstSeen: number;
        started?: number;
        ended?: number;
        registered?: number;
        state?: string;
        round?: number;
        roundTimeLeft?: number;
        teams?: number;
        scores?: number[];
        participants: Array<{
          index?: number;
          removed?: true;
          name?: string;
          steamId?: string;
          team?: number;
          state?: string;
          inEvent: boolean;
          inPlay?: Array<[number, number]>;
        }>;
      }>;
      notifications: Array<{ at: number; type?: string; event?: string; run?: number; player?: string; steamId?: string }>;
      notificationsSeen: number;
      cost: { polls: number; failedPolls: number; processEvents: number; processEventsLastMinute: number; pollUsAvg: number; pollUsMax: number };
    } | null>;
    /**
     * Was this player in play in a running game event, now or at `atMs` (epoch milliseconds)?
     * null when the ledger was not watching at that moment: "nobody can say", never "no".
     * @since 5.55.0
     */
    inGameEvent(steamId: string, atMs?: number): Promise<{
      steamId: string;
      at: number;
      inEvent: boolean;
      event?: { id: string; run: number; class: string; name?: string; state?: string };
      matchedBy?: 'steamId' | 'name';
    } | null>;
    /**
     * What an ONLINE player is carrying, right now.
     *
     * `items` is `null` — never `[]` — when the player is not in the world: "offline" and "carrying
     * nothing" are different answers.
     *
     * **The most expensive call in the bridge.** It walks every item actor on the server to answer
     * one question, so it is off by default and has no polling form. Ask it when something happens,
     * never on a timer — `host.map.container(entityId)` reads container contents from the database
     * for a fraction of the cost.
     *
     * Resolve each item's `class` to a name and icon with `host.items.resolve()`.
     * @since 5.0.3
     */
    inventory(steamId: string): Promise<{ found: boolean; items: Array<Record<string, any>> | null; count?: number; truncated?: boolean } | null>;
    /** Loose items on the ground within `radius` centimetres — what a raid left behind, a dropped bag.
     * @since 5.0.3
     */
    itemsNear(x: number, y: number, radius: number): Promise<Record<string, any> | null>;
    /** How many item actors exist, by where they are — the cheap diagnostic before enabling a sweep.
     * @since 5.0.3
     */
    itemCounts(): Promise<Record<string, number> | null>;
    /**
     * Every creature currently alerted or in combat, and what it is on.
     *
     * Nothing outside the game process can know this: the stance and the target are replicated
     * per-creature state. The log says a player died; it never says a horde is closing on them.
     *
     * Animals and sharks carry a stance but NO target — the game does not record one — so an entry
     * with no `target` key means exactly that, not "target unknown".
     * @since 5.0.3
     */
    threats(): Promise<Array<Record<string, any>> | null>;
    /**
     * Every creature within N **metres** of a player, **calm ones included**, each with the id the
     * writing verbs take.
     *
     * **This is the only listing that names a creature which is not already hostile.** `threats()`
     * and `hunting()` both filter to things already fighting or already on somebody, so on a quiet
     * server they are empty and nothing that acts on a creature can be aimed at anything.
     *
     * `near` is `null`, never `[]`, when the player is not in the world. Carries `omitted` and
     * `truncated`: a radius matching more rows than the cap is reported as cut short, never
     * silently shortened. Ids are runtime object slots and do NOT survive the creature or a
     * restart, so read one and use it promptly.
     *
     * The walk is the expensive part - ask it when something happens, never on a timer.
     * @since 5.5.0
     */
    creaturesNear(steamId: string, radiusM: number): Promise<{ found: boolean; near: Array<Record<string, any>> | null; count?: number; omitted?: number; truncated?: boolean } | null>;
    /**
     * Which teleports are still in flight, and which landed.
     *
     * **The only call that separates `dispatched` from `arrived`.** A player teleport is a client
     * handshake and lands two to five seconds after the game accepts it, so a position read taken
     * when `teleportPlayer()` returns shows the OLD position every time. A plugin that skipped this
     * counted an unconfirmed teleport as a rescue and told a player they were off the mine they were
     * still standing on.
     *
     * Read `movedCm` and `alreadyThere` before believing `arrived: true` on a short hop — arrival is
     * a tolerance around the destination, so a teleport to where somebody already stood reports
     * success without anything having happened, and says so with `provesNothing`.
     *
     * A long jump not seen to land in 15 s is not failed: its row has `unconfirmed: true`, `watching: true`
     * and `teleportInProgress` (the game's own flag then), and stays open up to `lateWatchMs`. A later read
     * closes it as `arrived: true, late: true` or `arrived: false` with `why`. `howUnknown` present means
     * they are at the destination but whether the teleport put them there is not known: treat it like
     * `provesNothing`. A `pending[]` entry carries its own `unconfirmed: true` while it waits.
     * `unconfirmed` and `arrivedLate` at the top count since boot.
     * @since 5.6.0
     */
    teleportInflight(): Promise<Record<string, any> | null>;
    /**
     * Every padlock SCUM has SAVED, read out of the game's own door records.
     *
     * The locks a door carries are not actors -- they are inline save data -- so this is the only
     * way to see one that nobody is standing next to. Measured on a full world: 435 padlocks across
     * 208 doors, with 92 of 300 door records carrying none.
     *
     * A record with no `baseElementDoorId` is a world door somebody locked or claimed: the key is
     * ABSENT, never zero. And do not match a lock to a door by position -- thirty pairs of doors on
     * this map share an identical x/y and differ only in height, and one of each pair has a lock.
     * @since 5.9.0
     */
    savedLocks(): Promise<Record<string, any> | null>;
    /**
     * What is targeting ONE player right now.
     *
     * `hunting` is `null`, never `[]`, when the player is not in the world. A rule built on "nothing
     * is hunting them" must not fire because they logged out.
     * @since 5.0.3
     */
    hunting(steamId: string): Promise<{ found: boolean; hunting: Array<Record<string, any>> | null; count?: number } | null>;
    /**
     * Every garden and what is growing in each slot.
     *
     * **`growthPercent` is a real reading, but it is NOT a percentage** — it is a `uint8` on a scale
     * the game does not publish. Measured on a live world: **16 distinct values across 103 planted
     * cells, 96 of them above 100**, tracking `stage` (every `Ripening` cell exactly 255), and a
     * re-read twenty minutes later gave a different sixteen because the crops were growing while it
     * was watched. An earlier note claimed it read 255 everywhere and measured nothing — that was an
     * **empty world**, not the field. Read **`growthRaw`** (the same number under an honest name)
     * with `stage`, and never render it as a percentage. `healthRaw` moves too (0 on a dead cell,
     * 243–255 on a living one); `nextHarvestTimeRaw` was 63488 across 306 cells and measures nothing.
     * Water, plant health and the harvest countdown
     * end in **`Raw`** because the game sends them quantised and does not publish the scale —
     * `nextHarvestTimeRaw` is NOT a timestamp and must never be rendered as a clock time.
     *
     * A garden has no owner the game will admit to; `gardenId` is for a `SCUM.db` join.
     * @since 5.0.3
     */
    gardens(): Promise<Record<string, any> | null>;
    /**
     * Is a world position sane to put something into?
     *
     * A check that could not be RUN is **absent**, never `false`, and `safe` is absent unless every
     * check it depends on actually ran. **`levelLoaded` is the one that matters**: spawning into a
     * level that has not streamed in produces nothing at all — no object, no error, no log line.
     *
     * Advisory. It blocks nothing.
     * @since 5.0.3
     */
    checkPlace(x: number, y: number, z: number): Promise<Record<string, any> | null>;
    /**
     * MOVE a flag's raid-protection window. Both arguments are **seconds**: `delay` is the countdown
     * before the window opens, `duration` how long it then lasts (`forever` is ten years). Only a
     * window that is armed and has not opened yet: one already running is refused, because moving it
     * would take protection away from a base that has it. To arm a flag that has none, use
     * `grantProtection()`. There is no undo, and `resetProtection()` is not one: this decides whether
     * somebody's base can be raided tonight.
     *
     * Read the result back with `protections()` or `flagProtection()`. A **negative `startSeconds` is
     * ordinary**: the window opened before the server started, as most do on a settled save. A
     * `forever` window does not read back as the seconds you sent (the game stores 15-bit floats), so
     * test the `forever` flag the payload carries. A restart rebuilds these rather than restoring
     * them: the start is rebased and the duration comes back as the server's configured maximum, so a
     * shortened window does not survive one.
     * @since 5.0.3
     */
    setProtection(flagId: number, delay: number, duration: number | 'forever', viaSteamId?: string): Promise<BridgeCommandResult>;
    /**
     * ARM a flag the game is holding no window for, or one whose window has run out.
     *
     * The sibling of `setProtection()` and deliberately a separate call: one verb doing both would
     * hand out protection nobody earned every time a plugin aimed at the wrong flag. Refused where
     * a window is already running or about to start.
     *
     * Same arguments and the same units, `forever` included. An owner logging in clears what this
     * grants, exactly as it clears any other protection, so a permanent window lasts until somebody comes back.
     * @since 5.21.0
     */
    grantProtection(flagId: number, delay: number, duration: number | 'forever'): Promise<BridgeCommandResult>;
    /**
     * TAKE a flag's protection away now: the undo of `grantProtection()`, a `forever` window included. It clears the
     * entry the way the game does when an owner logs in. A flag with nothing armed answers unchanged.
     * @since 7.0.6
     */
    revokeProtection(flagId: number): Promise<BridgeCommandResult>;
    /**
     * Teleport a player to exact coordinates WITH a facing.
     *
     * `#Teleport` takes three numbers and no rotation, so this exists for the rotation — a request
     * without a yaw is refused rather than becoming a second path to the admin command. Also refused
     * while a teleport is in progress, and when that guard cannot be read.
     *
     * `dropCm` (1..10000) is optional and raises ONLY the arrival Z, so the player falls onto the
     * spot instead of being placed inside whatever is standing on it. Nothing searches for a nearby
     * place that fits: a caller who asked for a place and silently got a different one has been lied
     * to. For a PLAYER it is a precaution rather than a retry — the game's player teleport returns
     * nothing, so a collision refusal can never be reported here at all, and for the same reason
     * there is no `force` on this one at any setting.
     * @since 5.0.3
     */
    teleportPlayer(steamId: string, x: number, y: number, z: number, yaw: number,
                   dropCm?: number): Promise<BridgeCommandResult>;
    /**
     * Move a VEHICLE. Nothing in the command set does this — every `#Teleport*` takes a player.
     * Addressed by the packed entity id the map publishes as `elo`/`ehi`. Refused while driven.
     *
     * Unlike a player move this one CAN report the engine's collision refusal, so `dropCm` is a
     * genuine retry for a vehicle that would not fit. `force` skips the fit test entirely and puts
     * the vehicle exactly where asked — the last resort for one sunk in terrain, and just as capable
     * of burying it. It needs the module's own `force` switch, which is off by default.
     * @since 5.0.3
     */
    moveVehicle(idLo: number, idHi: number, x: number, y: number, z: number, yaw: number,
                dropCm?: number, force?: boolean): Promise<BridgeCommandResult>;
    /** Move a dropped item. Refused unless the game says it is actually lying on the ground — one
     *  inside an inventory, attached to something or on a corpse is not moved. `dropCm` and `force`
     *  behave exactly as they do for `moveVehicle()`.
     * @since 5.0.3
     */
    moveItem(idLo: number, idHi: number, x: number, y: number, z: number, yaw: number,
             dropCm?: number, force?: boolean): Promise<BridgeCommandResult>;
    /**
     * Make a base structure appear, remove one, or move ownership.
     *
     * **Nothing here is confirmed to persist.** These are multicasts and the database row is almost
     * certainly written by the server path that runs BEFORE them — so a structure spawned this way
     * may last only until the next restart. The bridge refuses to spawn until it has WATCHED the game
     * send a `dataVersion` of its own, and can only replay a base and class it has already observed.
     * @since 5.0.3
     */
    buildAction(verb: 'spawn' | 'destroy' | 'damage' | 'overtake' | 'setowner' | 'clearowner'
                    | 'chown' | 'transfer' | 'demolish',
                args: string): Promise<BridgeCommandResult>;
    /**
     * Act on a vehicle: repair or damage a part, set fuel or battery, write the mileage, destroy it,
     * change its owner or access level, recolour it.
     *
     * Values are clamped to the part's own maximum — putting 999 into a fuel tank is not a favour.
     * @since 5.0.3
     */
    repairAction(verb: 'repair' | 'damage' | 'destroy' | 'fuel' | 'battery' | 'mileage'
                     | 'owner' | 'access' | 'colors' | 'pattern',
                 args: string): Promise<BridgeCommandResult>;

    /** Reset a flag's protection cooldown, sent as `viaSteamId`'s own request: the bridge refuses it without one
     * (`via_needed`), because the game may charge that player for the skip. What it resets TO is unverified.
     * @since 5.0.3
     */
    resetProtection(flagId: number, viaSteamId?: string): Promise<BridgeCommandResult>;
    /** Killbox rooms: armed or not, seconds left, and how far the run has got.
     * @since 5.0.3
     */
    killboxes(): Promise<Record<string, any> | null>;
    /**
     * The three Apex research facilities and whether a purge is running.
     *
     * State (locked, unlocked, counting down, ending, clearing up), both raw clock values, the span
     * between them, the designed durations, and where each facility is — addressed by LEVEL, the way a killbox is.
     *
     * **The clocks have no established origin.** Nothing in this build says what they count from, so
     * the raw pair is useful only for comparing one reading against the next, and the number worth
     * announcing is their DIFFERENCE (`purgeSpan`), which means the same thing whatever the origin.
     * **"Seconds until the purge" is not offered rather than guessed**: it needs that clock's current
     * value and there is no way to read it.
     *
     * Nothing here can be written either — there is no server-side call to start a purge, so writing
     * the state would run the handler on every CLIENT and start nothing.
     *
     * Read-only, needs the `killbox` module and its own `apex` switch.
     * @since 5.1.0
     */
    apexFacilities(): Promise<{ facilities: Array<Record<string, any>>; truncated?: boolean } | null>;
    /** How many creatures of each kind exist, and how many are hostile. The cheap summary.
     * @since 5.0.3
     */
    creatureCounts(): Promise<Record<string, { total: number; hostile: number; truncated?: boolean }> | null>;
    /**
     * Traps and mines. **`armed`** is the field with no other source: a mine-protection rule
     * otherwise infers it from a log line and a timer.
     *
     * An ABSENT key means the game could not answer — never `false`.
     * @since 5.0.3
     */
    traps(): Promise<Array<Record<string, any>> | null>;
    /**
     * A server setting as the RUNNING game holds it — not always what `ServerSettings.ini` says.
     *
     * `type` must be stated: the game cannot be asked what type a setting is, and guessing would
     * report a float as a rounded integer.
     *
     * `{ name, exists: false }` is a REAL answer, not an error. The game's own getters take a
     * fallback and hand it back for a missing setting, so the bridge reads each one twice with
     * different fallbacks — agreement means the value is real. Without that, a returned `0` could be
     * the value or the fallback.
     * @since 5.0.3
     */
    setting(name: string, type?: 'int' | 'bool' | 'float' | 'string'):
        Promise<{ name: string; type?: string; value?: any; exists?: false } | null>;

    /**
     * RETIRED, and the bridge refuses it.
     *
     * The game accepts the call and keeps the old value: 214 attempts across three builds, all four
     * types and all six sections moved not one setting. Change it in `ServerSettings.ini` and
     * restart the server. Reading is unaffected — `setting()` still answers.
     * @since 5.0.3
     */
    setSetting(name: string, type: 'int' | 'bool' | 'float' | 'string',
               value: string | number | boolean): Promise<BridgeCommandResult>;

    /**
     * The custom zones an admin drew in-game.
     *
     * `known: false` is a REAL answer: the live set exists only as the parameters of the game's own
     * reply, so call `refreshZones()` and read a moment later. `ageMs` says how stale it is.
     * @since 5.0.3
     */
    zones(): Promise<{ known: boolean; ageMs?: number; zones: Array<Record<string, any>> | null; configs?: Array<Record<string, any>> } | null>;
    /** Ask the server to send its current zone set; the reply lands a frame or two later.
     * @since 5.0.3
     */
    refreshZones(): Promise<BridgeCommandResult>;
    /**
     * Add or replace one zone by name.
     *
     * **The game only accepts the COMPLETE set**, so this rewrites all of them — and is refused
     * until the current set has been read back at least once, or a write would delete every zone it
     * had not seen. Call `refreshZones()` first on a cold start.
     * @since 5.0.3
     */
    setZone(name: string, shape: 'circle' | 'rectangle', x: number, y: number,
            width: number, height: number, config?: number): Promise<BridgeCommandResult>;
    /** Remove one zone by name. Refused when no zone by that name is known — a typo is not a no-op. */
    /**
     * Remove one zone by name. **Refused if no zone by that name is known** - a typo is not a no-op.
     *
     * The game SAVES it. A zone somebody drew leaves the set; one of the four the GAME ships cannot
     * leave it and is marked `deleted` instead, so the count does not change. Read `state`.
     *
     * **Pass `{ confirm: true }`.** The one-argument form still works and is logged as unconfirmed.
     * @since 5.0.3
     */
    deleteZone(name: string, opts?: { confirm?: boolean }): Promise<BridgeCommandResult & { confirmed: boolean }>;

    // ══════════════════════════════════════════════════════════════════════════════════════════════
    // Named wrappers for the rest of the in-game modules
    // ══════════════════════════════════════════════════════════════════════════════════════════════
    //
    // Everything below is a thin wrapper over `data()` / `command()`, so the four refusal codes and
    // the once-per-reason logging behave exactly as they do for a raw call. `data()` and `command()`
    // stay public: a verb with no wrapper here is not out of reach, and a bridge newer than your
    // manager will always have some.
    //
    // Two contracts hold throughout:
    //   · a READ answers the module's payload, or plain `null` when it could not answer. `null` never
    //     means "empty" — an empty list comes back as an empty list.
    //   · a WRITE answers `BridgeCommandResult`. `ok: false` with `reason` set is the module's own
    //     sentence, written for a human and safe to show an admin.

    // ── one player, one verb (all of these are `act()` under a name) ─────────────────────────────
    // Every one is behind an owner switch and every switch is OFF by default, so `module_off` is the
    // ordinary answer on a fresh server. All need the player online.

    /**
     * Bring a player back.
     *
     * **Semantics unverified** — very likely the KNOCKOUT exit rather than a resurrection, and never
     * watched on a live server. Read `playerState()` first to see which of the two you are undoing.
     * @since 5.1.0
     */
    revive(steamId: string): Promise<BridgeCommandResult>;
    /** Kill a player through the game's own path. No undo.
     * @since 5.1.0
     */
    suicide(steamId: string): Promise<BridgeCommandResult>;
    /** @since 5.1.0 */
    godMode(steamId: string, on: boolean): Promise<BridgeCommandResult>;
    /** Immortality — a separate flag from god mode, with its own meaning in the game.
     * @since 5.1.0
     */
    immortal(steamId: string, on: boolean): Promise<BridgeCommandResult>;
    /** @since 5.1.0 */
    infiniteAmmo(steamId: string, on: boolean): Promise<BridgeCommandResult>;
    /** @since 5.1.0 */
    superJump(steamId: string, on: boolean): Promise<BridgeCommandResult>;
    /** @since 5.1.0 */
    nightVision(steamId: string, on: boolean): Promise<BridgeCommandResult>;
    /** Force a limp on or off. `clearLimp()` drops the override entirely, which is a third state.
     * @since 5.1.0
     */
    limp(steamId: string, on: boolean): Promise<BridgeCommandResult>;
    /** Clear the limp OVERRIDE — the game goes back to deciding for itself.
     * @since 5.1.0
     */
    clearLimp(steamId: string): Promise<BridgeCommandResult>;
    /** Set fame points. ABSOLUTE, not a delta.
     * @since 5.1.0
     */
    setFame(steamId: string, fame: number): Promise<BridgeCommandResult>;
    /**
     * Set a player's CASH balance — absolute, and the wrapper picks the right currency enum, which
     * is the point of it: the obvious zero-based table is off by one and writing "0" for cash sets a
     * balance nobody has.
     *
     * **Persistence unconfirmed.** This writes the replicated mirror, and whether that is the
     * authoritative figure has not been observed on a running server. For anything that must survive
     * a restart use the `#SetCurrencyBalance` admin command through `host.server.command()`.
     * @since 5.1.0
     */
    setMoney(steamId: string, amount: number): Promise<BridgeCommandResult>;
    /** Set a player's GOLD balance. Same persistence caveat as `setMoney()`.
     * @since 5.1.0
     */
    setGold(steamId: string, amount: number): Promise<BridgeCommandResult>;
    /**
     * Set how wet a player is, as a ratio 0..1. Omit `part` to set all four.
     *
     * A write is REFUSED rather than made in the wrong unit when the game's own maximum for that part cannot be read.
     * @since 5.1.0
     */
    setWetness(steamId: string, ratio: number,
               part?: 'head' | 'upperbody' | 'torso' | 'chest' | 'lowerbody' | 'legs' | 'feet'): Promise<BridgeCommandResult>;
    /**
     * Ask the game to save this player now.
     *
     * **Whether it flushes the balance and fame written above has not been observed on a running
     * server.** Treat it as a request, not a guarantee.
     * @since 5.1.0
     */
    savePlayer(steamId: string): Promise<BridgeCommandResult>;
    /**
     * Clear everything a player is wearing and carrying.
     *
     * **Irreversible — the items are GONE, not dropped.** Nothing lands on the floor to pick back up.
     * @since 5.1.0
     */
    stripPlayer(steamId: string): Promise<BridgeCommandResult>;
    /**
     * Remove handcuffs.
     *
     * **Cuffs are one-way through the bridge**: they can be removed and cannot be applied, because
     * the game's own call needs a real item actor that nothing here can produce.
     * @since 5.1.0
     */
    uncuff(steamId: string): Promise<BridgeCommandResult>;

    // ── creatures ────────────────────────────────────────────────────────────────────────────────
    // ⚠ A creature id is `"<index>-<serial>"` — a HYPHEN, where `despawn` uses a DOT for the same
    // shape of id. Pass it through exactly as `threats()`, `hunting()` or `creature()` reported it:
    // ids are object-array slots and do not survive the creature, so a stale one resolves to nothing.

    /**
     * One creature in full, including `healthMax` — reported **only** here, because it is class
     * tuning and reads the same off every creature of a kind.
     *
     * `{ found: false }` when the id no longer resolves. Animals and sharks additionally need the
     * module's `animals` switch: with it off they are not in the walk at all.
     * @since 5.1.0
     */
    creature(id: string): Promise<Record<string, any> | null>;
    /**
     * Set a creature's health in absolute POINTS, not a ratio.
     *
     * **Zero is NOT a kill.** The death path runs off damage, not off the field, so a creature at
     * zero health stands there until something hits it — and killing through the damage system is
     * unreachable from here. Use `removeCreature()` to make one go away.
     * @since 5.1.0
     */
    setCreatureHealth(id: string, hp: number): Promise<BridgeCommandResult>;
    /**
     * Point a creature at a player, or pass `null` to let go.
     *
     * **Impossible for animals and sharks** — the game records a stance for them and no target at
     * all, so this is refused rather than silently doing nothing.
     * @since 5.1.0
     */
    setCreatureTarget(id: string, steamId: string | null): Promise<BridgeCommandResult>;
    /** Make a creature fight, or calm it. Works on puppets and NPCs only.
     * @since 5.1.0
     */
    setCreatureHostile(id: string, on: boolean): Promise<BridgeCommandResult>;
    /** Set a creature's stance by the name its own kind uses; `creature()` reports the current one.
     * @since 5.1.0
     */
    setCreatureStance(id: string, stance: string): Promise<BridgeCommandResult>;
    /** Set one named replicated flag. Powerful, and nothing proves the name exists until you call it.
     * @since 5.1.0
     */
    setCreatureField(id: string, field: string, value: string | number | boolean): Promise<BridgeCommandResult>;
    /**
     * Destroy a creature outright.
     *
     * **It leaves no corpse and no loot and counts as nobody's kill.** Killing through the damage
     * system is unreachable, so this is a removal rather than a death — by construction, not by oversight.
     * @since 5.1.0
     */
    removeCreature(id: string): Promise<BridgeCommandResult>;

    // ── base structures ──────────────────────────────────────────────────────────────────────────
    // **A `dataVersion` must have been OBSERVED before ANY of these work.** It cannot be read or
    // derived — live logging watched it climb 111 → 175 within seconds — so check
    // `baseBuilding().dataVersionKnown` before offering the feature at all. Persistence is unknown in
    // both directions: these are multicasts and the database row is almost certainly written by the
    // server path that runs before them.

    /** Bases, the element classes the bridge has watched being spawned, and `dataVersionKnown`.
     * @since 5.1.0
     */
    baseBuilding(): Promise<Record<string, any> | null>;
    /**
     * The base elements the bridge has SEEN since it started, optionally one base's worth.
     *
     * The payload says `observedOnly: true` and means it — this is not the game's element table,
     * which is native and outside reflection. Capped at 4096.
     * @since 5.1.0
     */
    buildElements(baseId?: number): Promise<Record<string, any> | null>;
    /**
     * Make a base element appear. **This can only REPLAY** a class the bridge has watched being
     * spawned, into a base it has a captured record for; neither can be constructed by name.
     *
     * **`elementId` is your problem.** Nothing inside the game process can allocate an id the
     * database has not used, and inventing one that collides means two elements the game believes
     * are the same. `yaw` is DEGREES about Z; an owner of 0 is what makes an element not player-owned.
     * @since 5.1.0
     */
    spawnElement(baseId: number, cls: string, x: number, y: number, z: number, yaw: number,
                 elementId: number, ownerProfileId?: number, creatorPrisonerId?: number): Promise<BridgeCommandResult>;
    /**
     * Destroy a base element.
     *
     * `reason` is **not cosmetic**: only `damage` counts as a raid to the raid module, so destroying
     * something as `admincommand` (the default) deliberately does not register as one.
     * @since 5.1.0
     */
    destroyElement(baseId: number, elementId: number, x: number, y: number, z: number,
                   reason?: 'none' | 'user' | 'upgrade' | 'internal' | 'damage' | 'decay'
                         | 'movedoutofflagarea' | 'admincommand',
                   cascade?: boolean): Promise<BridgeCommandResult>;
    /**
     * Damage a base element by an amount in HEALTH POINTS — not a percentage.
     *
     * The units are not comparable between element types and the module cannot report the resulting
     * health, so this is no way to set a structure to half. Zero is refused and the amount is capped
     * at 10000 — **refused, never clamped**. `repair: true` sends a negative amount, and **whether
     * the game treats that as a repair is unconfirmed**.
     * @since 5.1.0
     */
    damageElement(baseId: number, elementId: number, x: number, y: number, z: number,
                  amount: number, repair?: boolean): Promise<BridgeCommandResult>;
    /** Hand one element to a new owner. Nothing checks that it is a flag — the game does not say.
     * @since 5.1.0
     */
    overtakeElement(elementId: number, x: number, y: number, z: number, newOwnerProfileId: number): Promise<BridgeCommandResult>;
    /**
     * Refused by bridges newer than 2.32.0: the game keeps nothing this sets. A base belongs to its
     * flag's owner, so use `overtakeElement()` on the base's flag.
     * @since 5.1.0
     */
    setBaseOwner(baseId: number, x: number, y: number, z: number, newOwnerProfileId: number): Promise<BridgeCommandResult>;
    /** Refused by bridges newer than 2.32.0, for the same reason as `setBaseOwner()`.
     * @since 5.1.0
     */
    clearBaseOwner(baseId: number, x: number, y: number, z: number): Promise<BridgeCommandResult>;
    /** Move EVERY flag from one profile to another. **Bulk and unscoped** — it names no flag.
     * @since 5.1.0
     */
    chownFlags(oldProfileId: number, newProfileId: number): Promise<BridgeCommandResult>;
    /** The game's own bulk transfer. **The KIND of id it takes is undocumented** — the game's shape.
     * @since 5.1.0
     */
    transferOwnership(oldId: number, newId: number): Promise<BridgeCommandResult>;
    /**
     * Demolish everything of one element type within `radius` centimetres. Radius is capped at 2000
     * and is **refused, never clamped**. The game reports no count of what it removed.
     * @since 5.1.0
     */
    demolishArea(x: number, y: number, z: number, radius: number,
                 elementType: 'none' | 'default' | 'woodenpalisade' | 'sandbox' | 'door' | 'well'
                            | 'platform' | 'watchtower' | 'gunrack' | 'foundation' | 'flag'
                            | 'wallornament' | 'ceilingornament' | 'cabin' | 'stairs' | 'newwalls'
                            | 'wallgunrack' | 'modular' | 'modularfoundation' | 'all', bases?: number): Promise<BridgeCommandResult>;

    // ── weather and time ─────────────────────────────────────────────────────────────────────────

    /**
     * Every weather and time knob with its value, range, group and — the useful part —
     * `basis: 'measured' | 'declared'`, which says whether that knob was actually tested.
     * @since 5.1.0
     */
    climate(): Promise<Record<string, any> | null>;
    /** One knob on its own.
     * @since 5.1.0
     */
    climateKnob(key: string): Promise<Record<string, any> | null>;
    /** The twelve boolean switches, each with its group and what it needs first.
     * @since 5.1.0
     */
    climateSwitches(): Promise<Record<string, any> | null>;
    /** The group names a knob can belong to — `time`, `precipitation`, `fog`, `wind`, …
     * @since 5.1.0
     */
    climateGroups(): Promise<Record<string, any> | null>;
    /**
     * Write one knob, in the channel's own unit.
     *
     * **A `resimulated` knob is undone within a second.** Measured, not feared: fog set to 0.95
     * landed (read back at 204 ms) and the game's own controller had put it back to 0.38 inside one
     * second. For those, narrow that channel's roll range or set its interpolation speed small and non-zero.
     * `timeSpeed` HOLDS — also measured. `climate()` says which is which.
     *
     * A value outside the knob's range is REFUSED, never clamped. Clock values are given as hours
     * 0..24. **Writes can survive a restart** — the game serialises its climate state on its own
     * timer — so turn persistence off before experimenting.
     * @since 5.1.0
     */
    setClimate(key: string, value: number): Promise<BridgeCommandResult>;
    /** RETIRED, and the bridge refuses it: the freeze it performed wrote a byte a dedicated server
     *  never reads. Use `setClimate()` with the channel's own interp speed or roll range.
     * @since 5.1.0
     */
    pinClimate(key: string, value: number): Promise<BridgeCommandResult>;
    /** One of the twelve boolean switches.
     * @since 5.1.0
     */
    setClimateSwitch(key: string, on: boolean): Promise<BridgeCommandResult>;
    /**
     * RETIRED, and the bridge refuses it. Both switches were written, both read back, and the world
     * carried on — the clock included, with the clock switch off. To stop the clock write `timeSpeed`
     * 0; to hold one channel use its interp speed or narrow its roll range.
     * @since 5.1.0
     */
    holdClimate(on: boolean): Promise<BridgeCommandResult>;

    // ── crafting and fishing ─────────────────────────────────────────────────────────────────────

    /**
     * What is being crafted right now. **Ingredient NAMES cannot be resolved** — slots come out as an
     * ordered list matching recipe order, and `recipeId` maps to no reflected table.
     * @since 5.1.0
     */
    crafting(): Promise<Record<string, any> | null>;
    /** Base-building placements staked out but not yet paid for, with the per-slot tally.
     * @since 5.1.0
     */
    placements(): Promise<Record<string, any> | null>;
    /** Fishing state. Mass and size carry a `Raw` suffix because the units are genuinely unknown.
     * @since 5.1.0
     */
    fishing(): Promise<Record<string, any> | null>;
    /**
     * Crafting and fishing events — `fish.caught`, `craft.start`, `cook.collect` and the rest.
     * Every plugin sees every event, as with `events()`.
     *
     * With no argument: the module's payload, with `events` holding what is new since THIS plugin's
     * last call. With `{ since: n }` (or a bare number): the cursor shape,
     * {@link BridgeEventsSince}, with a `seq` on every event. An older manager ignores the argument.
     *
     * `slotId: -1` is never emitted, so an absent key means the event has no slot — a different thing from slot 0.
     * @since 5.1.0
     */
    craftEvents(): Promise<Record<string, any> | null>;
    /** @since 5.1.0 */
    craftEvents(opts: { since: number } | number): Promise<BridgeEventsSince<Record<string, any>> | Record<string, any> | null>;

    // ── removing things from the world ───────────────────────────────────────────────────────────
    // ⚠ An object id here uses a DOT (`<index>.<serial>`), where `ai` uses a hyphen. Everything is
    // IRREVERSIBLE and the sweep is a SPHERE, not a circle: a wrong Z removes nothing, which is the
    // direction a mistake in an irreversible call should fail in.

    /** Every kind this bridge will despawn, with its switch and its `maxPerCall` / `maxRadius` —
     *  which are REFUSED, never clamped.
     * @since 5.1.0
     */
    despawnKinds(): Promise<Record<string, any> | null>;
    /**
     * What a despawn WOULD remove, without removing it.
     *
     * Deliberately does not require the kind's own switch — it reports `allowed: false` instead, so
     * a preview screen works before an owner has turned anything on.
     * @since 5.1.0
     */
    despawnPreview(kind: string, x: number, y: number, z: number, radius: number,
                   objectId?: string): Promise<Record<string, any> | null>;
    /** Every kind at one point in a single walk — a survey, cheaper than asking per kind.
     * @since 5.1.0
     */
    despawnSurvey(x: number, y: number, z: number, radius: number): Promise<Record<string, any> | null>;
    /**
     * Remove things. **Irreversible, and the cleanliness is UNVERIFIED** — whether destroying the
     * actor triggers the game's own de-registration is not established, and for vehicles there is a
     * registration this module can neither see nor clear.
     *
     * `kind` takes its id, its plural config key, or a synonym: `animal`, `shark`, `drone`, `sentry`,
     * `puppet`, `npc`, `brenner`, `razor`, `dropship`, `mapsentry`, `vehicle`, plus `actor=<Class>`
     * behind a deny list. The whole call is ABANDONED, not merely skipped, if any candidate has a
     * player attached. Never available at any setting: base elements, items and floor loot, corpses,
     * and anything a player is inside.
     *
     * `{ confirm: true }` sends the bridge's CONFIRM word: a radius sweep of vehicles is refused without it, and so is
     * any radius sweep when the owner switched the despawn module's `requireConfirm` on. Naming one object never
     * needs it. The options may stand in `objectId`'s place.
     * @since 5.1.0
     */
    despawnAt(kind: string, x: number, y: number, z: number, radius: number,
              objectId?: string | null | { confirm?: boolean }, opts?: { confirm?: boolean }): Promise<BridgeCommandResult>;
    /**
     * Put ONE fixed map sentry away instead of removing it: hidden under the ground with its clock
     * stopped, so the game does not build a replacement. `kind` is `mapsentry` and `objectId` is the
     * id a `despawnPreview()` gave; a preview marks one already put away with `stowed: true`. It
     * lasts until nobody is near that place or the server restarts, so keep putting new ones away.
     * @since 5.16.1
     */
    despawnStow(kind: string, x: number, y: number, z: number, radius: number,
                objectId: string): Promise<BridgeCommandResult>;

    // ── doors (the Door Shuffle module) ──────────────────────────────────────────────────────────
    // A door key is `<Level>:<Actor>` and CONTAINS a colon, which is why these take the two halves
    // separately. This is not the `locks` module below, which addresses a door a different way again.

    /** Every level holding a door the module has recorded, with counts.
     * @since 5.1.0
     */
    doorLevels(): Promise<Record<string, any> | null>;
    /** The door CLASSES seen. The rows spell the key `level` although the value is a class name.
     * @since 5.1.0
     */
    doorClasses(): Promise<Record<string, any> | null>;
    /**
     * One door's state. The registry is not always populated: in `random` mode with "close doors
     * players left open" off, only already-open doors are recorded.
     * @since 5.1.0
     */
    doorState(level: string, actor: string): Promise<Record<string, any> | null>;
    /**
     * Ask the module to persist its door state.
     *
     * **It returns success even when it was ignored** — outside persist mode it logs and returns
     * true, and inside it only sets a flag, because the doors may not be loaded yet. Do not read
     * success here as "it is saved".
     * @since 5.1.0
     */
    saveDoors(): Promise<BridgeCommandResult>;
    /**
     * One door, by verb. **The whole vocabulary this module acts on is `open`, `close`, `seal` and
     * `unseal`** — four verbs, and there is no fifth.
     *
     * `lock` and `unlock` are still in the type because they are answered rather than ignored: the
     * module **refuses them by name**, because somebody typing them has the right idea and the wrong
     * module. Use `lockDoor()` / `unlockDoor()`, where the target is shaped differently again.
     *
     * **`seal` is NOT the game's lock.** It writes the door's own "can open" flag false, which also
     * blocks the module itself, and NOTHING PERSISTS IT — a restart releases every sealed door.
     * @since 5.1.0
     */
    doorAction(verb: 'open' | 'close' | 'seal' | 'unseal' | 'lock' | 'unlock',
               level: string, actor: string): Promise<BridgeCommandResult>;

    // ── the live world index ─────────────────────────────────────────────────────────────────────
    // ⚠ Ids here are runtime object-array slots and **change on a restart**.

    /** Which entity kinds this module indexes — the only read here that says whether it is on.
     * @since 5.1.0
     */
    entityKinds(): Promise<Record<string, any> | null>;
    /**
     * The live world index.
     *
     * **Complete only if the module was on before the world was built** — status says `partial` vs
     * `ready`, and anything constructed before that moment is never constructed again until a
     * restart. Twenty-five thousand entities is the better part of a megabyte of string building on
     * the game thread, so this is emphatically not a polling call.
     * @since 5.1.0
     */
    entities(): Promise<Record<string, any> | null>;
    /** The bases the entity index holds. Same cost and the same partial/ready caveat.
     * @since 5.1.0
     */
    entityBases(): Promise<Record<string, any> | null>;
    /** One entity by runtime id. The id is paired with a pinned serial, so a recycled slot fails to
     *  resolve rather than being written.
     * @since 5.1.0
     */
    entity(id: string): Promise<Record<string, any> | null>;
    /**
     * Write one named property on one entity.
     *
     * **Unchecked**: a property named on the wire has no literal for the manager's build-time name
     * checker to verify, so nothing proves it exists until the call is made. Mitigated by a read-back
     * at the declared width and by nothing else. Powerful, and not undoable.
     * @since 5.1.0
     */
    setEntityProperty(id: string, property: string, type: 'bool' | 'int' | 'int64' | 'float',
                      value: string | number | boolean): Promise<BridgeCommandResult>;
    /** Heal an entity to a fraction of its full health, 0..1.
     * @since 5.1.0
     */
    healEntity(id: string, ratio: number): Promise<BridgeCommandResult>;

    // ── gardens ──────────────────────────────────────────────────────────────────────────────────

    /** One garden by id. Both farming reads walk every garden actor, so this is not cheaper than
     *  `gardens()` — only narrower.
     * @since 5.1.0
     */
    garden(gardenId: number): Promise<Record<string, any> | null>;
    /**
     * RETIRED. **Every verb this reaches refuses**; the method stays so a caller is told why rather
     * than getting a `TypeError`. The game's garden writes do nothing on a server, so the bridge
     * refuses them and names the game's own garden admin commands, which need an admin looking at the
     * bed. There is no server-side harvest either. Reading a garden (`.gardens()`, `.garden()`) works.
     * @since 5.1.0
     */
    gardenAction(verb: 'water' | 'grow' | 'clear' | 'kill' | 'fertilize' | 'pesticide' | 'fungicide'
                     | 'weeds' | 'plant',
                 gardenId: number, slot: number | '*',
                 value?: string | number, steamId?: string): Promise<BridgeCommandResult>;

    // ── moving items between players, inventories and the ground ─────────────────────────────────
    //
    // A `selector` is one of:
    //   `'<ItemClass>'`                 what the acting player is carrying
    //   `'held:<steamid>:<ItemClass>'`  what THAT player is carrying
    //   `'floor:<x>,<y>,<r>:<Class>'`   the nearest one lying loose within r centimetres  ⚠ COMMAS
    //   `'near:<x>,<y>,<r>:<Class>'`    the nearest one within r cm wherever it is
    // Class matching strips one trailing `_C` from both sides, case-insensitive, EXACT never substring.
    //
    // **This module never CREATES items** — every verb moves one that already exists, so the shape an
    // owner usually wants (spawn on an admin, hand it to the player who paid) takes two steps and only
    // the second is here. Every call is a full sweep of tens of thousands of objects, so there is no
    // polling shape and it is off by default. Success means CONFIRMED by read-back, all-or-nothing;
    // these are MOVES, so retrying an unconfirmed one duplicates nothing.

    /** Put an item straight into a player's hands.
     * @since 5.1.0
     */
    giveToHands(steamId: string, selector: string): Promise<BridgeCommandResult>;
    /** Put one matching item into a player's inventory.
     * @since 5.1.0
     */
    giveToInventory(steamId: string, selector: string): Promise<BridgeCommandResult>;
    /** Every match in one sweep.
     * @since 5.1.0
     */
    giveAll(steamId: string, selector: string): Promise<BridgeCommandResult>;
    /** The first `count` matches.
     * @since 5.1.0
     */
    giveN(steamId: string, count: number, selector: string): Promise<BridgeCommandResult>;
    /**
     * Drop an item on the ground at a coordinate.
     *
     * **The coordinate is not validated against the world**: a drop into a level that has not
     * streamed in produces no object whatsoever, with no error. `checkPlace()` answers that first.
     * @since 5.1.0
     */
    dropItemAt(steamId: string, x: number, y: number, z: number, selector: string): Promise<BridgeCommandResult>;
    /** Drop `count` items where the player stands — recoverable, by them or by anyone, which is the
     *  point when a confiscation is meant to be seen.
     * @since 5.1.0
     */
    dropItem(steamId: string, count: number, selector: string): Promise<BridgeCommandResult>;
    /** Take `count` items out of the world entirely. **No undo** — this destroys them.
     * @since 5.1.0
     */
    removeItemFrom(steamId: string, count: number, selector: string): Promise<BridgeCommandResult>;
    /** The last give/drop/remove in full, including WHICH no it was when one failed.
     * @since 5.1.0
     */
    lastGive(): Promise<Record<string, any> | null>;
    /** Put a garment (by entity id) on a player. It must be near them. A garment already in that slot
     *  is not replaced: the call refuses naming it. Bridge 2.35.0.
     * @since 5.43.0
     */
    equipClothes(steamId: string, entityId: string | number): Promise<BridgeCommandResult>;
    /** Take a worn garment off; it goes to the bag, or the ground when the bag is full. On a newer
     * bridge with the *Take an item off a shoulder* switch on, it also takes a slung item off a
     * shoulder; nothing is destroyed. An item neither worn nor slung is refused.
     * @since 5.43.0
     */
    unequipClothes(steamId: string, entityId: string | number): Promise<BridgeCommandResult>;
    /** Put the new garment on, letting the game take the named worn one off. Nothing is destroyed.
     * @since 5.43.0
     */
    swapClothes(steamId: string, oldEntityId: string | number, newEntityId: string | number): Promise<BridgeCommandResult>;
    /** Sling an item over a player's left or right shoulder. A taken shoulder is refused.
     * @since 5.43.0
     */
    putOnShoulder(steamId: string, side: 'left' | 'right', entityId: string | number): Promise<BridgeCommandResult>;

    // ── live item actors ─────────────────────────────────────────────────────────────────────────
    // A selector here is `'eid:<n>'`, `'held:<steamid>:<Class>'` or `'floor:<x>,<y>,<r>:<Class>'`.
    // **There is no bare-class shorthand**, unlike the give verbs: these have no acting player to
    // default to, and a silent default on a destroying verb is how the wrong thing goes.

    /** Set an item's condition — an absolute health figure, or a share when the value ends in `%`.
     * @since 5.1.0
     */
    setItemCondition(value: string | number, selector: string): Promise<BridgeCommandResult>;
    /** Destroy one item. Ambiguity is refused, not resolved — only `floor:` is defined as nearest.
     *  An unconfirmed destroy reports FAILURE even if it worked, because the retry is harmless.
     * @since 5.1.0
     */
    destroyItem(selector: string): Promise<BridgeCommandResult>;
    /** The last item operation in full.
     * @since 5.1.0
     */
    lastItemOp(): Promise<Record<string, any> | null>;

    // ── killboxes ────────────────────────────────────────────────────────────────────────────────
    // Every verb names a LEVEL explicitly: no "all", no default, no nearest match. **Nothing tuned
    // here is saved** — a restart puts every one of them back.

    /** Trigger panic mode. Also unknowable, and there is no panic READING at all.
     * @since 5.1.0
     */
    panicKillbox(level: string): Promise<BridgeCommandResult>;
    /** Write the countdown, 0..7200 seconds. `remainingSeconds` holds a leftover while a killbox is
     *  inactive, so gate on `active` and never on it being non-zero.
     * @since 5.1.0
     */
    setKillboxTime(level: string, seconds: number): Promise<BridgeCommandResult>;
    /**
     * Move the replicated activation flag — **and nothing else.**
     *
     * **This does NOT start a killbox.** There is no server-side activation call in this build:
     * writing the flag makes every CLIENT run its activation handler, while the server's own work —
     * the timer, the spawns, the doors — does not happen, because nothing on the server is listening.
     * @since 5.1.0
     */
    setKillboxActivated(level: string, on: boolean): Promise<BridgeCommandResult>;
    /** Move the replicated finale flag.
     * @since 5.1.0
     */
    setKillboxFinale(level: string, on: boolean): Promise<BridgeCommandResult>;
    /**
     * One tuning field on one killbox. Seconds 0..7200: `duration`, `lockdown`, `reductioncap`,
     * `reductionpenalty`, `panictimecut`, `gasentrance`, `laserentrance`. Counts 0..500:
     * `maxzombies`, `maxzombiespermistake`.
     * @since 5.1.0
     */
    tuneKillbox(level: string, key: string, value: number): Promise<BridgeCommandResult>;

    // ── doors, their locks and their codes ───────────────────────────────────────────────────────
    // ⚠ A `target` is `'#<entityId>'` **or** `'<level>/<actor>'` — one forward SLASH inside what is
    // otherwise a colon grammar. Both spellings appear in this module's own report, so you never have
    // to assemble one. There is no "nearest", no radius and no default.
    //
    // **This is the most expensive reader in the bridge** — every door the server has loaded, around
    // 16800 on a full map — and a COMMAND costs one full walk too.

    /** Every door passing the module's `claimed` filter. Combination codes are OFF by default:
     *  turning them on puts the actual code a player set into the report.
     * @since 5.1.0
     */
    locks(): Promise<Record<string, any> | null>;
    /**
     * What the game itself passed the last few times a door was locked or unlocked.
     *
     * A measurement, not a feature. Sending a door's own replication message needs two numbers
     * nobody has established — the version the game expects, and the origin its zeroed position is
     * measured against — and guessing either writes a door's state into the wrong place, so that
     * call stays unmade. Instead the module watches the message the game makes itself and reports
     * each one beside where that door actually stands, with the difference between them. A
     * difference that is identical on every row IS the convention, read off the running build.
     *
     * Lock one door in game, then call this. Until somebody does, the rows are empty, and that is
     * the correct answer rather than a fault.
     * @since 5.1.0
     */
    lockReplication(): Promise<any>;
    /** Only the doors whose state says locked, ignoring the `claimed` filter deliberately.
     * @since 5.1.0
     */
    lockedDoors(): Promise<Record<string, any> | null>;
    /** Swing a door open.
     * @since 5.1.0
     */
    openLock(target: string): Promise<BridgeCommandResult>;
    /** Swing a door shut.
     * @since 5.1.0
     */
    closeLock(target: string): Promise<BridgeCommandResult>;
    /**
     * Set the game's own Locked flag — a different thing from the swing, and a third thing from the
     * door module's `seal`, which makes a door refuse to open without touching the lock at all. A
     * door can be any combination of the three. This never sets the unpickable state, which belongs
     * to bunker and quest doors and is not on offer.
     * @since 5.1.0
     */
    lockDoor(target: string): Promise<BridgeCommandResult>;
    /** Clear the Locked flag.
     * @since 5.1.0
     */
    unlockDoor(target: string): Promise<BridgeCommandResult>;
    /** Set who may open it.
     * @since 5.1.0
     */
    setDoorAccess(target: string, level: 'public' | 'private' | 'rank1' | 'rank2' | 'rank3' | 'rank4'): Promise<BridgeCommandResult>;
    /**
     * Set a combination, 0..999999 — a bound this module imposes, because the game declares no digit
     * count anywhere. **A code cannot be CLEARED**: there is no value meaning "no code" in this build.
     * @since 5.1.0
     */
    setDoorCode(target: string, combination: number): Promise<BridgeCommandResult>;
    /** Set EVERY lock's health on that door, 0..10000 — the report has no per-lock handle to aim at.
     *  Clients keep showing the old number until the game next tells them otherwise.
     * @since 5.1.0
     */
    setLockHealth(target: string, value: number): Promise<BridgeCommandResult>;
    /** Set every lock's remaining pick attempts, 0..1000. Same "every lock" caveat.
     * @since 5.1.0
     */
    setLockTries(target: string, count: number): Promise<BridgeCommandResult>;
    // ── medical ──────────────────────────────────────────────────────────────────────────────────
    // A selector is an effect NAME as `medicalCatalogue()` spells it, `'#<id>'` for exactly one
    // instance, or the literal `'all'` (cure only). A NAME hits EVERY instance — four bleeds are four
    // writes — and effect ids change every time an effect is created.
    //
    // **Privacy**: this is health information about identifiable people, and it leaves the game the
    // moment the switch is on.

    /** Every player in the world with whatever medical state could be read.
     * @since 5.1.0
     */
    medicalPlayers(): Promise<Record<string, any> | null>;
    /** One player. `{ found: false }` when offline — which is neither an error nor an empty medical
     *  record; those are three different facts.
     * @since 5.1.0
     */
    medicalPlayer(steamId: string): Promise<Record<string, any> | null>;
    /** The effect names this build currently NAMES — not the full class list, and not a fixed set. */
    /**
     * The severities the game HAS but does not replicate, asked of the game itself.
     *
     * `medicalPlayer()` reads replicated properties and SCUM never writes `_repSeverity` for a large
     * class of conditions, so most effects report the figure as unknown -- not hidden, never sent.
     * This runs the game's own `ListBodyEffects` as that player and parses the reply.
     *
     * Off by default; needs the medical module's own switch AND `allowModuleAdmin`, because it runs
     * an admin command. It changes nothing. Not merged into `medicalPlayer()` on purpose: different
     * route, different failure mode, and it costs an admin dispatch against a shared rate limit.
     *
     * `count: 0` with `fieldsNotUnderstood` set means the output format moved, not that the player is healthy.
     * @since 5.9.0
     */
    medicalSeverities(steamId: string): Promise<Record<string, any> | null>;
    /** @since 5.1.0 */
    medicalCatalogue(): Promise<Record<string, any> | null>;
    /** Which fields each effect kind carries, so a panel can draw a form without knowing the classes.
     * @since 5.1.0
     */
    medicalFields(): Promise<Record<string, any> | null>;
    /** The last medical write with the figures either side of it.
     * @since 5.1.0
     */
    lastMedicalChange(): Promise<Record<string, any> | null>;
    /**
     * Set how bad one effect is.
     *
     * Severity is QUANTISED: the replicated value only refreshes once it has moved by a configured
     * step, so it is close enough to act on and not exact enough to difference between two polls.
     * @since 5.1.0
     */
    setEffectSeverity(steamId: string, selector: string, value: number): Promise<BridgeCommandResult>;
    /** Set one measurement or descriptor on an effect — `medicalFields()` lists what each kind has.
     * @since 5.1.0
     */
    setEffectField(steamId: string, selector: string, field: string,
                   value: string | number | boolean): Promise<BridgeCommandResult>;
    /**
     * Zero everything that means "harm" on one effect — and nothing else.
     *
     * **An effect cannot be REMOVED this way.** The game adds and removes by class through native
     * commands that declare no callable function, so this ZEROES rather than deletes, and **whether
     * the game then retires a zero-severity effect is unverified**. Treatment values (a bandage,
     * disinfectant) are deliberately not zeroed: zeroing the bandage on a wound is the opposite of curing it.
     * @since 5.1.0
     */
    cureEffect(steamId: string, selector: string): Promise<BridgeCommandResult>;
    /** The same for a player's entire medical record.
     * @since 5.1.0
     */
    cureAll(steamId: string): Promise<BridgeCommandResult>;
    /** Add an effect by class name, through the game's own admin command. **It reports nothing back**
     *  — success means dispatched, not that the effect exists.
     * @since 5.1.0
     */
    addEffect(steamId: string, effectName: string): Promise<BridgeCommandResult>;
    /** Remove an effect through the same route, with the same "reports nothing back" caveat.
     *
     *  The two-argument call has ALWAYS been refused: the module requires the literal word
     *  CONFIRM and the wrapper never sent it, so every call silently did nothing. Pass
     *  `'CONFIRM'` as the third argument to actually remove. The two-argument form keeps its
     *  old wire on purpose -- a plugin written against it must not start deleting when the
     *  manager is updated -- and `check-bridge-calls` pins both shapes.
     * @since 5.1.0
     */
    removeEffect(steamId: string, selector: string, confirm?: 'CONFIRM'): Promise<BridgeCommandResult>;
    /** What the last cure actually did: how many effects were set to zero, how many still read
     *  zero four seconds later, and how many the game put straight back. Added in manager 5.4 --
     *  call it defensively. A cure never shortens the medical record; this is how you tell a
     *  cure that worked from one that did not.
     * @since 5.4.1
     */
    lastCure(): Promise<any>;

    // ── is this a sane spot? ─────────────────────────────────────────────────────────────────────

    /** Everything the game knows about a point, not just `checkPlace()`'s summary. Same
     *  absent-never-false rule.
     * @since 5.1.0
     */
    whereIs(x: number, y: number, z: number): Promise<Record<string, any> | null>;
    /** The map's own extent, so a caller can pick a point at all.
     * @since 5.1.0
     */
    worldExtent(): Promise<Record<string, any> | null>;

    // ── fire, generators, lamps and cooking ──────────────────────────────────────────────────────
    // Targeting is the NEAREST object of that kind within the module's configured radius (500 cm by
    // default) — there is no id.
    //
    // **Undocumented units wherever a key ends in `Raw`**: temperature, dial, energy ratio, light
    // intensity, cook quality. Dividing by a design maximum would be a guess wearing a unit. There is
    // no cooking progress FRACTION for the same reason — the two times the game exposes are not in
    // the same unit.
    //
    // **Two things this module will never do, and there is deliberately no call for either.** Both
    // are refused BY NAME rather than as "unknown verb", because "not written yet" and "the game has
    // no such thing" are different answers and only one of them is worth waiting for:
    //
    //   a device on/off switch — a device is a battery or canister slot and has no on and off. Set
    //                            its charge with `setDeviceCharge()`, or switch the lamp on it with
    //                            `setLight()`.
    //   lighting or dousing a fire — nothing in this build does it from outside the game. The burning
    //                            flag is the combustion loop's own OUTPUT, so forcing it adds no fuel
    //                            and no heat and only tells clients about a fire the server is not
    //                            simulating. Put fuel in with `setFireFuel()` and let the game burn it.

    /** Every fire, stove, oven and torch the server has loaded.
     * @since 5.1.0
     */
    heatSources(): Promise<Record<string, any> | null>;
    /** Generators, lamps and (behind its own switch) battery devices. **Zero of each is the world's
     *  state on a stock server, not a narrow filter** — the `seen` counts separate "archetypes exist,
     *  no live ones" from "this build has no such class".
     * @since 5.1.0
     */
    powerSources(): Promise<Record<string, any> | null>;
    /** Every cooking slot, what is in it and how far along it is.
     * @since 5.1.0
     */
    cooking(): Promise<Record<string, any> | null>;
    /** Switch the nearest generator on or off. **Partial success is possible and reports FALSE**: the
     *  flag write can succeed while the ranged provider fails, and the reason says so.
     * @since 5.1.0
     */
    setGenerator(x: number, y: number, z: number, on: boolean): Promise<BridgeCommandResult>;
    /** Fuel in the nearest generator's tank. **There is no maximum** — the game states none, so none
     *  is imposed; a ceiling invented here would be a made-up number enforced as the game's.
     * @since 5.1.0
     */
    setGeneratorFuel(x: number, y: number, z: number, amount: number): Promise<BridgeCommandResult>;
    /** Switch the nearest lamp on or off. Bunker and vehicle lighting are a different component and
     *  do not appear here at all.
     * @since 5.1.0
     */
    setLight(x: number, y: number, z: number, on: boolean): Promise<BridgeCommandResult>;
    /** How bright the nearest lamp burns, on the game's own raw 0..255 scale.
     * @since 5.1.0
     */
    setLightIntensity(x: number, y: number, z: number, value: number): Promise<BridgeCommandResult>;
    /** Put fuel in the nearest wood fire's fire box, by mass.
     * @since 5.1.0
     */
    setFireFuel(x: number, y: number, z: number, mass: number): Promise<BridgeCommandResult>;
    /** Charge in the nearest battery or canister slot, as a RATIO 0..1 — **not** a percentage.
     * @since 5.1.0
     */
    setDeviceCharge(x: number, y: number, z: number, ratio: number): Promise<BridgeCommandResult>;

    // ── raid protection windows ──────────────────────────────────────────────────────────────────

    /** The protection RPCs this module has watched go past, with what they asked for.
     * @since 5.1.0
     */
    protectionCalls(): Promise<Record<string, any> | null>;
    /**
     * Every protection the manager holds, with `_raidProtectionPacked` reported RAW.
     *
     * The packed word is reported raw and is decoded beside it: `active`, `startSeconds`,
     * `durationSeconds`, and `forever` where the window was asked for as permanent.
     *
     * `active` means the window is **armed**, not that protection is on right now: one armed to
     * open in an hour is `active` with nothing protected. Compare `startSeconds` against the
     * manager's own clock, which `protectionManager()` carries as `serverTimeInSyncs`, a sync being
     * a minute. That makes the comparison good to about a minute, which is worth saying on a screen
     * rather than printing a figure to the second.
     * @since 5.1.0
     */
    protections(): Promise<Record<string, any> | null>;
    /** One flag's protection. Needs the raid-protection manager, which the game only spawns when the
     *  server's protection type is non-zero.
     * @since 5.1.0
     */
    flagProtection(flagId: number): Promise<Record<string, any> | null>;
    /** Take a raw snapshot of the protection state, for measuring what a `setProtection()` did.
     * @since 5.1.0
     */
    snapshotProtection(): Promise<BridgeCommandResult>;

    // ── raid detection and announcements ─────────────────────────────────────────────────────────
    // **`startRaid`, `endRaid` and `forgetRaid` touch NOTHING in the game** — they edit the bridge's
    // own record. A declared window carries `declared: true`, and a real hit clears the mark.

    /** One base's raid record.
     * @since 5.1.0
     */
    raidBase(baseId: number): Promise<Record<string, any> | null>;
    /** Which bases the module is tracking at all.
     * @since 5.1.0
     */
    raidBases(): Promise<Record<string, any> | null>;
    /** The destroy reasons the module counts as a raid — only `damage` does, which is why
     *  `destroyElement()`'s reason argument matters.
     * @since 5.1.0
     */
    raidReasons(): Promise<Record<string, any> | null>;
    /** Declare a raid window. Half a position is worse than none, so the coordinates are recorded
     *  only when all three parse; an existing window is REFRESHED, not restarted, so its hit
     *  counters survive.
     * @since 5.1.0
     */
    startRaid(baseId: number, x?: number, y?: number, z?: number): Promise<BridgeCommandResult>;
    /** Close a declared window.
     * @since 5.1.0
     */
    endRaid(baseId: number): Promise<BridgeCommandResult>;
    /** Discard a base's raid record, or every record with `'all'`. **No undo**: the hit count, the
     *  damage total and the position are gone, and nothing can reconstruct them.
     * @since 5.1.0
     */
    forgetRaid(baseId: number | 'all'): Promise<BridgeCommandResult>;
    /**
     * Send one of the game's raid announcements. `seconds` (0..86400) applies to `'ending'`.
     *
     * **This only ANNOUNCES.** It does not open or close the game's protection period, which is
     * driven by the server settings and the manager's own clock — "announce the raid window" and
     * "start the raid window" are one word apart and a very long way apart in consequence.
     * @since 5.1.0
     */
    announceRaid(kind: 'allowed' | 'ending' | 'concluded', seconds?: number): Promise<BridgeCommandResult>;

    // ── changing a vehicle ───────────────────────────────────────────────────────────────────────
    //
    // A `target` is `'e<entityId>'` — the whole 64-bit word, reassembled as `(ehi << 32) | elo` from
    // what `entities()` reports — or `'@<x>,<y>[,<radius>]'`, the single vehicle within that many
    // centimetres. Ambiguity is BOUNDED, not resolved: a second vehicle in range refuses the whole
    // command rather than picking the nearest, because "nearest wins" repairs the car parked behind
    // the one somebody meant.
    //
    // A `part` narrows repair, damage, pattern and colours: omit it or pass `'*'` for every part,
    // `'#<id>'` for one, a kind (`wheel`, `door`, `engine`, `battery`, …), or `'~<region>'` for the
    // game's own damage grouping. A selector matching NOTHING is a refusal, not a no-op.

    /** Which vehicle an address would hit, its heading, the damage REGIONS its attachments carry (the
     *  `~` selector's only source) and its damage-type multipliers — which say whether a
     *  `damageVehicle()` will do anything at all.
     * @since 5.1.0
     */
    resolveVehicle(target: string): Promise<Record<string, any> | null>;
    /** Raise health towards each part's own maximum. `percent` may be a bare number or end in `%`;
     *  omit it for a full repair.
     * @since 5.1.0
     */
    repairVehicle(target: string, percent?: number | string, part?: string): Promise<BridgeCommandResult>;
    /** Damage through the game's OWN damage call, so destruction, propagation and effects all happen.
     *  A direct health write is deliberately not offered: a part at zero health the game never
     *  processed as destroyed is a wheel that reads as gone and still drives.
     * @since 5.1.0
     */
    damageVehicle(target: string, percent: number | string, part?: string): Promise<BridgeCommandResult>;
    /** The same call, lethal, on every destructible part — so whether the wreck burns, explodes or
     *  becomes a corpse is the game's decision and not the bridge's.
     * @since 5.1.0
     */
    destroyVehicle(target: string): Promise<BridgeCommandResult>;
    /** Set the engine block's fuel, in litres or as a share ending in `%`.
     * @since 5.1.0
     */
    setVehicleFuel(target: string, value: number | string): Promise<BridgeCommandResult>;
    /** Set the battery's charge, absolute or as a share ending in `%`.
     * @since 5.1.0
     */
    setVehicleBattery(target: string, value: number | string): Promise<BridgeCommandResult>;
    /** Set the odometer, in kilometres.
     * @since 5.1.0
     */
    setVehicleMileage(target: string, km: number, part?: string): Promise<BridgeCommandResult>;
    /** Set the paint pattern index, 0..255.
     * @since 5.1.0
     */
    setVehiclePattern(target: string, index: number, part?: string): Promise<BridgeCommandResult>;
    /** Set the packed colour indexes — a raw uint32, which is why it is not range-checked.
     * @since 5.1.0
     */
    setVehicleColors(target: string, packed: number, part?: string): Promise<BridgeCommandResult>;
    /** Who may open the vehicle's item container. Acts on the whole vehicle — a part selector here is
     *  refused rather than ignored.
     * @since 5.1.0
     */
    setVehicleAccess(target: string, level: string): Promise<BridgeCommandResult>;
    /** Who owns the vehicle's item container. Same whole-vehicle rule.
     * @since 5.1.0
     */
    setVehicleOwner(target: string, profileId: number): Promise<BridgeCommandResult>;

    // ── the running server's own settings ────────────────────────────────────────────────────────
    // **The game exposes no way to enumerate its settings.** The catalogue of NAMES comes from the
    // settings file the game itself writes; every VALUE comes from the running game. Nothing can
    // check a RANGE, and whether a change survives a restart is the game's own per-setting business.

    /** The whole catalogue: name, declared type, section. No engine calls, so it costs nothing and
     *  always answers. `text` filters case-insensitively on the name.
     * @since 5.1.0
     */
    settingsList(text?: string): Promise<Record<string, any> | null>;
    /** The LIVE value of every catalogue entry matching `text`, capped at 60 with `truncated` when the
     *  cap was hit. `from` starts at the n-th match — the only way to reach the rest of a 437-entry
     *  catalogue.
     * @since 5.1.0
     */
    settingValues(text?: string, from?: number): Promise<Record<string, any> | null>;
    /** The catalogue names in one section. No engine calls.
     * @since 5.1.0
     */
    settingsSection(name: string): Promise<Record<string, any> | null>;
    /** Ask all four getters which type this build actually answers for — the honest way to find out
     *  before writing, since guessing reports a float as a rounded integer.
     * @since 5.1.0
     */
    probeSetting(name: string): Promise<Record<string, any> | null>;
    /** The section names, for a panel that wants to group them.
     * @since 5.1.0
     */
    settingCategories(): Promise<Record<string, any> | null>;
    /** Every write this module has made, and what the value was before it.
     * @since 5.1.0
     */
    settingChanges(): Promise<Record<string, any> | null>;
    /** RETIRED, and the bridge refuses it: nothing changes a setting any more, so there is nothing
     *  to put back.
     * @since 5.1.0
     */
    revertSetting(name: string): Promise<BridgeCommandResult>;
    /** RETIRED with `revertSetting()`, and refuses for the same reason.
     * @since 5.1.0
     */
    revertAllSettings(): Promise<BridgeCommandResult>;

    // ── creating things in the world ─────────────────────────────────────────────────────────────
    // ⚠ Note the shape: these two return the spawn payload (what was made, or `{ spawned: false,
    // error, reason }`) or `null`, not `{ ok }`. The write goes by the command route on bridge 3.0
    // and later and by the data route on 2.45; both need the spawn module's write access.

    /** Every kind name this module accepts, with the route it takes and the switch it needs.
     * @since 5.1.0
     */
    spawnKinds(): Promise<Record<string, any> | null>;
    /** What happens to what this module spawns, measured on THIS server: each success records its
     *  slot, re-resolves it at about 30 s and 5 min, and reports the tallies.
     * @since 5.1.0
     */
    spawnPersistence(): Promise<Record<string, any> | null>;
    /**
     * Spawn something at a point with a rotation. Coordinates are centimetres, angles degrees.
     *
     * **What this spawns does not persist, and that is unreachable rather than untested.** Every
     * reflected spawn function in the build either takes no class or takes no place, and the managers
     * that own animals and items expose nothing inbound that would register one. Measured live: a
     * deer spawned this way appeared (the animal count went 85 → 86) and was gone on its own inside
     * **thirty seconds** — and even that is an upper bound on when anything looked, not a lifetime:
     * the first check made at thirty seconds already found it missing, the count back to 85 and a
     * sweep of the area empty. Budget seconds, not minutes. **There is no setting that changes this.**
     *
     * `spawnPersistent()` is the only route that lasts — and it reports nothing back.
     * @since 5.1.0
     */
    spawnAt(kind: 'creature' | 'boss' | 'vehicle' | 'actor' | (string & {}),
            x: number, y: number, z: number, yaw: number, pitch: number, roll: number,
            classPath: string): Promise<Record<string, any> | null>;
    /** Spawn through one of SCUM's own admin commands, at a chosen point — the only PERSISTENT route.
     *
     *  **No admin spawn command has a rotation argument**, so a persistent spawn cannot be rotated; that is the
     *  game's shape, not a gap here. And the command reports nothing back, so success means dispatched.
     * @since 5.1.0
     */
    spawnPersistent(kind: string, x: number, y: number, z: number, count: number,
                    type: string): Promise<Record<string, any> | null>;

    // ── the game state's own squad list ──────────────────────────────────────────────────────────
    // A DIFFERENT set from `bridge.squad()`: that one drives the five RPCs on a PRISONER and needs
    // the player online, with the game's own rank rules applied. Everything here goes through the
    // game state and works when NOBODY from the squad is on — which is exactly when an owner wants
    // it. `profileId` is the SCUM user profile id, not a Steam ID.

    /** One squad by id, through the game state's own index — no walk.
     * @since 5.1.0
     */
    squadById(squadId: number): Promise<Record<string, any> | null>;
    /** Which squad a profile id is in, asked the way the game asks it.
     * @since 5.1.0
     */
    squadOfProfile(profileId: number): Promise<Record<string, any> | null>;
    /** Disband a squad, member by member. Works with the whole squad offline. */
    /** Disband a squad, member by member. Works with the whole squad offline.
     *
     *  **Permanent.** A squad disbanded this way has no `squad` row and no `squad_member` rows in the save, across
     *  every restart since. Nothing puts them back.
     *
     *  **Pass `{ confirm: true }`.** The bridge gates the verb behind a confirmation, as its ten destructive
     *  siblings already were. The one-argument form still works, so nothing that ships today breaks — but it is
     *  logged as unconfirmed and the reply carries `confirmed: false`.
     * @since 5.1.0
     */
    disbandSquad(squadId: number, opts?: { confirm?: boolean }): Promise<BridgeCommandResult & { confirmed: boolean }>;
    /** Put a profile into a squad without asking anyone's permission — an owner conscripting somebody, not the
     *  player accepting a place, which is `bridge.squad(id, 'join', …)`. Needs the prisoner online, because the
     *  call takes one.
     * @since 5.1.0
     */
    addSquadMember(squadId: number, profileId: number): Promise<BridgeCommandResult>;
    /** Evict a profile from one squad. No prisoner needed, so it works while they are offline.
     * @since 5.1.0
     */
    removeSquadMember(squadId: number, profileId: number): Promise<BridgeCommandResult>;
    /** Evict a profile from EVERY squad it is in, in one call.
     * @since 5.1.0
     */
    removeFromAllSquads(profileId: number): Promise<BridgeCommandResult>;
    /** Rename a squad. Needs a member online — the change travels on the game's own squad-data call.
     * @since 5.1.0
     */
    renameSquad(squadId: number, name: string): Promise<BridgeCommandResult>;
    /** Set the squad's message of the day. Same online requirement; the text may contain colons.
     * @since 5.1.0
     */
    setSquadMessage(squadId: number, text: string): Promise<BridgeCommandResult>;
    /** Set the squad's information text. Same online requirement.
     * @since 5.1.0
     */
    setSquadInfo(squadId: number, text: string): Promise<BridgeCommandResult>;

    // ── survival counters and skills ─────────────────────────────────────────────────────────────

    /** Every player the module currently holds counters for.
     * @since 5.1.0
     */
    survivalStats(): Promise<Record<string, any> | null>;
    /** One player by the profile id the game files them under.
     * @since 5.1.0
     */
    playerStats(profileId: number): Promise<Record<string, any> | null>;
    /** The same by Steam ID. `{ found: false }` when they are offline — the counters are kept by
     *  profile id and there is no way to learn one for somebody who is not here.
     * @since 5.1.0
     */
    playerStatsBySteamId(steamId: string): Promise<Record<string, any> | null>;
    /** A player's live skill sheet, and the skill names this build actually has — the read-back for a write.
     * @since 5.1.0
     */
    playerSkills(steamId: string): Promise<Record<string, any> | null>;
    /** The last skill write with the figures either side of it, and whether the forced replication
     *  refresh was accepted. The evidence that an award landed.
     * @since 5.1.0
     */
    lastSkillWrite(): Promise<Record<string, any> | null>;
    /** The game's own fame table: what each award is worth and what each penalty costs, read live
     *  off the asset. This is what the game pays, not what anybody has earned.
     * @since 5.20.0
     */
    fameAwards(): Promise<Record<string, any> | null>;
    /** The kill registry, all of it or one player's. Behind its own switch.
     * @since 5.1.0
     */
    killRegistry(profileId?: number): Promise<Record<string, any> | null>;
    /** Ask the game to refresh the snapshot — everyone online, paced, or one player.
     * @since 5.1.0
     */
    refreshStats(profileId?: number): Promise<BridgeCommandResult>;
    /** Forget every captured counter.
     *
     *  **The only way back is a refresh sweep, which can only reach whoever is online right now** — so anybody who
     *  has logged off since is simply gone until they return.
     * @since 5.1.0
     */
    clearStats(): Promise<BridgeCommandResult>;
    /** Award skill experience through the game's own path. `skill` is a name from `playerSkills()`,
     *  and the player must be in the world with a skill component.
     * @since 5.1.0
     */
    awardSkill(steamId: string, skill: string, points: number): Promise<BridgeCommandResult>;
    /** Reach an absolute figure instead. Refused when the player has no record for that skill yet —
     *  there is nothing to measure a `set` against, so use `awardSkill()` first.
     * @since 5.1.0
     */
    setSkill(steamId: string, skill: string, points: number): Promise<BridgeCommandResult>;
    /** Set a skill's LEVEL outright -- the only route that can LOWER one.
     *
     *  `awardSkill()` and `setSkill()` move experience, and the game discards a negative, so neither can take a
     *  skill down. This runs the game's own SetSkillLevel, which writes a level and an absolute experience in
     *  either direction; the module reads both back and refuses when the level did not arrive.
     *
     *  `skill` is the DISPLAY name, spaces and all -- 'Melee Weapons', not 'MeleeWeapons', both of which the game
     *  answers with "Skill not found." And `experience` is required: omitted from the game's command it writes
     *  zero, silently emptying the skill you were only re-levelling.
     *
     *  Behind its own switch, separate from the two above because this one can empty a skill. Needs the bridge's
     *  admin switch as well, and the executing player must have elevated status.
     * @since 5.9.0
     */
    setSkillLevel(steamId: string, skill: string, level: number, experience: number): Promise<BridgeCommandResult>;

    // ── containers, and what is inside them ──────────────────────────────────────────────────────

    /** Lockboxes specifically.
     * @since 5.1.0
     */
    lockboxes(): Promise<Record<string, any> | null>;
    /** What one container holds, by the id `storage()` listed.
     * @since 5.1.0
     */
    containerContents(containerId: string): Promise<Record<string, any> | null>;
    /** How many of one item class a player is carrying. Matching is EXACT on the listing's `class`
     *  key after one trailing `_C`, never a substring. The three counts mean three different things
     *  and are never added together: `stack` is how many of the thing, `uses` how many uses remain in
     *  one, `quantity` an unrecognised component's raw figure. Read `uncounted` before you trust any
     *  of them — an entry that reported no count is not an entry holding one — and `truncated` makes
     *  every number a floor. Composed from `inventory()`, so it costs exactly that.
     * @since 5.1.0
     */
    countHeld(steamId: string, itemClass: string): Promise<ItemTally>;
    /** The same, for what is inside one container. Same reply, same rules.
     * @since 5.1.0
     */
    countInContainer(containerId: string | number, itemClass: string): Promise<ItemTally>;
    /** Move an item out of a container into a player's inventory. The player must be SPAWNED IN, not
     *  merely connected.
     * @since 5.1.0
     */
    takeFromContainer(containerId: string, itemId: string, steamId: string): Promise<BridgeCommandResult>;
    /** Move an item between containers. Made through the inventory component of a player standing at
     *  the container (within 1.8 m): the one `steamId` names, else the nearest one. Refused with the
     *  distance when nobody is that close. `steamId` is accepted by manager 6.2.0.
     * @since 5.1.0
     */
    moveBetweenContainers(containerId: string, itemId: string, targetContainerId: string, steamId?: string): Promise<BridgeCommandResult>;
    /** Destroy one item inside a container. No undo. Acts through a player standing at the container,
     *  like `moveBetweenContainers`; name the one who has it open with `steamId` (manager 6.2.0).
     * @since 5.1.0
     */
    destroyContainerItem(containerId: string, itemId: string, steamId?: string): Promise<BridgeCommandResult>;

    // ── placing your own items and containers ────────────────────────────────────────────────────
    /** Put one of the game's own items or containers at x, y, z (centimetres), optionally holding
     *  `contents`. It is a real item with a save row. `tag` is your own name for the job (1-40 of
     *  A-Z a-z 0-9 _ -), used once: a repeated tag is refused. Read the result, entity id included,
     *  with `stashJob(tag)`. Locks and burying are player acts and are not offered.
     * @since 5.24.0
     */
    placeItem(tag: string, x: number, y: number, z: number, code: string,
              contents?: Array<{ code: string; count?: number }>): Promise<BridgeCommandResult>;
    /** Put items into a container the game already holds, named by its entity id. Through a player
     *  the game only adds while a player stands within about 3 m of the container; otherwise it is refused.
     * @since 5.24.0
     */
    fillContainer(tag: string, entityId: string | number,
                  contents: Array<{ code: string; count?: number }>): Promise<BridgeCommandResult>;
    /** Put new items into what an online player wears, backpack first. Each job line carries `into`,
     *  `outcome` and the new items' `entityIds`. Only that player has to be online. Bridge 2.35.0.
     * @since 5.43.0
     */
    fillPlayer(tag: string, steamId: string,
               contents: Array<{ code: string; count?: number }>): Promise<BridgeCommandResult>;
    /** One job: `state` placing | filling | done | failed, `entityId`, `elo`/`ehi`, the position, and
     *  per fill line what went in and which route answered.
     * @since 5.24.0
     */
    stashJob(tag: string): Promise<any>;
    /** Every job the bridge still remembers, newest last.
     * @since 5.24.0
     */
    stashJobs(): Promise<any>;

    // ── vehicles far from players (module `wake`) ─────────────────────────────────────────────
    /** Build vehicles up to `cm` (1000..200000) from any player for `seconds`; put back by itself. Needs somebody online.
     * @since 5.44.0
     */
    farVehicles(cm: number, seconds: number): Promise<any>;
    /** Put the game's own vehicle distance back now.
     * @since 5.44.0
     */
    farVehiclesRestore(): Promise<any>;
    /** The vehicle distance in force and whether it is held wider.
     * @since 5.44.0
     */
    farVehicleReach(): Promise<any>;
    /** What is loaded around a point: vehicles and items with entity ids, and players.
     * @since 5.44.0
     */
    loadedNear(x: number, y: number, z: number, radiusCm: number): Promise<any>;

    // ── respawn locks (module `respawn`) ──────────────────────────────────────────────────────
    /** Seconds left on each respawn option for an online player (-1 = not locked).
     * @since 5.44.0
     */
    respawnTimers(steamId: string): Promise<any>;
    /** Lock one option (random|sector|shelter|squad|all) for `seconds`. Live only: not saved.
     * @since 5.44.0
     */
    setRespawnTimer(steamId: string, option: 'random' | 'sector' | 'shelter' | 'squad' | 'all', seconds: number): Promise<any>;
    /** Free every respawn option.
     * @since 5.44.0
     */
    clearRespawnTimers(steamId: string): Promise<any>;

    // ── competitive events, creatures, tyres ──────────────────────────────────────────────────
    /** Register an online player into an event (class plus a point near it).
     * @since 5.44.0
     */
    joinEvent(cls: string, x: number, y: number, z: number, steamId: string, team?: number): Promise<any>;
    /** Remove a player from an event. The game then holds a re-join cooldown.
     * @since 5.44.0
     */
    kickFromEvent(cls: string, x: number, y: number, z: number, steamId: string): Promise<any>;
    /** Take a player out of whatever event they are in.
     * @since 5.44.0
     */
    leaveEvent(steamId: string): Promise<any>;
    /** How long before a player may join an event again; 0 = now.
     * @since 5.44.0
     */
    setEventCooldown(steamId: string, seconds: number): Promise<any>;
    /** Event borders (module `worldevents`; a write needs the owner's `borderWrites`): the wall the bridge spawns and owns,
     *  at most 16, radius 100 to 200,000 cm, `seconds` 0 to 600. `borderCreate`'s note has the id (123-4), state `on` unless
     *  named. A refusal is the bridge's own code (bad_radius, off_map, too_many, not_ours, game_owned, gone, unresolved).
     * @since 7.0.3
     */
    borders(): Promise<any>;
    /** @since 7.0.3 */
    borderClass(): Promise<any>;
    /** @since 7.0.3 */
    borderCreate(at: { x: number; y: number; z: number; radius: number; state?: 'off' | 'on' | 'bright' }): Promise<any>;
    /** @since 7.0.3 */
    borderArea(id: string, radius: number, at?: { x: number; y: number; z: number } | null, seconds?: number): Promise<any>;
    /** @since 7.0.3 */
    borderState(id: string, state: 'off' | 'on' | 'bright', seconds?: number): Promise<any>;
    /** @since 7.0.3 */
    borderCollide(id: string, on: boolean): Promise<any>;
    /** @since 7.0.3 */
    borderRemove(id: string | 'all'): Promise<any>;
    /** Send a creature walking to a point; its own AI may turn back after.
     * @since 5.44.0
     */
    moveCreature(id: string, x: number, y: number, z: number): Promise<any>;
    /** Inflate or flatten one tyre while the vehicle stays loaded. Not saved.
     * @since 5.44.0
     */
    vehicleTyre(target: string, how: 'inflate' | 'deflate', wheel: number): Promise<any>;

    // ── teleporting ──────────────────────────────────────────────────────────────────────────────
    // **A player teleport cannot report a collision refusal at all**: the game's player teleport
    // starts a handshake and returns nothing. So `dropCm` (1..10000) is a PRECAUTION, not a retry —
    // it raises only the arrival Z, and nothing searches for a nearby place that fits, because
    // silently relocating somebody to a different place from the one asked for is worse than refusing.

    /** Move a player to another player, arriving facing the way the TARGET faces.
     *
     *  That facing is the whole reason this is not `#TeleportTo`, which has no argument for it. A facing that
     *  cannot be read refuses rather than inventing one.
     * @since 5.1.0
     */
    teleportToPlayer(steamId: string, targetSteamId: string, dropCm?: number): Promise<BridgeCommandResult>;
    /** Two players exchange places in one call. Both positions are read before either moves, so a
     *  half-completed swap is not a state this can produce.
     * @since 5.1.0
     */
    swapPlayers(steamIdA: string, steamIdB: string, dropCm?: number): Promise<BridgeCommandResult>;
    /** Every online, spawned-in member of one squad to the same point. **They all land on the SAME
     *  spot** — give a drop height if that matters, or move them one at a time. Members who are
     *  offline or still loading are skipped and counted, never silently dropped.
     * @since 5.1.0
     */
    teleportSquad(squadId: number, x: number, y: number, z: number, yaw: number, dropCm?: number): Promise<BridgeCommandResult>;
    /** Put a player back where this module last moved them from.
     *
     *  Memory only, 512 entries, **lost on a restart**, and it replaces rather than stacks: `back` means "undo the
     *  last one", so calling it twice returns the player to where the first `back` took them from. Read
     *  `teleportOrigin()` first — the record may be hours old.
     * @since 5.1.0
     */
    teleportBack(steamId: string): Promise<BridgeCommandResult>;
    /** Where `teleportBack()` would put this player, and how long ago they were there.
     * @since 5.1.0
     */
    teleportOrigin(steamId: string): Promise<Record<string, any> | null>;
    /**
     * Every player `teleportBack()` could still undo — `{ origins, count, max }`.
     *
     * **Free**: a walk over a few hundred structs in the module's own memory that touches the game
     * not at all, so unlike most reads here it is safe on a timer. `teleportOrigin()` answers "where
     * would this one go"; this answers "who can I undo at all".
     *
     * **A listed player may not be on the server.** These are coordinates keyed by Steam ID and never
     * a pointer to anybody, so somebody who has since disconnected is still listed — correctly:
     * `teleportBack()` will refuse for them because they are not here, not because the record has
     * gone. Nothing persists; the list starts empty at every server start.
     *
     * The list is a **ring** — at `max` the OLDEST record is dropped, so a long event can quietly
     * lose the ability to undo its own first teleports. `count` against `max` is how you see that coming.
     * @since 5.1.0
     */
    teleportOrigins(): Promise<Record<string, any> | null>;
    /** Every prisoner corpse in the world with the name written on it. Not a convenience: `moveCorpse()` addresses
     *  a body BY that name, so this is the only way to know what names exist and whether one is duplicated.
     * @since 5.1.0
     */
    corpses(): Promise<Record<string, any> | null>;
    /** Move a body, addressed by the name written on it.
     *
     *  **Two bodies with the same name are REFUSED, not guessed between.** The name is whatever the game put in
     *  that field — expected to be the dead prisoner's name and NOT confirmed on a running server. Vehicle wrecks
     *  are not covered at all: nothing on one distinguishes it from another.
     *
     *  `force` skips the engine's fit test and puts it exactly where asked, including inside a hill.
     * @since 5.1.0
     */
    moveCorpse(displayName: string, x: number, y: number, z: number, yaw: number,
               dropCm?: number, force?: boolean): Promise<BridgeCommandResult>;
    /** Turn a player where they stand, through the game's own turn-in-place path, so the animation
     *  plays. Yaw only — a prisoner has no meaningful pitch or roll.
     * @since 5.1.0
     */
    facePlayer(steamId: string, yaw: number): Promise<BridgeCommandResult>;
    /** Turn a vehicle where it stands, with a full rotator — righting something lying on its side is
     *  most of the reason to ask. Refused while someone is driving it.
     * @since 5.1.0
     */
    faceVehicle(idLo: number, idHi: number, pitch: number, yaw: number, roll: number): Promise<BridgeCommandResult>;
    /** The same for a dropped item.
     * @since 5.1.0
     */
    faceItem(idLo: number, idHi: number, pitch: number, yaw: number, roll: number): Promise<BridgeCommandResult>;

    // ── outposts and the economy ─────────────────────────────────────────────────────────────────

    /** Every trade outpost the server has loaded.
     * @since 5.1.0
     */
    traders(): Promise<Record<string, any> | null>;
    /** The economy settings alone — no world walk at all, so this is the one that belongs on a screen
     *  an owner leaves open.
     * @since 5.1.0
     */
    economy(): Promise<Record<string, any> | null>;
    /** Every key `setEconomy()` accepts, with its kind, its bounds and whether a change reaches
     *  clients — enough to draw the form without knowing what any of them mean.
     * @since 5.1.0
     */
    economyWritable(): Promise<Record<string, any> | null>;
    /** Per-item price overrides, for every trader personality or only those whose asset name contains
     *  `text`. Behind its own switch.
     * @since 5.1.0
     */
    itemPrices(text?: string): Promise<Record<string, any> | null>;
    /** Set one live economy setting. One key per call, deliberately: a batch would have to decide what to do when
     *  the third of five writes is refused, and a partial economy change is a state nobody chose and nobody can
     *  name afterwards. The write is CONFIRMED by reading the property back.
     *
     *  **Nothing here persists** — a restart rebuilds the economy actor. And the keys split by replication:
     *  unlimited funds, unlimited stock and the fame requirement reach clients, while the gold base price and the
     *  sale modifier do not, so the server computes with the new value immediately while an already-open shop shows
     *  the old one.
     * @since 5.1.0
     */
    setEconomy(key: string, value: string | number | boolean): Promise<BridgeCommandResult>;

    // ── cargo drops and competitive events ───────────────────────────────────────────────────────
    // `cls` is the event CLASS as `worldEvents()` spells it (`BP_DeathmatchGameEvent_C`), matched exactly first and
    // then as a substring — and a substring hitting more than one class is refused and names them. The optional
    // point narrows several events of the same class to the nearest; WITHOUT it, several candidates are refused
    // rather than picked from, because ten deathmatch locations are ten different places and starting one on the
    // wrong side of the island is not recoverable by cancelling it.

    /** Start the announce → round → end cycle for one event.
     * @since 5.1.0
     */
    scheduleEvent(cls: string, x?: number, y?: number, z?: number): Promise<BridgeCommandResult>;
    /** Stop it. `force` skips whatever grace the game would normally give.
     * @since 5.1.0
     */
    cancelEvent(cls: string, x?: number, y?: number, z?: number, force?: boolean): Promise<BridgeCommandResult>;
    /** Put the arena back the way it started.
     * @since 5.1.0
     */
    resetEventArea(cls: string, x?: number, y?: number, z?: number): Promise<BridgeCommandResult>;
    /** Set every team's score to zero.
     * @since 5.1.0
     */
    clearEventScores(cls: string, x?: number, y?: number, z?: number): Promise<BridgeCommandResult>;
    /** Re-target a crate that is **already falling**, optionally changing its remaining seconds.
     *  Starting a NEW drop is the game's own `#ScheduleCargoDrop`, not this.
     * @since 5.1.0
     */
    retargetCargoDrop(x: number, y: number, z: number, seconds?: number): Promise<BridgeCommandResult>;
    /** Detonate a crate early. With no point it acts on the only one; with one it picks the nearest.
     * @since 5.1.0
     */
    detonateCargo(x?: number, y?: number, z?: number): Promise<BridgeCommandResult>;
    /** Move an ambient event's declared centre. `cls` is optional — an idle server has no ambient
     *  events and a busy one rarely has two.
     * @since 5.1.0
     */
    moveAmbientEvent(cls: string | null | undefined, x: number, y: number, z: number): Promise<BridgeCommandResult>;
    /** Resize one. The value is the game's own hundredths-of-a-metre figure, not metres.
     * @since 5.1.0
     */
    resizeAmbientEvent(cls: string | null | undefined, radius: number): Promise<BridgeCommandResult>;

    // ── more zones ───────────────────────────────────────────────────────────────────────────────
    // Every write still rewrites the WHOLE set, so `refreshZones()` first on a cold start and
    // remember that `known: false` is not "no zones" — conflating them makes a caller overwrite a set
    // it never saw. Writing needs a player online. Game-default zones are never dropped: a delete
    // marks them deleted and an edit marks them modified, which is the game's own mechanism.

    /** One zone by name, with its configuration resolved.
     * @since 5.1.0
     */
    zone(name: string): Promise<Record<string, any> | null>;
    /** The server-wide configuration every zone inherits from.
     * @since 5.1.0
     */
    globalZoneConfig(): Promise<Record<string, any> | null>;
    /** One configuration by index — the number a zone's `config` points at.
     * @since 5.1.0
     */
    zoneConfig(index: number): Promise<Record<string, any> | null>;
    /** The words every zone verb accepts — shapes, damage channels, handlings. Ask this rather than
     *  hard-coding them.
     * @since 5.1.0
     */
    zoneEnums(): Promise<Record<string, any> | null>;
    /** Move a zone's centre.
     * @since 5.1.0
     */
    moveZone(name: string, x: number, y: number): Promise<BridgeCommandResult>;
    /** Resize one.
     * @since 5.1.0
     */
    resizeZone(name: string, width: number, height: number): Promise<BridgeCommandResult>;
    /** Change a zone between a circle and a rectangle. */
    /** Change a zone's shape. `height` is REQUIRED going circle -> rectangle.
     *
     *  The save has no shape column: the loader reads the shape off the stored height, where zero means circle. A
     *  rectangle stored without one therefore comes back as a circle after the next restart, with a different test
     *  for what is inside it and nothing logged. A circle carries no height to inherit, so that direction is
     *  refused without one; the other way it is dropped.
     * @since 5.1.0
     */
    reshapeZone(name: string, shape: 'circle' | 'rectangle', height?: number): Promise<BridgeCommandResult>;
    /** Move a zone within the list: `'up'`, `'down'`, `'top'`, `'bottom'`, or a 0-based position.
     *
     *  Where two zones overlap, a DAMAGE rule is answered by the EARLIER of them and no later zone overrides it.
     *  Event rules are resolved a different way and reordering does not affect them. The reply names the full new
     *  order.
     * @since 5.9.0
     */
    orderZone(name: string, where: 'up' | 'down' | 'top' | 'bottom' | number): Promise<BridgeCommandResult>;
    /** Put a zone the GAME ships back the way it shipped it. A zone the owner made is refused.
     * @since 5.9.0
     */
    restoreZone(name: string): Promise<BridgeCommandResult>;
    /** Restore every shipped zone at once.
     * @since 5.9.0
     */
    restoreAllZones(): Promise<BridgeCommandResult>;
    /** The zones the game ships, each saying whether it is still on the server and under what name.
     * @since 5.9.0
     */
    zoneDefaults(): Promise<unknown>;
    /** Point a zone at a different configuration index.
     * @since 5.1.0
     */
    assignZoneConfig(name: string, index: number): Promise<BridgeCommandResult>;
    /** Rename a zone.
     * @since 5.1.0
     */
    renameZone(oldName: string, newName: string): Promise<BridgeCommandResult>;
    /** Duplicate a zone under a new name.
     * @since 5.1.0
     */
    copyZone(name: string, newName: string): Promise<BridgeCommandResult>;
    /** Remove every custom zone. Game-default zones are marked deleted rather than dropped.
     * @since 5.1.0
     */
    clearZones(): Promise<BridgeCommandResult>;
    /**
     * The guarded zones — where the game's own sentries defend, and the numbers behind how they behave.
     *
     * Twenty-two zones, one per streaming level: the prison, the airfields, the military base. They
     * share a class AND an actor name, so **the level is the only thing that tells them apart**, and
     * is how they are addressed here.
     *
     * Sentry spawners are COUNTED, not listed. What a spawner holds is where a sentry belongs — its
     * patrol points, its class, its range — and nothing about whether one is alive right now, so
     * walking them would multiply the answer sixfold and add no fact.
     *
     * `global` and `zones` fail independently and say so independently: a missing `zones` is a walk
     * that faulted, never an island with no guarded places.
     *
     * Read-only, needs the `zones` module and its own `guarded` switch.
     * @since 5.1.0
     */
    guardedZones(): Promise<{ global?: Record<string, number>; zones?: Array<Record<string, any>>; truncated?: boolean } | null>;
    /**
     * The map border, including the rectangle the game is actually enforcing.
     *
     * Whether a border is active, whether the server is in tournament mode and how far through it is,
     * and both rectangles — the live one (`map`) and the tournament final. On a server that has never
     * run a tournament the live rectangle may read as an unset box.
     *
     * **Nothing here can be WRITTEN, and that is a finding rather than caution**: the class exposes a
     * mesh, a material and four client-side handlers, and nothing in the build is the server-side
     * rule for a player who steps outside. Setting the flag would draw a wall for everyone with no way
     * to learn whether the server enforces it.
     *
     * Read-only, needs the `zones` module and its own `border` switch.
     * @since 5.1.0
     */
    mapBorder(): Promise<Record<string, any> | null>;
    /**
     * Change one of the guarded zones' shared sentry numbers: `respawn`, `standdown`, `hits`, `hitsreset`.
     *
     * This changes the WHOLE island — the game keeps one set for all 22 places — and nothing
     * persists a restart. Out-of-range values are REFUSED, never trimmed. Five more fields are
     * reported and deliberately read-only: a tick period trades server cost against reaction lag in
     * no unit an owner can reason in, and the dropship distances are spawn geometry with no
     * read-back, so a wrong value could not even be seen afterwards.
     *
     * Needs the `zones` module and its own `guardedwrite` switch — deliberately **NOT** the module's
     * `write` switch, which arms the call that rewrites every custom zone an admin ever drew.
     *
     * WHEN the zone manager re-reads a changed value is not established: the write lands on a live
     * actor, but whether a respawn already scheduled picks it up needs a live server to answer.
     * @since 5.1.0
     */
    setSentryTuning(field: 'respawn' | 'standdown' | 'hits' | 'hitsreset',
                    value: number): Promise<BridgeCommandResult>;
    /**
     * Every sentry POST the island still has an actor for, grouped by level, or, given a circle, the
     * levels of the sentries STANDING in it. A READING with nothing to write behind it: a spawner copies
     * its data into its place's private record and deletes itself during BeginPlay. So `found` DECAYS
     * TO ZERO (measured 94 after a boot, then 10, then 0, with eleven sentries standing): `found: 0` is
     * not an island without posts; read it as "where the game put posts when it last told us".
     * THE LEVEL IS A POST'S ONLY IDENTITY (its one component is an editor-only billboard, stripped from
     * a server build, so it has no position); the circle form translates a coordinate through the
     * sentries standing there, and an empty `levels` means none stands now, not that there are no posts.
     * An unreadable field is omitted, not defaulted: `respawning` absent and `respawning: 0` differ.
     * @since 5.16.0
     */
    sentrySpawners(x?: number, y?: number, radius?: number): Promise<{
      found: number;
      sentriesStanding?: number;
      levels: Array<{
        level: string;
        posts: number;
        respawning?: number;
        respawnRead?: number;
        activationDistance?: number;
        activationVaries?: boolean;
      }>;
      note?: string;
    } | null>;
    /**
     * One zone-configuration verb, passed through as a string: `'add:<name>'`,
     * `'copy:<index>:<name>'`, `'rename:<index>:<name>'`,
     * `'setting:<index>:<none|visibleOnMap|notifyOnEntry>'`,
     * `'event:<index>:<event>:<ignore|allow|block>'`, `'eventall:<index>:<handling>'`,
     * `'color:<index>:<r>:<g>:<b>:<a>'`,
     * `'damage:<index>:<instigator>:<channel>:<receiver>:<handling>'`,
     * `'damageclear:<index>:<instigator>'`, `'delete:<index>'`.
     *
     * Left as one string on purpose: ten verbs of three to six fields each, all colon-separated with
     * no nested separator, and `zoneEnums()` already names every word they take.
     * @since 5.1.0
     */
    zoneConfigCommand(rest: string): Promise<BridgeCommandResult>;
    /** The same for the server-wide configuration: `'setting:<value>'`, `'event:<event>:<handling>'`,
     *  `'eventall:<handling>'`, `'rename:<name>'`, `'color:<r>:<g>:<b>:<a>'`,
     *  `'damage:<instigator>:<channel>:<receiver>:<handling>'`, `'damageclear:<instigator>'`.
     * @since 5.1.0
     */
    globalZoneCommand(rest: string): Promise<BridgeCommandResult>;
    /**
     * Several zone edits sent to the game as ONE zone set, each written as it is on the wire
     * (`'set:…'`, `'move:…'`, `'config:color:…'`, `'delete:…'`). All or nothing: the first edit the
     * bridge refuses abandons the batch and the refusal names it. `config:delete:` is not allowed in
     * a batch. A set that changes nothing is not sent and answers `changed: false`.
     * @since 5.16.1
     */
    zoneBatch(edits: string[]): Promise<BridgeCommandResult>;

    // ── quests ───────────────────────────────────────────────────────────────────────────────────
    //
    // **Per-player quest PROGRESS cannot be read at all.** The player's quest component reflects one
    // float — a design constant identical on every player — and every quest-carrying struct in the
    // build reflects EMPTY. Progress is only ever OBSERVED, through the watched calls
    // `questActivity()` reports, which is a live buffer inside the game process and not a log: what
    // must survive a restart has to be collected from here and stored elsewhere.
    //
    // Quest TITLES are unreadable (localised text, no reader for it), so the `name` reported is the
    // asset's own. And the `questId` in activity **cannot be joined** to a quest name or to the
    // `netIndex` the catalogue uses — different identifiers, unrelated anywhere in the build.

    /** The quest manager's own state — counts, rules, overrides.
     * @since 5.1.0
     */
    quests(): Promise<Record<string, any> | null>;
    /** Every quest this server has, by `netIndex`. Objectives are included only when the module's
     *  `conditions` switch is on, because each one costs an extra read per quest.
     * @since 5.1.0
     */
    questCatalogue(): Promise<Record<string, any> | null>;
    /** One quest by `netIndex`. Objectives are ALWAYS included here — one quest is one read.
     * @since 5.1.0
     */
    quest(netIndex: number): Promise<Record<string, any> | null>;
    /** Quest outposts and where they are.
     * @since 5.1.0
     */
    questOutposts(): Promise<Record<string, any> | null>;
    /**
     * The named circular regions quests draw their objectives inside — `{ count, groups }`, each
     * group a name and its `areas` of `{ x, y, z, radius }`.
     *
     * Costs one singleton lookup plus one map read, the same order as `questOutposts()` and nothing
     * like the object-array pass `questGivers()` makes. Needs the module on and no separate switch.
     *
     * **`areas` is omitted, never zeroed, when a group's array could not be read** — "this group has
     * no circles" and "I could not see this group's circles" are opposite answers to anything drawing
     * a map. `areaCount` is the array's own length while the listed areas are what was read, so the
     * two differ exactly when `areasTruncated` is set; `truncated` says the same about the group
     * list. `radius` is absent when this build has no readable one — draw the point, not a circle of
     * an invented size.
     * @since 5.1.0
     */
    questAreas(): Promise<Record<string, any> | null>;
    /** The quest-giver components. Behind its own switch — a full pass over the object array.
     * @since 5.1.0
     */
    questGivers(): Promise<Record<string, any> | null>;
    /** Time-limited quests. **`startTicks`/`endTicks` are raw engine ticks** and must not be rendered
     *  as a date without checking that first.
     * @since 5.1.0
     */
    timedQuests(): Promise<Record<string, any> | null>;
    /**
     * Quest activity the bridge has watched — starts, advances, completions, resets. Pass a `steamId`
     * to filter (that form needs the module's `watch` switch).
     *
     * A `steamId` is **omitted**, never a placeholder, when the player had already left before the
     * event resolved: the event is real and its owner is unknown, and those are different facts.
     * @since 5.1.0
     */
    questActivity(steamId?: string): Promise<Record<string, any> | null>;
    /**
     * Make a player abandon a quest. Needs them ONLINE, and there is no undo.
     *
     * `questId` is the game's own id as `questActivity()` reports it — not a `netIndex`. **`ok: true`
     * means DISPATCHED**, not that the player's quest log now reads the way you intended; nothing
     * inside the process can claim that.
     * @since 5.1.0
     */
    abandonQuest(steamId: string, questId: number): Promise<BridgeCommandResult>;
    /** The same for one task.
     * @since 5.1.0
     */
    abandonTask(steamId: string, taskId: number): Promise<BridgeCommandResult>;
    /**
     * Start a TASK for a player.
     *
     * **Starting a QUEST is impossible** and is refused by name: the game's own start call takes a
     * struct that reflects no members and therefore cannot be built. Server-side quest COMPLETION
     * does not exist either — the game's completion call is a client-side notification, and sending
     * one would tell a player they finished something the server does not believe they finished.
     * @since 5.1.0
     */
    startTask(steamId: string, taskId: number): Promise<BridgeCommandResult>;
    /**
     * Drive the server-wide quest cycle.
     *
     * `reset` and `endcycle` **change every player's quests at once and have no undo**. All three go
     * out as admin commands, so success means SENT — the game returns nothing.
     * @since 5.1.0
     */
    questCycle(sub: 'reset' | 'endcycle' | 'refresh'): Promise<BridgeCommandResult>;

    // ── radiation and world wetness ──────────────────────────────────────────────────────────────
    //
    // **Nothing here is live replicated state and nothing persists.** No field carries replication or
    // save markers, so a write is server-side only, no client is told, and a restart is the undo for
    // every one of them. Nothing re-simulates them either, so a write that lands holds for as long as
    // the server runs. Every range is the MODULE's own; the game states none.
    //
    // This is WORLD-object wetness. A prisoner's is `setWetness()`.

    /** Every knob with its value, range, group and which manager it lives on. A value that could not
     *  be read comes back as an explicit `null`, never 0.
     * @since 5.1.0
     */
    hazard(): Promise<Record<string, any> | null>;
    /** One knob on its own.
     * @since 5.1.0
     */
    hazardKnob(key: string): Promise<Record<string, any> | null>;
    /** The two group names and the five writable per-zone field names.
     * @since 5.1.0
     */
    hazardGroups(): Promise<Record<string, any> | null>;
    /** Every radiation zone the island DECLARES. `zoneCount: null` in `hazard()` means the array could
     *  not be reached — not the same as zero.
     * @since 5.1.0
     */
    radiationZones(): Promise<Record<string, any> | null>;
    /**
     * The same zones, each actually SAMPLED at its own epicentre.
     *
     * `frame` deliberately does not pick a side: `unconfirmed` means either the epicentre is local to
     * a transform this module will not guess at, OR the running server does not evaluate radiation
     * from this asset at all. A sample that could not be TAKEN is never reported as zero.
     *
     * The bridge measures in the background, and this waits for its job (two minutes at most). The
     * finished list carries `complete: true` and the job beside it as `job`. If the wait runs out or
     * the job fails, the answer is the list as declared, unmeasured, and `job.state` says which. An
     * older bridge answers without `job`.
     * @since 5.1.0
     */
    radiationMeasured(): Promise<(Record<string, any> & { complete?: boolean; job?: HazardJob }) | null>;
    /** Every online player's radiation exposure. `radiationRate` is OMITTED, never zeroed, when the
     *  sample could not be taken.
     * @since 5.1.0
     */
    radiationExposure(): Promise<Record<string, any> | null>;
    /** Write one knob. Outside its range it is REFUSED, never clamped. Each write arms one re-read
     *  about two seconds later, and only the LAST write is watched.
     * @since 5.1.0
     */
    setHazard(key: string, value: number): Promise<BridgeCommandResult>;
    /** Write one field of one radiation zone. Zone GEOMETRY is deliberately read-only — the coordinate
     *  frame is unverified.
     * @since 5.1.0
     */
    setRadiationZone(index: number,
                     field: 'rate' | 'falloff' | 'radius' | 'noiseAmount' | 'noiseScale',
                     value: number): Promise<BridgeCommandResult>;
    /**
     * Scale every radiation zone on the island at once, 0..1000.
     *
     * **This changes the whole island for everyone online.** All-or-nothing on the range check: if
     * the multiplier would put any one zone outside its bounds, the whole event is refused and
     * nothing changes. `restoreRadiation()` and a restart are both undos.
     * @since 5.1.0
     */
    radiationEvent(multiplier: number): Promise<BridgeCommandResult>;
    /**
     * Put back what this module changed — one zone, or all of them.
     *
     * The bridge does it as a background job, and this waits for it (two minutes at most).
     * Finished, it answers `restored` and `stuck` (zones it changed and could not put back; a
     * restart restores them). A failed job answers `ok: false` with the bridge's `reason`. Still
     * running when the wait ends is `ok: true, pending: true` with `job`. An older bridge answers
     * once it has finished, without these keys.
     * @since 5.1.0
     */
    restoreRadiation(index?: number): Promise<BridgeCommandResult & { restored?: number; stuck?: number; pending?: boolean; job?: HazardJob }>;

    // ── ambushes and spawn waves ─────────────────────────────────────────────────────────────────

    /** Everything below in one payload, each section present only when its switch is on.
     * @since 5.1.0
     */
    encounters(): Promise<Record<string, any> | null>;
    /** The encounter manager's tuning. `governedBy` names WHICH switch governs each family, not what
     *  that switch is currently set to.
     * @since 5.1.0
     */
    encounterTuning(): Promise<Record<string, any> | null>;
    /** Live hordes, grouped by proximity. **The only expensive verb here.** It returns null with a
     *  reason rather than a zero count when the walk fails: a zero reads as "the coast is clear",
     *  which is precisely the wrong thing to say about a horde.
     * @since 5.1.0
     */
    hordes(): Promise<Record<string, any> | null>;
    /** Bases that have gained an encounter, with `active` and an age. An ended encounter is kept as
     *  `active: false` — "this base had an ambush and it is over" is not "this base never had one".
     * @since 5.1.0
     */
    encounterBases(): Promise<Record<string, any> | null>;
    /**
     * The last encounter capture an in-game command produced. **Possibly stale** — call
     * `drawNearbyEncounters()` to ask the game to refresh it, then read this.
     *
     * `seen: false` (nobody has ever run it) and `seen: true` with an empty list (an admin asked and
     * there was nothing) are DIFFERENT answers: collapsing them turns "we have not looked" into "we
     * looked and there is nothing".
     * @since 5.1.0
     */
    nearbyEncounters(): Promise<Record<string, any> | null>;
    /** The competitive-event schedule. A bucket is omitted entirely when its array cannot be read.
     * @since 5.1.0
     */
    eventSchedule(): Promise<Record<string, any> | null>;
    /**
     * Force a base-building encounter at a base near one player.
     *
     * **Irreversible** — it drops hostiles on somebody's base and the game exposes no way to call
     * them off. There is no default target, ever. **`ok: true` means the dispatch did not fault**,
     * nothing more; read `encounterBases()` a moment later, and THAT is the confirmation.
     * @since 5.1.0
     */
    forceBaseEncounter(steamId: string): Promise<BridgeCommandResult>;
    /**
     * Ask the game to draw the encounters near a player, ON THAT PLAYER'S SCREEN.
     *
     * A read -- it changes nothing in the world. What it changes is one person's view, which is why
     * the player is named rather than assumed.
     *
     * `extentCm` is a search half-width in CENTIMETRES, checked here because the game silently
     * ignores a value it dislikes rather than refusing it; omit it for the game's own default.
     * Measured live: 50 000 found one encounter, 500 000 found two.
     *
     * This is what fills `encountersNearby()`, which has nothing to report until it has run.
     * @since 5.9.0
     */
    drawNearbyEncounters(steamId: string, extentCm?: number): Promise<BridgeCommandResult>;
    /** Ask the game to dump its encounter-manager data to disk. **The path is unknowable from inside
     *  the process**, so nothing is handed back.
     * @since 5.1.0
     */
    dumpEncounters(): Promise<BridgeCommandResult>;
    /**
     * Every place on the island, which spawn schedule each one runs on, and how many places share
     * it. SCUM keeps its population plan in one cooked asset the running server re-reads.
     * `places[]` is `{ i, x, y, z, halfX, halfY, zone }` (a centre and HALF-extents, in centimetres)
     * and `assets[]` is `{ asset, chancePercent, checkMinSec, checkMaxSec, usedBy, held,
     * wasChancePercent, holdLeftSec }`: `chancePercent` is a PERCENT (the game authors 0–60), every
     * interval is real SECONDS, and `usedBy` (how many places run on that schedule) is the cost of
     * every change, usually far more than one.
     *
     * Each asset also carries its `plan`: `{ count, encounters[], maxBaseAmount, baseAmountAlwaysZero }`,
     * an encounter being `{ class, weight, baseAmountMin, baseAmountMax, extraPerPlayer, amountCurve }`.
     * **Read `baseAmountAlwaysZero` before raising a chance.** The chance decides how OFTEN the game
     * rolls, never how many characters it makes, so a place whose every encounter spawns none stays
     * empty at a hundred percent. It is omitted when part of the plan could not be read; a row with
     * `spawnsCharacters: false` is a dropship or a cargo drop, not an empty plan.
     *
     * A read. It answers with the bridge's "allow changing" switch off, so a screen can be drawn
     * before anything has been turned on.
     * @since 5.20.0
     */
    encounterPlaces(): Promise<any>;
    /**
     * Raise or lower how often the game spawns at one KIND of place, for a bounded time.
     *
     * `asset` is the name `encounterPlaces()` reports. `chancePercent` is 0–100 and the two
     * intervals are real seconds; pass `null` for any of them to leave that one as the game
     * authored it. Passing null for all three is refused rather than treated as a no-op.
     *
     * ⚠ **The schedule is SHARED.** One asset is the schedule for every place of its kind, so
     * turning one village up turns all of them up. The answer says how many in words; show it.
     *
     * ⚠ **The game never places a creature — it authors a place and spawns when a player nears
     * it.** This needs nobody online to apply, and nothing appears until somebody is there.
     *
     * `holdSec` is not optional. The bridge puts the asset back on its own when the hold lapses,
     * which is the only restore that survives the manager crashing — ask again before it lapses to
     * keep a change going. `encounterPlaces().maxHoldSec` is the ceiling.
     * @since 5.20.0
     */
    setEncounterZone(asset: string, chancePercent: number | null, checkMinSec: number | null,
                     checkMaxSec: number | null, holdSec: number): Promise<BridgeCommandResult>;

    /**
     * Put one kind of place — or every one the bridge has changed — back to the values the game
     * authored, read back and compared before it says so. Works with the "allow changing" switch
     * off, because putting something back must not need the switch that allowed it.
     * @since 5.20.0
     */
    restoreEncounterZones(asset?: string): Promise<BridgeCommandResult>;

    // ── virtualized items and world containers ───────────────────────────────────────────────────
    //
    // **Read-only, and its most valuable answer is a negative one.** Container CONTENTS cannot be
    // read from either of the game's managers: the container class is a lockable crate with no
    // inventory, and the virtualization manager reflects zero properties and zero functions. The
    // item sweep behind `inventory()` and `storage()` remains the only route, and
    // `host.map.container()` reads the same fact from the game database for a fraction of the cost.
    //
    // This IS the one bridge reader cheap enough to sit on a timer — a couple of hundred objects
    // rather than twenty thousand — though it is still off by default.

    /**
     * Virtualized item records — every one, or a single profile's.
     *
     * Pass NO argument for every record. Profile `0` is not "all": it is what the game left
     * unowned, so an empty or non-numeric id THROWS rather than being read as 0.
     */
    /** Omit `profileId` for every record. An id that is not a number REJECTS: profile 0 means "unowned", so it is never guessed.
     * @since 5.1.0
     */
    virtualized(profileId?: number): Promise<Record<string, any> | null>;
    /** World containers with their locks. `locks: []` means "walk in"; the key being ABSENT means the
     *  lock list could not be read at all, and the two must not be confused.
     * @since 5.1.0
     */
    worldContainers(): Promise<Record<string, any> | null>;
    /** Who owns a container, by profile id — WHO, never how many.
     * @since 5.1.0
     */
    containerOwners(): Promise<Record<string, any> | null>;
    /** The container replication map. Its lock arrays are reported as UNREAD rather than as empty.
     *  Cannot be joined to `worldContainers()` — the two key on different identifiers.
     * @since 5.1.0
     */
    containerRepData(): Promise<Record<string, any> | null>;
    /** A survey of both managers, re-measured on this server rather than read off a dump — so a game
     *  update shows up as a number moving.
     * @since 5.1.0
     */
    virtualSurvey(): Promise<Record<string, any> | null>;

    // ── server-wide messages ─────────────────────────────────────────────────────────────────────
    //
    // **None of this has been confirmed on a live server.** Every call is server-side by construction
    // and that is reasoning from the game's own headers, not a banner anybody watched appear.
    //
    // Text is REFUSED, never trimmed and never stripped: over the byte limit, or carrying a line
    // break or control character, the call fails rather than delivering something other than what was
    // written. A HUD line and a banner both EXPIRE; only a kill-feed entry persists in the list.
    //
    // Per-PLAYER messages are `hud()`, `bannerTo()`, `killFeed()` and `killFeedTo()`.

    /** Whether the game has a notification manager yet, and what is queued. `{ found: false }` is an
     *  answer, not a refusal.
     * @since 5.1.0
     */
    notifyQueue(): Promise<Record<string, any> | null>;
    /** A HUD line to everyone, 1..200 bytes. Cannot report a recipient count — the fan-out happens
     *  inside the game mode.
     * @since 5.1.0
     */
    announceAll(text: string): Promise<BridgeCommandResult>;
    /** The same with the game's alert sound. Needs the module's `sound` switch as well.
     * @since 5.1.0
     */
    alertAll(text: string): Promise<BridgeCommandResult>;
    /**
     * The warning banner, to everyone. `seconds` 1 to 120 (empty: 5); `colour` `rrggbb` or a colour
     * word (white, black, red, green, blue, yellow, cyan, magenta, orange, purple, turquoise; empty:
     * the game's yellow); anything else is refused. Needs the banner switch on the notifications card;
     * without the coloured route it sends the game's yellow banner and says so. Not yet confirmed in game.
     * @since 5.1.0
     */
    bannerAll(seconds: number | null | undefined, colour: string | null | undefined, text: string): Promise<BridgeCommandResult>;
    /**
     * The same banner to ONE online player, by Steam ID. No fallback: without the coloured route it
     * refuses. Not yet confirmed in game. Feature-test: `typeof host.bridge.bannerTo === 'function'`.
     * @since 7.0.3
     */
    bannerTo(steamId: string, seconds: number | null | undefined, colour: string | null | undefined, text: string): Promise<BridgeCommandResult>;
    /**
     * Write one line into a player's kill feed.
     *
     * The three text parts travel separated by PIPES — the only place in the whole bridge that is
     * true, because a colon inside free text cannot be told from a separator. This wrapper joins
     * them, so **none of the three may itself contain a `|`**: the module refuses a line with more
     * than three parts rather than guessing where the split was meant. `prefix` and `suffix` may be
     * empty, `name` may not, and each is at most 64 bytes.
     * @since 5.1.0
     */
    killFeed(steamId: string, prefix: string, name: string, suffix: string,
             ping?: boolean): Promise<BridgeCommandResult>;
    /** The same line to everyone online. Refused when nobody is.
     * @since 5.1.0
     */
    killFeedAll(prefix: string, name: string, suffix: string, ping?: boolean): Promise<BridgeCommandResult>;

    // -- more things to do to one player ---------------------------------------------------------
    // All of these ride the same per-player route as `revive()` and `godMode()` above, so they share
    // its rules: the player has to be online and spawned in, and a `true` means the game accepted
    // the call, not that you can see the result.

    /** Take a player out of their squad, server-side. They do not have to agree, or be looking.
     * @since 5.1.0
     */
    squadQuit(steamId: string): Promise<BridgeCommandResult>;
    /** Drop whatever they are holding onto the ground.
     * @since 5.1.0
     */
    disarm(steamId: string): Promise<BridgeCommandResult>;
    /** Get them out of a vehicle, a bed, a chair - whatever they are sitting in.
     * @since 5.1.0
     */
    unmount(steamId: string): Promise<BridgeCommandResult>;
    /** Free look on or off - whether they can turn their head without turning their body.
     * @since 5.1.0
     */
    freeLook(steamId: string, on: boolean): Promise<BridgeCommandResult>;
    /** How tight their handcuffs are. Higher hurts more and does damage over time.
     * @since 5.1.0
     */
    setCuffTightness(steamId: string, value: number): Promise<BridgeCommandResult>;
    /** Which limbs the cuffs are on.
     * @since 5.1.0
     */
    setCuffPart(steamId: string, part: 'hands' | 'feet'): Promise<BridgeCommandResult>;
    /** The character's gender, as the game models it.
     * @since 5.1.0
     */
    setGender(steamId: string, gender: string): Promise<BridgeCommandResult>;
    /** How they move - walking, running, and the speeds between.
     * @since 5.1.0
     */
    setPace(steamId: string, pace: string): Promise<BridgeCommandResult>;
    /**
     * Show a different name over their head and in the kill feed.
     *
     * It changes what OTHERS see, not who the player is: nothing about their account, their squad
     * or their database rows moves with it. Useful for an event; misleading if left on by accident.
     * @since 5.1.0
     */
    setFakeName(steamId: string, name: string): Promise<BridgeCommandResult>;
    /** Make them vomit. `natural` asks the game for its own reason rather than forcing it.
     * @since 5.1.0
     */
    vomit(steamId: string, natural?: boolean): Promise<BridgeCommandResult>;
    /** The other end of the same idea.
     * @since 5.1.0
     */
    urinate(steamId: string, natural?: boolean): Promise<BridgeCommandResult>;
    /** As above; `diarrhea` picks the unpleasant variant.
     * @since 5.1.0
     */
    defecate(steamId: string, diarrhea?: boolean): Promise<BridgeCommandResult>;
    /** A cough. `intensity` is 0..1 and decides how loud it is - which is how far it carries.
     * @since 5.1.0
     */
    cough(steamId: string, intensity?: number): Promise<BridgeCommandResult>;
    /** A sneeze, same scale. Both give away a hiding player, which is usually the point.
     * @since 5.1.0
     */
    sneeze(steamId: string, intensity?: number): Promise<BridgeCommandResult>;
    /** Fade their screen to black and back over `seconds`. A scene transition, not a punishment.
     * @since 5.1.0
     */
    fade(steamId: string, seconds?: number): Promise<BridgeCommandResult>;
    /**
     * Blow their head off. `keepHeadgear` leaves the helmet where it was.
     *
     * Fatal and immediate. There is no undo, and nothing asks the player first.
     * @since 5.1.0
     */
    detonateHead(steamId: string, keepHeadgear?: boolean): Promise<BridgeCommandResult>;
    /** Put the spawn-selection screen in front of them. `withLoadout` includes the gear choice.
     * @since 5.1.0
     */
    showSpawnScreen(steamId: string, withLoadout?: boolean): Promise<BridgeCommandResult>;
    /** How long the suicide hold takes for this player, in seconds.
     * @since 5.1.0
     */
    setSuicideTime(steamId: string, seconds: number): Promise<BridgeCommandResult>;
    /** Hand a player back control of their own character after something else took it.
     * @since 5.1.0
     */
    repossess(steamId: string): Promise<BridgeCommandResult>;
    /** Ask the game to load this player's character. Rarely what you want; occasionally the only thing that is.
     * @since 5.1.0
     */
    loadPlayer(steamId: string): Promise<BridgeCommandResult>;
    /** One kill-feed line to one player. The same three parts and the same pipe rule as `killFeed()`.
     * @since 5.1.0
     */
    killFeedTo(steamId: string, prefix: string, name: string, suffix: string,
               ping?: boolean): Promise<BridgeCommandResult>;

    // -- money, gold and fame that OUTLIVE the session -------------------------------------------
    // The ordinary setters change the running character. These three go to the stored row instead,
    // so the value survives a restart - and so a mistake survives one too. There is no undo beyond
    // writing the old number back, and you have to have read it first.

    /** @since 5.1.0 */
    setMoneyPersistent(steamId: string, amount: number): Promise<BridgeCommandResult>;
    /** @since 5.1.0 */
    setGoldPersistent(steamId: string, amount: number): Promise<BridgeCommandResult>;
    /** @since 5.1.0 */
    setFamePersistent(steamId: string, amount: number): Promise<BridgeCommandResult>;
    /**
     * The same action to EVERYONE online at once.
     *
     * Only a handful of verbs accept this - the ones where "all of them" is a sensible thing to
     * mean. Anything else is refused rather than quietly applied to one player. It is exactly as
     * irreversible as the single-player form, multiplied by however many people are logged in, so
     * read the single-player documentation for the verb before reaching for this.
     *
     * `dbmoney`, `dbgold` and `dbfame` REPLACE every online player's figure, with no undo: the bridge refuses them
     * unless `{ confirm: true }` is given, which sends its CONFIRM word.
     * @since 5.1.0
     */
    actAll(verb: string, value?: string | number | boolean | null, opts?: { confirm?: boolean }): Promise<BridgeCommandResult>;

    // -- weather, in more detail than `setWeather()` offers ---------------------------------------
    // The plain climate calls cover what most things want. These reach the machinery underneath:
    // the values the weather is built from, the ranges it rolls inside, and the curves it follows
    // between them. Reading is free; writing here changes how the weather BEHAVES rather than what
    // it currently is, which is the difference between making it rain and making it a rainy island.

    /** Every value the weather system currently holds.
     * @since 5.1.0
     */
    climateMembers(): Promise<any>;
    /** The ranges each channel rolls its next value inside.
     * @since 5.1.0
     */
    climateRolls(): Promise<any>;
    /** The curves it follows moving from one value to the next.
     * @since 5.1.0
     */
    climateCurves(): Promise<any>;
    /** Set a multi-part value (a colour, a direction) in one call.
     * @since 5.1.0
     */
    setClimateVector(key: string, ...values: number[]): Promise<BridgeCommandResult>;
    /** RETIRED, and the bridge refuses it, exactly as `pinClimate()` is.
     * @since 5.1.0
     */
    pinClimateVector(key: string, ...values: number[]): Promise<BridgeCommandResult>;
    /** One part of a multi-part value, leaving the rest alone.
     * @since 5.1.0
     */
    setClimateComponent(key: string, component: string | number, value: number): Promise<BridgeCommandResult>;
    /** Move one point on one curve - the gentlest way to make a change stay.
     * @since 5.1.0
     */
    setClimateCurveKey(curve: string, index: number, value: number): Promise<BridgeCommandResult>;
    /** Narrow (or widen) one stage of one channel's roll range.
     * @since 5.1.0
     */
    setClimateRollStage(channel: string, index: number, value: number): Promise<BridgeCommandResult>;
    /** RETIRED, and the bridge refuses it. The server writes this byte at startup and never reads
     *  it again, so nothing stopped. Still readable through `climateSwitches()`.
     * @since 5.1.0
     */
    setClimateSimulation(on: boolean): Promise<BridgeCommandResult>;
    /** RETIRED, and the bridge refuses it. The clock ran on at the speed `timeSpeed` sets with this
     *  switched off. Write `timeSpeed` 0 to stop it — that one holds, and clients are told.
     * @since 5.1.0
     */
    setClimateClock(on: boolean): Promise<BridgeCommandResult>;

    // -- more to read -----------------------------------------------------------------------------
    // Read-only, every one of them. Each needs its own module switched on, and each returns `null`
    // rather than an empty answer when it is not - so "nothing there" and "not turned on" stay
    // different things.

    /** What the creature reader knows how to report, so you can ask for the right thing.
     * @since 5.1.0
     */
    creatureFields(): Promise<any>;
    /** What is inside one base, by base id.
     * @since 5.1.0
     */
    baseContents(baseId: string | number): Promise<any>;
    /** Every base the building system knows about.
     * @since 5.1.0
     */
    buildBases(): Promise<any>;
    /**
     * Teach the building catalogue one class, proved rather than assumed.
     *
     * The catalogue's other routes both need the class to have been USED — one watches the game
     * build something, the other reads what is already standing. On a fresh server with nothing
     * built on it neither can fire, so `spawnElement()`, which refuses a class the catalogue has not
     * seen, was unusable until somebody built the thing by hand first.
     *
     * This asks the engine whether the path really descends from the game's own base-building
     * component. A path that resolves to something else is refused, and the catalogue records how
     * each entry got there, so one added this way stays distinguishable from one the game showed.
     *
     * `path` is the full class path exactly as `buildCatalogue()` reports it. One field: a class
     * path contains no colon, so anything after it is refused rather than ignored.
     * @since 5.1.0
     */
    buildLearn(path: string): Promise<BridgeCommandResult>;
    /** The catalogue of things a base can be built from.
     * @since 5.1.0
     */
    catalogueElements(): Promise<any>;
    /** The game's own kill registry, as the running world holds it.
     * @since 5.1.0
     */
    prisonerKillRegistry(): Promise<any>;
    /** The same registry, narrowed to one player.
     * @since 5.1.0
     */
    killRegistryBySteamId(steamId: string): Promise<any>;
    /**
     * Remove ONE entry from the game's own kill registry — the write half of `killRegistry()`.
     *
     * One at a time, and there is no clear-everything form at any setting. That asymmetry is
     * deliberate: removing an entry an admin has ruled on is a correction, adding one would be a
     * fiction, so the game's matching add call is not exposed at all.
     *
     * Every rejection happens before anything is sent, so a refusal means nothing moved, and it
     * re-reads the registry afterwards — `true` here is verified, not merely dispatched. Not
     * established: whether the mark a player sees on their own screen clears with it.
     * @since 5.1.0
     */
    forgiveKill(profileId: number): Promise<BridgeCommandResult>;
    /** Which bases the encounter system has flagged, and how.
     * @since 5.1.0
     */
    encounterBaseFlags(): Promise<any>;
    /** The raid-protection manager's own state.
     * @since 5.1.0
     */
    protectionManager(): Promise<any>;
    /** What has CHANGED in raid protection since the last look - begins and lapses, not a snapshot.
     * @since 5.1.0
     */
    protectionDelta(): Promise<any>;
    /** Raid announcements the game has made.
     * @since 5.1.0
     */
    raidAnnouncements(): Promise<any>;
    /** Raids the encounter system is tracking.
     * @since 5.1.0
     */
    raidEncounters(): Promise<any>;
    /** Server settings that have been changed and not yet taken effect.
     * @since 5.1.0
     */
    outstandingSettings(): Promise<any>;
    /** Point a player's quest tracker at a quest or one of its tasks.
     * @since 5.1.0
     */
    trackQuest(steamId: string, id: string | number, kind?: 'quest' | 'task'): Promise<BridgeCommandResult>;

    // ── where new players arrive ─────────────────────────────────────────────────────────────────

    /**
     * Every authored start location with its index, position, type flags and whether it is off.
     *
     * A point whose position could not be read is ABSENT and counted under `unreadable`, never
     * reported at 0,0,0 — which is a real place on this map, in the sea, and would send someone
     * swimming. `count` is the array length and is deliberately not the length of `points`.
     * @since 5.1.0
     */
    spawnPoints(): Promise<Record<string, any> | null>;
    /** The map's own bounds, elevation limits and spawn altitudes.
     * @since 5.1.0
     */
    spawnMap(): Promise<Record<string, any> | null>;
    /** Respawn prices, currencies and cooldowns, grouped the way the spawn menu shows them.
     * @since 5.1.0
     */
    respawnSettings(): Promise<Record<string, any> | null>;
    /**
     * Switch one authored spawn point off or on, by the index `spawnPoints()` reported.
     *
     * There is deliberately **no coordinate form**: a coordinate that misses by a few metres picks a
     * DIFFERENT spawn point, and the mistake is invisible until players start arriving somewhere
     * nobody chose. Turning off the last enabled player spawn is REFUSED, not clamped.
     *
     * **Whether the game re-reads this array when it picks a spawn, or caches it at level load,
     * cannot be established from inside the process.** Try it on a spare server before a live one.
     * Nothing here persists a restart either.
     * @since 5.1.0
     */
    setSpawnPointEnabled(index: number, on: boolean): Promise<BridgeCommandResult>;

    // ── the animal, shark and fish population ────────────────────────────────────────────────────
    //
    // **Nothing here persists.** Not one population field carries replication or save markers, so
    // every value returns to what the blueprint shipped on the next restart. Whether the running
    // server picks a change up at all cannot be known from a header either, so every write arms a
    // re-read about 2.5 seconds later and records whether the value HELD or was REVERTED.

    /** How many animals, sharks and fish schools exist right now, by species. A species with none
     *  alive is ABSENT from the map, not `0`. **Answer on demand, never on a timer** — a census walks
     *  every creature on the server.
     * @since 5.1.0
     */
    wildlifeCensus(): Promise<Record<string, any> | null>;
    /** Every population knob with its value, range, whether it needs a confirmation, and — when the
     *  class default resolved — whether it has MOVED from what the blueprint shipped, which is the
     *  only static evidence that the game itself writes to it.
     * @since 5.1.0
     */
    wildlifeLimits(): Promise<Record<string, any> | null>;
    /** Per-biome animal density. **The species MIX is unreachable** — it lives in a set type the
     *  engine layer has no reader for — and the payload says so in words rather than omitting it.
     * @since 5.1.0
     */
    wildlifeBiomes(): Promise<Record<string, any> | null>;
    /** The aquatic manager, shark species and the fishing volumes.
     * @since 5.1.0
     */
    wildlifeWater(): Promise<Record<string, any> | null>;
    /** Fish species, spawning presets and their weights.
     * @since 5.1.0
     */
    wildlifeFish(): Promise<Record<string, any> | null>;
    /**
     * Set one population knob — `animalMax`, `sharkMax`, `schoolMax`, `spawnDistance` (centimetres),
     * `corpseLifetime` (minutes) and the rest; `wildlifeLimits()` names them all with their ranges.
     *
     * Out of range is REFUSED, never clamped. Six of the keys can empty or flood the map and require
     * `confirm: true`; the module refuses without it where it is needed, which is the safe direction.
     * @since 5.1.0
     */
    setWildlifeLimit(key: string, value: number, confirm?: boolean): Promise<BridgeCommandResult>;
    /**
     * Set a biome's animal density, in animals per square metre, 0..1000. `biome` is the tag or asset
     * name exactly as `wildlifeBiomes()` reports it — **never an index**; `slot` is 0 or 1.
     *
     * **This writes a SHARED DATA ASSET**: one biome asset is used by every region that references
     * it, so the blast radius is not something the caller picks. Behind its own `assets` switch.
     * @since 5.1.0
     */
    setBiomeDensity(biome: string, slot: 0 | 1, value: number): Promise<BridgeCommandResult>;
    /** Set one species' spawning weight inside one preset, 0..1000. Also a shared asset — one preset
     *  is used by every volume pointing at it.
     * @since 5.1.0
     */
    setFishWeight(preset: string, species: string, value: number): Promise<BridgeCommandResult>;

    // ── watching raid protection ─────────────────────────────────────────────────────────────────
    //
    // Read-only by design — **to CHANGE a flag's window use `setProtection()`, to arm one that has none use `grantProtection()`**.
    // This family watches, so a rule can react to a window opening or lapsing rather than polling.
    //
    // The load-bearing rule of the whole feature: `[]` means the game is holding NO raid-protection
    // entries at all, a failure means the question could not be answered, and code that confuses them
    // lets somebody raid a protected base. A census that fails produces a recorded GAP and touches
    // nothing, because treating an unreadable list as an empty one would announce that every base on
    // the server had just dropped off the list.
    //
    // Being on that list is not the same as protection that is running: a flag can sit on it with a
    // zero window. So an entry arriving or going away is a change in what the game HOLDS, and whether
    // the protected window itself started or ended is a separate question the running game does not
    // answer. Settle that against `base_raid_protection` in the save.

    /** Which raid-protection mode the server is in, read TWO independent ways, with `agrees` when both
     *  are known.
     * @since 5.1.0
     */
    protectionMode(): Promise<Record<string, any> | null>;
    /** The server's raid-protection settings, as the game's own text. Ten reflected calls — meant to
     *  be asked rarely. A setting that could not be read is absent, never blank.
     * @since 5.1.0
     */
    protectionRules(): Promise<Record<string, any> | null>;
    /** The entry list as the last census saw it, with each flag's raw packed change stamp. The stamp
     *  is reported and never interpreted: it is not a duration in any unit.
     * @since 5.1.0
     */
    protectionState(): Promise<Record<string, any> | null>;
    /** Protection windows that began, lapsed or changed since the module started watching — plus
     *  `gap` entries where a census could not be taken, and a change on the far side of a gap may
     *  have happened at any point inside it. Memory only: gone on a restart.
     * @since 5.1.0
     */
    protectionChanges(): Promise<Record<string, any> | null>;
    /** Protection RPCs seen going past — what was ASKED FOR, before the game handled it, which is not
     *  the same as a confirmed change.
     * @since 5.1.0
     */
    protectionRequests(): Promise<Record<string, any> | null>;
    /** One flag. `sinceMs` is present **only** when the module actually witnessed the protection
     *  begin — "protected since the bridge started looking" is not a start time, and `sinceObserved`
     *  says which of the two you have.
     * @since 5.1.0
     */
    flagProtectionState(flagId: number): Promise<Record<string, any> | null>;
    /** Run the census now instead of waiting for the poll. This is a read, not a write.
     * @since 5.1.0
     */
    recheckProtection(): Promise<BridgeCommandResult>;
    /** Discard the change log and the baseline. **No undo.**
     * @since 5.1.0
     */
    forgetProtectionHistory(): Promise<BridgeCommandResult>;

    // ── levels and streaming ─────────────────────────────────────────────────────────────────────
    //
    // Level names are not English — bunkers, mines and the underground airbase all have asset names
    // that no amount of guessing arrives at, which is what `findLevels()` exists for.
    //
    // **Nothing here may be polled**: every whole-world verb costs a walk of the object array, and a
    // polled walk is a frame-time bill every player pays forever. The LIST verbs never report
    // visibility while `level()` does — visibility is packed into a bitfield a byte-wide reader would
    // answer `true` for on every level, forever, with no error anywhere, so it is only ever taken
    // from the game's own accessor.

    /** How many streaming levels this map has and how many are loaded. `worldSource` says whether the
     *  world was identified from the game mode (decisive) or inferred (not).
     * @since 5.1.0
     */
    worldSummary(): Promise<Record<string, any> | null>;
    /** The level list. `matched` and `returned` are separate keys on purpose, and `truncated` (the
     *  walk hit its ceiling) is a different fact from `listCapped` (the list was cut to the
     *  configured limit) — a caller that confuses them believes it has seen the whole map.
     * @since 5.1.0
     */
    levels(filter?: 'all' | 'loaded' | 'unloaded'): Promise<Record<string, any> | null>;
    /** Every level whose name contains `text`, case-insensitively. The right first call before
     *  guessing at a level name.
     * @since 5.1.0
     */
    findLevels(text: string): Promise<Record<string, any> | null>;
    /**
     * One level in full — loaded, visible, pending, its package and what it contains.
     *
     * `known: false` and NO `known` key at all are different answers: the second means the lookup
     * could not be MADE, and only the first means a spawn there is pointless.
     * @since 5.1.0
     */
    level(name: string): Promise<Record<string, any> | null>;
    /** The world's own managers. `{ present: true }` with no count means "there, and its table could
     *  not be read", which is not `{ present: false }`.
     * @since 5.1.0
     */
    worldManagers(): Promise<Record<string, any> | null>;
    /** The distant-level descriptions and their draw distances.
     * @since 5.1.0
     */
    distantLevels(): Promise<Record<string, any> | null>;
    /**
     * Ask the game to stream a level in.
     *
     * **This cannot claim the level arrives.** What is proved: the level is known to the world, the
     * request did not fault, and the game ACCEPTED it. What is not provable from inside the process
     * is that it actually loads — the game runs its own streaming logic and may reverse the request
     * within a frame. Call `level(name)` a moment later; that is how anybody finds out.
     *
     * There is no unload at any setting: a level taken away under a player is not recoverable.
     * @since 5.1.0
     */
    streamLevel(name: string): Promise<BridgeCommandResult>;

    // ── barricades over windows and doorways ─────────────────────────────────────────────────────
    //
    // **NOT base building.** A fortification is what a player nails over a window or a doorway. Base
    // walls are `buildElements()` / `baseBuilding()`, a different module entirely.
    //
    // There are two routes here and they are never blended, because they answer different questions.
    // The WALK sees every barricade standing right now — including ones built long before the bridge
    // started — and knows NO owner, because a live barricade component does not carry one. The LEDGER
    // is built from the announcements the game makes as barricades go up, change and come down, and is
    // the ONLY route to who built one: a fact that is unrecoverable afterwards.
    //
    // **Nothing here writes to the game**, and each refusal names its own reason: the five
    // announcements tell clients about a change the server has already made; the authoritative destroy
    // is a method on a player drone that exists only while somebody is flying one; and the health on a
    // live barricade is neither replicated nor saved, so writing it would change what this server
    // believes until the next save and nothing any player can see.
    //
    // **None of it has run on a live game.** The walk has never been observed returning a barricade,
    // and whether the ledger fills itself in again after a restart is unknown.

    /**
     * Every barricade standing right now: `type`, position, `health`, and `freshHealth` — what one of
     * THAT type starts with (there is no maximum on the instance). Also what it is nailed to.
     *
     * **Returns `null`, never `[]`, when the walk could not be made.** An empty array is a claim about
     * the server, and "nobody has barricaded anything" and "the object list could not be read" are different answers.
     *
     * **No owner.** If you need who built it, that is `fortificationsByOwner()`, and only for
     * barricades this module was running to watch.
     *
     * Needs the `fortifications` module and its `sweep` switch; the module's own `detail` switch adds
     * toughness and the repair figures.
     * @since 5.1.0
     */
    fortifications(): Promise<{ source: 'sweep'; sweepUnreadable?: boolean; truncated?: boolean;
                                fortifications?: Array<Record<string, any>>;
                                count?: number } | null>;
    /**
     * The same walk, filtered to a sphere — the raid-report shape. **All four numbers are required**
     * and are centimetres; the radius is capped at 100000 and an over-large one is REFUSED rather than trimmed.
     * @since 5.1.0
     */
    fortificationsNear(x: number, y: number, z: number, radius: number):
        Promise<{ source: 'sweep'; sweepUnreadable?: boolean; truncated?: boolean;
                  near?: { x: number; y: number; z: number; radius: number };
                  fortifications?: Array<Record<string, any>>;
                  count?: number } | null>;
    /**
     * What this module has watched happen, per fortifiable opening — and who owns each barricade.
     *
     * `onlyWhatWasWatched` is on every reply and means what it says: this covers what happened while
     * the module was running, not what is standing. `watchingForMs` says how long that has been.
     * Whether the game replays existing barricades when a player streams in — and therefore whether
     * this fills in after a restart — is **not established**.
     *
     * It also carries three counters that settle an open question. Nothing in the game's headers says
     * whether a destroy announcement's position is relative or in world space, so the module tries
     * both readings and counts which matched. **One broken barricade on a live server moves exactly
     * one counter and answers it permanently.**
     *
     * Needs the `fortifications` module and its `ledger` switch.
     * @since 5.1.0
     */
    fortificationLedger(): Promise<{ openings: Array<Record<string, any>>; openingCount: number;
                                     barricadeCount: number;
                                     watchingForMs: number;
                                     onlyWhatWasWatched: true;
                                     destroyMatchedAsRelative: number;
                                     destroyMatchedAsWorld: number;
                                     destroyUnmatched: number } | null>;
    /** Every barricade the ledger attributes to one profile id — the game's own profile number, not a
     *  Steam ID. The question this module exists for, and the walk cannot answer it.
     * @since 5.1.0
     */
    fortificationsByOwner(profileId: number):
        Promise<{ owner: number; barricades: Array<Record<string, any>>; count: number;
                  onlyWhatWasWatched: true } | null>;
    /** The recent barricade events, newest first, with how long ago each was: `add`, `addMany`,
     *  `update`, `destroy`, `removeAll`. A short bounded window, not an audit trail — nothing is
     *  written to disk and a restart clears it. Needs the module's `events` switch.
     * @since 5.1.0
     */
    fortificationEvents(): Promise<{ events: Array<Record<string, any>>; count: number;
                                     window: number;
                                     droppedEvents?: number } | null>;
    /**
     * Clear this module's own memory of what it watched. **Nothing in the game changes.**
     *
     * The literal `true` is required and the SDK refuses without it: the ledger is the only route to
     * who built a barricade, and that fact cannot be recovered once it is dropped.
     * @since 5.1.0
     */
    forgetFortifications(confirm: true): Promise<BridgeCommandResult>;

    // ── an explosion at a point on the map ───────────────────────────────────────────────────────
    //
    // **The most destructive thing in this interface.** It can kill players, flatten what people
    // built and delete vehicles, and nothing puts any of it back.
    //
    // It lives in its own module rather than beside the map oracle, deliberately: that module's own
    // promise is "it only answers", and hiding this behind a switch somebody turned on to ask
    // whether a crate would sink would take that promise away without saying so.
    //
    // **Nothing here has been fired on a live server.** In particular it is NOT established that the
    // game takes the blast origin from the coordinate rather than from the caller — which would put
    // every explosion at the world origin with nothing anywhere saying so. Preview first, on a
    // server you can restart.

    /**
     * Set off an explosion at a coordinate. `radiusCm` (centimetres) and `damage` are capped by the
     * owner; an over-large one is REFUSED, never quietly shrunk.
     * **`true` means ACCEPTED, not done**: the game's call returns nothing, so the module reads the
     * health of everything it can see in the blast before and after, and `damageLast()` says which
     * of three it was (something lost health, witnesses read and none moved, nothing readable).
     * `false` is REFUSED, and every refusal happens before the call, so a refused blast never went out.
     * The literal `'CONFIRM'` is required (a wrapper that supplies it confirms nothing), and
     * `players: true` is a second word: without it a blast with anybody inside is refused, as is one
     * that cannot tell (an unreadable position or a truncated sweep counts as somebody there).
     * **Unverified on a live game.** Call `damagePreview()` first. Needs the `damage` module and its
     * `explode` switch on.
     * @since 5.1.0
     */
    explodeAt(x: number, y: number, z: number, radiusCm: number, damage: number,
              opts: { confirm: 'CONFIRM'; players?: boolean }): Promise<BridgeCommandResult>;
    /**
     * What an explosion at that point would catch, without setting one off.
     *
     * Runs the same guards in the same order as the verb, so `wouldFire: false` with `wouldRefuse`
     * is the answer the verb would give. Use it before the first real one — and before every one
     * that matters. Needs only the `damage` module, not its blast switch: deciding *whether* to fire
     * should not require arming the thing first.
     * @since 5.1.0
     */
    damagePreview(x: number, y: number, z: number, radiusCm: number):
        Promise<{ x: number; y: number; z: number; radiusCm: number;
                  players: number;
                  puppets: number;
                  animals: number;
                  vehicles: number;
                  nearestPlayerCm?: number;
                  playersCountedUnread?: number;
                  vehiclesCountedUnread?: number;
                  playerListTruncated?: true;
                  vehicleListTruncated?: true;
                  creatureListTruncated?: true;
                  playerSteamIds?: string[];
                  wouldFire: boolean;
                  wouldRefuse?: string;
                  needsPlayersWord?: true } | null>;
    /**
     * What became of the last blast — **the only confirmation that exists**, because the game's own
     * call says nothing.
     *
     * `confirmed: true` means something standing in the blast lost health in the same frame.
     * `confirmed: false` with `witnessesReRead > 0` means witnesses were read and none moved: the
     * effect may be deferred, blocked or absent and this cannot tell which. `confirmed: false` with
     * none re-read means nothing in the blast could be read back at all. `meaning` says which in
     * words. A refused call does not replace the record, which is why `ageMs` is here.
     * @since 5.1.0
     */
    damageLast(): Promise<{ x: number; y: number; z: number; radiusCm: number;
                            innerRadiusCm: number;
                            damage: number;
                            falloff: number;
                            force: number;
                            eventDamage: boolean;
                            playersInBlast: number;
                            puppetsInBlast: number;
                            animalsInBlast: number;
                            vehiclesInBlast: number;
                            dispatched: boolean;
                            confirmed: boolean;
                            meaning: string;
                            witnessesWatched?: number;
                            witnessesReRead?: number;
                            witnessesChanged?: number;
                            largestHealthDrop?: number;
                            ageMs: number } | null>;

    /**
     * The game's own ordered cooking-recipe table.
     *
     * **It ships the TABLE, not a joined name.** A dish's id on the wire is a number, and whether
     * that number indexes this table is settled everywhere except one place: entries carry an
     * `enabled` flag, so the index could be into the enabled subset instead. Those two readings are
     * identical while every entry is enabled and diverge silently otherwise — which is exactly what
     * `allEnabled` reports, and why naming a dish from an assumed index is not done for you. Cooking
     * two dishes you can identify settles it.
     *
     * Static design data, so it is cached after the first success — but a failure is never cached
     * and neither is a truncated table. `asset` and `enabled` are each omitted when that column did
     * not resolve; `allEnabled` is absent when there is no flag column to judge. Read-only, needs
     * the `craft` module, and it refuses with a reason while the world is still loading.
     * @since 5.1.0
     */
    cookRecipes(): Promise<{ entries: Array<{ index: number; asset?: string; enabled?: boolean }>;
                             count: number;
                             truncated?: true;
                             allEnabled?: boolean } | null>;

    // ── asking the game about a squad, rather than reading its rows ──────────────────────────────
    //
    // These are REQUEST-then-READ pairs. The game answers frames later on its own schedule, so the
    // command means "asked", never "answered", and the reader is a separate call whose reply carries
    // `ageMs` so you can tell a fresh answer from a stale one.
    //
    // **No Steam ID appears in any of these replies.** The one field that could carry one is a byte
    // blob in a format nothing in the game describes, so identity here is the profile id and the
    // account behind it is the manager's own database join.

    /** Ask the game for a squad's member list. Read it back with `squadMembers()` a moment later.
     *  It travels through an online player, so somebody has to be on the server.
     * @since 5.1.0
     */
    squadMemberInfo(squadId: number): Promise<BridgeCommandResult>;
    /**
     * The member list, if one has arrived — profile ids, names and fame, with `ageMs`.
     *
     * A squad that never answers is reported as "not yet", **not** as a failure: whether the game
     * answers at all for a squad the asker is not a member of is not established, and those two look
     * identical from here. `count` is how many the game sent and `members` is as many as fitted;
     * `truncated` says when they differ. Fame is the number the game sends and its scale is not established anywhere.
     * @since 5.1.0
     */
    squadMembers(squadId: number):
        Promise<{ squadId: number; ageMs: number; count: number;
                  members: Array<{ profileId?: number; name?: string; nameTruncated?: true;
                                   fame?: number }>;
                  truncated?: true;
                  note: string } | null>;
    /**
     * Ask the game for the squad leaderboard. Read it back with `squadLeaderboard()`.
     *
     * Both arguments are optional; an absent one leaves its field off entirely rather than sending a
     * placeholder the module would read as a value. Pass `squadId` to have the reply also carry that
     * squad's own rank.
     * @since 5.1.0
     */
    squadLeaderboardRefresh(count?: number, squadId?: number): Promise<BridgeCommandResult>;
    /**
     * The squad leaderboard, if one has arrived.
     *
     * The leaderboard identifies a squad by **name and nothing else** — no id comes back with it, so
     * joining a row to a squad means matching the name, and two squads may share one. `position` is
     * the order the game sent them in. `squadRank` / `squadIndex` answer for `forSquadId` and not for the list.
     * @since 5.1.0
     */
    squadLeaderboard():
        Promise<{ ageMs: number; asked: number; count: number;
                  squads: Array<{ position: number; name?: string; nameTruncated?: true;
                                  information?: string;
                                  informationTruncated?: true;
                                  score?: number }>;
                  truncated?: true;
                  forSquadId?: number;
                  squadRank?: number;
                  squadIndex?: number;
                  note: string } | null>;
    /**
     * Squads the game has announced as destroyed, newest kept in a bounded live buffer.
     *
     * **An empty list is ambiguous and the reply says so.** Whether the game's own destruction
     * handler is reached the way this watches for it is an inference from its shape, not something
     * anybody has observed — so "no squad was ever destroyed" and "the watch never fires" look
     * identical here. Treat a long empty list on a busy server as the second one. An entry with no
     * `squadId` is a real destruction whose squad could no longer be named, which is different from
     * one that had no name. Not a log: it starts empty after a restart.
     * @since 5.1.0
     */
    squadsDestroyed(): Promise<{ kept: number; held: number;
                                 destroyed: Array<{ squadId?: number; name?: string;
                                                    ageMs: number }>;
                                 note: string } | null>;

    /**
     * Ask the game for a ranked leaderboard — the one answer the stats module could not give, since
     * everything else there answers about one player at a time. It needs no profile id.
     *
     * It is a REQUEST, not a read: the answer arrives separately, so call this and then read
     * `statsRanking()`. All three arguments are optional (10, by fame, highest first). `count` is
     * 1–50; `sortBy` and `order` are words from `statsRankingWords()`, read out of the running build
     * rather than hard-coded, so a game update that adds a sort order needs no new manager.
     *
     * Needs the `stats` module on and `ranking` on beneath it.
     * @since 5.1.0
     */
    requestStatsRanking(count?: number, sortBy?: string, order?: string):
        Promise<BridgeCommandResult>;
    /**
     * The ranked leaderboard, if one has arrived.
     *
     * **Three outcomes are kept apart on purpose.** `received: false` with `rows: null` means nothing
     * was ever asked for, or nothing has decoded yet — `waiting` says which. `received: true` with
     * `rows: []` means the game answered and nobody is ranked. Those are different claims. On a build
     * where the ranking is wired only to game events the first is what you get, and **it is not a
     * fault**. Over 50 rows sets `truncated`.
     * @since 5.1.0
     */
    statsRanking(): Promise<{ received: boolean; rows: Array<Record<string, any>> | null;
                              waiting: boolean;
                              hint?: string;
                              ageMs?: number;
                              sortBy?: string;
                              order?: string;
                              asked?: number;
                              truncated?: boolean;
                              askedFor?: number;
                              playerRank?: number } | null>;
    /**
     * The words `requestStatsRanking()` will accept, read out of the running build's own enums.
     *
     * `fromEngine` says whether a word was resolved against the build or is this build's fallback —
     * which is the difference between a vocabulary and a guess.
     * @since 5.1.0
     */
    statsRankingWords(): Promise<{ maxRows: number;
                                   sortBy: Array<{ word: string; game: string; value: number;
                                                   fromEngine: boolean }>;
                                   order: Array<{ word: string; game: string; value: number;
                                                  fromEngine: boolean }> } | null>;

    /**
     * What happened the last time an item was destroyed out of a container — an **instrument, not a feature.**
     *
     * There is an open question nobody could settle from the game's own headers: whether destroying
     * the last item in a chest leaves the container still believing it holds something. So every
     * destroy records how many items were in there beforehand and the container's own "has entries"
     * flag before and after. **`heldBefore: 1` with `hadEntriesAfter: true` IS that ghost, on the
     * record, from one command.** Destroy the last item out of a chest and read this; that is the whole measurement.
     *
     * A flag that could not be read is ABSENT rather than reported as false — "the container says it
     * still has entries" and "this build does not expose that" are the two answers this exists to
     * tell apart. Two honest caveats: the flag is replicated state the game may rebuild on its own
     * schedule, so an unchanged reading is "it did not move yet" and not proof either way; and it
     * says nothing about a weight cached somewhere the bridge cannot see.
     * @since 5.1.0
     */
    lastContainerDestroy(): Promise<{ made: boolean; hint?: string; ageMs?: number;
                                      container?: number;
                                      item?: number;
                                      class?: string;
                                      heldBefore?: number;
                                      hadEntriesBefore?: boolean;
                                      hadEntriesAfter?: boolean } | null>;
  };

  /** @since 5.0.3 */
  discord: HostDiscordData & {
    /** The entire discord.js module (EmbedBuilder, ButtonBuilder, ActionRowBuilder, ButtonStyle, …).
     * @since 5.0.3
     */
    readonly js: any;
    /** The bot's whole discord.js client. Declare `"discord:raw"` in `capabilities`; `"*"` does not cover it.
     * @since 5.0.3
     */
    client(): any | null;
    /** @since 5.0.3 */
    enabled(): boolean;
    /** Whether the bot is connected right now; true at once for a plugin loaded while it is up.
     * `discord:ready` and `discord:gone` announce the settled changes, a few seconds after them.
     * @since 7.0.3
     */
    ready(): boolean;
    /** The bot's own identity, never its token. `bot` is null with `code: 'bot_offline'` while the bot is down.
     * Declares `"discord:read"` (informational). Newer managers only: test `typeof host.discord.bot === 'function'`.
     * @since 7.0.3
     */
    bot?(): { ok: boolean; code?: string; reason?: string; bot: { id: string; name: string; avatarUrl: string | null } | null };
    /** The admin's configured live-embed image URLs (any may be null).
     * @since 5.0.3
     */
    liveEmbedImages(): { status: string | null; players: string | null; bunker: string | null; leaderboard: string | null; economy: string | null };
    /** @since 5.0.3 */
    embed(): any;                                                                        // discord.js EmbedBuilder
    /**
     * A picture address from the owner's config, the way an embed must carry it: an http(s) URL as
     * it is, an UPLOAD (`/uploads/…`, which Discord cannot fetch) as `attachment://<file>`, anything
     * else `null`. Hand it to `setImage` / `setThumbnail` / an author or footer icon. Newer managers
     * only: test `typeof host.discord.imageUrl === 'function'`.
     * @since 5.59.2
     */
    imageUrl?(url: string): string | null;
    /**
     * Add every uploaded picture a message's embeds name to its `files`, rewriting a bare
     * `/uploads/…` address on the way. `send()` and `dm()` already do this; call it for a message
     * you send or EDIT yourself (`msg.edit`, `interaction.reply`). Returns the same payload.
     * @since 5.59.2
     */
    attachUploads?<P extends { embeds?: any[]; files?: any[] }>(payload: P): P;
    /**
     * The footer the manager stamps on its OWN embeds — the owner's Discord branding, or the SSA
     * defaults when premium branding is off. Feed it to `setFooter()` so your embeds read as the
     * same bot instead of inventing a second identity.
     *
     * The field names are discord.js's own: `{ text, iconURL }`, not `{ name, icon }`.
     * @since 5.0.3
     */
    branding(): { text: string; iconURL: string | null } | null;
    /** @since 5.0.3 */
    button(o?: { id?: string; label?: string; style?: number; url?: string; emoji?: string; disabled?: boolean }): any;
    /** @since 5.0.3 */
    row(...components: any[]): any;                  // ActionRowBuilder
    /** @since 5.0.3 */
    channel(id: string): Promise<any | null>;
    /**
     * Post to a channel. payload: string | EmbedBuilder | EmbedBuilder[] |
     * `{ content, embeds, components, files, allowedMentions }`.
     *
     * Resolves to the sent Message, or to **`false`** when the bot is off, the channel cannot be
     * fetched or Discord refused it. It does not throw, so a try/catch around it sees nothing —
     * check the return before you log the thing as sent.
     *
     * The manager's branded footer and a timestamp are stamped onto the FIRST embed of the message,
     * exactly as on its own embeds, so a plugin's post sits next to them without looking foreign.
     * @since 5.0.3
     */
    send(channelId: string, payload: any): Promise<any | false>;
    /** Direct-message a user. Resolves to the Message, or `false` — a closed DM is not an error.
     * @since 5.0.3
     */
    dm(userId: string, payload: any): Promise<any | false>;
    /** @since 5.0.3 */
    onMessage(fn: (message: any) => void): () => void;
    /** @since 5.0.3 */
    onInteraction(fn: (interaction: any) => void): () => void;
    /** @since 5.0.3 */
    onButton(customId: string | RegExp, fn: (interaction: any) => void): () => void;
    /** @since 5.0.3 */
    onSelect(customId: string | RegExp, fn: (interaction: any) => void): () => void;
    /**
     * Register a slash command and its handler. Guild-scoped when the owner configured a guild
     * (instant), global otherwise (visible everywhere, and up to an hour late). `false` when the
     * bot is not ready. Each description gets ` · <your plugin's name>` (cut to Discord's 100).
     * bot is not ready. Deleted from Discord when the plugin is switched off, uninstalled or reloaded.
     * @since 5.0.3
     */
    registerSlash(data: any, handler?: (interaction: any) => void): Promise<boolean>;
    /**
     * The channel ids the OWNER configured, by role — not a listing of the channels the bot can
     * see. Any role the owner left unset is simply absent, so test for the key rather than for an empty string.
     * @since 5.0.3
     */
    channels(): Partial<Record<'admin' | 'players' | 'status' | 'playersEmbed' | 'bunkers'
                            | 'leaderboards' | 'economy' | 'accountLinking', string>>;
    /** Add/modify fields on the manager's own embeds. fn may mutate or return an EmbedBuilder.
     * @since 5.0.3
     */
    onEmbed(kind: EmbedKind, fn: (embed: any, ctx: any, kind: EmbedKind) => any): void;
    /**
     * Every styleable kind with the embed's REAL current shape. Use this instead of describing the
     * manager's layouts yourself — the real ones are translated, have conditional fields, and
     * format their values on the way out.
     * @since 5.0.3
     */
    embedKinds(): EmbedKindInfo[];
    /** The last embed the manager really sent for one kind, or null if it hasn't sent one.
     * @since 5.0.3
     */
    lastEmbed(kind: EmbedKind): { at: number; embed: EmbedKindInfo['sample']; ctx: any } | null;
    /**
     * Where one game-log feed posts, read-only: the admin and players' channel ids, `null` where off.
     * `kind` is a short kind (`'kill'`, `'raid'`...) or the feed's key (`'KillFeed'`); `null` if unknown.
     * @since 7.0.3
     */
    feedChannel(kind: FeedKind | string): { feed: string; admin: string | null; players: string | null } | null;
    /**
     * The kill feed's own embed for one kill event, as the manager would post it: `side: 'players'` is the players'
     * channel's (with the owner's privacy for that side, and a delay line when `delay` seconds is given), otherwise
     * the admin channel's. Your embed transforms apply, and it counts as the kill kind's `lastEmbed`. Post it
     * yourself; `null` for no event. Feature-test it.
     * @since the release after 7.0.6
     */
    killEmbed?(event: any, opts?: { side?: 'admin' | 'players'; delay?: number }): any | null;
    /**
     * The owner's Discord server's channels, roles and emojis as plain data, the same lists the panel's own
     * pickers show, cached 15 s, 30 calls a minute. Never throws: a refusal is `{ ok: false, code }`
     * with an empty list (`bot_offline`, `no_guild`, `discord_failed`, `rate_limited`). Declare
     * `discord:read` (informational).
     * @since 7.0.3
     */
    guild: {
      /** Text (0), announcement (5) and forum (15) channels, by category then name; `types` narrows the list. */
      channels(opts?: { types?: Array<0 | 5 | 15> }): Promise<{ ok: boolean; code?: string; reason?: string;
        guild: { id: string; name: string } | null;
        channels: Array<{ id: string; name: string; type: number; position: number | null; parent: string | null; canPost: boolean | null }> }>;
      /** Roles highest first, @everyone left out; `assignable` is below the bot's highest role and not managed. */
      roles(): Promise<{ ok: boolean; code?: string; reason?: string;
        guild: { id: string; name: string } | null;
        roles: Array<{ id: string; name: string; color: string | null; position: number; managed: boolean; assignable: boolean | null }> }>;
      /** The server's own emojis by name; `text` (`<:name:id>`, `<a:name:id>` when animated) is what a message carries
       * to show one. `available: false` is an emoji Discord has switched off (a lost boost). Newer managers only: test
       * `typeof host.discord.guild.emojis === 'function'`.
       */
      emojis?(): Promise<{ ok: boolean; code?: string; reason?: string;
        guild: { id: string; name: string } | null;
        emojis: Array<{ id: string; name: string; animated: boolean; available: boolean; text: string }> }>;
    };
    /**
     * Watch messages the bot sent and hear `discord:messageDeleted` with `watched: true` when one is deleted, also
     * across a manager restart: the list is kept in your plugin's data folder, and when the bot comes back one paced
     * sweep reports a delete it missed (`missed: true`). At most 100 messages per plugin, 30 calls a minute. Ids and a
     * tag only, never content. A channel the bot cannot read marks the entry `unreachable`, never deleted. Declare
     * `discord:read` (informational). Newer managers only: test `typeof host.discord.watch === 'object'`.
     * @since 7.0.3
     */
    watch?: {
      /** Watch one message. Refusals: `bad_id`, `bad_tag`, `too_many`, `bot_offline`, `no_channel`, `no_message`,
       * `not_bot` (only the bot's own messages), `discord_failed`, `rate_limited`. Watching it again updates the tag. */
      message(opts: { channelId: string; messageId: string; tag?: string }): Promise<{ ok: boolean; code?: string; reason?: string;
        channelId?: string; messageId?: string; tag?: string | null; count?: number; already?: boolean }>;
      /** Stop watching a message: `removed` is false when it was not watched. */
      unwatch(messageId: string | { messageId: string }): { ok: boolean; code?: string; reason?: string; removed?: boolean };
      /** What your plugin watches; `state` is `unreachable` (with `code` `no_access`, `channel_gone`, `no_channel`) when the
       * last sweep could not read it. */
      list(): { ok: boolean; code?: string; reason?: string; max: number;
        watched: Array<{ channelId: string; messageId: string; tag: string | null; since: number; state: 'watching' | 'unreachable'; code: string }> };
    };
    /**
     * Turn `:shield:` shortcodes into the glyph Discord will actually show.
     *
     * The send path does this anyway, so you only need it when you are RENDERING text yourself —
     * a preview that skips it does not look like the message it is previewing.
     * @since 5.0.3
     */
    emojify(text: string): string;
  };

  /**
   * In-game chat + `/commands` via the SSA Bridge (Premium).
   *
   * These three are the ONE part of the SDK that fails by THROWING. `host.bridge.*` answers `null`
   * because a bridge that is off is the ordinary state on a free server; a chat line is a thing you
   * asked to happen, so it rejects instead — with `bridge_off`, `chat_failed` or the bridge's own
   * word. Never let that reach an event handler unawaited.
   * @since 5.0.3
   */
  chat: HostChatData & {
    /**
     * Register a `/command`. The bridge hides the line in-game and it never reaches the Discord
     * relay or the Field Console; `ctx.reply()` answers the sender and nobody else.
     *
     * Command names are GLOBAL across plugins — if another installed plugin registers the same
     * name, the later registration wins and the earlier one silently stops working. And there is no
     * permission model: any player can type it, so check `ctx.steamId` yourself if it should be restricted.
     *
     * `opts.status` is how a player finds out where they stand WITHOUT spending an attempt on it.
     * The built-in `/help` calls it for every command that has one. Anything other than the three
     * declared shapes — a throw, a timeout, `ready: false` with neither `until` nor `why` — reads as
     * "I could not find out" and is said so in its own sentence; it is never reported as ready.
     * Keep it cheap: one `/help` runs every provider on the server.
     * @since 5.0.3
     */
    onCommand(
      name: string,
      handler: (ctx: ChatCommandCtx) => void | Promise<void>,
      opts?: { status?: (who: { steamId: string }) => ChatCommandStatus | Promise<ChatCommandStatus> },
    ): () => void;
    /** Change the in-game command prefix (default `/`) for every plugin, not just yours.
     * @since 5.0.3
     */
    setPrefix(prefix: string): void;
    /** @since 5.0.3 */
    prefix(): string;
    /**
     * `targets` narrows delivery to those SteamIDs; `channel` only decides where it appears.
     * It sets the line's colour and chat tab, not who gets it: without `targets` every online player
     * receives it, and its history entry is stored as `global`.
     *
     * `history: true` also puts the line in the chat history — see `record()` below, whose rules it
     * follows exactly, including the refusal.
     */
    /**
     * REJECTS when nothing was sent, with the code as the message: `bridge_unavailable` (no bridge, or
     * the server is stopped), `empty_message`, `capability_refused` (the owner enforces plugin
     * capabilities and your plugin.json `capabilities` has no `chat`; the error's `reason` says so),
     * or the bridge's own code. Catch it: an unhandled rejection in a timer is logged as your plugin's fault.
     */
    /**
     * `text` may be a {@link LocText}: each player then reads their own language. With `targets`
     * the recipients are grouped by language and sent one line per group; without, the server's
     * line goes to everyone except the players reading another language, who get theirs. A plain
     * string with no `vars` is sent exactly as before.
     * @since 5.0.3
     */
    send(text: LocText, opts?: ChatOpts & { history?: boolean }): Promise<{ channel: string; delivered: number; lines?: number }>;
    /** Rejects like `send()`. A LocText is rendered in that player's language.
     * @since 5.0.3
     */
    dm(steamId: string, text: LocText, opts?: ChatOpts): Promise<{ channel: string; delivered: number }>;
    /** Rejects like `send()`. A LocText is sent per language, like `send()` without targets.
     * @since 5.0.3
     */
    broadcast(text: LocText, opts?: ChatOpts & { history?: boolean }): Promise<{ channel: string; delivered: number; lines?: number }>;
    /**
     * Put a line in the CHAT HISTORY: the admin chat view, the Field Console, and your Discord chat
     * channel. Synchronous, and it does not need the bridge.
     *
     * **SCUM does not log a line the bridge injects.** The Discord relay and the Field Console both
     * read the game's own chat log, so a line your plugin sends is visible in game and NOWHERE ELSE
     * until you ask for this.
     *
     * A private line is never history: `targets` is what makes a chat line private and the Field
     * Console is a page strangers read, so a targeted line is REFUSED with a reason rather than
     * quietly dropped (`exclude` likewise). Guard it on your side too.
     *
     * Feature-detect it — it is an addition, so an older manager simply does not have it:
     * `typeof host.chat.record === 'function'`.
     * @since 5.15.4
     */
    record?(text: string, opts?: { channel?: string; name?: string }): { ok: boolean; reason?: string };
  };

  /**
   * The manager's own backups of the game save: the ones the panel's Backup button, the schedule and
   * the pre-update backup make. Listing them and reading the settings need no capability. Taking one
   * needs `"backups:write"` in `capabilities` (or `"*"`), and the call never throws.
   *
   * Each backup counts toward the owner's `maxBackups`, and the oldest is deleted when the limit is
   * passed, so a plugin that backs up in a loop would push out the backups the owner is relying on.
   * The manager lets one plugin start one backup a minute. Ask for one before a risky change, not on
   * a timer; the schedule is the owner's.
   * @since 6.2.0
   */
  backups: {
    /**
     * Take a backup now and wait for it. Resolves `{ ok: true, fileName }` when the archive was written
     * and opened again to check it, or `{ ok: false, code, reason }`:
     *  • `not_permitted`  the owner enforces plugin capabilities and `backups:write` is not declared
     *  • `too_soon`       this plugin took one less than a minute ago
     *  • `no_source`      the game's saved folder does not exist yet
     *  • any other code   the backup itself failed; `reason` is its own sentence
     * If a backup is already running (the schedule's, say) the call waits for that one and shares its
     * result. `opts.reason` is one line of your own, written to the manager log beside your plugin id.
     * @since 6.2.0
     */
    create(opts?: { reason?: string }): Promise<{ ok: true; fileName: string } | { ok: false; code: string; reason: string; error?: string }>;
    /**
     * Put a backup back over the live save, through the restore the panel's Restore runs: the game server
     * must be stopped, and the save it replaces is kept beside it. Needs the strict `"backups:restore"` in
     * `capabilities` ("*" does not include it) AND the owner's switch "May put a backup back" on your card.
     * `{ dryRun: true }` runs every step but the swap. `allowUserVersion` names a save version that differs from
     * the live one, as the panel asks. Never throws; `{ ok: false, code, reason }` with `not_permitted`,
     * `switched_off` or the restore's own code (`server_running`, `unknown_backup`, `schema_mismatch`…). A real restore raises an
     * admin alert naming your plugin. The live in-game admin lists (AdminUsers.ini, ServerSettingsAdminUsers.ini)
     * are kept across the swap; `admins` says whether the backup's differed, which were kept and, per list, the ids.
     * `{ admins: 'backup' }` brings the backup's lists back instead: it needs the strict `"game:admins"` AND the
     * owner's switch "May change in-game admins" (refused before anything runs otherwise), and raises the
     * admin-list alert with the ids. Any other value is `bad_admins`.
     * @since 7.0.3
     */
    restore?(name: string, opts?: { dryRun?: boolean; allowUserVersion?: number; admins?: 'keep' | 'backup' }): Promise<{ ok: true; backup: string; kept: string | null; dryRun: boolean; admins?: { differs: boolean; kept: 'live' | 'backup'; note: string; lists?: Record<'admin-users' | 'server-admin-users', { added: string[]; removed: string[]; changed: string[] }> } | null } | { ok: false; code: string; reason: string; error?: string }>;
    /**
     * Every finished backup, newest first. `null` when the backup folder could not be read, which is
     * not the same answer as `[]`: a folder that does not exist yet is an install that has never taken
     * a backup and answers `[]`.
     * @since 6.2.0
     */
    list(): Promise<BackupInfo[] | null>;
    /** The owner's backup settings: where, how many are kept, whether they are zipped, how often the schedule runs.
     * @since 6.2.0
     */
    settings(): { dir: string | null; maxBackups: number; compress: boolean; intervalMinutes: number };
  };

  /**
   * The Things page's read side: a chest, a vehicle, a base element or a player's loadout read whole from the
   * save or one backup, the diff of two captures, every backup's index of things, what is gone since a backup,
   * and the owner's templates. Read only: nothing here writes a save or reaches the game. Declare `"things"`
   * (informational: an undeclared call still works and is marked on the card). No call throws; a failure is
   * `{ ok: false, code, reason }`. Feature-detect: `typeof host.things?.capture === 'function'`.
   * @since 7.0.6
   */
  things?: {
    /**
     * One capture as a Thing spec (version 1). `target` is `{ id }` (an entity id, from the Live Map card) or
     * `{ steamId }` (a loadout); `opts.backup` names one backup to read instead of the current save. Codes:
     * `bad_target`, `unknown_backup`, `capture_refused` (nothing there, or no character yet), `read_failed`.
     * @since 7.0.6
     */
    capture(target: { id: number } | { steamId: string }, opts?: { backup?: string }): Promise<
      { ok: true; spec: ThingSpec; validate: ThingValidation } | { ok: false; code: string; reason: string; spec: null }>;
    /** What changed between two captures of one kind, one row per property. `bad_spec` for anything else.
     * @since 7.0.6
     */
    diff(then: ThingSpec, now: ThingSpec): { ok: true; rows: ThingDiffRow[] } | { ok: false; code: string; reason: string; rows: [] };
    /** Whether a document is a Thing spec this manager reads, with what it could not name.
     * @since 7.0.6
     */
    validate(doc: unknown): ThingValidation;
    /** The history index over the backups. Asking queues any backup not indexed yet.
     * @since 7.0.6
     */
    index(): Promise<{ ok: true; indexed: number; total: number; pending: number; bytes: number } | { ok: false; code: string; reason: string }>;
    /** One thing through every indexed backup, oldest first and the current save last. `key` is its id or Steam ID.
     * @since 7.0.6
     */
    history(kind: 'container' | 'vehicle' | 'element' | 'prisoner', key: string | number): Promise<
      { ok: true; rows: ThingHistoryRow[] } | { ok: false; code: string; reason: string; rows: [] }>;
    /** Things a backup holds that the current save does not. `limit` is 200 at most; `more` says the list was cut.
     * @since 7.0.6
     */
    gone(filter?: { kind?: 'container' | 'vehicle' | 'element' | 'prisoner'; owner?: string; cls?: string; sector?: string; backup?: string; limit?: number }): Promise<
      { ok: true; rows: ThingHistoryRow[]; more: boolean } | { ok: false; code: string; reason: string; rows: []; more: false }>;
    /** The captures the owner kept as templates in the manager's own database.
     * @since 7.0.6
     */
    templates: {
      /** Every template without its spec, newest first. */
      list(): { ok: true; templates: ThingTemplateInfo[] } | { ok: false; code: string; reason: string; templates: [] };
      /** One template with its spec; `not_found` when there is none. */
      get(id: number): { ok: true; template: ThingTemplateInfo & { spec: ThingSpec } } | { ok: false; code: string; reason: string; template: null };
    };
  };

  /** Put a notification on the manager's bus with `data.plugin` set to your id: admin realtime and other plugins; Discord only for a routed `admin.alert`. A manager type answers `{ ok: false, code: 'core_type' }`, one past the owner's per-minute limit `{ ok: false, code: 'quota_notify' }`. `notify.kind()` adds a kind of your own.
   * @since 5.0.3
   */
  notify: HostNotify;
  /** A row of your own on the Events timeline, stamped with your plugin's id, under the timeline's burst guard and budget.
   * @since 7.0.3
   */
  timeline: {
    /** @since 7.0.3 */
    add(entry: {
      severity?: 'info' | 'warn' | 'critical';
      message: string;
      details?: Record<string, string | number | boolean>;
    }): { ok: boolean; id?: number; code?: string; reason?: string };
    /**
     * The Events timeline as the panel and the management API read it, without the admin trail: the last
     * `hours` (24 by default) or `fromMs`..`toMs`, of the `kinds` asked (all by default), at most `limit`
     * rows (200 by default), newest first. `available: false` with no events when it cannot be read.
     * @since 7.0.3
     */
    list?(opts?: { hours?: number; kinds?: string | string[]; limit?: number; fromMs?: number; toMs?: number }): TimelinePage;
  };
  /** Adjust the player numbers others see; declare `"population:adjust"` so your card names it (see `HostPopulation`).
   * @since 7.0.3
   */
  population: HostPopulation;
  /** Every world fact in one place, each answer saying where it came from in `from` (see `HostWorldState`).
   * @since 7.0.6
   */
  worldState: HostWorldState;
  /** The owner's Field Console site: read it, hear a publish, write a draft (`"fc:layout:write"`) or publish a post
   * (`"fc:posts:write"`); see `HostFieldConsole`.
   * @since 7.0.3
   */
  fieldConsole: HostFieldConsole;

  /** Record an action of yours in the manager's admin audit trail, as `plugin:<your id>`; `details` pass the trail's sanitiser (credential-like keys redacted, 4000 characters). Refusals: `bad_action` (not 1 to 80 printable characters), `capability_refused` (the `audit` word, enforce mode), `quota_audit`.
   * After 7.0.5 `action` may be `{ text, key }`: the English `text` is stored, and Admin activity draws `pl.<your id>.<key>` from your `web.i18n` with `{target}` and the flat `details` filled in (an older manager answers `bad_action`).
   * @since 7.0.3
   */
  audit(action: string | { text: string; key: string }, target?: string | number | null, details?: unknown): { ok: boolean; code?: string };

  /** Timers cleared for you on unload. A delay that is not a number, or a `fn` that is not a function, schedules nothing and returns a no-op `off()`.
   * @since 5.0.3
   */
  schedule: {
    /** @since 5.0.3 */
    every(ms: number, fn: () => void): () => void;
    /** @since 5.0.3 */
    after(ms: number, fn: () => void): () => void;
    /** A job at a clock time in `tz` ("HH:MM", `{ at, days }` or a one-off date), kept across a restart; a missed run inside `window` minutes runs once at start. A refused call warns and returns a no-op.
     * @since 7.0.3
     */
    at(when: string | { at: string | string[]; days?: Array<number | string> } | Date | number, fn: () => unknown, opts?: {
      id?: string;
      tz?: string;
      retry?: number | { times: number; delayMs?: number };
      window?: number;
    }): () => void;
  };

  /**
   * Time windows: "from when to when is this available". One evaluator for every plugin, for a happy
   * hour, a weekend kit, a command that stops overnight or an evening price (two plans, one windowed).
   *
   * **It runs on the SERVER'S WALL CLOCK, not the game's day/night cycle**, and every screen you draw
   * must say so: pass `describe()` straight through. The game's clock has no weekday, runs at a
   * configurable multiplier and cannot be read while the server is stopped.
   *
   * A schedule is an ARRAY of windows, open when ANY is open; **an empty array is always open**, so a
   * config with no `windows` key behaves as it did. `from` later than `to` crosses midnight and belongs
   * to **the day it starts** (`{ days: [5], from: '22:00', to: '02:00' }` is Friday night and NOT open
   * at 01:00 on Friday); `from` equal to `to` is REFUSED rather than guessed.
   *
   * Added in manager 5.3.0. Feature-detect it (`host.time && host.time.isOpen`); on an older manager
   * treat a configured window as closed, so a happy-hour price cannot quietly run all day.
   */
  /**
   * Languages: what each player reads, the server's default, and your plugin's own words.
   * Feature-detect it: `if (host.i18n)`.
   * @since 5.56.0
   */
  i18n?: {
    /** `[{ code, name }]` — every language a player may choose.
     * @since 5.56.0
     */
    languages(): { code: string; name: string }[];
    /** The server's default for player text (`Game.Language`, else the Discord bot's language).
     * @since 5.56.0
     */
    serverLang(): string;
    /** The Discord bot's language (Settings → Discord), for a text a plugin posts to Discord; `'en'` when unset. Feature-test it.
     * @since the release after 7.0.6
     */
    botLang?(): string;
    /** The language one player reads; the server's when they chose none.
     * @since 5.56.0
     */
    playerLang(steamId: string): string;
    /** Store a player's language (`null` = server default).
     * @since 5.56.0
     */
    setPlayerLang(steamId: string, lang: string | null): { ok: boolean; lang?: string; reason?: string };
    /** The variant for one language, or the base text.
     * @since 5.56.0
     */
    pick(loc: LocText, lang: string): string;
    /** `{name}` placeholders, and `[ optional segments ]` dropped when a placeholder inside is empty.
     * @since 5.56.0
     */
    fill(text: string, vars?: Record<string, any>): string;
    /** `pick`, then `fill`.
     * @since 5.56.0
     */
    render(loc: LocText, lang: string, vars?: Record<string, any>): string;
    /**
     * A string from your plugin's own `web/i18n/<lang>.json` (keys `pl.<id>.*`), with the English
     * fallback, in `lang` (default: the server's language).
     * @since 5.56.0
     */
    t(key: string, fallback?: string, lang?: string, vars?: Record<string, any>): string;
  };
  /** @since 5.4.0 */
  time: {
    /** Open right now? `why` is a sentence you can show a player verbatim.
     * @since 5.4.0
     */
    isOpen(schedule: TimeWindow[] | TimeWindow | null, at?: Date): {
      open: boolean;
      /** Why, in words — "open now — Fri 22:00–02:00…" or "available Mon–Fri 20:00–22:00 … in 2h". */
      why: string;
      opensInMinutes: number | null;
      closesInMinutes: number | null;
      /** Windows that could not be read. An unreadable window is treated as CLOSED. */
      invalid: string[];
    };
    /** Call before saving. `errors` name the problem in words an owner can act on.
     * @since 5.4.0
     */
    validate(schedule: TimeWindow[] | TimeWindow | null): { ok: boolean; errors: string[] };
    /** The one sentence a screen shows. Render THIS; do not compose your own.
     * @since 5.4.0
     */
    describe(schedule: TimeWindow[] | TimeWindow | null): string;
    /** What the manager's own clock says right now.
     * @since 5.4.0
     */
    now(tz?: string): { unix: number; weekday: number; minutes: number; hhmm: string; tz: string | null; offset: string | null; label: string } | null;
    /** `{ tz, offset, label }` for a zone, or for this machine when `tz` is omitted.
     * @since 5.4.0
     */
    zone(tz?: string): { tz: string | null; offset: string | null; label: string };
  };

  /**
   * `routes.*` → /api/plugin-host/<id>/… (admin panel). `routes.public.*` → /api/plugin-public/<id>/…,
   * anonymous; `req.visitor` is the signed-in visitor or null. `routes.player.*` → the same mount,
   * answering 401 `{ error: 'login_required', reason }` unless a Field Console visitor (or an admin)
   * is signed in; `req.visitor` is then always set.
   *
   * On `routes.*` (the admin mount) `req.admin` is `{ id, name }` for the signed-in panel admin
   * making the request and `null` otherwise; see `RouteAdmin`. On the public and player mounts it
   * is always `null`: an admin browsing the site is `req.visitor.admin` there.
   * @since 5.0.3
   */
  routes: RouteApi & { public: RouteApi; /** @since 5.53.0 */ player: RouteApi };

  /** @since 5.0.3 */
  realtime: { toAdmins(event: string, payload: any): void };

  /** Read-only. Plugins cannot enable, disable or fake Premium.
   * @since 5.0.3
   */
  premium: { active(): boolean };

  /** The game's folders are read on each access, `null` while missing, and absent on an older manager.
   * @since 5.0.3
   */
  paths: {
    /** @since 5.0.3 */
    root: string;
    /** @since 5.0.3 */
    serverDir: string;
    /** @since 5.0.3 */
    appRoot: string;
    /** @since 7.0.3 */
    savedDir?: string | null;
    /** @since 7.0.3 */
    demosDir?: string | null;
    /** @since 7.0.3 */
    logsDir?: string | null;
    /** @since 7.0.3 */
    ue4ssModsDir?: string | null;
  };

  /** The game-log lines the manager's feeds already parsed, so you never read a log twice. Only an
   * `active(kind)` is delivered; a login line has no IP address. Needs no capability.
   * @since 7.0.3
   */
  gameLog: {
    /** @since 7.0.3 */
    kinds(): string[];
    /** @since 7.0.3 */
    active(kind: string): boolean;
    /** @since 7.0.3 */
    on(kind: string, handler: (line: GameLogLine) => void): () => void;
    /** @since 7.0.3 */
    read(kind: string, opts?: {
      since?: number | Date;
      sinceStart?: boolean;
      max?: number;
      cursor?: GameLogCursor | null;
    }): Promise<GameLogPage>;
  };

  /** Your manifest's `permissions`. `has(req | adminId, id)`; `guard(id, handler?)` answers 403 to the rest.
   * `id` may also be a manager permission (`players.view`) on a manager that has roles.
   * @since 7.0.3
   */
  permissions: {
    /** @since 7.0.3 */
    list(): Array<{ id: string; key: string; label: string; labelKey: string }>;
    /** @since 7.0.3 */
    has(who: any, permId: string): boolean;
    /** @since 7.0.3 */
    guard(permId: string, handler?: (req: any, res: any, next?: any) => any): (req: any, res: any, next?: any) => any;
  };

  /** Your plugin's own UE4SS mod, copied from a folder inside your plugin. Needs `"ue4ss:mods"`; install, remove and
   * enabled need the server stopped. A folder you did not place or adopt is refused (`not-ours`). Nothing throws.
   * @since 7.0.3
   */
  ue4ss: {
    /** @since 7.0.3 */
    install(modName: string, sourceDir: string): Ue4ssResult;
    /** @since 7.0.3 */
    remove(modName: string): Ue4ssResult;
    /** @since 7.0.3 */
    enabled(modName: string, on?: boolean): Ue4ssResult | boolean | null;
    /** @since 7.0.3 */
    list(): Array<{ name: string; dir: string; present: boolean; enabled: boolean | null }>;
    /** Claim a mod folder an older version of your plugin copied in by hand, so the calls above treat it as yours.
     * `marker` is a file inside the folder that must be there and, with `contains`, hold that text; the bridge's and
     * UE4SS's own folders are refused (`reserved`). Only the manager's record changes. Feature-test it.
     * @since the release after 7.0.6
     */
    adopt?(modName: string, opts: { marker: string; contains?: string }): Ue4ssResult & { adopted?: boolean };
    /** Write one file (at most 1 MiB) inside your own mod folder, a count or a setting the mod reads, at any time,
     * the server running or not. Written atomically and only when the bytes differ (`changed`). Feature-test it.
     * @since the release after 7.0.6
     */
    writeFile?(modName: string, file: string, data: string | Uint8Array): Ue4ssResult & { file?: string; changed?: boolean };
  };

  /** Dashboard tiles the manager draws under your plugin's name: 3 tiles and 2 ready rows each, 24 tiles in all, 20 calls in 10 s; a refusal is `{ ok: false, code }`. Display, so no capability. */ /** @since 7.0.3 */ dashboard: { set(id: string, tile: { label: string; labelKey?: string; value: number | string; severity?: 'ok' | 'info' | 'warn' | 'bad'; href?: string }): { ok: boolean; code?: string; reason?: string }; clear(id?: string): { ok: true }; ready(id: string, row: { label: string; labelKey?: string; done?: boolean; hint?: string; href?: string } | null): { ok: boolean; code?: string; reason?: string } };
  /** Offer a named API to other plugins (`"services"`): `version` defaults to 1.0.0 and a name another plugin holds is refused (`taken`). `consume` gives a live handle inside `range` (`^1`, `~1.2`, `>=1 <2`) or null, and it throws `service_gone` while the provider is away. `withdraw` takes a service back and `service:gone` tells its consumers. A throw inside a service counts on the provider's card.
   * @since 5.0.3
   */
  provide(name: string, api: any, opts?: { version?: string }): { ok: boolean; code?: string; reason?: string; name?: string; version?: string };
  /** @since 5.0.3 */
  consume<T = any>(name: string, opts?: { range?: string }): T | null;
  /** @since 7.0.3 */
  withdraw(name: string): boolean;
  /** @since 5.0.3 */
  onUnload(fn: () => void): void;
}

// The types `Host` names for `host.discord` roles and feeds, `host.notify`, `host.population` and `host.chat`.
/** Members of `host.discord` declared in this file. */
export interface HostDiscordData {
  /** Give, take or test one role of one member of the owner's Discord server; needs `"discord:roles"`. Refused with a `code`:
   * a role at or above the bot's own, @everyone, a managed role, no member, no bot. Audited, naming you; 30 per minute.
   * @since 7.0.3
   */
  roles: {
    add(userId: string, roleId: string, opts?: { reason?: string }): Promise<RoleResult>;
    remove(userId: string, roleId: string, opts?: { reason?: string }): Promise<RoleResult>;
    has(userId: string, roleId: string): Promise<boolean | { ok: false; code: string; reason: string }>;
  };
  /** Mark players with a flag of your own (stored as `"<plugin>:<name>"`); the owner's role rewards (Settings, Discord,
   * Role rewards) can give a Discord role to every linked member a flag names. No capability needed: you never touch a role.
   * Refused with a `code`: bad_steam_id, bad_name, store_failed, rate_limited (120 per minute).
   * @since the release after 7.0.6
   */
  rewards: {
    flag(steamId: string, name: string, on?: boolean): RewardFlagResult;
    flagged(name: string): string[];
  };
  /** A Discord feed of your own, listed under Settings, Discord, Plugin feeds with a channel picker; needs `"discord:feeds"`.
   * It posts nothing until the owner picks a channel. At most 10 feeds per plugin and 20 sends per feed per minute.
   * Refused with a `code`: bad_id, bad_label, too_many.
   * @since 7.0.3
   */
  feed(spec: DiscordFeedSpec): DiscordFeedResult;
}

/** `host.discord.rewards.flag`: `changed: false` when the flag already was as asked. */
export type RewardFlagResult =
  | { ok: true; flag: string; steamId: string; on: boolean; changed: boolean }
  | { ok: false; code: string; reason: string };

/** `id`: 1-40 of letters, digits, `_ -`, kept as a config key. `label` and `describe` are what the owner reads. */
export interface DiscordFeedSpec {
  id: string;
  label: string;
  describe?: string;
}

/** `send()` answers `off` until a channel is picked, `gone` once the plugin is unloaded, or bot_off, no_channel, send_failed. */
export type DiscordFeedResult =
  | ({ ok: true; id: string; channel(): string | null; send(payload: string | Record<string, any> | DiscordFeedMessage): Promise<DiscordFeedSent> } & DiscordFeedButtons)
  | { ok: false; code: string; reason: string };

/** One button: `id` is 1-40 of letters, digits, `_ -`; `state` up to 40 of letters, digits, `_ . -`, handed back on a press.
 * The custom id is `<plugin id>:<id>[:<state>]`, at most 100 characters. `label` at most 80; a label or an emoji is needed. */
export interface DiscordFeedButton {
  id: string;
  label?: string;
  style?: 'primary' | 'secondary' | 'success' | 'danger';
  emoji?: string | { id?: string; name?: string; animated?: boolean };
  disabled?: boolean;
  state?: string;
}

/** `buttons` is a flat list (cut into rows of 5, at most 25) or a list of at most 5 rows of at most 5.
 * Refused with a `code`: too_many_buttons, too_many_rows, row_too_long, label_too_long, custom_id_too_long, duplicate_button,
 * bad_button, bad_button_id, bad_state, bad_label, bad_style, bad_buttons, bad_payload. */
export interface DiscordFeedMessage {
  text?: string;
  embed?: any;
  embeds?: any[];
  buttons?: DiscordFeedButton[] | DiscordFeedButton[][];
  /** Select menus, each on a row of its own below the buttons; buttons and selects share the 5 rows. Newer managers only:
   * test `typeof feed.onSelect === 'function'`. Refused with a `code`: too_many_rows, no_options, too_many_options,
   * option_too_long, placeholder_too_long, duplicate_option, duplicate_select, bad_min_max, bad_option, bad_select,
   * bad_select_id, bad_selects. */
  selects?: DiscordFeedSelect[];
}

/** One select menu: `id` and `state` as for a button (the custom id is `<plugin id>:<id>[:<state>]`). 1-25 options,
 * value, label and description at most 100 each, placeholder at most 150; `min` 0-25 and `max` 1-25 (both default 1). */
export interface DiscordFeedSelect {
  id: string;
  state?: string;
  placeholder?: string;
  min?: number;
  max?: number;
  disabled?: boolean;
  options: { value: string; label: string; description?: string; emoji?: string | { id?: string; name?: string; animated?: boolean }; default?: boolean }[];
}

/** `id` is the Discord message id, for `edit()` and `remove()`. */
export type DiscordFeedSent = { ok: true; id: string | null } | { ok: false; code: string; reason: string };

/** Members of a feed for its buttons and its own messages; they share the feed's 20 per minute and answer `off` alike.
 */
export interface DiscordFeedButtons {
  /** Replace the text, embed, buttons or selects of a message this plugin sent; naming either replaces every component
   * (`buttons: []` takes them off). Another message: not_mine. */
  edit(messageId: string, payload: DiscordFeedMessage | string | Record<string, any>): Promise<DiscordFeedSent>;
  /** Delete a message this plugin sent; refused with not_mine, no_message, bad_message, remove_failed. */
  remove(messageId: string): Promise<DiscordFeedSent>;
  /** Whether a message this plugin sent is still there, one id per call; refused with not_mine, bad_message, off, rate_limited. */
  exists(messageId: string): Promise<{ ok: true; id: string; exists: boolean } | { ok: false; code: string; reason: string }>;
  /** Handle a press of one of this plugin's buttons, also on a message posted before a restart. Acknowledge it
   * (`i.reply`, `i.update`, `i.deferUpdate`) within 3 seconds: the host does not. Returns an unsubscribe function,
   * or `{ ok: false, code: 'bad_button_id' }`. */
  onButton(buttonId: string, fn: (i: any, ctx: { buttonId: string; state: string | null; messageId: string | null }) => any): (() => void) | { ok: false; code: string; reason: string };
  /** Handle a choice in one of this plugin's select menus: one a feed sent, or any menu whose custom id is
   * `<plugin id>:<id>[:<state>]` (an ephemeral reply's too), also after a restart. Acknowledge it within 3 seconds as
   * for a button. A throw is recorded against the plugin. Newer managers only: test `typeof feed.onSelect === 'function'`. */
  onSelect?(selectId: string, fn: (i: any, ctx: { selectId: string; state: string | null; values: string[]; messageId: string | null }) => any): (() => void) | { ok: false; code: string; reason: string };
}

/** `host.notify`: call it with a type of your own (a manager type answers `core_type`), or register a kind of yours with `kind()`. */
export interface HostNotify {
  (type: string, data?: Record<string, any>): { ok: boolean; code?: string };
  /** A notification kind of your own, listed under Plugins in Settings, Notifications, where the owner routes or mutes it;
   * needs `"notify:kinds"`. The embed is the manager's, with your plugin's name as its author. Discord only, never game chat.
   * At most 20 kinds per plugin and 30 sends per kind per minute. Refused with a `code`: bad_id, bad_title, bad_route, bad_key, too_many.
   * The title and description are looked up in your own locale files: the panel shows them in the admin's language, the
   * Discord embed in the bot's language, and `title` / `describe` are the English fallback.
   * @since 7.0.3
   */
  kind(spec: NotifyKindSpec): NotifyKindResult;
}

/** `id`: 1-40 of letters, digits, `_ . -`. `color`: a number, `#rrggbb` or a colour name. `defaultRoute` until the owner chooses.
 * Without `titleKey` / `describeKey` the keys are `pl.<your id>.notify.<kind id>.title` and `.describe`. */
export interface NotifyKindSpec {
  id: string;
  title: string;
  color?: number | string;
  defaultRoute?: 'admin' | 'players' | 'both' | 'off';
  describe?: string;
  /** A key of your own locale files for the title, `pl.<your id>.…`; another prefix is refused `bad_key`. */
  titleKey?: string;
  /** The same for the description. `descriptionKey` is accepted as another name for it. */
  describeKey?: string;
  descriptionKey?: string;
}

/** `type` is `plugin.<your id>.<kind id>`; `send()` answers `gone` once the plugin is unloaded. */
export type NotifyKindResult =
  | { ok: true; type: string; send(data: string | { description?: string; fields?: { name: string; value: any; inline?: boolean }[] }): { ok: boolean; code?: string; reason?: string } }
  | { ok: false; code: string; reason: string };

/** `host.population`: one adjustment per plugin, applied inside the manager's own reads, with no mark on any view.
 * `clear()` drops it now; `current()` reads it back, or null once it expired or the plugin was disabled. */
export interface HostPopulation {
  /** Replace your adjustment: `online` (-1000..1000), up to 200 `players`, 50 `kills` (`at` in epoch ms, the last day), `{ name, value }`
   * rows on up to 20 manager `boards`, for `ttlMs` (60 s to 24 h, default 10 min); it stops when the plugin is disabled.
   * Refused with a `code`: rate_limited (60 a minute), bad_online, bad_players, bad_kills, bad_boards, bad_ttl.
   * @since 7.0.3
   */
  adjust(spec: PopulationSpec): { ok: true; until: number } | { ok: false; code: string; reason: string };
  /** @since 7.0.3 */
  clear(): { ok: true; cleared: boolean };
  /** @since 7.0.3 */
  current(): Record<string, any> | null;
}

/** Where an answer came from: `live` the running game through the bridge, `save` SCUM.db, `live+save` a merge
 * whose records each carry their own `from`. */
export type WorldStateFrom = 'live' | 'save' | 'live+save';

/** One world-state category: its name, what it holds, where it is read from and, for a live one, the bridge read. */
export interface WorldStateCategory { name: string; label: string; from: WorldStateFrom; module?: string; query?: string; store?: boolean; /** a category that names one thing takes this id in `list(category, id)` */ param?: 'steamId' | 'entityId' | 'id' }

/** A live category's answer, or the module's own refusal (`code`, `reason`); `at` is when it was read (ms). */
export type WorldStateLive =
  | { ok: true; category: string; from: 'live'; module: string; query: string; at: number; data: any }
  | { ok: false; category: string; from?: 'live'; module?: string; query?: string; code: string; reason: string };

/** `host.worldState`: reads only, live from the bridge where it answers and from the save where it cannot. */
export interface HostWorldState {
  /** Every category, in order (`players`, `vehicles`, `doors`, `ambient`, `economy`, `coverage` and the rest).
   * @since 7.0.6
   */
  categories(): WorldStateCategory[];
  /** One live category; a category with a `param` (player, inventory, body, skills, container, vehicle, squad…) names one
   * thing by `id`. `unknown_category`, `not_live` (use its own method), `bad_id` or the module's refusal when it cannot answer.
   * @since 7.0.6
   */
  list(category: string, id?: string): Promise<WorldStateLive>;
  /** Every saved vehicle, live where the bridge pairs it and from the save where it cannot; each record has `from` and `at`.
   * @since 7.0.6
   */
  vehicles(): Promise<{ ok: boolean; from: 'live+save'; records?: Array<{ id: number; code: string | null; name: string | null; x: number; y: number; z: number; from: 'live' | 'save'; at: number | null } & Record<string, any>>; counts?: Record<string, number>; savedAt?: number | null; reason?: string }>;
  /** The bases' save-only readings: every flag's expansion kits and overtake, every base chest's acquisition timer,
   * the BCU lock registry (`bcuLocks`) and every painted part of a base element (`elementColors`; colour and pattern
   * are the save's own integers).
   * @since 7.0.6
   */
  bases(): { ok: boolean; from: 'save'; savedAt?: number | null; reason?: string;
    bcuLocks?: Array<{ entityId: number; flagElementId: number | null; baseId: number | null; profileId: number | null; serverProfileId: number | null }>;
    elementColors?: Array<{ elementId: number; baseId: number | null; part: number; color: number; pattern: number }> } & Record<string, any>;
  /** The save's loot spawners in keyset pages (`after` an id, `limit` 1000 by default, 5000 at most; `bad_after` or
   * `bad_limit` otherwise). Pass `next` as `after` until it is null; the first page also carries `total` and
   * `expirations`, an examined spawned item's per-player expiry.
   * @since 7.0.6
   */
  lootSpawners(opts?: { after?: number; limit?: number }): { ok: boolean; from: 'save'; savedAt?: number | null; code?: string; reason?: string;
    spawners?: Array<{ id: number; name: string; evaluations: number; evaluatedAt: number }>; next?: number | null; total?: number;
    expirations?: Array<{ item: string; steamId: string | null; expiresAt: number }> };
  /** One character's save-only readings (body simulation, digestion, appearance, immunities, wallet, quests); `bad_steam_id` for anything but 17 digits.
   * @since 7.0.6
   */
  prisoner(steamId: string): { ok: boolean; from: 'save'; savedAt?: number | null; code?: string; reason?: string } & Record<string, any>;
  /** One player both ways: `live` while he is on (the layer's record), `save` his saved character; each half stands alone.
   * @since 7.0.6
   */
  player(steamId: string): Promise<{ ok: boolean; steamId?: string; live?: { ok: boolean; from: 'live'; at?: number; data?: any; code?: string; reason?: string }; save?: Record<string, any>; code?: string; reason?: string }>;
  /** Everything the layer holds within `radius` cm (1 to 100000) of `center`, nearest first: three dimensions when the
   * centre has a `z`, across the ground otherwise. `bad_center`, `bad_radius` or `unknown_category` when it cannot ask.
   * @since 7.0.6
   */
  near(center: WorldLocation | { x: number; y: number; z?: number }, radius: number, opts?: { categories?: WorldStateNearCategory[] }): Promise<WorldStateNear>;
  /** The layer's changes as they happen, through one bridge subscription every plugin shares; closed with this
   * plugin's unload or `off()`. Each thing keeps its newest state in a queue of `maxQueue` (default 1000, 10 to 10000);
   * a listener slower than the world is sent `dropped` with the count, never a backlog; a `status` or `gap` notice is
   * never the one let go. Right after a game start the world arrives in a burst: read `list()` first for all of it.
   * Declares `wstate` read; a `detail` part also needs its lending module's read (`effects`: medical, the rest but
   * `inventory`: live), and is cut under enforce without it.
   * @since 7.0.6
   */
  on(types: WorldStateEventType | WorldStateEventType[] | '*', fn: (e: WorldStateEvent) => void | Promise<void>,
    opts?: { categories?: string[]; maxQueue?: number }): WorldStateListener;
  /** One online player's changes, worked out of the same stream: skills, money, conditions, knockout and zone. The first
   * reading of a player is the baseline and sends nothing. While it listens for skills, money or conditions it keeps
   * the bridge watching each online player (`watch: false` leaves that to somebody else). Declares `wstate` read; a
   * `detail` part also needs its lending module's read (`effects`: medical, the rest but `inventory`: live).
   * @since 7.0.6
   */
  onPlayer(types: WorldStatePlayerEventType | WorldStatePlayerEventType[] | '*', fn: (e: WorldStatePlayerEvent) => void | Promise<void>,
    opts?: { players?: string[]; watch?: boolean; maxQueue?: number }): WorldStatePlayerListener;
  /** Every group `onField` can follow, with where it is read, which module it needs, its switch and its steps.
   * @since 7.0.6
   */
  fields(): WorldStateFieldGroup[];
  /** Any reading of a player or of the world as a change stream: a field (`vitals.health`), a group (`vitals` or
   * `vitals.*`), a list or `'*'`. A value is sent once it moves past its step (`fields()` rules, or `opts.step`), at
   * most once per `minIntervalMs` per player and field (1000; a held value is sent when the time is up). The first
   * reading is the baseline unless `initial`. A source is read only while somebody listens: a lent part is followed on
   * the bridge for every online player, the save is compared each time the game writes it, a module is asked on its
   * cadence. Declares `wstate` read; each group also needs its module's read: a named group without it is refused
   * (`capability_refused`, the reason names the module), `'*'` keeps the readable groups and `stats().withheld` names
   * the rest. `bad_field` for a name nothing answers.
   * @since 7.0.6
   */
  onField(fields: string | string[], fn: (e: WorldStateFieldEvent) => void | Promise<void>,
    opts?: { players?: string[]; step?: Record<string, number | WorldStateFieldRule>; minIntervalMs?: number; initial?: boolean }): WorldStateFieldListener;
  /** Changes only the save records, worked out each time the game writes the save (a stat every 30 s while somebody
   * listens; the first reading is the baseline): a base chest's acquisition, a flag overtake, a player's fish catches,
   * immunities, bank cards and balances, garden slots, survival counters, flag expansion kits, quest progress, rain
   * collectors, bait feeders, loot spawners, encounter zones, chest owners and names, item health and power.
   * `bad_type` for an unknown type.
   * @since 7.0.6
   */
  onSave(types: WorldStateSaveEventType | WorldStateSaveEventType[] | null, fn: (e: WorldStateSaveEvent) => void | Promise<void>):
    { ok: boolean; code?: string; reason?: string; off(): void; stats(): { types: string[]; sent: number; savedAt: number | null } | null };
  /** Raids and barricades as they happen, pushed by the bridge's `raid` and `fortifications` streams (one subscription
   * each for every plugin). Needs the `raid` or `fortifications` module read. `bad_type` for an unknown type.
   * @since 7.0.6
   */
  onBase(types: WorldStateBaseEventType | WorldStateBaseEventType[] | '*', fn: (e: WorldStateBaseEvent) => void | Promise<void>):
    { ok: boolean; code?: string; reason?: string; off(): void; stats(): { delivered: number; closed: boolean; streams: string[] } | null };
  /** The bridge stream records the manager kept (the owner's `dataRetention.bridgeStreams`, by default the event
   * streams and no player frames; 14 days or 200 MB), oldest first and across bridge restarts, one page at a time
   * (also cut near 8 MB): pass `next` as `after`. Only the streams of modules this plugin may read, and a player's
   * detail parts only where it may read the lending module (`effects`: medical, `inventory`: wstate, the rest: live).
   * @since 7.0.6
   */
  history(opts?: { stream?: string; instance?: string; from?: number; to?: number; after?: number; limit?: number }): {
    ok: boolean; from: 'store'; code?: string; reason?: string;
    records?: Array<{ id: number; instance: string; stream: string; seq: number; at: number; module: string | null; data: unknown }>;
    next?: number | null;
    /** On the first page only: each bridge run kept. */
    runs?: Array<{ instance: string; streams: string[]; records: number; first: number; last: number }>;
  };
}

export type WorldStateBaseEventType = 'raid' | 'fortification';

export type WorldStateBaseEvent =
  /** A raid on a base `started` (its first hit), an element was `destroyed` in it, or it `ended` after its quiet
   * window. The counts and `damage` are the raid's so far; `location` is where its latest hit landed. */
  | { type: 'raid'; action: 'started' | 'destroyed' | 'ended'; baseId: number | null; hits: number | null; destroyed: number | null;
      damage: number | null; durationMs: number | null; location: { x: number; y: number; z: number | null } | null;
      elementId: number | null; declared: boolean; seq: number; at: number }
  /** A barricade was added (`addMany` for an opening announced at once, which the game does for every saved one at a
   * start), updated, destroyed or all removed. `opening` is the owning base element's position. */
  | { type: 'fortification'; action: 'add' | 'addMany' | 'update' | 'destroy' | 'removeAll'; location: { x: number; y: number; z: number | null } | null;
      opening: { x: number; y: number; z: number | null } | null; health: number | null; ownerProfileId: number | null; seq: number; at: number }
  /** The stream answers (`available`) or not, with the bridge's reason. */
  | { type: 'status'; stream: WorldStateBaseEventType; available: boolean; reason: string | null; at: number }
  /** Numbers the bridge no longer holds were skipped. */
  | { type: 'gap'; stream: WorldStateBaseEventType; from: number; to: number; reason: string; at: number };

export type WorldStateSaveEventType = 'chestAcquisition' | 'overtake' | 'fishing' | 'immunity' | 'bankCard' | 'balance'
  | 'garden' | 'stat' | 'flagExpansion' | 'quest' | 'rainCollector' | 'baitFeeder' | 'lootSpawner' | 'encounterZone'
  | 'chest' | 'itemHealth' | 'power';

export type WorldStateSaveEvent = { from: 'save'; savedAt: number; at: number; seq: number } & (
  /** A base chest's change of owner began (`started`) or is no longer in the save (`ended`). */
  | { type: 'chestAcquisition'; action: 'started' | 'ended'; baseId: number; entityId: number; code: string | null; owningProfileId: number | null; startedAt: string | null }
  /** A flag overtake began or ended; `endsAt` is the save's own value. */
  | { type: 'overtake'; action: 'started' | 'ended'; elementId: number; baseId: number | null; overtakerProfileId: number; endsAt: any }
  /** A player's counter for one species rose (`delta` fish since the last save write). */
  | { type: 'fishing'; steamId: string; species: string; caught: number; delta: number }
  /** A disease immunity appeared in or left a player's save. */
  | { type: 'immunity'; action: 'gained' | 'lost'; steamId: string; disease: string }
  /** A bank card was added or removed, a wrong PIN was entered, or the card was blocked. The PIN is never read. */
  | { type: 'bankCard'; action: 'added' | 'removed' | 'wrongPin' | 'blocked' | 'pinsReset'; steamId: string; cardEntityId: number; kind: string; wrongPinsLeft: number }
  /** An account balance moved, for any cause; `currency` is the save's integer. */
  | { type: 'balance'; steamId: string; currency: number; balance: number; delta: number }
  /** A garden slot was planted, grew a stage, died or was cleared. */
  | { type: 'garden'; action: 'planted' | 'stage' | 'died' | 'cleared'; gardenId: number; slot: { x: number; y: number }; species: string | null; stage: number; fromStage?: number; planterSteamId: string | null }
  /** A survival counter rose (`stat` is the save's column, e.g. `times_caught_by_shark`). */
  | { type: 'stat'; steamId: string; stat: string; value: number; delta: number }
  /** A flag's expansion kits changed. */
  | { type: 'flagExpansion'; elementId: number; baseId: number | null; expandedElements: number; fromExpandedElements: number }
  /** A player finished more quests for a quest giver, or his tier there changed. */
  | { type: 'quest'; steamId: string; npc: string; sector: string; tier: number; completed: number; delta: number }
  /** Somebody drew water from a rain collector (only a fall is sent). */
  | { type: 'rainCollector'; action: 'drawn'; id: number; amount: number; max: number; delta: number }
  /** An animal bait feeder was placed, removed or changed state (the save's integer). */
  | { type: 'baitFeeder'; action: 'placed' | 'state' | 'removed'; entityId: number; state: number; fromState?: number }
  /** A loot spawner rolled its loot again (read only while somebody listens: about 166,000 rows). */
  | { type: 'lootSpawner'; id: number; name: string; evaluations: number; delta: number; evaluatedAt: number }
  /** An encounter zone's cooldown started (an encounter spawned there) or ended. */
  | { type: 'encounterZone'; action: 'started' | 'ended'; id: number; subZone: number; cooldown: number; location: { x: number; y: number; z: number } }
  /** A storage container's (a chest, a fridge) owner changed or it was renamed (one in both readings). */
  | { type: 'chest'; action: 'owner' | 'renamed'; entityId: number; code: string | null; ownerProfileId?: number | null; fromOwnerProfileId?: number | null; name?: string | null; fromName?: string | null }
  /** An item's saved health moved (reads every item: ask for it only when you need it). */
  | { type: 'itemHealth'; entityId: number; code: string | null; health: number; maxHealth: number; delta: number }
  /** A generator, a consumer, a fuel container or a battery switched on or off. */
  | { type: 'power'; action: 'on' | 'off'; entityId: number; code: string | null; component: string });

export type WorldStatePlayerEventType = 'skills' | 'money' | 'fame' | 'conditions' | 'knockout' | 'zone';

export type WorldStatePlayerEvent =
  /** A skill's level or experience moved; `from` null for a skill the player did not have. */
  | { type: 'skills'; steamId: string; at: number; seq: number;
      changes: Array<{ skill: string; from: { level: string; xp?: number } | null; to: { level: string; xp?: number } }> }
  /** A balance moved: `money`, `gold`, `bloodTrial` (the game's own fields), with the difference. */
  | { type: 'money'; steamId: string; at: number; seq: number; changes: Array<{ field: string; from: number; to: number; delta: number }> }
  /** Fame moved: `fame`, `fameLevel`, `fameRounded` (what the HUD shows), `fameMultiplier`, with the difference. */
  | { type: 'fame'; steamId: string; at: number; seq: number; changes: Array<{ field: string; from: number; to: number; delta: number }> }
  /** A condition came, went, changed state or reached another whole stage of severity (a creep inside one is not sent). */
  | { type: 'conditions'; steamId: string; at: number; seq: number;
      added: WorldStateCondition[]; removed: WorldStateCondition[];
      changed: Array<WorldStateCondition & { fromState?: string; fromSeverity?: number }> }
  /** The player fell unconscious (`down` true) or came to (`down` false); `alive` false when he died. */
  | { type: 'knockout'; steamId: string; at: number; seq: number; down: boolean; alive: boolean | null }
  /** The player walked into (`entered`) or out of (`left`) a zone. `kind` `custom`: one of the save's custom zones (the
   * trader safe zones are among them), `zoneId` its save row id. `radiation`: a radiation area, `zoneId` its index,
   * `zoneName` `radiation:<index>`. `border`: the map border box (`zoneName` `border`); leaving it is `left`. */
  | { type: 'zone'; steamId: string; at: number; seq: number; action: 'entered' | 'left'; kind: 'custom' | 'radiation' | 'border'; zoneId: number | null; zoneName: string;
      configName: string | null; location: { x: number; y: number; z: number | null } }
  | { type: 'status'; available: boolean; reason: string | null; at: number }
  | { type: 'gap'; from: number; to: number; reason: string; at: number }
  | { type: 'dropped'; count: number; reason: string; at: number };

export interface WorldStateCondition { name: string; state?: string; severity?: number; severityMax?: number }

/** How a change is judged: `step` an absolute step, `rel` a share of the last sent value, `members`/`member` an object
 * judged member by member; no rule means any change. */
export interface WorldStateFieldRule { step?: number; rel?: number; unit?: string; members?: Record<string, WorldStateFieldRule>; member?: WorldStateFieldRule }

export interface WorldStateFieldGroup {
  group: string; scope: 'player' | 'world'; source: 'part' | 'record' | 'save' | 'world' | 'query'; module: string | null;
  /** The wstate switch that holds it: vitals, body, state, progress, save or world; null when always on. */
  family: string | null; everyMs: number | null; open: boolean; keys: string[] | null; rules: Record<string, WorldStateFieldRule>;
}

export type WorldStateFieldEvent =
  /** A value moved past its step. `from` is the last value sent (null for one that was not there); `delta` for numbers. */
  | { type: 'field'; field: string; group: string; key: string; scope: 'player' | 'world'; steamId: string | null;
      from: unknown; to: unknown; delta?: number; unit?: string; source: 'live' | 'save'; at: number; seq: number }
  /** What the bridge follows: `mode` follow (or watch on an older bridge, refused when it cannot), each switch, each part. */
  | { type: 'status'; mode: 'follow' | 'watch' | 'refused' | null; families: Record<string, boolean> | null;
      parts: Record<string, string>; queries: Record<string, string>; at: number };

export interface WorldStateFieldListener {
  ok: boolean; code?: string; reason?: string; off(): void;
  /** On a refusal for a group's module: each group left out, with the module it needs. */
  withheld?: { group: string; module: string; reason: string }[];
  /** `stalls`: handlers over 30 s; `rejected`: async handlers that rejected; `withheld`: groups `'*'` left out. */
  stats(): { fields: string[]; players: number; streams: number; held: number; sent: number; dropped: number;
    stalls: number; rejected: number; withheld: { group: string; module: string }[];
    mode: string | null; families: Record<string, boolean> | null; parts: Record<string, string> } | null;
}

export interface WorldStatePlayerListener extends WorldStateListener {
  stats(): { queued: number; delivered: number; dropped: number; closed: boolean; stream: { available: boolean | null; reason: string | null };
    players: number; sent: number; watching: boolean } | null;
}

/** One position shape across the layer: the game's centimetres, `z` null where the payload has no height. Added as
 * `location` beside a record's own fields (flat `x`/`y`/`z`, `position`, `at`), never in their place. */
export interface WorldLocation { x: number; y: number; z: number | null }

/** The layer's snapshot categories, the two area reads (`locks`: locked doors, `fortifications`: a sphere, needs `z`)
 * and `resources`: stations placed by the save (`from: 'save'`), with the live reading as `live` where the bridge has
 * seen the station (`from: 'live+save'`). */
export type WorldStateNearCategory = 'players' | 'vehicles' | 'creatures' | 'sentries' | 'drones' | 'doors' | 'containers' | 'items'
  | 'traps' | 'drops' | 'events' | 'bases' | 'locks' | 'fortifications' | 'resources';

export type WorldStateNear =
  | { ok: true; from: 'live' | 'live+save'; at: number; center: WorldLocation; radius: number;
      records: Array<{ category: string; from: 'live' | 'save' | 'live+save'; distance: number; location: WorldLocation; live?: Record<string, any> } & Record<string, any>>;
      /** A category that could not answer, with the module's own refusal. */
      skipped: Record<string, { code: string; reason: string }>;
      /** Records the reads returned with no position (not shown). */
      withoutPosition: number }
  | { ok: false; code: string; reason: string };

export type WorldStateEventType = 'change' | 'gone' | 'gap' | 'status';

export type WorldStateEvent =
  | { type: 'change'; category: string; id: string; seq: number; at: number; key: boolean; record: { location?: WorldLocation } & Record<string, any> }
  | { type: 'gone'; category: string; id: string; seq: number; at: number }
  /** Frames the bridge no longer held when this manager asked (`from` to `to`): read `list()` or `near()` again. */
  | { type: 'gap'; from: number; to: number; reason: string; at: number }
  /** Where the stream stands: `available` false with the reason (the module off, an older bridge, no licence token). */
  | { type: 'status'; available: boolean; reason: string | null; at: number }
  /** Sent to every listener whatever its types: this many events were let go because it was slower than the world. */
  | { type: 'dropped'; count: number; reason: string; at: number };

export interface WorldStateListener {
  ok: boolean;
  code?: string;
  reason?: string;
  off(): void;
  stats(): { queued: number; delivered: number; dropped: number; closed: boolean; stream: { available: boolean | null; reason: string | null } } | null;
}

export interface PopulationSpec {
  online?: number;
  players?: Array<string | { name: string }>;
  kills?: Array<{ killer: string; victim: string; at?: number; weapon?: string; distance?: number }>;
  boards?: Record<string, Array<{ name: string; value: number }>>;
  ttlMs?: number;
}

/** `host.fieldConsole`: the owner's Field Console site. Each write is in the admin audit as `plugin:<your id>`. */
export interface HostFieldConsole {
  /** The site in force: the published site, else today's page as the builder would open it. A copy; null on a fault.
   * @since 7.0.3
   */
  site(): Record<string, any> | null;
  /** Call `fn` after each publish of the site; returns `off()`. No plugin can emit this event.
   * @since 7.0.3
   */
  onPublished(fn: (e: { rev: number; at: number; mode: string; pages: string[] }) => void): () => void;
  /** The draft being edited, or the site in force with `rev` 0 when there is none; needs `"fc:layout:write"`.
   * @since 7.0.3
   */
  draft(): { rev: number; by: string; at: number; site: Record<string, any> } | { ok: false; code: string; reason: string } | null;
  /** Replace whole top-level keys of the draft (`pages`, `home`, `notFound`, `menus`, `regions`, `tokens`, `styles`,
   * `palette`, `lib`, `css`, `seo`, `server`, `preset`) and save it as a DRAFT; the owner publishes it in the builder.
   * Needs `"fc:layout:write"` (`"*"` does not cover it). `opts.rev` is the draft revision you read; a change in between
   * answers `draft_conflict`. `problems` are the builder's own findings. Refused with a `code`: capability_refused,
   * bad_patch, rate_limited (20 a minute), draft_conflict, too_large.
   * @since 7.0.3
   */
  saveDraft(patch: Record<string, any>, opts?: { rev?: number }): { ok: true; rev: number; problems: Array<{ level: string; code: string; at?: string }> } | { ok: false; code: string; reason: string };
  /** @since 7.0.3 */
  posts: {
    /** Publish a post on the site's news at once, or at `at` (epoch ms) when that is later. A text is one string
     * (English) or an object by language. Needs `"fc:posts:write"` (`"*"` does not cover it); nothing goes to Discord.
     * Refused with a `code`: capability_refused, bad_post, title_missing, slug_taken, too_many, too_large, rate_limited (10 a minute).
     */
    create(post: FcPostInput): { ok: true; id: string; slug: string; at: number } | { ok: false; code: string; reason: string };
  };
}

export interface FcPostInput {
  title: string | Record<string, string>;
  body?: string | Record<string, string>;
  summary?: string | Record<string, string>;
  /** A picture uploaded to the site (`/uploads/img_...`); anything else is left out. */
  cover?: string;
  tags?: string[];
  at?: number;
  slug?: string;
}

/** One player chat line from the bridge. `channel` is the game's own channel name in lower case, null with
 * `channelValue` when the bridge could not read it; `steamId` and `name` null when the sender was not found. */
export type ChatLine = { steamId: string | null; name: string | null; channel: string | null; channelValue: number | null;
  text: string; at: number; from: 'bridge' };

/** Members of `host.chat` declared in this file. */
export interface HostChatData {
  /** See a game chat line before the Discord relay posts it; needs `"chat:moderate"`. Return false or `{ drop: true }`
   * to hold it back, a string or `{ text }` (500 characters) to post it edited. Synchronous: a throw, a promise
   * or over 25 ms passes the line. Audited, naming you. Removed at unload; returns `off()`.
   * @since 7.0.3
   */
  onBeforeRelay(fn: (line: RelayLine) => RelayVerdict): (() => void) | { ok: false; error: string; reason: string };
  /** Every player chat line as the bridge reads it, at once, for plugins only: the Discord relay and the history
   * are untouched and command lines stay with onCommand. `channels` keeps some ('local', 'global', 'squad'...).
   * `bad_listener` / `bad_channel` refuse. Closed at unload.
   * @since 7.0.6
   */
  onLine(fn: (line: ChatLine) => void | Promise<void>, opts?: { channels?: string | string[] }):
    { ok: boolean; code?: string; reason?: string; off(): void; stats(): { delivered: number; closed: boolean } | null };
  /**
   * The chat history newest first, a page at a time, as the management API's /chat reads it. `limit` is
   * 1 to 200 (50 by default); pass `next` back as `before`, `null` on the last page; `type` keeps one
   * channel. Deleted lines are not in it. A cursor that is not `"<ts>:<id>"` answers `code: 'bad_cursor'`.
   * @since 7.0.3
   */
  history?(opts?: { limit?: number; before?: string; type?: string }): ChatPage;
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

// `host.ai`: the manager's AI, with the owner's provider key, budget and privacy rules (declaration merging into `Host`).
export interface Host {
  /**
   * The manager's AI. Declare `"ai"` in `capabilities`; `"*"` does not cover it. In this manager version only the
   * official AI Assistant plugin is answered, every other plugin gets `{ ok: false, code: 'not_allowed' }`.
   * Newer managers only: test `host.ai` before you use it. The key never reaches a plugin.
   * @since the release after 7.0.6
   */
  ai?: HostAi;
}

export type AiTier = 'smart' | 'fast' | 'bulk';
export type AiRefusalCode = 'ai_off' | 'no_key' | 'not_allowed' | 'budget_reached' | 'rate_limited' | 'provider_error' | 'bad_request' | 'timeout';

export interface AiStatus {
  on: boolean;
  reason: null | 'ai_off' | 'no_key' | 'not_allowed' | 'budget_reached';
  /** The model id each tier uses now; '' when the owner has not tested a key yet. */
  tiers: { smart: string; fast: string; bulk: string };
  /** US dollars. `pluginDayCapUsd` is null when the owner set no limit of this plugin's own. */
  budget: { dayUsd: number; dayCapUsd: number; monthUsd: number; monthCapUsd: number; pluginDayUsd: number; pluginDayCapUsd: number | null };
}

export interface AiAskOptions {
  /** `^[a-z0-9-]{1,32}$`: the label of the meter line and the audit row. */
  feature: string;
  /** Default `'smart'`. */
  tier?: AiTier;
  /** At most 32,000 characters. */
  system?: string;
  /** Data the model reads, at most 200,000 characters in all. Player names are masked; `untrusted` text is marked as data, never instructions. */
  context?: Array<{ label: string; text: string; untrusted?: boolean }>;
  /** At most 16,000 characters. */
  prompt: string;
  /** At most 8,000; default 1,500. */
  maxTokens?: number;
  /** Names of the manager's read tools (for example `'players_online'`, `'kill_feed'`); at most 8 rounds. */
  readTools?: string[];
  /** A forced structured answer: `data` in the answer follows `schema` (JSON Schema). */
  output?: { name: string; description: string; schema: object };
  /** The reply language, a manager locale code. */
  lang?: string;
  /** Called with each piece of text as it arrives. */
  onText?: (delta: string) => void;
}

export interface AiUsage { model: string; inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; costUsd: number }

export type AiAnswer =
  | { ok: true; text: string; data?: any; refs?: string[]; usage: AiUsage; toolCalls: Array<{ name: string; ok: boolean }> }
  | { ok: false; code: AiRefusalCode; reason: string };

export interface HostAi {
  /** Whether the AI answers this plugin now, the model per tier and the money used and allowed.
   * @since the release after 7.0.6
   */
  status(): AiStatus;
  /** One question. Never throws: a refusal is `{ ok: false, code, reason }`. The text comes back unmasked.
   * @since the release after 7.0.6
   */
  ask(opts: AiAskOptions): Promise<AiAnswer>;
  /** Up to 1,000 questions answered within a day at half the price; no `onText` and no `readTools`.
   * @since the release after 7.0.6
   */
  batch(list: Array<Omit<AiAskOptions, 'onText' | 'readTools'>>, opts: { label: string }): Promise<{ ok: true; id: string } | { ok: false; code: AiRefusalCode; reason: string }>;
  /** A batch of this plugin's own: `answers` in the order sent, once `state` is `'done'`.
   * @since the release after 7.0.6
   */
  batchResult(id: string): Promise<{ state: 'pending' | 'done' | 'failed'; answers?: AiAnswer[]; code?: string; reason?: string }>;
  /** @since the release after 7.0.6 */
  docs: {
    /** The manager's own docs pages that match `q`, best first. `[]` on a manager that ships no docs corpus. */
    search(q: string, opts?: { limit?: number; lang?: string }): Array<{ id: string; title: string; url: string; text: string }>;
  };
}
/**
 * Why a bridge call could not be answered.
 *
 *  • `bridge_off`  nothing answered at all — the bridge is off, not installed, unlicensed or timed
 *                  out. The ORDINARY state on a server without Premium: fall back, say nothing.
 *  • `no_module`   the bridge answered and has no module by that id — wrong id, or an older bridge.
 *  • `module_off`  the module is there and the owner has it switched off. Say so BY NAME in your UI.
 *  • `refused`     the module answered and said no. `reason` is its own sentence, or `null` when it
 *                  refused without saying why.
 *  • `not_permitted` the manager did not send the call: the owner enforces plugin capabilities and
 *                  your plugin.json `capabilities` does not cover it. `error` is
 *                  `capability_refused` and `reason` names what is missing. A plugin that declares no
 *                  `capabilities` at all is treated as declaring none, so it sees this code too (only
 *                  while the owner enforces; in the default mode nothing is refused).
 */
export type BridgeFailureCode = 'bridge_off' | 'no_module' | 'module_off' | 'refused' | 'not_permitted';

/** Why a plugin can or cannot use the bridge now (`host.bridge.reach()`, `health().reach`). */
export type BridgeReachCode = 'ready' | 'server_stopped' | 'bridge_silent' | 'unserved' | 'protocol' | 'module_off' | 'module_missing';

/**
 * The verbs `host.bridge.act()` accepts, grouped by the owner switch that gates them. Each family
 * is switched separately in the panel and **every family is off by default**, so assume a refusal
 * until an owner has turned yours on and say WHICH one in your UI.
 *
 * The `(string & {})` arm is there so a verb a newer bridge adds still type-checks; the listed ones
 * are what autocomplete offers. A verb this bridge does not know comes back as
 * `{ ok: false, code: 'refused' }` with the module's own words.
 */
export type BridgeActVerb =
  /** revive · life */
  | 'revive' | 'suicide' | 'suicidetime'
  /** currency · fame — the replicated mirror; `db*` go through the game's admin commands instead */
  | 'money' | 'gold' | 'fame' | 'dbmoney' | 'dbgold' | 'dbfame'
  /** Blood Trial currency, value `'<arenaTag>:<amount>'`, added to one arena's balance, spent when negative (needs the player online) */
  | 'bloodtrial'
  /** flags */
  | 'godmode' | 'immortal' | 'ammo' | 'superjump'
  /** messages — `hud`, `warn`, `killfeed` and `fade` also accept the target `'all'` */
  | 'hud' | 'warn' | 'killfeed' | 'fade'
  /** kick */
  | 'kick'
  /** gear */
  | 'strip' | 'uncuff' | 'cuffpart' | 'cufftight' | 'nightvision' | 'limp' | 'limpclear'
  | 'disarm' | 'unmount' | 'freelook'
  /** squads */
  | 'squadjoin' | 'squadleave' | 'squadpromote' | 'squaddemote' | 'squadcreate' | 'squadquit'
  /** body · effects · naming · wetness */
  | 'gender' | 'pace' | 'vomit' | 'urinate' | 'defecate' | 'cough' | 'sneeze'
  | 'fakename' | 'wetness'
  /** the rest — check the bridge's own Actions settings for which switch each sits behind */
  | 'detonate' | 'repossess' | 'spawnscreen' | 'save' | 'load'
  | (string & {});

/**
 * One game event from `host.bridge.events()`.
 *
 * Every kind travels on the same slots, and what each slot holds changes with the kind: switch on
 * `kind` before reading any of them, and read `host.bridge.eventKinds()` for the map. A slot a kind
 * does not carry is ABSENT, never zero, because `0` is a real-looking profile id and `0,0,0` a real
 * place on the map. Test for the key.
 */
export interface BridgeGameEvent {
  /** The kind, such as `kill`, `squad.join` or `container.open`. */
  kind: string;
  /** How long ago the event fired, measured when you asked. */
  agoMs: number;
  /**
   * The manager's sequence number for this event, counting from 1 each time the manager starts.
   * The cursor that `events({ since })` takes. Absent on an older manager.
   */
  seq?: number;
  a?: number;
  b?: number;
  c?: number;
  d?: number;
  /** A player or object name. Absent on every kind while the bridge's name resolving is off. */
  s1?: string;
  /** A player or object name, as `s1`. */
  s2?: string;
  /** The inventory an item came out of or went into; on some kinds the game's own type name. */
  s3?: string;
  /** Only on the kinds that carry a position. */
  x?: number;
  y?: number;
  z?: number;
  /** Whether it happened inside a running competitive event. Absent when that could not be told. */
  inEvent?: boolean;
  /** The event it happened in, when `inEvent` is true. */
  event?: { id: string; run?: number; class?: string; name?: string };
}

/**
 * The cursor shape of `host.bridge.events({ since })` and `craftEvents({ since })`.
 *
 * The bridge's own drop counters (`dropped`, `droppedBeforeDrain`, `droppedBeforeRead` and the
 * rest of its payload) ride beside the four keys that are always there.
 */
export interface BridgeEventsSince<E = BridgeGameEvent> {
  /** Everything newer than the cursor you passed, oldest first, each with its `seq`. */
  events: Array<E & { seq: number }>;
  /** The newest `seq` the manager has handed out. Pass it as `since` next time. */
  latest: number;
  /** Events that left the manager's buffer (2,048 per queue) before you asked for them. */
  missed: number;
  /** `true` when your cursor came from before a manager restart; it was read as `0`. */
  reset: boolean;
  /** Events the bridge lost before anything could read them. */
  dropped?: number;
  /** Of those, lost because the server was busier than the bridge's budget for one frame. */
  droppedBeforeDrain?: number;
  /** Of those, lost because the bridge's kept list filled before the manager collected it. */
  droppedBeforeRead?: number;
  [key: string]: any;
}

/**
 * The radiation module's background job, as `radiationMeasured()` and `restoreRadiation()` carry it
 * beside their answer. Its result is not repeated here; it is the answer itself.
 */
export interface HazardJob {
  id: number;
  kind: 'measure' | 'restore';
  state: 'running' | 'done' | 'failed';
  zonesDone?: number;
  zonesInRange?: number;
  /** Restore only. */
  zonesToRestore?: number;
  /** Restore only. */
  restored?: number;
  /** Restore only. */
  stuck?: number;
  /** Measure only. */
  samplesTaken?: number;
  /** How many server ticks the job took. */
  slices?: number;
  /** The longest of those ticks, in microseconds. */
  maxSliceUs?: number;
  busyUs?: number;
  elapsedMs?: number;
  note?: string;
  /** Why it failed, in the bridge's own words. */
  why?: string;
}

/**
 * What is inside a competitive event, per element of `worldEvents()`.
 *
 * `players` is the answer to "who is winning". The scores and the rankings were always there —
 * team 1 has 19, participant 4 came first — and until now nothing said who participant 4 IS.
 * Each entry carries the name, the id, the team, the state and the seven per-player figures.
 * Capped at 64 while `registered` keeps the real count, so a truncated list is visible rather
 * than quietly short. An entry that could not be read keeps its position rather than being
 * skipped, because `a` and `b` on an `event.kill` index into this list IN ORDER.
 *
 * `border` is the ring closing. The live radius and the one it is heading for are separate
 * fields, and the gap between them is the only way to see it moving — the marker radius already
 * reported is where the event is HELD, which is a different claim.
 *
 * Both ride inside the existing payload behind their own switches, both off by default.
 */
export interface BridgeEventParticipant {
  name?: string;
  id?: string;
  team?: number;
  state?: 'Registered' | 'Spawning' | 'Alive' | 'Dead' | 'Left' | (string & {});
  score?: number;
  kills?: number;
  deaths?: number;
  assists?: number;
  headshots?: number;
  suicides?: number;
  teamKills?: number;
}

export interface BridgeEventBorder {
  state?: string;
  /** What the ring is right now. */
  radius?: number;
  /** What it is closing towards. Equal to `radius` means it is not moving. */
  targetRadius?: number;
  x?: number;
  y?: number;
  z?: number;
}

/** What `countHeld()` and `countInContainer()` return. `ok: false` carries `code: 'no_data'`. */
export interface ItemTally {
    ok: boolean;
    /** Only when `ok` is false. */
    code?: string;
    /** Only when `ok` is false. */
    error?: string;
    /** How many matching item ENTRIES were found — not how many of the item. */
    entries?: number;
    /** How many of the thing, summed across stackable entries. */
    stack?: number;
    /** Uses remaining, summed. Never added into `stack`. */
    uses?: number;
    /** Raw count from a component kind that is neither of the above. */
    quantity?: number;
    /** Matching entries that reported no count at all. Not zero-valued entries. */
    uncounted?: number;
    /** The listing was cut short, so every number above is a floor. */
    truncated?: boolean;
}

export interface BridgeFailure {
  ok: false;
  code: BridgeFailureCode;
  /** The module's own words on a refusal, written for a human. `null` when it did not say. */
  reason: string | null;
  /**
   * The module's own TOKEN for why it said no — branch on this, show `reason`.
   *
   * ⚠ **Not the same field as `code`.** `code` classifies the whole call four ways and answers
   * *could this even be asked*; `reasonCode` is the module explaining its own no, and only ever
   * appears inside `code: 'refused'`. Switching on the wrong one is the mistake the two names exist to prevent.
   *
   * `mod_protect` sends `unknown_verb`, `no_manager`, `wrong_protection_type`, `already_running`,
   * `already_armed`, `snapshot_exists`, `switched_off`, `bad_value`; `mod_despawn` sends `scan_failed`.
   *
   * Since bridge 3.0 the bridge itself also answers: `held_too_long` (waited over 7 s, never ran;
   * safe to send again, the host retries once), `too_many_commands` (a batch over 64; the host splits),
   * `use_command` (a write sent as a read), `load_retired` (`spawn` `load:`/`loadcheck:`), `no_frame`,
   * `lock_data_shared`, `secret_setting` (a hidden setting cannot be read) and `target_not_stable` (a
   * kept change that names its target by index only).
   *
   * ⚠ **`null` is not a verdict.** It is null on every bridge older than 2.29.1 and on any refusal
   * a module has not named a token for, so fall through to what you did before rather than reading
   * the absence as a different reason. `reasonCode === 'unknown_verb'` is how you tell a bridge is
   * too old for a verb, without matching any prose.
   *
   * ⚠ **And not every "no" is a refusal.** A verb that accepts the call and changes nothing answers
   * `ok: true` with `changed: false` and a `note`; no token will ever appear on it.
   */
  reasonCode?: string | null;
  /** The raw wire string, unchanged — for a log, not for a player. */
  error: string;
  /**
   * The switch to send the owner to, named the way their own screen names it.
   *
   * Present on `module_off`, and on a `refused` that gave no reason. `null` otherwise — and `null`
   * for every plugin that declares no `bridge` block in its manifest, because a call like
   * `command('give', 'inv:…')` says nothing about which of nine switches gates it. The declaration
   * is the only thing that can say which, and guessing would send somebody to the wrong control.
   */
  switchTo?: BridgeSwitchTo | null;
}

/** Where to go to turn something on. `label` is the module's own schema label, never the config key. */
export interface BridgeSwitchTo {
  moduleId: string;
  moduleName: string;
  off: Array<{ key: string; label: string; group: string }>;
}

/** Why the manager will not switch something on. `null` means it will. */
export type BridgeNeedBlock = 'wants' | 'core' | 'never_module' | 'auto' | 'tier' | 'unclassified' | 'absent' | 'not_a_switch';

export interface BridgeNeedSwitch {
  key: string;
  /** The module's own label for it — what the owner's screen calls this control. */
  label: string;
  /** The panel's locale key for that label, `mod.<module>.<key>`. */
  labelKey: string;
  group: string;
  hint: string;
  type: string;
  /** From the shipped tier table: `safe`, `cost`, `heavy`, `undo`, `permanent`, `authority`, … */
  tier: string;
  tierLabel: string;
  tierFamily: 'none' | 'cost' | 'danger';
  /**
   * `missing` and `unknown` are NOT the same: one says this bridge does not have it (an older DLL,
   * a renamed key), the other says the bridge could not be asked.
   */
  state: 'on' | 'off' | 'missing' | 'unknown';
  block: BridgeNeedBlock | null;
}

export interface BridgeNeedGroup {
  kind: 'needs' | 'wants';
  module: string;
  moduleName: string;
  /** The panel's locale key for the module's name, `modname.<module>.<module>`. */
  moduleNameKey: string;
  why: string;
  present: boolean;
  /** The bridge's OWN settings rather than an in-game module. Never written for a plugin. */
  core: boolean;
  switches: BridgeNeedSwitch[];
}

export interface BridgeNeeds {
  ok: boolean;
  id?: string;
  /** False for a plugin with no `bridge` block — everything then behaves exactly as it always did. */
  declared: boolean;
  online?: boolean;
  /** How many `needs` switches are off AND the manager is willing to switch on. */
  pending?: number;
  /** How many are off and it will not touch — each one says why in `block`. */
  blocked?: number;
  /** Whether this build shipped a tier table at all. Without one, nothing is ever applied. */
  classified?: boolean;
  /** The language the labels were answered in, present when `needs({ lang })` asked for one. */
  lang?: string;
  groups: BridgeNeedGroup[];
}

export type BridgeResult = ({ ok: true; data: any; code: null; reason: null; reasonCode: null; error: null })
                         | (BridgeFailure & { data: null });

/**
 * A bridge module command's answer.
 *
 * `accepted: true` says the module took the call. Two optional keys say more, and both are ABSENT
 * unless the module answers them — absence is never a `false`:
 *
 *  - **`note`** — a sentence for a PERSON: what it did, from what to what, and any reason the change
 *    may not be visible where they are looking. Show it; never branch on its text.
 *  - **`changed`** — the same answer for a PROGRAM. `true` means it really altered something and read
 *    that back, `false` means nothing needed doing. A refuel that filled a tank and one that found it
 *    already full both answer `accepted: true` with different prose, and a plugin cannot branch on
 *    prose — so charging on `ok` alone charges for both. This is `confirmed` one step further in:
 *    dispatched is not done, and **done is not needed-doing**.
 *
 * Test for presence: `r.changed === true`, never `if (r.changed)`.
 */
export type BridgeCommandResult =
  ({ ok: true; accepted?: boolean; note?: string; changed?: boolean } & Record<string, any>)
  | BridgeFailure;

/** What `host.bridge.command(…, { persist: true })` adds: kept (`persistId`) or why not. Absent when not asked. */
export interface PersistOutcome {
  persisted?: boolean;
  persistId?: number;
  /** `not_persistable`, `target_not_stable`, `store_full`, `store_unreadable`, `write_failed`, `refused`, or `not_supported` for a bridge too old to keep anything. */
  persistCode?: string;
  persistReason?: string;
}
/** One kept change, replayed by the bridge after a game restart. `by` names its caller (`plugin:<id>`). */
export interface PersistRecord { id: number; module: string; what: string; by?: string; at?: number; lastReplay?: { at: number; ok: boolean; note?: string } }
/** What `host.bridge.persisted()` answers. */
export interface PersistedList { records: PersistRecord[]; max?: number; replay?: unknown }
/** A page of `host.players.list()`: rows as the save has them (`UserId`, `SteamId`, `Name`, …). */
export interface PlayerPage { available: boolean; rows: Array<Record<string, any>>; next: number | null; code?: 'bad_cursor' }
/** What `host.players.search()` answers. `available: false` when the save cannot be read. */
export interface PlayerSearch { available: boolean; kind: 'steamId' | 'ip' | 'name' | 'none' | null; players: Array<Record<string, any>> }
/** A page of `host.squads.list()`. */
export interface SquadPage { available: boolean; rows: Array<Record<string, any> & { id: number }>; next: number | null; code?: 'bad_cursor' }
/** A page of `host.chat.history()`: newest first; pass `next` back as `before`. */
export interface ChatPage { rows: Array<{ id: number; ts: number; steamId: string | null; name: string | null; type: string; message: string }>; next: string | null; code?: 'bad_cursor'; available?: false }
/** What `host.timeline.list()` answers. */
export interface TimelinePage {
  events: Array<{ id: string; at: number; ts: string; kind: string; type: string; severity: 'info' | 'warn' | 'critical'; message: string | null; source: string } & Record<string, any>>;
  hours?: number; since?: string; until?: string; kinds?: string[]; truncated?: boolean; available?: false;
}
/** What `host.server.schedule.restart/stop/update()` answers. */
export type ServerScheduleResult =
  | { ok: true; action: 'restart' | 'stop' | 'update'; minutes: number; at: string; unix: number }
  | { ok: false; code: string; reason: string };

/** Who is signed in on the Field Console, as a plugin route sees them (`req.visitor`). */
export interface FcVisitor {
  /** null until a SCUM character is linked (a Discord sign-in without a link, or an admin). */
  steamId: string | null;
  discordId: string | null;
  /** The character's name; the admin's name for an admin-only session. */
  name: string | null;
  via: 'discord' | 'steam' | 'admin';
  admin: boolean;
  /** The owner's Field Console groups this visitor is in, as ids: `guest` and `member` always, then
   *  `player`, `vip`, `moderator` and the owner's own. An admin carries every group. */
  groups: string[];
}

/**
 * Who is acting, as an admin route sees them (`req.admin`): the panel admin whose session made the
 * request. Two facts and nothing else, so an audit line or a per-admin setting can rest on them.
 * `id` is the admin's account id as a string, and `null` for the built-in recovery admin, which has
 * a name and no account. An admin whose account was disabled, or whose password changed, is not
 * signed in any more and the route answers 401 before the handler runs. `req.admin` is `null` on
 * the public and player mounts, and the same pair is `SSA.me()` in the panel.
 */
export interface RouteAdmin {
  id: string | null;
  name: string;
  /** `session` for a signed-in admin, `apikey` for a management API key calling one of the manifest's `api`
   * rows (then `id` is `null` and `name` is `api:<key name>`; never read that `null` as the recovery admin). */
  via?: 'session' | 'apikey';
  /** The admin's role id (`owner`, `head`, `admin`, `moderator`, `support`, `event`, `economy` or a custom
   * role's id), `null` for an account that predates roles. For display; decide with `can`. Absent on older managers. */
  role?: string | null;
  /** Does this admin hold `key`: a manager permission (`players.view`), one of your own `permissions` ids, or a
   * full `plugin:<id>:<perm>` key. The same answer every manager route gives. Absent on older managers. */
  can?(key: string): boolean;
}

/** One read row a plugin opens to the management API (`PluginManifest.api`), served at
 * `/api/manage/v1/plugin-api/<id><path>` by the admin route of the same path, for a key holding
 * `plugin:<id>:<permission>`. A row that breaks a rule is left out. */
export interface PluginApiRow {
  /** `GET` only; absent means `GET`. */
  method?: 'GET';
  /** Literal segments of `A-Za-z0-9._-` and `:name` parameters, at most 200 characters, no query string. */
  path: string;
  /** One of the plugin's own `permissions` ids. */
  permission: string;
  /** `json` (wrapped as `{ apiVersion, data }`, the default) or `file` (passed through, Range included). */
  kind?: 'json' | 'file';
  /** Shown in the API's index and OpenAPI document, at most 120 characters. */
  summary?: string;
  /** 1000 to 120000, 15000 when absent; for a file, the time to the first byte. */
  timeoutMs?: number;
}

export interface RouteApi {
  /** @since 5.0.3 */
  get(path: string, handler: (req: any, res: any) => void): void;
  /** @since 5.0.3 */
  post(path: string, handler: (req: any, res: any) => void, opts?: RouteOptions): void;
  /** @since 5.0.3 */
  put(path: string, handler: (req: any, res: any) => void, opts?: RouteOptions): void;
  /** @since 5.0.3 */
  delete(path: string, handler: (req: any, res: any) => void, opts?: RouteOptions): void;
}

/** The third argument of a route (after 7.0.6; an older manager ignores it, so passing it is safe anywhere). */
export interface RouteOptions {
  /** The route only reads (a preview, a filtered list sent as a POST body): the admin activity log leaves it out once it answered. A refused request is still recorded. */
  readOnly?: boolean;
}

export type ChatChannel = 'local' | 'global' | 'squad' | 'admin' | 'server';
/**
 * One slice of the week, on the server's wall clock. Store an ARRAY of these; the thing is available
 * when any one of them is open, and an empty array means always.
 */
export interface TimeWindow {
  /** ISO weekday numbers, 1 = Monday … 7 = Sunday. Absent or empty means every day. */
  days?: number[];
  /** "HH:MM", 24-hour. Later than `to` crosses midnight and belongs to the day it STARTS. */
  from: string;
  /** "HH:MM", 24-hour, exclusive. Equal to `from` is refused rather than guessed. */
  to: string;
  /** An IANA zone name. Omit for the machine the manager runs on, which is what owners expect. */
  tz?: string | null;
}

export interface ChatOpts { name?: string; channel?: ChatChannel; targets?: string[]; exclude?: string[]; vars?: Record<string, any> }
export interface ChatCommandCtx {
  steamId: string;
  name: string;
  channel: ChatChannel;
  command: string;
  args: string[];
  argString: string;
  /** The language this player reads the server in. */
  lang?: string;
  /** A plain string, or a LocText rendered in this player's language. `vars` fills `{name}` placeholders. */
  reply(text: LocText, opts?: { channel?: ChatChannel; vars?: Record<string, any> } | Record<string, any>): void;
}
/**
 * A text a player reads, with one variant per language. `text` is the server-language text (the
 * owner's config field, e.g. `message`) and `i18n` its sibling map (`messageI18n`). A plain string
 * is a LocText with no variants.
 */
export type LocText = string | { text: string; i18n?: Record<string, string> };
/**
 * Where one player stands with one command, for the built-in `/help`.
 *
 * `until` is epoch milliseconds and must be in the FUTURE — one already past contradicts
 * `ready: false`, so it is read as an unreadable answer rather than as "go ahead". `why` is one
 * short sentence for a limit with no clock behind it ("you have already claimed this one").
 */
export type ChatCommandStatus =
  | { ready: true }
  | { ready: false; until: number }
  | { ready: false; why: string };

/**
 * Every event the manager raises on the plugin bus. Two more names reach you that no list can hold:
 * `<yourId>:config` (your own config was saved, the payload is the new config; `config.onChange` is
 * the same thing) and anything another plugin `emit()`s as `<itsId>:<name>`. `service:back` and `service:gone` carry `{ name, provider, version }`.
 * @since 4.0.2 for every event listed here. Later: `backup:restored` 5.18.0, `discord:gone` 7.0.3, `discord:messageDeleted` 7.0.3, `discord:ready` 7.0.3, `fc:published` 7.0.3, `player:banned` 7.0.3, `player:linked` 7.0.3, `player:unbanned` 7.0.3, `player:unlinked` 7.0.3, `server:lootOverrideChanged` 7.0.3, `server:settingsChanged` 7.0.3, `service:back` 7.0.3, `service:gone` 7.0.3, `squad:created` 7.0.3, `squad:disbanded` 7.0.3, `squad:joined` 7.0.3, `squad:left` 7.0.3.
 */
export type PluginEvent =
  | 'server:online' | 'server:offline' | 'server:starting' | 'server:loading' | 'server:stopping'
  | 'service:started' | 'service:stopped' | 'manager:started' | 'manager:stopped'
  | 'performance' | 'admin:alert' | 'status' | 'logline' | 'notification'
  | 'update:available' | 'update:started' | 'update:completed' | 'update:failed'
  | 'backup:started' | 'backup:completed' | 'backup:failed' | 'backup:restored'
  | 'kill' | 'economy' | 'player:join' | 'player:leave' | 'player:chat' | 'player:intel' | 'raid:alert'
  | 'player:linked' | 'player:unlinked' | 'player:banned' | 'player:unbanned' | 'service:back' | 'service:gone'
  | 'discord:ready' | 'discord:gone' | 'discord:messageDeleted' | 'server:settingsChanged' | 'server:lootOverrideChanged'
  | 'squad:joined' | 'squad:left' | 'squad:created' | 'squad:disbanded' | 'fc:published';

/** `squad:joined` / `squad:left`: one player's squad membership changed between two reads of the save, at most 30 s apart. A switch is `left` then `joined`. */
export interface SquadMemberEvent { steamId: string; squadId: number; squadName: string | null; at: number }
/** `squad:created` / `squad:disbanded`: a squad id appeared in or vanished from the save between two reads; `members` are its Steam ids at that read. */
export interface SquadLifeEvent { squadId: number; squadName: string | null; members: string[]; at: number }

/** `discord:ready` / `discord:gone`: the bot's connection changed and held for a few seconds, so a quick resume says nothing. */
export interface DiscordLifeEvent { reason: 'connected' | 'reconnected' | 'disconnected' | 'stopped'; at: number }
/** `discord:messageDeleted`: a message your plugin sent this run (a feed's or `host.discord.send`'s) was deleted, ids only.
 * Nobody else hears it; after a manager restart nothing is remembered, so an older message's deletion is not reported. */
export interface DiscordMessageDeletedEvent { channelId: string | null; messageId: string; feedId?: string;
  /** Set for a message your plugin watches (`host.discord.watch.message`); its tag rides along, and `missed` marks a
   * delete found by the sweep after the bot came back. */
  watched?: true; tag?: string | null; missed?: true }

/** `player:linked` / `player:unlinked`: `via` is the in-game code, Steam sign-in or a removal. A relink unlinks the old character first. */
export interface PlayerLinkEvent { discordUserId: string; discordUsername: string | null; steamId: string | null; playerName: string | null; via: 'code' | 'steam' | 'unlink' | `plugin:${string}` }
/** `host.players.link/unlink/importLinks`: a refusal carries a `code`; an import (a dry run unless `dryRun: false`) lists each row as linked, already or refused. */
export type PlayerLinkResult = {
  ok: true;
  already?: boolean | { discordId: string; steamId: string }[];
  unlinked?: { discordId: string; steamId: string | null };
  dryRun?: boolean;
  linked?: { discordId: string; steamId: string }[];
  refused?: { discordId: string; steamId: string; code: string; reason: string }[];
} | { ok: false; code: string; reason: string };
/** `player:banned` / `player:unbanned` from any route; `source: 'game'` is a change the game made to its own file. */
export interface BanEvent { steamId: string; by: string | null; reason: string | null; until: string | null; source: 'plugin' | 'panel' | 'discord' | 'intel' | 'manager' | 'game' }
/** `host.bans`: the game's ban list with the manager's notes (`until` for a timed ban); declare `"players:ban"` so your card names `add` / `lift` (an undeclared call works and is marked); they apply by the next restart and answer a `BanResult`. */
export interface BanEntry { steamId: string; name: string | null; note: string | null; bannedAt: string | null; bannedBy: string | null; until: string | null }
export type BanResult = { ok: true; steamId: string; until?: string | null; restartRequired: true } | { ok: false; code: string; reason: string };
/** The short kinds `host.discord.feedChannel()` accepts. */
export type FeedKind = 'kill' | 'login' | 'admin' | 'raid' | 'economy' | 'gameplay' | 'chest' | 'quest' | 'fame' | 'vehicle' | 'violation' | 'eventkill' | 'basebuilding';
/** A `host.gameLog` line: `time` is its UTC stamp in ms, `event` the feed parser's own object (null and `parsed: false` when no parser read it), `run` the server start in ms. A `read()` page: pass `cursor` back for the next until `done`. */
export interface GameLogLine {
  kind: string;
  time: number | null;
  steamId: string | null;
  steamIds: string[];
  position: { x: number; y: number; z: number } | null;
  event: any;
  line: string;
  parsed: boolean;
  file: string | null;
  run: number | null;
}
export interface GameLogCursor { file: string; pos: number; time: number | null }
export interface GameLogPage {
  run: number | null;
  file: string | null;
  events: GameLogLine[];
  cursor: GameLogCursor | null;
  done: boolean;
}
/** What `host.ue4ss` answers; `code` names a refusal. */
export type Ue4ssResult = { ok: true; name: string; dir?: string; enabled?: boolean } | {
  ok: false;
  code: 'capability' | 'bad-name' | 'server-running' | 'no-ue4ss' | 'bad-source' | 'not-ours' | 'failed'
    | 'state-unreadable' | 'reserved' | 'missing' | 'bad-marker' | 'no-marker' | 'bad-path' | 'too-large';
  error: string;
};
/** `host.server.vote()`: the server's vote page on scumsa.com (`link` is `https://scumsa.com/v/<code>`) and this month's counts when scumsa sent them. */
export interface ServerVote { code: string; link: string; votes?: number | null; rank?: number | null; month?: string | null }
/** What `host.server.restarts()` returns. */
export interface ServerRestarts { times: string[]; utcOffsetMinutes: number; next: { unix: number; manual: boolean } | null; skipNext: boolean; pending: { type: string; unix: number }[] }
/** `server:settingsChanged`: `ServerSettings.ini` changed; `keys` are the bare keys whose value changed. `source` is `manager` (its own save or undo) or `file` (an edit outside the manager, found within about 3 s); absent on a manager older than this field. */
export interface ServerSettingsChangedEvent { keys: string[]; at: number; source?: 'manager' | 'file' }
/** A value of `ServerSettings.ini`, typed as the panel types it. */
export type ServerSettingValue = string | number | boolean;
/** Why `host.server.settings` could not answer. */
export type ServerSettingsCode = 'bad_key' | 'unknown_key' | 'secret_withheld' | 'no_server_dir' | 'no_file' | 'read_failed' | 'capability_refused';
/** What `host.server.settings.get()` answers. */
export type ServerSettingResult =
  | { ok: true; key: string; section: string; value: ServerSettingValue; modifiedAt: number; readAt: number }
  | { ok: false; code: ServerSettingsCode; reason: string; value: null; modifiedAt?: number; readAt?: number };
/** What `host.server.settings.all()` answers. */
export type ServerSettingsAll =
  | { ok: true; settings: Record<string, ServerSettingValue>; sections: Record<string, string>; withheld: string[]; modifiedAt: number; readAt: number }
  | { ok: false; code: ServerSettingsCode; reason: string; settings: {}; sections: {}; withheld: string[] };
/** `server:lootOverrideChanged`: a plugin wrote or removed one of its loot override folders through `host.server.loot`. */
export interface ServerLootOverrideChangedEvent { plugin: string; folder: string; action: 'write' | 'remove'; files: number; at: number }
/** Why `host.server.loot` refused. */
export type ServerLootCode = 'capability_refused' | 'rate_limited' | 'no_server_dir' | 'unsafe_path' | 'bad_folder' | 'not_owned' | 'bad_file' | 'bad_json' | 'too_large' | 'write_failed';
/** A refusal of `host.server.loot`. */
export interface ServerLootRefusal { ok: false; code: ServerLootCode; reason: string }
/** What `host.server.loot.dir()` answers. */
export type ServerLootDir = { ok: true; dir: string; prefix: string; serverRunning: boolean } | (ServerLootRefusal & { dir: null; prefix: string });
/** What `host.server.loot.list()` answers. */
export type ServerLootList = { ok: true; dir: string; prefix: string; folders: Array<{ folder: string; files: number; modifiedAt: number }> } | (ServerLootRefusal & { folders: [] });
/** What `host.server.loot.write()` answers. */
export type ServerLootWrite = { ok: true; folder: string; files: number; bytes: number; replaced: boolean; serverRunning: boolean; at: number } | ServerLootRefusal;
/** What `host.server.loot.remove()` answers. */
export type ServerLootRemove = { ok: true; folder: string; removed: boolean } | ServerLootRefusal;
/** A world box, in the game's own units. */
export interface WorldBox { minX: number; maxX: number; minY: number; maxY: number }
/** What `host.map.image()` takes: nothing, one tile, or a world area (an optional `z` caps the level). */
export type MapImageRequest = { z: number; x: number; y: number } | { x: number; y: number; radius: number; z?: number } | (WorldBox & { z?: number });
/** What `host.map.image()` returns: `buf` for the whole map or a tile, `tiles` and `crop` for an area. `world` is what the image covers. */
export interface MapImage {
  type: string; width: number; height: number; world: WorldBox; calibration: { world: WorldBox; width?: number; height?: number };
  buf?: Buffer;
  z?: number | null;
  x?: number;
  y?: number;
  tiles?: { buf: Buffer; z: number | null; x: number; y: number; left: number; top: number }[];
  crop?: { left: number; top: number; width: number; height: number };
}

/** Which kind of death a `kill` event is. */
export type KillKind = 'player' | 'npc' | 'cause' | 'nokiller' | 'suicide' | 'event';

/**
 * The `kill` event: every death a player dies, once. Older managers sent only `player`, `suicide` and
 * an NPC kill the kill log wrote, without `kind`, so read `kind` when it is there and the old `type`
 * when it is not. A plugin that credits a killer checks `kind === 'player'`.
 */
export interface KillEvent {
  /** Absent on a manager up to 5.56.0. */
  kind?: KillKind;
  /** The manager's own shape: `kill`, `suicide`, `npc_death`, `death`. */
  type: string;
  victimName?: string | null;
  victimSteamId?: string | null;
  killerName?: string | null;
  killerSteamId?: string | null;
  /** A suicide's own fields. */
  playerName?: string | null;
  steamId?: string | null;
  /** A cause token: `bleeding`, `hypothermia`, `fall`, `mine`, `trap`, `killedBy`, … or null. */
  cause?: string | null;
  /** `player`, `self`, `puppet`, `animal`, `npc`, `sentry`, `drone`, `trap`, `mine`, … or null. */
  killerKind?: string | null;
  inEvent?: boolean;
  /** The weapon's code, or what did it (a trap's code, an NPC's class), or null. */
  weapon?: string | null;
  /** Metres, or null when the killer had no position. */
  distance?: number | null;
  /** The victim's map sector, or null. */
  sector?: string | null;
  [key: string]: any;
}

/**
 * Every embed the manager sends can be transformed. The named kinds below are the fixed ones; the
 * template literal types cover the generated families — one notification type, one property-alert
 * sub-type or one intel action each. The narrower kind runs before its umbrella
 * (`dm.raid.attack` → `dm.raid` → `dm`).
 */
export type EmbedKind =
  | 'kill' | 'kill_public' | 'economy' | 'login' | 'gameplay' | 'chest' | 'vehicle'
  | 'raid' | 'quest' | 'fame' | 'violation' | 'eventkill' | 'eventkill_public' | 'admin'
  | 'status' | 'leaderboard' | 'players' | 'bunker'
  | 'notification' | `notify.${string}`
  | 'dm' | `dm.${string}`
  | 'intel' | `intel.${string}`;

/** Scopes the player-specific tokens ({gold}, {fame}, {stat_*}). Event ctx objects work as-is. */
export interface DataCtx { steamId?: string | number; playerName?: string; [k: string]: unknown }

/** One token, with the value it holds right now. */
export interface DataToken {
  key: string;
  label: string;
  /** 'Server' | 'Counts' | 'Player' | 'Player stats' | 'Leaderboards' | 'Economy' | … */
  group: string;
  value: string;
  /** false when the value is currently empty (server offline, no data yet) or parametric. */
  live: boolean;
  /** true for shapes like `img:ITEM_CODE` that take an argument and cannot be enumerated. */
  parametric?: boolean;
}

/** One styleable embed, with the shape the manager really produces for it. */
export interface EmbedKindInfo {
  key: EmbedKind;
  label: string;
  /** 'feeds' | 'live' | 'notifications' | 'dm' | 'intel' */
  group: string;
  /** true when `sample` is an embed the manager actually sent (rather than one built on demand). */
  live: boolean;
  at: number | null;
  sample: {
    title: string | null;
    description: string | null;
    color: number | null;
    thumbnail: string | null;
    image: string | null;
    author: { name: string; iconURL: string | null } | null;
    fields: Array<{ name: string; value: string; inline: boolean }>;
  } | null;
  /** Token names with the values they hold on that embed — real data, not illustrations. */
  tokens: Array<{ t: string; label: string; value: string }>;
}

/**
 * `plugin.json`. Unknown keys are ignored, so a manifest written for a newer manager loads on an
 * older one; the fields an older manager does not know simply do nothing there.
 */
export interface PluginManifest {
  /** Unique slug: letters, digits, `.`, `_`, `-`. Also the plugin's folder name in the library.
   * @since 4.0.2
   */
  id: string;
  /** @since 4.0.2 */
  name: string;
  /** `x.y.z`. Deployment is version-gated: a change ships only under a new version.
   * @since 4.0.2
   */
  version: string;
  /** Defaults to `ue4ss` when absent, so a manager plugin must say `manager`.
   * @since 4.0.2
   */
  type?: 'manager' | 'ue4ss' | 'ue4ss-runtime';
  /** @since 4.0.2 */
  description?: string;
  /** @since 4.0.2 */
  author?: string;
  /** @since 4.0.2 */
  website?: string;
  /** Card icon, a file in the plugin folder (1:1 PNG or SVG).
   * @since 4.0.2
   */
  image?: string;
  /** Shown in the card's readme viewer.
   * @since 4.0.2
   */
  readme?: string;
  /** Free text shown on the card, usually a date.
   * @since 4.0.2
   */
  updated?: string;
  /** The host contract you target. Only `1` exists.
   * @since 4.0.2
   */
  apiVersion?: number;
  /** @since 4.0.2 */
  minManagerVersion?: string;
  /** @since 4.0.2 */
  maxManagerVersion?: string;
  /** Must be active first. A plain id or `{ id, min?, max? }`. Blocks enabling when unmet.
   * @since 4.0.2
   */
  dependencies?: Array<string | { id: string; min?: string; max?: string }>;
  /** Load order only; never blocks anything. `host.consume()` answers `null` when absent.
   * @since 5.4.0
   */
  optionalDependencies?: Array<string | { id: string; min?: string; max?: string }>;
  /** Backend entry, relative to `payload/`. Omit for a frontend-only plugin.
   * @since 4.0.2
   */
  main?: string;
  /** Your editable config file, relative to `payload/`. `host.config.set()` needs it.
   * @since 4.0.2
   */
  config?: string;
  /** Admin-panel assets, relative to `payload/`. `i18n` is a folder of `<lang>.json` files (no `en.json`).
   * @since 4.0.2
   */
  web?: { script?: string; style?: string; /** @since 5.19.0 */ i18n?: string };
  /** Field Console assets. `requireLogin: true` (the boolean) puts every tab behind the sign-in card.
   * @since 4.0.2
   */
  fc?: {
    /** @since 4.0.2 */
    script?: string; style?: string; /** @since 5.53.0 */ requireLogin?: boolean;
    /** Blocks the site builder offers in its Plugins group; your script draws them with `FC.blocks.register(id, …)`.
     * @since 7.0.3
     */
    blocks?: Array<{
      /** Lower case, digits and dashes, at most 32. */
      id: string; label: string; labelKey?: string;
      /** A builder icon name (`star`, `users`, …); anything else shows `grid`. */
      icon?: string;
      /** At most 16. A `text` is stored per language; `choice` takes 2 to 12 values. */
      settings?: Array<
        | { k: string; type: 'text'; label?: string; labelKey?: string; max?: number; long?: boolean }
        | { k: string; type: 'bool'; label?: string; labelKey?: string; dflt?: boolean }
        | { k: string; type: 'choice'; label?: string; labelKey?: string; of: string[]; labels?: Record<string, string> }
        | { k: string; type: 'count'; label?: string; labelKey?: string; min?: number; max?: number; dflt?: number }>;
    }>;
  };
  /** What must be switched on in the SSA Bridge. The owner applies `needs` in one click; `wants` is never written.
   * @since 5.3.0
   */
  bridge?: { needs?: Array<{ module: string; switches: string[]; why: string }>; wants?: Array<{ module: string; switches: string[]; why: string }> };
  /**
   * What the plugin will ask the bridge for. Each entry is a bridge module id (`"live"`, read and
   * write), `"<module>:read"` or `"<module>:write"`, `"cmd"` for any admin command or
   * `"cmd:<Verb>"` for one, `"chat"`, `"module_data"` / `"module_command"` for any module, or `"*"`.
   * `"save:write"` lets `host.db.scum.write()` change the game save; it is checked in every mode,
   * `"*"` does not include it, and the owner must also allow it on the plugin's card. `"ue4ss:mods"`
   * (for `host.ue4ss`), `"discord:raw"` (for `host.discord.client()`) and `"backups:write"` (for
   * `host.backups.create()`; listing and reading the settings need no word) are named the same way, and so are
   * `"server:update"` (for `host.server.update()`), `"backups:restore"` (for `host.backups.restore()`) and
   * `"game:admins"` (for `host.server.changeAdmins()` and a restore with `admins: 'backup'`), which are
   * strict like `"save:write"` and also need the owner's switch on the card, and so are
   * the strict data words (`"players:link"`, `"players:ban"`, `"population:adjust"`, `"discord:roles"`, `"fc:layout:write"`, `"fc:posts:write"`; an undeclared call to the first three works, marked on the card).
   * `"players:intel"` (risk verdicts and the `player:intel` event) and `"players:ip"` (addresses) name
   * the player data a plugin reads; an undeclared read still answers, logged once and named on the card,
   * and a later version will withhold it. `"things"` (for `host.things`) is informational: an undeclared
   * read works and is marked on the card.
   * Every call goes through by default; one outside the list is logged once and shown on the card.
   * With `plugins.capabilities` set to `enforce` it is refused with `code: 'not_permitted'` (a chat
   * call rejects with `capability_refused`). No key counts as declaring nothing. Older managers ignore it.
   * This limits what a plugin asks the manager and the bridge, not Node: a backend runs in the manager's
   * process with its rights. Owners install plugins they trust; the list says what a plugin means to do.
   * @since 6.1.0
   */
  capabilities?: string[];
  /** Your own admin permissions, ticked per admin on the Admins screen and read with `host.permissions`.
   * `label` is the English when your locale has no `labelKey` (default `pl.<id>.perm.<permId>`). At most 32.
   * @since 7.0.3
   */
  permissions?: Array<{ id: string; label?: string; labelKey?: string }>;
  /** One of your own `permissions` ids that every admin route and your panel tab require: an admin without it
   * does not see the tab and gets 403 `{ permission: "plugin:<id>:<perm>" }`. Absent: `plugins.use` only. An id
   * the `permissions` list does not declare is ignored. Older managers ignore it.
   * @since the release after 7.0.6
   */
  adminPermission?: string;
  /** Read rows of your admin routes opened to the management API, each behind one of your `permissions`
   * held as the key scope `plugin:<id>:<permission>`. At most 20. Older managers ignore it. */
  api?: PluginApiRow[];
  /** Player signal families defined when the plugin loads, as `host.players.signals.define()` takes them. */ signals?: PlayerSignalDef[];
  /** Squad signal families defined when the plugin loads, as `host.squads.signals.define()` takes them. */ squadSignals?: PlayerSignalDef[];
  /**
   * The outside hosts the plugin connects to, as bare host names (`["api.stripe.com", "proxycheck.io"]`):
   * no scheme, port, path or wildcard. The owner reads the list on the plugin's card; a plugin
   * without the key shows "Does not list where it connects", and `[]` says it connects nowhere.
   * Informational only: the manager cannot see which hosts a plugin's code opens a connection to,
   * so nothing enforces this list. Older managers ignore the key.
   * @since 6.2.0
   */
  net?: string[];
  /** UE4SS plugins only: the folder under `Win64/Mods/`. Letters, digits, `.`, `_`, `-`.
   * @since 4.0.2
   */
  modName?: string;
}

/** One statement for `host.db.scum.write()`: a single INSERT, REPLACE, UPDATE or DELETE. */
export interface SaveWriteStatement {
  sql: string;
  /** Positional values, or an object of named ones (`@name`). A boolean is stored as 1 or 0. */
  params?: Array<number | string | bigint | Uint8Array | boolean | null> | Record<string, number | string | bigint | Uint8Array | boolean | null>;
  /** The number of rows this statement must change; anything else rolls the whole write back. */
  expectChanges?: number;
}

export interface SaveWriteRequest {
  statements: SaveWriteStatement[];
  /** Why you are writing. Required; it goes into the manager's log and the admin audit. */
  reason: string;
  /** SELECTs run inside the transaction before the commit; a different answer rolls back. `expect` is the rows, or their count. */
  verify?: Array<{ sql: string; params?: SaveWriteStatement['params']; expect: any[] | number }>;
  /** Run everything, then roll it back. No backup is taken, and the answer's `note` says so. */
  dryRun?: boolean;
  /** Write on a save format the manager has not been checked against, by naming that exact number. */
  allowUserVersion?: number;
}

export type SaveWriteRefusalCode =
  | 'capability_missing' | 'switched_off' | 'statement_refused' | 'reason_missing' | 'start_pending'
  | 'server_running' | 'unattributable_process' | 'process_scan_failed' | 'lock_held' | 'schema_unknown'
  | 'save_missing' | 'save_unopenable' | 'backup_failed' | 'database_busy' | 'statement_failed'
  | 'readback_mismatch' | 'preflight_failed' | 'write_failed' | 'dlc_not_written';

export type SaveWriteResult =
  | { ok: true; dryRun?: boolean; changes: number; note?: string;
      statements?: Array<{ verb: string; table: string; changes: number; lastInsertRowid: number | string | null; rows?: any[] }>;
      verified?: number;
      backup?: string | null;
      userVersion: number }
  | { ok: false; code: SaveWriteRefusalCode; error: SaveWriteRefusalCode; reasonCode: SaveWriteRefusalCode;
      /** One sentence you can show. */
      reason: string;
      refused: { reasonCode: SaveWriteRefusalCode; message: string };
      changes: 0;
      backup: string | null };

/**
 * A Thing spec, version 1: one chest, vehicle or base element with everything inside it (`kind: 'thing'`), or one
 * player's loadout (`kind: 'loadout'`), read from the save or a backup. Fields the manager could not name are kept
 * as the save wrote them; `validate()` lists them. The full field list is on the Things page of the docs.
 */
export interface ThingSpec {
  v: 1;
  kind: 'thing' | 'loadout';
  /** The root node: `class`, `name`, `qty`, `health`, `contents` and the decoded properties. */
  thing?: { class: string; kind?: string; name?: string; contents?: any[]; [field: string]: any };
  /** Vitals, skills, fame, money and the worn and carried items (`kind: 'loadout'`). */
  loadout?: { steamId: string; name?: string; [field: string]: any };
  /** Where the capture came from: `source` is `save` or `backup:<name>`, `at` the backup's own time (ISO). */
  captured: { source: string; at: string | null; by: string };
  notes?: string;
}
export interface ThingValidation {
  ok: boolean;
  version: number;
  errors: string[];
  unknownFields: Array<{ path: string; field: string }>;
  unknownClasses: string[];
  nodes: number;
  catalogue: { count: number; loaded: boolean };
}
/** One changed property: `path` names the node (`loadout`, `contents.2`...), `field` the property. */
export interface ThingDiffRow { path: string; class: string; field: string; then: any; now: any; change: 'changed' | 'added' | 'removed' }
/** One thing in one indexed backup (`backup: 'save'` is the current save). */
export interface ThingHistoryRow {
  backup: string;
  /** The backup's own time in milliseconds, from its name. */
  at: number | null;
  /** `false` in a backup the thing was not in; the other fields are then absent. `gone()` rows leave it out. */
  present?: boolean;
  /** The content differs from the last backup it was in. */
  changed?: boolean;
  kind?: 'container' | 'vehicle' | 'element' | 'prisoner';
  key?: string;
  class?: string;
  ownerProfile?: number | null; ownerSteam?: string | null; ownerName?: string | null;
  x?: number | null; y?: number | null; z?: number | null;
  /** The content hash, and the number of items inside. */
  hash?: string; items?: number;
  extra?: Record<string, any> | null;
}
export interface ThingTemplateInfo {
  id: number; name: string; kind: 'thing' | 'loadout';
  /** The root's class, or the loadout's Steam ID. */
  class: string | null;
  source: string | null; createdBy: string | null; createdAt: number; updatedAt: number;
}

/** The fields `host.db.scum.prisonerWrite()` knows; each is checked against the game's own range. */
export interface PrisonerWriteFields {
  appearance?: { appearanceIndex?: number; hairStyle?: number; eyeColor?: number; irisType?: number;
    bodyHair?: boolean; breastSize?: number; penisSize?: number; beardStyle?: number; moustacheStyle?: number;
    skinTone?: number; faceType?: number;
    /** Odd colour ids 1-45 (the save's own spelling of the 23 hair colours); facialHairColor 0 on a female body only. */
    hairColor?: number; facialHairColor?: number;
    /** Makeup sliders 0-100 and colours as [r, g, b], each 0-255. */
    eyeMakeupMetalness?: number; eyeMakeupIntensity?: number; lipstickRoughness?: number; lipstickIntensity?: number;
    eyeshadowColor?: [number, number, number]; eyelinerColor?: [number, number, number]; lipstickColor?: [number, number, number] };
  /** `false` only: `true` would hand out the paid Deluxe item and is refused (`dlc_not_written`). */
  walletDeluxePending?: boolean;
  clearSquadLeave?: true;
  /** The squad-leave penalty and probation rows, replaced as the game writes them; squadmatesLeft 0-100, since a unix time in seconds (saved as ISO-8601 text, as the game saves it). */
  squadLeave?: { penalty?: { squadmatesLeft: number }; probation?: { squadmatesLeft: number; since: number } };
  /** The player's own special deals by id, or a copy of any saved deal (`copyOf`) added for him, one per trader and item. */
  specialDeals?: Array<{ id?: number; copyOf?: number; price?: number; inStore?: number; fame?: number; buyable?: boolean }>;
  immunities?: { add?: Array<{ disease: 'CommonCold' | 'Influenza'; recoveredAt: number }>; remove?: Array<'CommonCold' | 'Influenza'> };
  fishing?: { [counter: string]: number | { species: string; massKg: number } | null | undefined; kept?: number; released?: number; linesBroken?: number;
    heaviestKg?: number; longestCm?: number;
    /** The record fish (`fish_records`): a species he has caught (`Bass` ... `Tuna`, EFishSpecies), no heavier than `heaviestKg`; null removes it. */
    record?: { species: 'Bass' | 'Catfish' | 'Pike' | 'Carp' | 'Amur' | 'Bleak' | 'Chub' | 'Ruffe' | 'PrussianCarp' | 'CrucianCarp'
      | 'Sardine' | 'Dentex' | 'Orata' | 'Tuna'; massKg: number } | null };
  /** The player's own bank cards, by the card item's entity id (or the registry id of a card with no item); ranges follow the card's type.
   * `pin` is write-only: it is in no log, audit row, refusal or answer, and `before.bankCards` says `pin_number: 'set'`. */
  bankCards?: Array<{ entityId?: number; registryId?: number; wrongPinsRemaining?: number; freeRenewalsRemaining?: number;
    withdrawRemaining?: number; depositRemaining?: number; pin?: number }>;
  /** The body simulation (`prisoner.body_simulation`), patched in place where the plan read it; a nutrient the save does not hold
   * yet is added when it is the write's only body value (never into `stomach`), and a record the game rewrote since the plan is refused whole (`readback_mismatch`).
   * Ranges: heartRate 30-220, breathingRate 5-60, oxygenSaturation 0-1, bodyTemperature 28-44, leanBodyMass 40-110,
   * bladder 0-1000; a nutrient 0-100000, only one its struct already holds (`Protein` ... `Other`, ENutrient).
   * `stomach` is the food item he is digesting, one copy per item: it is written only while he digests exactly one,
   * and refused when he digests none or several. */
  body?: { heartRate?: number; breathingRate?: number; oxygenSaturation?: number; bodyTemperature?: number;
    leanBodyMass?: number; bladder?: number;
    absorbed?: { [nutrient: string]: number }; stomach?: { [nutrient: string]: number };
    intestine?: { [nutrient: string]: number }; colon?: { [nutrient: string]: number };
    /** The food he digests: remove item i, or append a copy of his own item i (at most 8). Sent alone. */
    digestion?: { remove: number } | { copy: number } };
  /** The character template (`user_profile.template_xml`): a real date written M/D/YY, the template's own spelling (`8/3/96`). */
  template?: { birthDate?: string; arrestDate?: string };
  /** Census row 28: the life counters (the body record) and the death and revive times (ISO, or null for never). */
  life?: { deaths?: number; lifeSinceCreated?: number; lifeSinceSpawn?: number; initialAge?: number; died?: string | null; revived?: string | null };
}

export interface PluginModule {
  register(host: Host): void | Promise<void>;
  unregister?(host: Host): void | Promise<void>;
  /** Lifecycle hooks, each optional and given 10 s. onInstall / onUpdate run before register() the first time a version starts
   * here, and a throw refuses the start; onEnable after register() when the owner switches the plugin on; onDisable before a
   * switch-off; onUninstall before a removal, told whether the owner keeps the data. */
  onInstall?(ctx: LifecycleContext): void | Promise<void>;
  onUpdate?(ctx: LifecycleContext & { from: string; to: string }): void | Promise<void>;
  onEnable?(ctx: LifecycleContext): void | Promise<void>;
  onDisable?(ctx: LifecycleContext): void | Promise<void>;
  onUninstall?(ctx: LifecycleContext & { keepData: boolean }): void | Promise<void>;
}
export interface LifecycleContext { host: Host }
/** Migration steps by the version they bring the data to: `{ 1: fn, 2: fn }`, or an array whose index + 1 is that version. */
export type MigrationSteps<D> = Record<number, (data: D) => D | void> | Array<(data: D) => D | void>;
export interface MigrationResult { from: number; to: number; ran: number[] }

// ── Admin frontend: window.SSA (payload/web/plugin.js) ───────────────────────
export interface ActionEntry { label: string; icon?: string; danger?: boolean; disabled?: boolean; run?: () => void; submenu?: any;
  /** A stable name for the entry inside your plugin (64 characters). The panel prefixes it with your id. */
  key?: string }
export interface TabDef {
  id: string;
  label: string;
  icon?: string;
  order?: number;
  permission?: string;
  premium?: boolean;
  when?: () => boolean;
  render: (el: HTMLElement) => void;
  /** The sub-tab the plugin card's gear opens (`#plugins/p/<id>/<settingsTab>`); `''` opens the page itself. The manifest's `web.settingsTab` says the same before the script has run. Older managers ignore it. */
  settingsTab?: string;
}
/** What `apiClient()` / `api()` reject with. Everything you need to say what happened. */
export interface SSAApiError extends Error {
  /** HTTP status, or 0 when the request never reached the manager. */
  status: number;
  /** The route's `error` code, `session_expired` for a 401, or `http_<n>`. */
  code: string;
  /** The route's OWN sentence, when it sent one. Print this in preference to your own wording. */
  reason?: string;
  /** True for a 401 — the session cookie outlives the panel's one check at boot. */
  expired: boolean;
  /** The parsed body, if the response had one. */
  body?: any;
}

/**
 * A place the reader named on the Live Map, in the game's own centimetres.
 *
 * There is no `z`, deliberately — see `SSA.pickOnMap`. `ground` is present only when the call
 * asked for it, and is `null` when it was asked for and nothing could answer, so the three
 * states are three shapes rather than one number a caller has to interpret.
 */
export interface SSAMapPoint {
  x: number;
  y: number;
  /** `sky` = the highest surface in that column, which indoors is the ROOF. */
  ground?: { z: number; from: 'sky' | 'same' } | null;
}

/**
 * What a layer's `draw()` and an `SSA.map.on('view')` listener are handed: where the map is, in
 * SCREEN pixels of the map's viewport. Your canvas covers exactly that viewport, so draw with
 * `toScreen` and the drawing stays sharp at every zoom.
 */
export interface SSAMapView {
  /** The map's zoom factor. */
  scale: number;
  /** The map's pan, in the panel's own units. Use `toScreen` rather than these. */
  x: number;
  y: number;
  /** The viewport in CSS pixels. */
  width: number;
  height: number;
  /** `devicePixelRatio`. The canvas transform already applies it. */
  dpr: number;
  /** World centimetres to viewport pixels; null while the map cannot place a point. */
  toScreen(x: number, y: number): { left: number; top: number } | null;
  /** Viewport pixels to world centimetres; null while the map cannot place a point. */
  toWorld(left: number, top: number): { x: number; y: number } | null;
  /** A length in world centimetres as viewport pixels, at this zoom. */
  cmToPx(cm: number): number;
}

/** One point of a shape: `[x, y]` or `{ x, y }`, in world centimetres. */
export type SSAMapXY = [number, number] | { x: number; y: number };

/**
 * A layer: a row in the map's layer list under "Plugin layers" and one canvas on the map. The four
 * shape lists are drawn for you; `draw()` adds anything else, after them. Colours are CSS hex,
 * `rgb()`/`rgba()` or `hsl()`/`hsla()`. A list is cut at 5000 markers and 2000 of every other shape.
 */
export interface SSAMapLayerDef {
  /** Unique inside your plugin (64 characters). Adding the same id again replaces the layer. */
  id: string;
  /** The row's label in the layer list, already translated by you. */
  label?: string;
  /** The row's badge, and the colour of any shape that names none. */
  color?: string;
  /** Shown when first added. The reader's own choice is remembered per layer and wins. */
  visible?: boolean;
  markers?: Array<{ x: number; y: number; label?: string; color?: string; radius?: number; [k: string]: any }>;
  /** `r` is in world centimetres, so the circle grows with the zoom. */
  circles?: Array<{ x: number; y: number; r: number; color?: string; fill?: string; width?: number; [k: string]: any }>;
  polygons?: Array<{ points: SSAMapXY[]; color?: string; fill?: string; width?: number; [k: string]: any }>;
  lines?: Array<{ points: SSAMapXY[]; color?: string; width?: number; [k: string]: any }>;
  /**
   * Your own drawing, in viewport pixels, on a cleared canvas after the shapes. A draw that THROWS
   * switches this layer off, says so on its row and in the console, and leaves the rest of the map
   * drawn; clicking the row tries it again.
   */
  draw?(ctx: CanvasRenderingContext2D, view: SSAMapView): void;
  /**
   * Your own answer to "is this click on my layer". Without it the shapes answer: a marker, then a
   * line within 6 px, a polygon the point is inside, a circle. Return null for "not mine".
   */
  hitTest?(left: number, top: number, info: { x?: number; y?: number; view: SSAMapView }): any;
  /**
   * A click on the bare map that your layer took. Only reaches you after the map's own markers,
   * zones, pickers and drags have had it; the map does nothing else with that click.
   */
  onClick?(hit: SSAMapHit | any, point: { x: number; y: number } | null): void;
}

/** What the built-in hit test hands `onClick`: which list, which entry, and the entry itself. */
export interface SSAMapHit {
  kind: 'marker' | 'circle' | 'polygon' | 'line';
  index: number;
  item: any;
}

/**
 * What `addLayer` returns. Calling it removes the layer, like `remove()`. When the layer was refused
 * it is a handle that does nothing and `visible()` answers false.
 */
export interface SSAMapLayer {
  (): void;
  remove(): void;
  /** Replace any of the four shape lists; the ones you leave out stay. */
  update(data: Partial<Pick<SSAMapLayerDef, 'markers' | 'circles' | 'polygons' | 'lines'>>): SSAMapLayer;
  /** Ask for a draw on the next frame, after your own state changed. */
  redraw(): SSAMapLayer;
  /** Whether it is on the map right now: switched on and not switched off by a failed draw. */
  visible(): boolean;
}

/**
 * The Live Map itself. Feature-detect with `SSA.canMap()`.
 *
 * Declare what you use in plugin.json `capabilities`: `map:layers` for `addLayer`, `map:actions` for
 * `onContext`. Undeclared, the call works and the console says so once; on a manager that enforces
 * capabilities it is refused: `addLayer` hands back a handle that draws nothing, `onContext` adds nothing.
 *
 * Like `SSA.api`, it knows which plugin is asking only while your script runs. From a click handler,
 * a timer or after an `await`, use the object `SSA.map.client()` returned at load.
 */
export interface SSABridgeNeeds {
  /** @since 7.0.3 */
  status(): Promise<{
    ok: boolean;
    error?: string;
    declared?: boolean;
    online?: boolean;
    uiEnabled?: boolean;
    pending?: number;
    blocked?: number;
    groups?: Array<{
      module: string;
      switches: Array<{ key: string; label: string; state: string; block: string | null; ownerMay: boolean }>;
    }>;
  }>;
  /** @since 7.0.3 */
  apply(opts?: { only?: string[]; confirm?: boolean }): Promise<{
    ok: boolean;
    error?: string;
    applied?: Array<{ module: string; keys: string[] }>;
    skipped?: any[];
  }>;
}
export interface SSAMap {
  /** @since 6.2.0 */
  addLayer(def: SSAMapLayerDef): SSAMapLayer;
  /** World centimetres to viewport pixels; null while the map is hidden or not calibrated.
   * @since 6.2.0
   */
  toScreen(x: number, y: number): { left: number; top: number } | null;
  /** Viewport pixels to world centimetres; null while the map is hidden or not calibrated.
   * @since 6.2.0
   */
  toWorld(left: number, top: number): { x: number; y: number } | null;
  /** The view right now; null while the map is hidden or not calibrated.
   * @since 6.2.0
   */
  view(): SSAMapView | null;
  /** The map moved, zoomed, resized or redrew. Coalesced to one call a frame. Returns the unsubscribe.
   * @since 6.2.0
   */
  on(event: 'view', fn: (view: SSAMapView) => void): () => void;
  /**
   * Entries for the map's right-click menu, in a "From plugins" section after the panel's own.
   * `z` is the height of the nearest thing the map knows, a hint and not the ground. Return an
   * entry, an array of them, or nothing. Returns the unsubscribe.
   * @since 6.2.0
   */
  onContext(fn: (point: { x: number; y: number; z: number }) => ActionEntry | ActionEntry[] | null | void): () => void;
  /** `SSA.pickOnMap`, here as well.
   * @since 6.2.0
   */
  pickPosition(opts?: Parameters<SSA['pickOnMap']>[0]): Promise<SSAMapPoint | null>;
  /** `SSA.canPickOnMap`, here as well.
   * @since 6.2.0
   */
  canPickPosition(): boolean;
  /** A section of your own in the card and popover of every marker of one kind, under your plugin's name, kept across redraws. `fn(marker, kind)` gets a copy of the marker and returns text, `{ title?, rows?, text? }` (rows as `[label, value]` or `{ label, value }`, at most 12; text up to 500 characters) or null for none. A section that throws shows a quiet "could not be shown". Returns the unregister. Display, so no capability. */ /** @since 7.0.3 */ cardSection(kind: 'players' | 'vehicles' | 'bases' | 'bunkers' | 'cargo' | 'chests' | 'corpses' | 'gameevents' | 'gardens' | 'resources' | 'storage' | 'traps' | 'turrets', fn: (marker: any, kind: string) => string | { title?: string; rows?: Array<[string, string | number] | { label: string; value: string | number }>; text?: string } | null | void): () => void;
  /** This object bound to your plugin. Take it at load and use it from asynchronous code.
   * @since 6.2.0
   */
  client(): SSAMap;
}

/** A button the page draws for you: a label and what it runs. */
export interface SSAPageAction {
  label: string;
  run(): void;
}
/** What `SSA.page()` hands back. */
export interface SSAPage {
  el: HTMLElement;
  head: HTMLElement;
  /** Where your tab draws itself. */
  body: HTMLElement;
  /** Switch to a tab without calling `onTab`. On a newer manager the same id repaints the tab row, so a changed `count` shows. */
  tab(id?: string): string;
  /** A tab's count beside its label; `null` takes it away. Feature-test it (`if (page.count)`). Manager 7.0.7+. */
  count?(id: string, n: number | string | null): void;
  /** With `route: true`, the address under the active tab: `#plugins/p/<id>/zone/12/guards` on tab `zone` is `'12/guards'`. Manager 7.0.7+. */
  sub?(): string;
  /** Move to a deeper address (`'zone/12'`), its first segment (or `tabOf`) choosing the tab; `onTab` is not called. Manager 7.0.7+. */
  go?(path: string, opts?: { replace?: boolean }): void;
  /** One line of short readings, `tone` colours the value. Repeating the same items redraws nothing. */
  status(items: Array<{ label: string; value: string | number; tone?: 'ok' | 'bad' | 'warn' | 'off'; title?: string }>): void;
  /** One notice per key above the body; `null` removes it. Since 7.0.7 notices keep a fixed order whatever order they
   * arrive in: by `rank` (lower first, default 0), then by `notices` in the page's options, then by first arrival. */
  notice(key: string, kind: 'ok' | 'warn' | 'err' | 'info', content: string | HTMLElement | null, opts?: { title?: string; action?: SSAPageAction; rank?: number }): void;
  /** Mark the page as holding unsaved changes; the save bar shows while it does. Since 7.0.7 a move away inside the
   * panel (another tab, another plugin, Back) asks the panel's own "Leave / Stay" while it is set. */
  dirty(on?: boolean): boolean;
  /** Re-read `enabled.get()` into the switch. */
  refreshEnabled(): void;
  /** Run `save.run()` as the bar's button does. */
  save(): Promise<boolean>;
}

/** One reason a page cannot do its work right now, as `SSA.statusBlock` paints it. */
export interface SSAStatusFact {
  kind: 'warn' | 'err';
  key: 'server' | 'bridge' | 'save' | 'discord' | 'module';
  title: string;
  sub: string;
}

export interface SSA {
  /** The frontend SDK contract, `1`. New calls arrive without raising it: feature-detect with `typeof SSA.x === 'function'` or the `can*()` flags.
   * @since 4.0.2
   */
  version: number;
  /** @since 4.0.2 */
  ready(fn: (ssa: SSA) => void): void;
  /** @since 4.0.2 */
  registerTab(opts: TabDef): void;
  /** @since 4.0.2 */
  views: {
    /** @since 4.0.2 */
    mount(anchor: string | HTMLElement, render: (el: HTMLElement) => void, opts?: { when?: () => boolean }): () => void;
    /** @since 4.0.2 */
    replace(tabId: string, render: (el: HTMLElement) => void): void;
    /** A section of data on one of the manager's own screens, drawn under your plugin's name inside the screen's own redraw. `render(anchor)` returns text, `{ title?, rows?, text? }` (as a map card section) or null; at most 3 per plugin per anchor; an unknown anchor is refused with a warning. Returns the unregister. Display, so no capability. */ /** @since 7.0.3 */ section(anchor: 'game-settings' | 'economy' | 'traders', opts: { title?: string; render: (anchor: string) => string | { title?: string; rows?: Array<[string, string | number] | { label: string; value: string | number }>; text?: string } | null | void }): () => void;
  };
  /** @since 4.0.2 */
  actions: {
    /** @since 4.0.2 */
    player(fn: (player: any) => ActionEntry | ActionEntry[] | null): void;
    /** @since 4.0.2 */
    entity(kind: 'player' | 'vehicle' | 'chest' | 'base' | 'storage', fn: (entity: any) => ActionEntry | ActionEntry[] | null): void;
  };
  /** @since 4.0.2 */
  el(tag: string, props?: Record<string, any>, kids?: any): HTMLElement;
  /** @since 4.0.2 */
  mount(target: string | HTMLElement, content: string | HTMLElement): HTMLElement | null;
  /** @since 4.0.2 */
  toast(msg: string, kind?: 'ok' | 'err' | 'error' | 'info'): void;
  /** @since 4.0.2 */
  modal(opts: {
    title?: string;
    body: string | HTMLElement;
    actions?: Array<{ label: string; primary?: boolean; run?: () => boolean | void }>;
    wide?: boolean;
    dismissable?: boolean;
    /** Called once however the dialog closes: a button, ✕, the backdrop or Escape. */
    onClose?: () => void;
  }): { close: () => void; el: HTMLElement; body: HTMLElement };
  /** @since 4.0.2 */
  confirm(msg: string, opts?: { title?: string; okLabel?: string; cancelLabel?: string;
    /** The panel's own word for a common act as the OK button (`clearLog` "Clear log", `remove` "Remove", and since
     * 7.0.7 `save`, `leave`). Give `okLabel` too: a known act wins over it, and a manager that knows no acts shows it. */
    act?: 'clearLog' | 'remove' | 'save' | 'leave' }): Promise<boolean>;
  /** The panel's save toast, "Saved", with an optional second line. Feature-test it.
   * @since the release after 7.0.6
   */
  saved?(detail?: string): void;
  /** The panel's not-saved toast, "Not saved. <why>", the panel's own `set.notSaved` text; `why` is a sentence or a rejection (read through `apiError`). Feature-test it.
   * @since the release after 7.0.6
   */
  notSaved?(why?: string | SSAApiError | Error): void;
  /**
   * The one block at the top of a page saying why it cannot work right now, in the panel's words: the server
   * not running, the save unreadable, the bridge not connected, the Discord bot not connected, or your own module
   * switched off (`module.off()` answers true or a sentence). The FIRST unmet need is shown, nothing while all are
   * met; it re-reads every 5 s while on screen. Feature-test it.
   * @since the release after 7.0.6
   */
  statusBlock?(opts: { needs?: Array<'server' | 'save' | 'bridge' | 'discord'>; module?: { name?: string; off(): boolean | string; action?: SSAPageAction }; el?: HTMLElement;
    /** Your own words for a reason, by its key (`server`, `save`, `bridge`, `discord`, `module`) or from a function of
     * the fact: a string replaces the second line, `{ title, sub, action }` any part. The panel's words where it says nothing.
     * Since 7.0.7, which also draws a wordless placeholder line until the first answer. */
    text?: Partial<Record<'server' | 'save' | 'bridge' | 'discord' | 'module', string | { title?: string; sub?: string; action?: SSAPageAction }>> |
      ((fact: SSAStatusFact) => string | { title?: string; sub?: string; action?: SSAPageAction } | null | undefined) }):
    { el: HTMLElement; refresh(): Promise<SSAStatusFact | null>; state(): SSAStatusFact | null; stop(): void };
  /** Disable a control while the running game is not there (the bridge, or with `need: 'server'` the server alone), with the panel's reason as its title, and enable it again when it comes back. Feature-test it.
   * @since the release after 7.0.6
   */
  needsGame?(control: HTMLElement, opts?: { need?: 'bridge' | 'server' }): { refresh(): void; stop(): void };
  /** A base chosen from the save's flagged bases, searched by name, owner or squad; `null` on cancel. Feature-test it.
   * @since the release after 7.0.6
   */
  pickBase?(opts?: { title?: string }): Promise<{ id: number; flagId?: number; name?: string; owner: string | null; squad: string | null; x: number; y: number; z?: number; sector: string | null } | null>;
  /** A Discord channel (or with `kind: 'role'` a role) chosen in a dialog, through the panel's own picker; `null` when
   * closed without a choice, and with `multi` the list of ids. Feature-test it.
   * @since the release after 7.0.6
   */
  pickChannel?(opts?: { value?: string | string[]; kind?: 'channel' | 'role'; multi?: boolean; title?: string; okLabel?: string }): Promise<string | string[] | null>;
  /** @since 4.0.2 */
  menu(title: string, entries: ActionEntry[], opts?: any): void;
  /** @since 4.0.2 */
  theme: { setTokens(tokens: Record<string, string>, opts?: { selector?: string }): void; injectCss(css: string): void };
  /**
   * Merge strings into the panel's dictionary by hand. For your OWN screens, ship locale files
   * instead: `payload/web/i18n/<lang>.json`, declared as `"web": { …, "i18n": "web/i18n" }`. The
   * panel fetches the reader's language for you before your script runs, so a tab label registered
   * at load time is translated too. This call stays for overriding one of the panel's own strings.
   * @since 4.0.2
   */
  i18n: { add(lang: string, dict: Record<string, string>): void; override(lang: string, dict: Record<string, string>): void };
  /**
   * Translate one string. Keys are flat dotted strings and start `pl.<your plugin id>.` — the panel
   * keeps ONE dictionary for itself and every plugin, and a nested key never resolves.
   *
   * `fallback` is the English a reader sees when nothing translates the key, and it is what makes
   * locale files additive: with none at all, a screen renders exactly as it did before. Leaving it
   * out puts the KEY on screen for every untranslated language, and `check-plugins` fails on it.
   *
   * `vars` replaces `{name}` for each of its own keys. Use it rather than concatenating a
   * translated fragment with a number or a name: word order is not the same in nineteen languages.
   * The values go in as given, so the result is text: hand it to `text:` or `textContent`, and escape
   * the whole sentence before writing it into `html:`.
   * @since 4.0.2
   */
  t(key: string, fallback?: string, vars?: Record<string, any>): string;
  /** @since 4.0.2 */
  lang(): string;
  /**
   * The editor for a text players read in several languages: a growing textarea, one tab per
   * language with the server's own first and marked as the default, token chips that insert at the
   * caret, and a character count. `value` is the server-language text and `i18n` the per-language
   * map; `onChange` gets both on every edit, with blank languages dropped.
   *
   * `defaults` is the built-in text per language, what a reader gets when nothing is written. The box
   * SHOWS it instead of standing empty, a Reset button brings it back, and a box still reading it is
   * returned blank, so your stored config stays small and your shipped wording keeps reaching players.
   * A token's `title` is its hover (an example value), `kind` styles it (`player` is drawn dashed), and
   * `tokenNote` is one line under the chips. `setTokens()` redraws the chips, for a route that changed.
   * @since 5.56.0
   */
  locText(opts: {
    value?: string;
    i18n?: Record<string, string>;
    onChange?: (value: string, i18n: Record<string, string>) => void;
    rows?: number;
    placeholder?: string;
    maxLength?: number;
    label?: string;
    /** Since 7.0.6: the box's spoken name when its visible label is outside the editor (with `label` it is not needed). Older managers ignore it. */
    name?: string;
    help?: string;
    tokens?: { token: string; label?: string; title?: string; kind?: string }[];
    tokenNote?: string;
    defaults?: Record<string, string>;
    languages?: { code: string; name: string }[];
    serverLang?: string;
    /** Since 7.0.3: fold the editor to one row (label, current text, own or built-in) that opens it. Older managers ignore it and draw the full editor. */
    compact?: boolean;
    /** Compact only: start open. */
    open?: boolean;
    /** Compact only: a node drawn before the row's summary, such as the message's own switch. */
    lead?: HTMLElement;
    /** Since 7.0.3: offer the tokens in one "Insert placeholder" picker in the foot instead of the "Insert a value" fold. Defaults to `compact`. */
    tokenPicker?: boolean;
  }): {
    el: HTMLElement;
    get(): { value: string; i18n: Record<string, string> };
    set(value: string, i18n?: Record<string, string>): void;
    setDefaults(map: Record<string, string>): void;
    setTokens(list: { token: string; label?: string; title?: string; kind?: string }[], note?: string): void;
    /** Compact editors: open (or, with false, close) the editor under its row. Absent on older managers. */
    open?(on?: boolean): void;
  };
  /**
   * The plugin page skeleton: the intro line and ONE on/off switch, a tab strip (only with more than one
   * tab), one status line of short readings, one notice slot, the body and the settings screens' own save
   * bar, shown only when there is something to save and never on a read-only tab. Draw your tab into
   * `page.body`. The panel's workspace bar already names the plugin: do not draw a title of your own.
   * Newer managers only: test `if (SSA.page)` and keep your own frame otherwise.
   * @since 7.0.3
   */
  page?(root: HTMLElement, opts: {
    intro?: string | HTMLElement;
    /** The plugin's master switch. `set` saves it at once; a `false` or `{ ok: false, error }` answer puts it back.
     * `label` is read while it is on and `labelOff` while it is off. Since the release after 7.0.6 a label with no
     * `labelOff` is not shown: the row reads the plugin's name with On or Off, so "X is on" never stands beside Off. */
    enabled?: { get(): boolean; set(on: boolean): any; label?: string; labelOff?: string; hint?: string };
    tabs?: Array<{ id: string; label: string; icon?: string; count?: number | string; readOnly?: boolean }>;
    active?: string;
    /** Since 7.0.7 `info` says why: `again` when the reader pressed the tab already open (the page is back at its
     * top; refresh it), `sub` the address under the tab and `path` the whole one. Older managers pass only `id`. */
    onTab?(id: string, info?: { sub: string; path: string; again: boolean }): void;
    /** With `route: true`, which tab a deeper address belongs to when its first segment is no tab id. Manager 7.0.7+. */
    tabOf?(path: string): string | null | undefined;
    /** The order notices stand in, by key. Manager 7.0.7+. */
    notices?: string[];
    /** A link per tab instead of a button, for a plugin that routes by URL. */
    href?(id: string): string;
    /** One save for the whole page. `run` resolves `false` or `{ ok: false, error }` to report a refusal.
     * `applies` puts the settings screens' line under Save: `live`, `restart`, `server`, `economy` or your own sentence. While the page is dirty, leaving the browser page asks first. */
    save?: { run(): any; discard?(): void; label?: string; applies?: 'live' | 'restart' | 'server' | 'economy' | string };
    /** Give every tab its own address (`#plugins/p/<id>/<tab>`) through `SSA.route`: tabs are links, Back and Forward walk them, a reload opens the same one. */
    route?: boolean;
  }): SSAPage;
  /** `fn(on)` once this plugin's master switch (the panel's row above your page, or `SSA.page`'s own) is flipped and
   * saved, so a status block repaints without watching the page's classes. `node` is any node of your page; the
   * listener stops once it has left the page. Answers a function that stops it. Feature-test it.
   * @since the release after 7.0.6
   */
  onMaster?(node: HTMLElement, fn: (on: boolean) => void): () => void;
  /** The pieces a plugin tab is built from, in the panel's own look. Newer managers only: test `if (SSA.ui)`.
   * @since 7.0.3
   */
  ui?: {
    /** @since 7.0.3 */
    section(opts: { title?: string; hint?: string; actions?: Array<HTMLElement | SSAPageAction>; body?: any;
      /** Draw the Settings card around it. */ card?: boolean;
      /** Lay the body on the Settings form grid (3, 2, 1 tracks by width); every row stands label over control. */ grid?: boolean }): HTMLElement;
    /** `section({ card: true, … })`: the panel's Settings card with its amber capital head. Feature-test it.
     * @since the release after 7.0.6
     */
    card?(opts: { title?: string; hint?: string; actions?: Array<HTMLElement | SSAPageAction>; body?: any; grid?: boolean }): HTMLElement;
    /** The master switch row, one anatomy everywhere: the label, one line of what off means, the switch at the end. Feature-test it.
     * @since the release after 7.0.6
     */
    master?(opts: { on?: boolean; label?: string; labelOff?: string; hint?: string; disabled?: boolean;
      /** The name the row reads with On or Off when there is no `labelOff`; your plugin's name by default. */ name?: string;
      onChange?(on: boolean, input: HTMLInputElement): void }): HTMLElement;
    /** A date and time as the panel writes one, with the year; the dash for none. Feature-test it.
     * @since the release after 7.0.6
     */
    dateTime?(ts: number | string | Date | null): string;
    /** A time-zone choice: this browser's zone and UTC first, then every zone the browser knows. Feature-test it.
     * @since the release after 7.0.6
     */
    timeZone?(opts?: { value?: string; label?: string; onChange?(zone: string): void }): { el: HTMLSelectElement; value(): string; set(zone: string): void };
    /** Days (Monday is 1; none means every day), a clock time and, unless `zone: false`, a zone, with a line saying it in words. Feature-test it.
     * @since the release after 7.0.6
     */
    schedule?(opts?: { value?: { days?: number[]; time?: string; tz?: string }; zone?: boolean; onChange?(v: { days: number[]; time: string; tz: string }): void }):
      { el: HTMLElement; value(): { days: number[]; time: string; tz: string }; set(v: { days?: number[]; time?: string; tz?: string }): void };
    /** The Live Map's 5×5 sector grid (D4 top left to Z0 bottom right); `multi: false` keeps one. Feature-test it.
     * @since the release after 7.0.6
     */
    sectors?(opts?: { value?: string[] | string; multi?: boolean; label?: string; onChange?(list: string[]): void }): { el: HTMLElement; value(): string[]; set(list: string[]): void };
    /** The Settings Discord picker for a channel (or `kind: 'role'`), the id behind its ID toggle; with the bot not connected it says so once and opens the id box. Feature-test it.
     * @since the release after 7.0.6
     */
    channel?(opts?: { value?: string | string[]; multi?: boolean; kind?: 'channel' | 'role'; onChange?(v: string | string[]): void }):
      { el: HTMLElement; input: HTMLInputElement; value(): string | string[]; set(v: string | string[]): void };
    /** Rows the owner adds, removes, moves and edits in place, in the panel's look. `render` draws a row's summary
     * (text or a node); `edit` draws its editor under the row and calls `change(patch)` as the owner types (an object
     * patch is merged, anything else replaces the item), which redraws the summary; `add` returns the new item or a
     * promise of one (null adds nothing), and the new row opens in its editor. `reorder: false` drops the move buttons,
     * `confirmRemove` (true or your sentence) asks before a row goes. `onChange` gets a copy of the list. Feature-test it.
     * @since the release after 7.0.6
     */
    list?<T = any>(opts: { items?: T[]; render?(item: T, i: number): string | Node; edit?(item: T, change: (patch: Partial<T> | T) => void, i: number): Node | null | void;
      add?(): T | null | undefined | Promise<T | null | undefined>; onChange?(items: T[]): void; addLabel?: string; empty?: string; reorder?: boolean; confirmRemove?: boolean | string }):
      { el: HTMLElement; items(): T[]; set(items: T[]): void; open(i: number | null): void };
    /** A choice of a few options in the panel's segmented pill, a radiogroup the arrow keys, Home and End move
     * through (a disabled option is skipped). `onChange` runs on the owner's pick, never on `set()`. Feature-test it.
     * @since the release after 7.0.6
     */
    segmented?(opts: { options: Array<string | { value: any; label?: string; disabled?: boolean; title?: string }>; value?: any; label?: string;
      onChange?(value: any): void }): { el: HTMLElement; get(): any; set(value: any): void };
    /** The panel's one page-level tab bar (an underline under the open tab), for the views of a screen; a choice
     * inside a card is `segmented`. A tablist the arrow keys, Home and End move along; with `href` every tab is a link.
     * `onChange` runs on the owner's pick, never on `set()`. `SSA.page({ tabs })` draws the same bar. Feature-test it.
     * @since the release after 7.0.6
     */
    tabs?(opts: { tabs: Array<{ id: string | number; label?: string; icon?: string; count?: string | number; title?: string; disabled?: boolean }>;
      active?: string | number; label?: string; href?(id: string | number): string | null; onChange?(id: string): void }):
      { el: HTMLElement; get(): string; set(id: string | number): void };
    /** A control whose precondition is known before the press (no channel, the plugin switched off): disabled, with
     * the reason in words beside it and as its title, the panel's own gate. An empty reason enables it again. Feature-test it.
     * @since the release after 7.0.6
     */
    gate?(control: HTMLElement, reason: string): void;
    /** `SSA.statusBlock` under the kit's name: the panel's one notice saying the game server, the save, the bridge,
     * the Discord bot or your module is not there, with what to do. Feature-test it.
     * @since the release after 7.0.6
     */
    status?(opts: Parameters<NonNullable<SSA['statusBlock']>>[0]): ReturnType<NonNullable<SSA['statusBlock']>>;
    /** @since 7.0.3 */
    row(opts: { label: string; hint?: string; control?: any; unit?: string; above?: boolean; /** Inside a `grid` section, take the whole line. */ wide?: boolean }): HTMLElement;
    /** The panel's one switch, with an optional label and no On/Off word.
     * @since 7.0.3
     */
    switch(opts: { checked?: boolean; disabled?: boolean; label?: string; title?: string; onChange?(checked: boolean, input: HTMLInputElement): void }): HTMLElement;
    /** @since 7.0.3 */
    notice(kind: 'ok' | 'warn' | 'err' | 'info', content: string | HTMLElement, opts?: { title?: string; action?: SSAPageAction }): HTMLElement;
    /** @since 7.0.3 */
    empty(text: string, opts?: { icon?: string; action?: SSAPageAction }): HTMLElement;
    /** Settings that only matter while a parent is on: dimmed, with one note, while it is off.
     * @since 7.0.3
     */
    depends(opts: { note?: string; body?: any; on?: boolean }): { el: HTMLElement; set(parentOn: boolean): void };
    /** A selection bar for a list: hidden at 0, "Selected: n" and the actions otherwise. Its actions are disabled
     * at 0 with "Tick rows first" as their title; `always: true` keeps the bar on screen then.
     * @since 7.0.3
     */
    bulkBar(opts: { actions: Array<SSAPageAction & { danger?: boolean }>; onClear?(): void; always?: boolean }): { el: HTMLElement; set(n: number): void };
    /** A time as the panel writes it: relative within a week, a short date otherwise, the full time on hover.
     * @since 7.0.3
     */
    date(ts: number | string | Date | null, opts?: { absolute?: boolean }): HTMLElement;
    /** @since 7.0.3 */
    dateText(ts: number | string | Date | null, opts?: { absolute?: boolean }): string;
    /** A length of time in seconds as the panel writes it, the two largest units ("2 h 5 min"). Feature-test it.
     * @since the release after 7.0.6
     */
    duration?(sec: number): string;
    /** How long ago a time was, as the panel writes it ("5 min ago"); the dash for none. Feature-test it.
     * @since the release after 7.0.6
     */
    age?(ts: number | string | Date | null, now?: number): string;
    /** The panel's one mark for a value that is not there, as a node. Feature-test it.
     * @since the release after 7.0.6
     */
    dash?(): HTMLElement;
  };
  /**
   * The panel's picture control, for EVERY config value that is the address of a picture: a URL box,
   * an Upload button, a status line and a preview. An upload is stored by the manager and the box
   * receives its `/uploads/…` address, which `onChange` gets exactly like a typed one. Pass `input`
   * to add the button to a text box you already drew. If the address goes into a Discord message,
   * send it through `host.discord.send`/`.dm` or `host.discord.attachUploads()` — Discord cannot
   * fetch the panel. Newer managers only: test `typeof SSA.imageField === 'function'` and keep a plain box otherwise.
   * @since 5.59.2
   */
  imageField?(opts: {
    value?: string;
    onChange?: (url: string) => void;
    input?: HTMLInputElement;
    label?: string;
    placeholder?: string;
    /** The panel's Public URL, for a picture Discord fetches by ADDRESS: when empty, an upload says Discord cannot reach it. */
    publicUrl?: string | (() => string);
    /** Adds "Choose from uploads": a grid of the pictures already stored on this manager, so one file serves many places. */
    uploads?: boolean;
  }): { el: HTMLElement; input: HTMLInputElement; get(): string; set(url: string): void };
  /**
   * A fetch bound to your backend routes (`/api/plugin-host/<id>/…`), resolving WHICH plugin is
   * asking at the moment you call it. The panel only knows that inside a synchronous stretch it
   * started itself — loading your script, a `ready()` callback, a `render()` — so a call from a
   * timer, a click handler or a `.then` has no plugin attached and is refused with
   * `plugin_unresolved`. Prefer `apiClient()`.
   *
   * REJECTS on a non-2xx and on a network failure; see `apiClient` for the error shape.
   * @since 4.0.2
   */
  api<T = any>(path: string, opts?: RequestInit): Promise<T>;
  /**
   * The client to hold. Captures the binding to your plugin while it is still known — call it once,
   * at the top of your script — and stays correct for the life of the tab.
   *
   * Sets `credentials`, JSON-encodes an object `body` with its `Content-Type`, and REJECTS rather
   * than hiding a failure: a 403, a 404, a 500 and a dropped connection are not an empty list, and
   * `(r.items || [])` over a swallowed failure draws a screen that says nothing is configured when
   * the truth was about the request. Feed the rejection to `apiError()` and put the sentence on the
   * screen — a throwing client with nowhere to print only moves the silence.
   * @since 5.13.0
   */
  apiClient(): <T = any>(path: string, opts?: RequestInit) => Promise<T>;
  /**
   * An address for each screen inside your page. Your page is `#plugins/p/<id>`; the part after the
   * next `/` is yours. Call `client()` once at the top of your script, like `apiClient()`.
   *
   * Draw a control that opens a screen as `<a href={route.href(sub)}>`, handle only a plain left
   * click in the page (then `route.go(sub)`), and leave a middle, ctrl, cmd or shift click to the
   * browser: that is what opens the screen in a new tab. `get()` is what the address names when
   * your `render()` runs; `onChange` hears Back, Forward and an address followed while the page is
   * open. Feature-test it: an older manager has no `route` and opens your first screen instead.
   * @since 6.2.0
   */
  route?: {
    /**
     * Pass any node of your page (`client(root)`) to bind the address to the plugin that owns it, so a
     * call made after an `await` cannot land on another plugin's page; with no node it binds to the
     * plugin whose script is running.
     * @since 6.2.0
     */
    client(node?: Element): {
      href(sub?: string): string;
      get(): string;
      go(sub?: string, opts?: { replace?: boolean }): void;
      onChange(fn: (sub: string) => void): void;
    };
  };
  /**
   * One sentence for a rejection, in the order that matters: the route's own `reason` (it is the
   * only layer that knows which value was over which limit), then the expired-session case, then the code.
   * @since 5.13.0
   */
  apiError(err: SSAApiError | Error | null, fallback?: string): string;
  /** @since 4.0.2 */
  on(evt: string, fn: (payload: any) => void): () => void;
  /** @since 4.0.2 */
  emit(evt: string, payload?: any): void;
  /** @since 4.0.2 */
  socket: { on(evt: string, fn: (payload: any) => void): void };
  /** @since 4.0.2 */
  provide(name: string, api: any): void;
  /** @since 4.0.2 */
  consume<T = any>(name: string): T | null;
  /** @since 4.0.2 */
  premium(): boolean;
  /** @since 4.0.2 */
  admin(): { isDefault?: boolean; permissions?: string[] } | null;
  /**
   * Who is signed in to this panel: `{ id, name }`, or `null` when nobody is or there is no panel
   * behind the SDK. `id` is a string, `null` for the built-in recovery admin. The same pair a backend
   * route reads as `req.admin`; unlike `admin()` it will not change shape.
   * @since 6.2.0
   */
  me(): { id: string | null; name: string } | null;
  /** @since 4.0.2 */
  refreshGates(): void;

  // ── native UI building blocks (render plugin UIs that are pixel-identical to the panel) ──
  /** A panel SVG sprite icon node: `<svg class="ico [cls]"><use href="#i-<id>"/></svg>`. Never use emoji.
   * @since 4.0.2
   */
  icon(id: string, cls?: string): SVGElement;
  /** Native clickable table cells — identical markup/behaviour to the Log Viewer.
   * @since 4.0.2
   */
  cell: {
    /** Player name → opens the native player modal on click (admin-actions if no name). With both values
     * the Steam ID is a second line under the name (and its title); `{ inline: true }` keeps one line.
     * @since 4.0.2
     */
    player(name?: string | null, steamId?: string | null, opts?: { inline?: boolean }): Node;
    /** World coordinate → centres the native Live Map on click. The sector leads ("B2 · X … Y …"); `{ sector: false }` leaves it out.
     * @since 4.0.2
     */
    location(x: number, y: number, z?: number, opts?: { sector?: boolean }): Node;
    /** Item code → shows the item-preview popover on click (same as the Log Viewer).
     * @since 4.0.2
     */
    item(code?: string | null, label?: string): Node;
    /** Coloured status label. kind: 'ok'|'bad'|'warn'|'muted' or a number 0–5 (stable palette).
     * @since 4.0.2
     */
    tag(text: string, kind?: 'ok' | 'bad' | 'warn' | 'muted' | number): HTMLElement;
  };
  /** A full native data-table with search, click-to-sort headers and pagination. Returns { el, refresh }.
   * Drawn as the panel's own table: headers in sentence case, the panel's empty state (with Clear filters
   * while a search hides every row) and the panel's search width.
   * @since 4.0.2
   */
  table(opts: {
    columns: Array<{ key: string; label: string; sort?: boolean; sortVal?: (row: any) => any; render: (row: any) => Node; tdClass?: string; thClass?: string;
      /** Number column: right-aligned and as wide as its values. Automatic when every `row[key]` is a number (never judged by `sortVal`);
       * `true` forces it, `false` refuses it, and a column with tdClass/thClass keeps its own classes. */
      numeric?: boolean;
      /** The panel's column kind, stated outright: identity, short fact, date, number, THE flexible column, row
       * actions. Without it a numeric column of epoch milliseconds is drawn as a date. Manager 7.0.7+. */
      kind?: 'id' | 'fact' | 'date' | 'num' | 'flex' | 'act';
      /** The phone card's title: drawn first, full width, without a label. Defaults to the first `kind: 'id'`
       * column; `false` opts a column out. The release after 7.0.6. */
      title?: boolean }>;
    rows: (() => any[]) | any[];
    search?: (row: any) => string;
    searchPlaceholder?: string;
    pageSize?: number;
    /** The choices of the Per page control; `false` keeps one fixed page of `pageSize`. */
    pageSizes?: number[] | false;
    sort?: { key: string; dir?: 'asc' | 'desc' };
    empty?: string | (() => string);
    onRefresh?: () => void;   // adds a native refresh icon-button to the toolbar
    toolbar?: Node[];         // extra toolbar buttons/nodes (placed before the count)
    /** Up to 640 px the rows become the panel's cards, each value under its column's name; `'scroll'` keeps the table a table (no card, no column name before a value): a wide table scrolls sideways, and a table your own CSS lays out on a phone keeps your layout alone. */
    phone?: 'cards' | 'scroll';
    /** Row selection, manager 7.0.7+ (an older one ignores it): a tick column with a select-page box in its head,
     * keyboard reachable, kept by key across pages and searches. `key` (a field name or a function) names a row, default `row.id`; with `actions` the panel's bulk bar shows the count
     * and your buttons while rows are ticked, each `run` getting the ticked rows. */
    select?: true | { key?: string | ((row: any) => string | number); actions?: Array<{ label: string; run(rows: any[]): any; danger?: boolean }>;
      /** Your own bar from `SSA.ui.bulkBar` instead of the table's. */ bulk?: { el: HTMLElement; set(n: number): void }; always?: boolean; onChange?(rows: any[]): void };
  }): { el: HTMLElement; refresh: () => void; search: HTMLInputElement;
    /** With `select`, manager 7.0.7+: the ticked rows, their keys, untick all, tick these keys. */
    selected?(): any[]; selectedKeys?(): string[]; clear?(): void; select?(keys: string[]): void };

  // ── native affordances (open the built-in UI a plugin can't rebuild) ──
  /** Open a player's detail card. Pass `steamId` when you have it: two players can share a name,
   *  and a card asked for by name alone cannot open for either of them.
   * @since 4.0.2
   */
  openPlayer(name: string, steamId?: string): void;
  /** @since 4.0.2 */
  openPlayerAdmin(steamIdOrName: string, name?: string): void; // open the admin-actions menu
  /**
   * Open the admin menu of one player or vehicle by id, the menu the Live Map opens. `kind` is
   * `'player'` (a SteamID) or `'vehicle'` (the save row id the map card shows). Resolves to `true`
   * when a menu opened and `false` when not (no bridge, an unknown kind, no such vehicle); the panel
   * says why in a toast. A vehicle is found on the Live Map's data, or in a fresh map read when the
   * map has not been opened: that read has the saved position and no running-game id, so recovery
   * verbs address the vehicle by position. Feature-detect with `canOpenEntityAdmin()`.
   * @since 6.2.0
   */
  openEntityAdmin(kind: 'player' | 'vehicle', id: string | number): Promise<boolean>;
  /** @since 4.0.2 */
  showOnMap(x: number, y: number, z?: number): void;           // centre the Live Map on a coordinate
  /** @since 4.0.2 */
  itemPreview(elOrCode: HTMLElement | string, anchor?: HTMLElement): void; // show the item-preview popover
  /** @since 4.0.2 */
  showTab(name: string): void;                                 // switch to a native panel tab
  /**
   * The panel's record card for one game code: every published field, the cross-linked lists, and
   * what only this server knows (how many exist in the save, the trader price, a Give button).
   * `onUse` adds a *Use this* button that closes the card and hands the code back. Feature-detect
   * with `canOpenRecord()`.
   * @since 5.4.0
   */
  openRecord(code: string, opts?: { domain?: 'items' | 'vehicles' | string; onUse?: (code: string) => void; useLabel?: string }): void;

  // ── native pickers (Promise; also accept opts.onPick / opts.onCancel) ──
  /** @since 4.0.2 */
  pickItem(opts?: {
    domain?: 'items' | 'vehicles';
    category?: string;
    title?: string;
    onPick?: (it: any) => void;
    onCancel?: () => void;
  }): Promise<{ id: string; code: string; name: string; image: string | null } | null>;
  /** `multi: true` keeps the picker up and resolves every pick in order when it is closed; `cart: true` gathers the picks with a count each (a repeat pick adds to it, a chip takes one out) and resolves the cart on Done, or null when it is put down. */ /** @since 4.0.2 */ pickItem(opts: { domain?: 'items' | 'vehicles'; category?: string; title?: string; multi?: boolean; cart?: boolean; count?: boolean; onPick?: (it: any) => void; onDone?: (items: Array<{ id: string; code: string; name: string; image: string | null; count: number }>) => void; onCancel?: () => void }): Promise<Array<{ id: string; code: string; name: string; image: string | null; count: number }> | null>;
  /** @since 4.0.2 */
  pickVehicle(opts?: any): Promise<{ id: string; code: string; name: string; image: string | null } | null>;
  /** @since 4.0.2 */
  pickPlayer(opts?: { title?: string }): Promise<{ steamId: string; name: string } | null>;

  /**
   * Ask the reader for a place on the Live Map; `note` is your own translated sentence shown while it waits. Resolves `{ x, y }`
   * in centimetres, or `null` on any cancel (Cancel, Escape, a second call, a tab switch, no map access, an older manager).
   * `{ ground: true }` adds `{ z, from: "sky" }` from a trace (it can stop on a roof), `null` when unreadable. Going to the map
   * re-renders your tab before it settles: keep the point in plugin state, never a node. Feature-detect with `canPickOnMap()`.
   * @since 5.23.0
   */
  pickOnMap(opts?: { note?: string; ground?: boolean; onPick?: (p: SSAMapPoint) => void; onCancel?: () => void }): Promise<SSAMapPoint | null>;

  /**
   * The Live Map: your own layers in its layer list, its coordinates both ways and its right-click
   * menu. Needs `map:layers` / `map:actions` in plugin.json `capabilities`. Feature-detect with `canMap()`.
   * @since 6.2.0
   */
  map: SSAMap;
  /** Admin console verbs under your plugin's name: `command()` adds one to the console's catalogue and builder; `run` is your own backend route (path under your plugin), which checks its own permission and answers `{ ok, lines }`. Up to 8 fields, required ones first. Refused with `{ ok: false, code }`: `verb_invalid`, `verb_taken_game`, `verb_taken_plugin`, `args_invalid`, `run_invalid`. Display, so no capability. */ /** @since 7.0.3 */ console: { command(def: { verb: string; label: string; run: string; args?: Array<{ name: string; label?: string; type?: 'text' | 'number' | 'bool' | 'player' | 'item' | 'coords' | 'enum'; options?: string[]; required?: boolean }> }): { ok: boolean; code?: string; reason?: string } };

  // ── data helpers (same endpoints the panel uses) ──
  /** @since 4.0.2 */
  onlinePlayers(): Promise<any[]>;
  /** @since 4.0.2 */
  itemInfo(codes: string | string[]): Promise<any[]>;
  /** @since 4.0.2 */
  searchItems(query: string, opts?: { domain?: 'items' | 'vehicles' | 'all' | string; reject?: boolean }): Promise<any[]>;
  /** @since 7.0.3 */
  bridgeNeeds: SSABridgeNeeds & { client(): SSABridgeNeeds };
  /** The manager's form for the settings your manifest declares, drawn into `el`: fields, credentials and the save bar,
   * saved through the settings route. For a manifest whose `settings` says `"placement": "tab"`, which keeps the form off
   * your page's other tabs and your card. Resolves whether it was drawn (false on a manager without it: `canSettingsForm`).
   * @since 7.0.6
   */
  settingsForm(el: HTMLElement): Promise<boolean>;

  // ── capability flags (feature-detect before wiring an affordance up) ──
  /** @since 4.0.2 */
  canOpenPlayer(): boolean;
  /** Does this panel have `openEntityAdmin` behind it?
   * @since 6.2.0
   */
  canOpenEntityAdmin(): boolean;
  /** @since 4.0.2 */
  canShowOnMap(): boolean;
  /** @since 4.0.2 */
  canItemPreview(): boolean;
  /** @since 4.0.2 */
  canPickItem(): boolean;
  /** @since 5.4.0 */
  canOpenRecord(): boolean;
  /** @since 5.23.0 */
  canPickOnMap(): boolean;
  /** @since 6.2.0 */
  canMap(): boolean;
  /** Can this panel draw your declared settings form on your own tab (`settingsForm`)?
   * @since 7.0.6
   */
  canSettingsForm(): boolean;
}

// ── Public Field Console frontend: window.FC (payload/fc/plugin.js) ───────────
// Mirrors SSA minus the admin-only bits. Feed it with PUBLIC routes (host.routes.public.*).
export interface FC {
  /** The Field Console SDK contract: `2` once `blocks`, `site` and `style` exist, `1` before. Feature-detect newer calls: `typeof FC.apiClient === 'function'`.
   * @since 4.0.2
   */
  version: number;
  /** @since 4.0.2 */
  ready(fn: (fc: FC) => void): void;
  /** `icon` is a sprite id of the console (`i-users`, `i-map`, …). Namespace `id`: an id the console already ships takes that screen over.
   * @since 4.0.2
   */
  registerTab(opts: { id: string; label: string; icon?: string; order?: number; render: (el: HTMLElement) => void }): void;
  /** @since 4.0.2 */
  views: { mount(anchor: string | HTMLElement, render: (el: HTMLElement) => void, opts?: { when?: () => boolean }): () => void; replace(viewId: string, render: (el: HTMLElement) => void): void };
  /** @since 4.0.2 */
  el(tag: string, props?: Record<string, any>, kids?: any): HTMLElement;
  /** @since 4.0.2 */
  mount(target: string | HTMLElement, content: string | HTMLElement): HTMLElement | null;
  /** @since 4.0.2 */
  toast(msg: string, kind?: string): void;
  /** @since 4.0.2 */
  modal(opts: {
    title?: string;
    body: string | HTMLElement;
    actions?: Array<{ label: string; primary?: boolean; run?: () => boolean | void }>;
    dismissable?: boolean;
    onClose?: () => void;
  }): { close: () => void; el: HTMLElement; body: HTMLElement };
  /** Answers `false` however the reader closes it other than OK.
   * @since 4.0.2
   */
  confirm(msg: string, opts?: { title?: string; okLabel?: string; cancelLabel?: string }): Promise<boolean>;
  /** @since 4.0.2 */
  theme: { setTokens(tokens: Record<string, string>, opts?: { selector?: string }): void; injectCss(css: string): void };
  /** The console loads your `web.i18n` files (the panel's) before your script runs. `add()` merges strings by hand.
   * @since 4.0.2
   */
  i18n: { add(lang: string, dict: Record<string, string>): void; override(lang: string, dict: Record<string, string>): void };
  /** Fills `{name}` from `vars` as given, so the result is text: escape it before writing it into markup.
   * @since 4.0.2
   */
  t(key: string, fallback?: string, vars?: Record<string, any>): string;
  /** @since 4.0.2 */
  lang(): string;
  /**
   * Your public route (`/api/plugin-public/<id>/…`). Does NOT reject on a non-2xx: a 403 resolves with
   * the route's body. Resolves which plugin is asking at CALL time, so from a click handler or a timer
   * it asks `/_/` instead. Prefer `apiClient()`.
   * @since 4.0.2
   */
  api<T = any>(path: string, opts?: RequestInit): Promise<T>;
  /**
   * The client to hold, the Field Console's twin of `SSA.apiClient()`. Call it once at the top of your
   * script. It REJECTS on a non-2xx with `{ status, code, reason?, body }`, and refuses with
   * `plugin_unresolved` if it was captured outside your script. Feature-detect it on an older manager.
   * @since 5.53.0
   */
  apiClient(): <T = any>(path: string, opts?: RequestInit) => Promise<T>;
  /** One sentence for a rejection: the route's own `reason` first.
   * @since 5.53.0
   */
  apiError(err: { status?: number; code?: string; reason?: string } | Error | null, fallback?: string): string;
  /** @since 4.0.2 */
  on(evt: string, fn: (payload: any) => void): () => void;
  /** @since 4.0.2 */
  emit(evt: string, payload?: any): void;
  /** @since 4.0.2 */
  provide(name: string, api: any): void;
  /** @since 4.0.2 */
  consume<T = any>(name: string): T | null;
  /** @since 4.0.2 */
  go(viewId: string): void;
  /** Who is signed in on this page, from the session it already read (no request); null for nobody.
   *  `FC.on('visitor', fn)` hears every later answer. The server still decides: use `host.routes.player`.
   * @since 5.53.0
   */
  visitor(): { steamId: string | null; discordId: string | null; name: string | null; via: 'discord' | 'steam' } | null;
  /** The calls that need to know which plugin is asking, bound to yours. Take it at load (or in
   *  `FC.ready`) and use it after an `await`, when the console no longer knows who is calling.
   *  Manager 5.53+; feature-detect with `typeof FC.self === 'function'`.
   * @since 5.53.0
   */
  self(): { id: string; registerTab(opts: Parameters<FC['registerTab']>[0]): void; api: FC['api']; apiClient: FC['apiClient'] };
  /** Site blocks (`FC.version` 2): draw a block declared under `fc.blocks` in plugin.json wherever the owner placed it
   *  in the site builder. `id` is the manifest's block id; call it while your script loads. `set` holds the owner's
   *  settings (a text setting is a language map: `ctx.text(set.title)`); a throw shows the block's error note.
   * @since 7.0.3
   */
  blocks: {
    /** @since 7.0.3 */
    register(id: string, def: {
      render(el: HTMLElement, set: Record<string, any>, ctx: FCBlockContext): void;
      /** Called once a second while the block is on screen. */
      tick?(el: HTMLElement, set: Record<string, any>, ctx: FCBlockContext): void;
    }): void;
  };
  /** The published site as this visitor gets it (`GET /api/public/site`), and one page with its blocks. Rejects with `{ status, code }`.
   *  Inside the site builder's preview it is the draft as the chosen audience gets it. `FC.on('site', fn)` hears the
   *  same answer once every plugin has loaded (a listener added later gets it at once).
   * @since 7.0.3
   */
  site: { get<T = any>(): Promise<T>; page<T = any>(id: string): Promise<T> };
  /** A layer of your own on the console's maps (the zone map and the My Stuff map): `draw` paints into its own box over
   *  the island on every refresh while the reader has it switched on, the legend names it in the map's layer list.
   *  Your drawing never takes a press: the map's gestures go on working over it. Returns the call that takes it off.
   * @since 7.0.3
   */
  map: {
    /** @since 7.0.3 */
    layers: {
      add(id: string, def: {
        draw(el: HTMLElement, map: FCMapDraw): void;
        /** A plain label, or a label with a colour and up to 12 coloured keys. */
        legend?: string | { label: string; color?: string; items?: Array<{ label: string; color?: string }> };
        /** Which maps it goes on; both when absent. */
        maps?: Array<'zones' | 'mine'>;
      }): () => void;
    };
  };
  /** The theme's colours as the page has them now (`--bg`, `--panel`, `--accent`… or the names you ask for).
   * @since 7.0.3
   */
  style: { vars(names?: string[]): Record<string, string> };
}

/** What a site block's `render` gets beside its settings. */
export interface FCBlockContext {
  lang: string;
  /** Fills `{name}` from `vars` as given, so the result is text: escape it before writing it into markup. */
  t(key: string, fallback?: string, vars?: Record<string, any>): string;
  /** The visitor's language out of a language map. */
  text(map: Record<string, string> | undefined): string;
  /** True on the first paint, false on a repaint (a language change, a late register). */
  first: boolean;
  /** The reader asked for less motion. */
  still: boolean;
  /** The page is the site builder's preview. */
  editing: boolean;
  /** Your plugin's API client, as `FC.apiClient()` gives it. */
  api: <T = any>(path: string, opts?: RequestInit) => Promise<T>;
  /** Your plugin id. */
  plugin: string;
}

/** What a map layer's `draw` gets: the island's box in world centimetres and the helpers that place a thing on it. */
export interface FCMapDraw {
  /** 'zones' or 'mine'. */
  kind: string;
  plugin: string;
  lang: string;
  world: { minX: number; maxX: number; minY: number; maxY: number };
  /** A world point as `left`/`top` percentages of the map, for `style="left:..%;top:..%"`. */
  pos(x: number, y: number): { left: number; top: number };
  /** A world length in centimetres as a percentage of the map's width. */
  size(cm: number): number;
  /** A screen length that stays the same size at every zoom, as a CSS value. */
  px(n: number): string;
  /** Write markup into an element, keeping the nodes that did not change. */
  patch(el: HTMLElement, markup: string): void;
  esc(s: unknown): string;
}

declare global { interface Window { SSA: SSA; FC: FC } }
