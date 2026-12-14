import { describe, expect, it } from 'vitest';
import { handleWeatherRequest, mapWmoToCondition } from './weather';

describe('weather worker route', () => {
  it('maps WMO weather codes and day/night flags cleanly', () => {
    expect(mapWmoToCondition(0, true)).toBe('clear-day');
    expect(mapWmoToCondition(1, true)).toBe('clear-day');
    expect(mapWmoToCondition(2, true)).toBe('partly-cloudy');
    expect(mapWmoToCondition(3, true)).toBe('partly-cloudy');
    expect(mapWmoToCondition(0, false)).toBe('clear-night');
    expect(mapWmoToCondition(61, true)).toBe('rain');
    expect(mapWmoToCondition(80, false)).toBe('rain');
  });

  it('reads city and coordinates from request.cf and rounds temperature', async () => {
    let fetchedUrl = '';
    const mockFetch: typeof fetch = async (input) => {
      fetchedUrl = String(input);
      return Response.json({
        current: {
          temperature_2m: 12.6,
          weather_code: 2,
          is_day: 1,
        },
      });
    };

    const req = new Request('https://build40for40.com/day31/api/weather');
    Object.defineProperty(req, 'cf', {
      value: { city: 'Edinburgh', latitude: '55.9533', longitude: '-3.1883' },
    });

    const res = await handleWeatherRequest(req, mockFetch);
    expect(res.status).toBe(200);
    expect(fetchedUrl).toContain('latitude=55.9533');
    expect(fetchedUrl).toContain('longitude=-3.1883');

    const body = await res.json();
    expect(body).toEqual({
      condition: 'partly-cloudy',
      location: 'Edinburgh',
      tempC: 13,
    });
  });
});
