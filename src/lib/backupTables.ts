/**
 * The shop's own records a backup carries besides accounts, tools, history and parts (hunt R3C-5), in the order a
 * restore adds them (machines before their checks): never sessions, sign-in locks or secrets. 'tool_catalog' is
 * Türkiye's tool database (one settings row).
 */
export const SHOP_TABLES = ['machines', 'machine_owners', 'machine_checks', 'check_completions', 'machine_events', 'cales_state', 'cales_stock', 'cales_spare', 'cales_events', 'cales_requests', 'cales_checks', 'tool_catalog'] as const;
export type ShopTable = (typeof SHOP_TABLES)[number];
