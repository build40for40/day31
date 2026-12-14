import { useEffect, useState } from 'react';
import type { WeatherInfo } from '../components/AmbientHeader';

function formatClock24(date: Date): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

const WEATHER_REFRESH_MS = 15 * 60 * 1000;

/**
 * Live clock and Open-Meteo weather (via /day31/api/weather using Cloudflare edge geo).
 * When `useLive` is false (local dev / test mode), callers use their preset values instead
 * and no network request is made.
 */
export function useAmbientClockAndWeather(useLive: boolean) {
  const [liveTime, setLiveTime] = useState<string>(() => formatClock24(new Date()));
  const [liveWeather, setLiveWeather] = useState<WeatherInfo | null>(null);

  useEffect(() => {
    if (!useLive) return;
    const update = () => setLiveTime(formatClock24(new Date()));
    update();
    const id = window.setInterval(update, 15_000);
    return () => window.clearInterval(id);
  }, [useLive]);

  useEffect(() => {
    if (!useLive) return;
    let active = true;

    const loadWeather = async () => {
      try {
        const res = await fetch('/day31/api/weather');
        if (!res.ok) return;
        const data = (await res.json()) as Partial<WeatherInfo>;
        if (
          active &&
          typeof data.location === 'string' &&
          typeof data.tempC === 'number' &&
          (data.condition === 'clear-day' ||
            data.condition === 'partly-cloudy' ||
            data.condition === 'clear-night' ||
            data.condition === 'rain')
        ) {
          setLiveWeather({
            condition: data.condition,
            location: data.location,
            tempC: data.tempC,
          });
        }
      } catch {
        // Stay quiet if offline or weather is unavailable
      }
    };

    void loadWeather();
    const id = window.setInterval(() => void loadWeather(), WEATHER_REFRESH_MS);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [useLive]);

  return { liveTime, liveWeather };
}
