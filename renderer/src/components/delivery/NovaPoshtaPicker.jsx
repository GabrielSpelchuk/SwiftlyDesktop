import React, { useEffect, useMemo, useState } from 'react';
import { novaposhtaApi } from '../../api/services';
import './NovaPoshtaPicker.css';

const TYPE_LABELS = {
  all: 'Усі',
  branch: 'Відділення',
  postomat: 'Поштомати',
};

/**
 * Вибір доставки: довідник Нової Пошти або ручна адреса.
 *
 * Компонент сам стежить за пошуком і вибором, а назовні віддає готовий
 * об’єкт для замовлення. Якщо API недоступне — пропонує ручний ввід,
 * тож оформлення не блокується відсутністю інтернету.
 */
export function NovaPoshtaPicker({ onChange }) {
  const [mode, setMode] = useState('novaposhta');
  const [manualAddress, setManualAddress] = useState('');

  const [cityQuery, setCityQuery] = useState('');
  const [cities, setCities] = useState([]);
  const [cityOpen, setCityOpen] = useState(false);
  const [cityLoading, setCityLoading] = useState(false);
  const [cityMessage, setCityMessage] = useState('');
  const [citySource, setCitySource] = useState(null);
  const [selectedCity, setSelectedCity] = useState(null);

  const [warehouses, setWarehouses] = useState([]);
  const [warehouseLoading, setWarehouseLoading] = useState(false);
  const [warehouseMessage, setWarehouseMessage] = useState('');
  const [warehouseType, setWarehouseType] = useState('all');
  const [warehouseQuery, setWarehouseQuery] = useState('');
  const [selectedWarehouse, setSelectedWarehouse] = useState(null);

  // ── Пошук міст із затримкою, щоб не смикати API на кожну літеру ──
  useEffect(() => {
    if (mode !== 'novaposhta' || selectedCity) {
      return undefined;
    }

    const query = cityQuery.trim();

    if (query.length < 2) {
      setCities([]);
      setCityLoading(false);
      setCityMessage('');
      return undefined;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setCityLoading(true);
      setCityMessage('');

      try {
        const { data } = await novaposhtaApi.cities(query);

        if (cancelled) return;

        setCities(Array.isArray(data?.items) ? data.items : []);
        setCitySource(data?.source ?? null);
        setCityMessage(data?.message ?? '');
        setCityOpen(true);
      } catch {
        if (cancelled) return;

        setCities([]);
        setCityMessage(
          'Не вдалося завантажити міста. Введіть адресу вручну.',
        );
      } finally {
        if (!cancelled) setCityLoading(false);
      }
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cityQuery, mode, selectedCity]);

  // ── Відділення й поштомати вибраного міста ──────────────────────
  useEffect(() => {
    if (!selectedCity) {
      setWarehouses([]);
      return undefined;
    }

    let cancelled = false;

    setWarehouseLoading(true);
    setWarehouseMessage('');
    setSelectedWarehouse(null);
    setWarehouseQuery('');
    setWarehouseType('all');

    novaposhtaApi
      .warehouses({ cityRef: selectedCity.ref })
      .then(({ data }) => {
        if (cancelled) return;

        setWarehouses(Array.isArray(data?.items) ? data.items : []);
        setWarehouseMessage(data?.message ?? '');
      })
      .catch(() => {
        if (cancelled) return;

        setWarehouses([]);
        setWarehouseMessage(
          'Не вдалося завантажити відділення. Введіть адресу вручну.',
        );
      })
      .finally(() => {
        if (!cancelled) setWarehouseLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedCity]);

  const visibleWarehouses = useMemo(() => {
    const query = warehouseQuery.trim().toLocaleLowerCase('uk-UA');

    return warehouses.filter((warehouse) => {
      if (warehouseType !== 'all' && warehouse.type !== warehouseType) {
        return false;
      }

      if (!query) return true;

      return (
        warehouse.description.toLocaleLowerCase('uk-UA').includes(query) ||
        String(warehouse.number).includes(query)
      );
    });
  }, [warehouses, warehouseType, warehouseQuery]);

  const shownWarehouses = visibleWarehouses.slice(0, 80);

  const counts = useMemo(() => {
    let branch = 0;
    let postomat = 0;

    for (const warehouse of warehouses) {
      if (warehouse.type === 'postomat') postomat += 1;
      else branch += 1;
    }

    return { all: warehouses.length, branch, postomat };
  }, [warehouses]);

  // ── Віддаємо батьківському компоненту готовий стан ──────────────
  useEffect(() => {
    if (mode === 'manual') {
      const address = manualAddress.trim();

      onChange({
        deliveryProvider: 'manual',
        customerAddress: address,
        ready: address.length >= 5,
      });
      return;
    }

    if (selectedCity && selectedWarehouse) {
      onChange({
        deliveryProvider: 'novaposhta',
        deliveryType: selectedWarehouse.type,
        deliveryCityRef: selectedCity.ref,
        deliveryCity: selectedCity.name,
        deliveryWarehouseRef: selectedWarehouse.ref,
        deliveryWarehouse: selectedWarehouse.description,
        customerAddress: `Нова Пошта: ${selectedCity.name}, ${selectedWarehouse.description}`,
        ready: true,
      });
      return;
    }

    onChange({ deliveryProvider: 'novaposhta', customerAddress: '', ready: false });
  }, [mode, manualAddress, selectedCity, selectedWarehouse, onChange]);

  const chooseCity = (city) => {
    setSelectedCity(city);
    setCityQuery(city.area ? `${city.name}, ${city.area}` : city.name);
    setCityOpen(false);
    setCities([]);
  };

  const resetCity = () => {
    setSelectedCity(null);
    setSelectedWarehouse(null);
    setCityQuery('');
    setWarehouses([]);
    setWarehouseQuery('');
    setWarehouseType('all');
  };

  const useManualMode = () => {
    setMode('manual');
    setCityOpen(false);
  };

  if (mode === 'manual') {
    return (
      <div className="np-picker">
        <div className="np-picker__modes" role="group" aria-label="Спосіб доставки">
          <button type="button" onClick={() => setMode('novaposhta')}>
            Нова Пошта
          </button>
          <button type="button" className="active" onClick={() => setMode('manual')}>
            Вручну
          </button>
        </div>

        <div className="field">
          <label className="field__label" htmlFor="manual-address">
            Адреса доставки
          </label>
          <input
            id="manual-address"
            className="field__input"
            value={manualAddress}
            onChange={(event) => setManualAddress(event.target.value)}
            placeholder="Місто, вулиця, будинок, квартира"
            maxLength={500}
            required
          />
        </div>

        <button
          type="button"
          className="np-picker__link"
          onClick={() => setMode('novaposhta')}
        >
          ← Вибрати відділення Нової Пошти
        </button>
      </div>
    );
  }

  return (
    <div className="np-picker">
      <div className="np-picker__modes" role="group" aria-label="Спосіб доставки">
        <button type="button" className="active" onClick={() => setMode('novaposhta')}>
          Нова Пошта
        </button>
        <button type="button" onClick={() => setMode('manual')}>
          Вручну
        </button>
      </div>

      <div className="field np-picker__city">
        <label className="field__label" htmlFor="np-city">
          Місто
        </label>
        <div className="np-picker__input-wrap">
          <input
            id="np-city"
            className="field__input"
            value={cityQuery}
            onChange={(event) => {
              setCityQuery(event.target.value);
              setSelectedCity(null);
              setSelectedWarehouse(null);
            }}
            onFocus={() => cities.length > 0 && setCityOpen(true)}
            onBlur={() => setTimeout(() => setCityOpen(false), 180)}
            placeholder="Почніть вводити назву міста"
            autoComplete="off"
            maxLength={60}
          />
          {cityLoading && <span className="np-picker__spinner" aria-label="Пошук" />}
          {selectedCity && (
            <button
              type="button"
              className="np-picker__clear"
              onClick={resetCity}
              aria-label="Змінити місто"
            >
              ✕
            </button>
          )}
        </div>

        {cityOpen && cities.length > 0 && (
          <div className="np-picker__dropdown" role="listbox">
            {cities.map((city) => (
              <button
                key={city.ref}
                type="button"
                className="np-picker__option"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => chooseCity(city)}
                role="option"
              >
                <span className="np-picker__option-title">{city.name}</span>
                <span className="np-picker__option-meta">
                  {[city.settlementType, city.area].filter(Boolean).join(' · ')}
                </span>
              </button>
            ))}
            {citySource === 'stale' && (
              <div className="np-picker__note">
                Показано збережений довідник — немає зв’язку з Новою Поштою.
              </div>
            )}
          </div>
        )}

        {cityMessage && !selectedCity && (
          <div className="np-picker__message">
            {cityMessage}
            <button type="button" className="np-picker__link" onClick={useManualMode}>
              Ввести вручну
            </button>
          </div>
        )}
      </div>

      {selectedCity && (
        <div className="np-picker__warehouses">
          <div className="np-picker__tabs" role="group" aria-label="Тип відділення">
            {(['all', 'branch', 'postomat']).map((type) => (
              <button
                key={type}
                type="button"
                className={warehouseType === type ? 'active' : ''}
                onClick={() => setWarehouseType(type)}
              >
                {TYPE_LABELS[type]}
                <span className="np-picker__count">{counts[type]}</span>
              </button>
            ))}
          </div>

          <input
            className="field__input np-picker__search"
            value={warehouseQuery}
            onChange={(event) => setWarehouseQuery(event.target.value)}
            placeholder="Номер або вулиця"
            maxLength={80}
            aria-label="Пошук відділення"
          />

          {warehouseLoading ? (
            <div className="np-picker__loading">Завантажуємо відділення…</div>
          ) : visibleWarehouses.length > 0 ? (
            <div className="np-picker__list" role="listbox">
              {shownWarehouses.map((warehouse) => (
                <button
                  key={warehouse.ref}
                  type="button"
                  className={`np-picker__option ${
                    selectedWarehouse?.ref === warehouse.ref ? 'selected' : ''
                  }`}
                  onClick={() => setSelectedWarehouse(warehouse)}
                  role="option"
                  aria-selected={selectedWarehouse?.ref === warehouse.ref}
                >
                  <span className="np-picker__option-title">
                    {warehouse.description}
                  </span>
                  <span className="np-picker__option-meta">
                    <span className={`np-picker__badge np-picker__badge--${warehouse.type}`}>
                      {warehouse.typeLabel}
                    </span>
                    {warehouse.number ? ` №${warehouse.number}` : ''}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="np-picker__message">
              {warehouseMessage ||
                (warehouses.length === 0
                  ? 'У цьому місті не знайдено відділень.'
                  : 'Нічого не знайдено за цим запитом.')}
              {warehouseMessage && (
                <button
                  type="button"
                  className="np-picker__link"
                  onClick={useManualMode}
                >
                  Ввести вручну
                </button>
              )}
            </div>
          )}

          {visibleWarehouses.length > shownWarehouses.length && (
            <div className="np-picker__note">
              Показано перші {shownWarehouses.length} із {visibleWarehouses.length}.
              Уточніть номер або вулицю.
            </div>
          )}

          {warehouseMessage && warehouses.length > 0 && (
            <div className="np-picker__note">{warehouseMessage}</div>
          )}
        </div>
      )}

      {!selectedCity && !cityMessage && (
        <p className="np-picker__hint">
          Виберіть місто — відділення та поштомати з’являться автоматично.
        </p>
      )}
    </div>
  );
}
