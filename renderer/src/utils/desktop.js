/**
 * Місток до Electron main process (див. electron/preload.js).
 * У звичайному браузері (npm run dev:web без Electron) об'єкта немає,
 * тому всі функції безпечно перетворюються на no-op.
 */
export const desktopBridge =
  typeof window !== 'undefined' ? window.swiftlyDesktop : undefined;

export const isDesktop = Boolean(desktopBridge?.isDesktop);

export function openDataFolder() {
  desktopBridge?.openDataFolder?.();
}

export function notify(title, body) {
  desktopBridge?.notify?.({ title, body });
}

export function openExternal(url) {
  desktopBridge?.openExternal?.(url);
}

export const desktopPlatform = desktopBridge?.platform ?? 'web';
