import React from 'react';
import ReactDOM from 'react-dom/client';
import { Provider } from 'react-redux';
import { store } from './store';
import App from './App';

// Клас на <html> вмикає desktop-специфічні стилі (висота сторінок,
// місце під власну смугу заголовка вікна).
if (window.swiftlyDesktop?.isDesktop) {
  document.documentElement.classList.add('is-desktop');
  document.documentElement.dataset.platform = window.swiftlyDesktop.platform;
}

const root = ReactDOM.createRoot(document.getElementById('root'));

root.render(
  <React.StrictMode>
    <Provider store={store}>
      <App />
    </Provider>
  </React.StrictMode>,
);
