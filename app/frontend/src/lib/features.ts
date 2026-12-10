/**
 * Feature switches read from the build environment (`VITE_*`, fixed when the bundle is built).
 *
 * Pluggy (Open Finance) is off until the integration is finished (owner, 2026-12-09); the
 * backend has the same switch (`PLUGGY_ENABLED`). Only the value "true" turns it on.
 */
export function isPluggyEnabled(): boolean {
  return import.meta.env.VITE_PLUGGY_ENABLED === 'true';
}
