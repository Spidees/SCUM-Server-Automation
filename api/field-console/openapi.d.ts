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
  | 'key_in_url'
  | 'key_invalid'
  | 'key_missing'
  | 'key_revoked'
  | 'licence_locked'
  | 'method_not_allowed'
  | 'no_route'
  | 'no_such_page'
  | 'not_found'
  | 'origin_not_allowed'
  | 'rate_limited'
  | 'upstream_not_json'
  | 'upstream_timeout';

export interface ApiError {
  error: ErrorCode | string;
  reason?: string | null;
}

/** Every path; all are GET. */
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
  | '/stat-catalog'
  | '/leaderboards'
  | '/leaderboards/{category}'
  | '/events'
  | '/squads'
  | '/squads/{id}'
  | '/killfeed'
  | '/chat'
  | '/banlist'
  | '/economy'
  | '/economy/traders'
  | '/economy/traders/{id}/offer'
  | '/bunkers'
  | '/zone-map'
  | '/pages/{id}'
  | '/items'
  | '/items/{id}'
  | '/item-categories'
  | '/site'
  | '/site/pages/{id}'
  | '/posts'
  | '/posts/{slug}'
  | '/calendar'
  | '/discord'
  | '/plugins'
  | '/plugins/{id}/{path}';
