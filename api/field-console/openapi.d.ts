// Types for the SCUM Server Automation Field Console API, version 1. Generated from the server's own table.

export type ApiVersion = 1;

export interface Page {
  total: number;
  offset: number;
  limit: number;
  /** The offset of the next page; null on the last one. */
  next: number | null;
  /** On a feed that takes `since`: the value to send as `since` next time. */
  cursor?: string | number | null;
}

export interface Envelope<T = unknown> {
  apiVersion: ApiVersion;
  data: T;
  page?: Page;
}

export type ErrorCode =
  | 'api_error'
  | 'api_off'
  | 'bad_cursor'
  | 'bad_id'
  | 'bad_json'
  | 'bad_period'
  | 'bad_span'
  | 'bad_types'
  | 'body_too_large'
  | 'disabled'
  | 'key_in_url'
  | 'key_invalid'
  | 'key_missing'
  | 'key_revoked'
  | 'leaderboards_unavailable'
  | 'licence_locked'
  | 'method_not_allowed'
  | 'no_route'
  | 'no_such_page'
  | 'not_found'
  | 'origin_not_allowed'
  | 'period_unavailable'
  | 'rate_limited'
  | 'stream_limit'
  | 'token_expired'
  | 'token_in_url'
  | 'token_invalid'
  | 'token_missing'
  | 'token_rate_limited'
  | 'token_scope_missing'
  | 'unreadable'
  | 'upstream_not_json'
  | 'upstream_timeout';

export interface ApiError {
  error: ErrorCode | string;
  reason?: string | null;
}

/** Every path; all answer GET. */
export type Path =
  | '/'
  | '/openapi.json'
  | '/status'
  | '/server'
  | '/app'
  | '/access'
  | '/texts'
  | '/overview'
  | '/game-stats'
  | '/player-history'
  | '/players'
  | '/players/new'
  | '/avatars'
  | '/stat-catalog'
  | '/leaderboards'
  | '/leaderboards/periods'
  | '/leaderboards/{category}'
  | '/events'
  | '/squads'
  | '/squads/{id}'
  | '/killfeed'
  | '/chat'
  | '/banlist'
  | '/banlookup'
  | '/economy'
  | '/economy/traders'
  | '/economy/traders/{id}/offer'
  | '/bunkers'
  | '/zone-map'
  | '/pages/{id}'
  | '/items'
  | '/items/{id}'
  | '/item-categories'
  | '/db-domains'
  | '/site'
  | '/site/pages/{id}'
  | '/posts'
  | '/posts/{slug}'
  | '/calendar'
  | '/discord'
  | '/vote'
  | '/layout'
  | '/plugins'
  | '/plugins/{id}/{path}';

/** Every write, as "METHOD /path". */
export type WriteCall =
  | 'POST /plugins/{id}/{path}'
  | 'POST /forms/{id}';
