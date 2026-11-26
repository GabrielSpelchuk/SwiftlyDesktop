import React from 'react';
import { desktopBridge, isDesktop, openDataFolder, desktopPlatform } from '../../utils/desktop';
import './DesktopTitlebar.css';

/**
 * Власна смуга заголовка вікна. Electron малює її замість системної
 * (titleBarStyle: 'hidden'), а тут лишається місце для drag-зони
 * та кнопок керування. У браузері компонент не рендериться.
 */
export function DesktopTitlebar() {
  if (!isDesktop) {
    return null;
  }

  const version = desktopBridge?.appVersion ? `v${desktopBridge.appVersion}` : '';

  return (
    <header
      className={`desktop-titlebar desktop-titlebar--${desktopPlatform}`}
      aria-hidden="true"
    >
      <div className="desktop-titlebar__left">
        <span className="desktop-titlebar__mark">▲</span>
        <span className="desktop-titlebar__name">Swiftly</span>
        <span className="desktop-titlebar__badge">DESKTOP</span>
      </div>

      <div className="desktop-titlebar__right">
        <span className="desktop-titlebar__status">
          <span className="desktop-titlebar__dot" />
          PostgreSQL · Swiftly Desktop
        </span>
        {version && <span className="desktop-titlebar__version">{version}</span>}
        <button
          type="button"
          className="desktop-titlebar__action"
          onClick={openDataFolder}
          title="Відкрити папку з базою даних та налаштуваннями"
        >
          Дані
        </button>
      </div>
    </header>
  );
}
