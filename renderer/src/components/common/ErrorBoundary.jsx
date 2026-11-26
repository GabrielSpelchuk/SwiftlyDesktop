import React from 'react';
import { Button } from './Button';

/**
 * Ловить помилки рендера окремої сторінки, щоб через один зламаний
 * екран не зникав весь інтерфейс (навбар, футер, навігація).
 * Ключ за шляхом маршруту скидає стан при переході на іншу сторінку.
 */
export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Помилка рендера сторінки:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            maxWidth: 640,
            margin: '48px auto',
            padding: 32,
            border: '1px solid var(--border)',
            borderRadius: 12,
            background: 'var(--surface)',
          }}
        >
          <h2 style={{ marginBottom: 12 }}>Сталася помилка на цій сторінці</h2>
          <p style={{ color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: 20 }}>
            Решта застосунку працює. Спробуйте відкрити сторінку ще раз або
            перейдіть до іншого розділу.
          </p>
          <Button variant="primary" onClick={() => this.setState({ error: null })}>
            Спробувати ще раз
          </Button>
        </div>
      );
    }

    return this.props.children;
  }
}
