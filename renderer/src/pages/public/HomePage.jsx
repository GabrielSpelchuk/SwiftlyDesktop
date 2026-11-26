import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import './HomePage.css';

export function HomePage() {
  const { isLoggedIn, role, isSupplier, isDropshipper, isAdmin, user } = useAuth();

  const getDashboardLink = () => {
    if (isAdmin) return '/dashboard/admin';
    if (isSupplier) return '/dashboard/supplier';
    if (isDropshipper) return '/dashboard/dropshipper';
    return '/profile';
  };

  const getWelcomeText = () => {
    if (!user) return null;
    const name = user.name || 'Користувач';
    if (isAdmin) return `Привіт, Адміністратор ${name}!`;
    if (isSupplier) return `Привіт, Постачальнику ${name}!`;
    if (isDropshipper) return `Привіт, Дропшипере ${name}!`;
    return `Привіт, ${name}!`;
  };

  const getDashboardCta = () => {
    if (isAdmin) return 'Адмін-панель';
    if (isSupplier) return 'Панель постачальника';
    if (isDropshipper) return 'Панель дропшипера';
    return 'Мій профіль';
  };

  return (
    <div className="home">
      <section className="home__hero">
        <div className="container">
          <div className="home__hero-inner">
            <div className="home__hero-content">
              <div className="home__hero-tag">Платформа дропшипінгу</div>
              <h1 className="home__hero-title">
                Автоматизуй<br />
                <span className="home__hero-accent">свій бізнес</span><br />
                з першого дня
              </h1>
              <p className="home__hero-desc">
                Підключайся до постачальників, управляй замовленнями та відстежуй прибуток — все в одному місці.
              </p>
              {isLoggedIn ? (
                <div className="home__hero-actions home__hero-actions--logged-in">
                  {getWelcomeText() && <p className="home__hero-welcome">{getWelcomeText()}</p>}
                  <Link to={getDashboardLink()} className="home__cta-primary">{getDashboardCta()}</Link>
                  <Link to="/catalog" className="home__cta-secondary">Перейти в каталог →</Link>
                </div>
              ) : (
                <div className="home__hero-actions">
                  <Link to="/login" className="home__cta-primary">Війти в панель</Link>
                  <Link to="/register" className="home__cta-secondary">Реєстрація (B2B) →</Link>
                </div>
              )}
            </div>

            <div className="home__hero-visual">
              <div className="home__panel">
                <div className="home__panel-row home__panel-row--header">
                  <span>▲ SWIFTLY</span><span style={{color:'var(--success)'}}>● LIVE</span>
                </div>
                {[
                  { label: 'Прибуток сьогодні', value: '₴ 4,850', up: true },
                  { label: 'Нові замовлення', value: '23', up: true },
                  { label: 'Активних товарів', value: '1,240', up: false },
                  { label: 'Конверсія', value: '3.8%', up: true },
                ].map((row) => (
                  <div key={row.label} className="home__panel-row">
                    <span className="home__panel-label">{row.label}</span>
                    <span className="home__panel-value">{row.value}</span>
                    <span style={{ color: row.up ? 'var(--success)' : 'var(--text-muted)', fontSize: 11 }}>{row.up ? '↑' : '→'}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="home__features container">
        <div className="home__features-label">ЯК ЦЕ ПРАЦЮЄ</div>
        <div className="home__features-grid">
          {[
            { num: '01', title: 'Оберіть роль', desc: 'Постачальник, дропшипер або покупець — кожен отримує свою панель.' },
            { num: '02', title: 'Підключіть товари', desc: 'Постачальники додають каталог. Дропшипери вибирають що продавати.' },
            { num: '03', title: 'Отримуйте замовлення', desc: 'B2B і B2C потоки замовлень з трекінгом і автоматичним обліком прибутку.' },
            { num: '04', title: 'Аналізуйте', desc: 'Графіки маржі, балансу, топ товарів — реальні дані для рішень.' },
          ].map((f) => (
            <div key={f.num} className="home__feature-card">
              <div className="home__feature-num">{f.num}</div>
              <h3 className="home__feature-title">{f.title}</h3>
              <p className="home__feature-desc">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}