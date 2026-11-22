import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { desktopBridge, isDesktop } from '../../utils/desktop';
import './Footer.css';

const DASHBOARD_BY_ROLE = {
  admin: '/dashboard/admin',
  supplier: '/dashboard/supplier',
  dropshipper: '/dashboard/dropshipper',
};

export function Footer() {
  const version = desktopBridge?.appVersion;
  const { user, isLoggedIn, role } = useAuth();
  const dashboard = DASHBOARD_BY_ROLE[role];

  return (
    <footer className="footer">
      <div className="container footer__inner">
        <div className="footer__brand">
          <span className="footer__logo">▲ Swiftly</span>
          <p className="footer__tagline">Платформа для сучасного дропшипінгу</p>
        </div>
        <div className="footer__links">
          {isLoggedIn && <Link to="/catalog">Каталог</Link>}
          {isLoggedIn ? (
            <>
              {dashboard && <Link to={dashboard}>Панель</Link>}
              <Link to="/orders">Замовлення</Link>
              <Link to="/profile">{user?.name || 'Профіль'}</Link>
            </>
          ) : (
            <>
              <Link to="/login">Увійти</Link>
              <Link to="/register" className="footer__link--primary">Стати дропшипером</Link>
              <Link to="/register?role=supplier" className="footer__link--secondary">Стати постачальником</Link>
            </>
          )}
        </div>
        <div className="footer__copy">
          © 2026 Swiftly.
          {isDesktop && (
            <span className="footer__desktop">
              {' '}· Десктопна версія{version ? ` v${version}` : ''} · дані зберігаються локально
            </span>
          )}
        </div>
      </div>
    </footer>
  );
}
