export type WeatherCondition = 'clear-day' | 'partly-cloudy' | 'clear-night' | 'rain';

export interface WeatherPayload {
  condition: WeatherCondition;
  location: string;
  tempC: number;
}

const DEFAULT_COORDS = {
  lat: 51.5072,
  lon: -0.1276,
  location: 'London',
};

/** Maps WMO weather interpretation codes from Open-Meteo to our 4 minimal mirror glyphs. */
export function mapWmoToCondition(code: number, isDay: boolean): WeatherCondition {
  // Drizzle, rain, showers, snow, or thunderstorms
  if (
    (code >= 51 && code <= 67) ||
    (code >= 71 && code <= 77) ||
    (code >= 80 && code <= 86) ||
    (code >= 95 && code <= 99)
  ) {
    return 'rain';
  }
  if (!isDay) {
    return 'clear-night';
  }
  // Clear sky or mainly clear
  if (code === 0 || code === 1) {
    return 'clear-day';
  }
  // Partly cloudy, overcast, or fog
  return 'partly-cloudy';
}

interface CfGeo {
  city?: string;
  latitude?: string;
  longitude?: string;
}

interface OpenMeteoResponse {
  current?: {
    temperature_2m?: number;
    weather_code?: number;
    is_day?: number;
  };
}

export async function handleWeatherRequest(
  request: Request,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const cf = (request as Request & { cf?: CfGeo }).cf;
  const latNum = cf?.latitude ? Number(cf.latitude) : NaN;
  const lonNum = cf?.longitude ? Number(cf.longitude) : NaN;

  const lat = Number.isFinite(latNum) ? latNum : DEFAULT_COORDS.lat;
  const lon = Number.isFinite(lonNum) ? lonNum : DEFAULT_COORDS.lon;
  const location = cf?.city?.trim() || DEFAULT_COORDS.location;

  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${encodeURIComponent(lat.toFixed(4))}` +
    `&longitude=${encodeURIComponent(lon.toFixed(4))}` +
    `&current=temperature_2m,weather_code,is_day&timezone=auto`;

  try {
    const upstream = await fetcher(url, {
      headers: { Accept: 'application/json' },
    });
    if (!upstream.ok) {
      return Response.json({ error: 'Weather unavailable' }, { status: 502 });
    }
    const data = (await upstream.json()) as OpenMeteoResponse;
    const temp = data.current?.temperature_2m;
    const code = data.current?.weather_code;
    const isDay = data.current?.is_day !== 0;

    if (typeof temp !== 'number' || typeof code !== 'number') {
      return Response.json({ error: 'Weather data incomplete' }, { status: 502 });
    }

    const payload: WeatherPayload = {
      condition: mapWmoToCondition(code, isDay),
      location,
      tempC: Math.round(temp),
    };

    return Response.json(payload, {
      status: 200,
      headers: { 'Cache-Control': 'public, max-age=900' },
    });
  } catch {
    return Response.json({ error: 'Weather unavailable' }, { status: 502 });
  }
}
