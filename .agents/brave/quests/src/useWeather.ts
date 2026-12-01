/**
 * Today's weather for the top bar: for the config's city or, without one,
 * for where the browser says it is (permission `geolocation`). The service
 * caches each place for an hour; an open tab asks again every hour.
 */

import { useEffect, useState } from 'react';
import { fetchWeather, isInsideExtension, type City, type Weather } from './flowBrave.ts';
import { weatherLine } from './weather.ts';

const HOUR = 60 * 60 * 1000;

const browserPosition = () =>
  new Promise<{ lat: number; lon: number } | undefined>((resolve) => {
    if (!('geolocation' in navigator)) return resolve(undefined);
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ lat: position.coords.latitude, lon: position.coords.longitude }),
      () => resolve(undefined),
      { maximumAge: HOUR, timeout: 10_000 }
    );
  });

export interface WeatherView {
  /** "⛅ 18–27° · 🌧 60% à tarde" */
  line: string;
  /** Where it is for: "Santo André, São Paulo, Brasil", or the browser's location. */
  place: string;
}

/** `city`: the config's (null = none set), or 'loading' while the config loads. */
export function useWeather(city: City | null | 'loading'): WeatherView | undefined {
  const [weather, setWeather] = useState<Weather>();
  const [now, setNow] = useState(() => new Date());
  const cityKey = city === 'loading' ? 'loading' : city ? `${city.lat},${city.lon}` : 'browser';

  useEffect(() => {
    if (!isInsideExtension() || cityKey === 'loading') return;
    let live = true;
    const load = async () => {
      const coords = cityKey === 'browser' ? await browserPosition() : undefined;
      if (cityKey === 'browser' && !coords) return live && setWeather(undefined);
      const next = await fetchWeather(coords);
      if (live) {
        setWeather(next);
        setNow(new Date());
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), HOUR);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [cityKey]);

  if (!weather?.forecast) return undefined;
  const place = weather.city ? [weather.city.name, weather.city.region].filter(Boolean).join(', ') : 'Localização do navegador';
  return { line: weatherLine(weather.forecast, now), place };
}
