import { formatShortDialDate } from '../lib/mirror/demoHistory';

export interface WeatherInfo {
  condition: 'clear-day' | 'partly-cloudy' | 'clear-night' | 'rain';
  location: string;
  tempC: number;
}

interface AmbientHeaderProps {
  dateKey: string;
  timeDisplay: string;
  weather: WeatherInfo | null;
  showSettings?: boolean;
  settingsOpen: boolean;
  onToggleSettings: () => void;
}

function WeatherGlyph({ condition }: { condition: WeatherInfo['condition'] }) {
  if (condition === 'clear-night') {
    return (
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path
          d="M20.2 14.5A8.2 8.2 0 0 1 9.5 3.8a8.5 8.5 0 1 0 10.7 10.7Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (condition === 'rain') {
    return (
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path
          d="M6.5 16h11a4 4 0 0 0 .5-7.97A5.5 5.5 0 0 0 7.2 6.8 3.8 3.8 0 0 0 6.5 16ZM9 19l-1 2m4-2-1 2m4-2-1 2"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (condition === 'partly-cloudy') {
    return (
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path
          d="M7.5 18h10a3.5 3.5 0 0 0 .4-6.97A5 5 0 0 0 8.2 9.4 3.5 3.5 0 0 0 7.5 18Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M12 3v1.5M5.6 5.6l1.1 1.1M18.4 5.6l-1.1 1.1"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Minimal ambient top layer:
 * Top-left: Day, ultralight time, and compact weather (icon + location + temp).
 * Top-right: Minimal hairline settings wheel.
 */
export function AmbientHeader({
  dateKey,
  timeDisplay,
  weather,
  showSettings = true,
  settingsOpen,
  onToggleSettings,
}: AmbientHeaderProps) {
  return (
    <header className="ambient-header">
      <div className="ambient-clock" aria-label="Current date, time, and weather">
        <span className="ambient-clock__day">{formatShortDialDate(dateKey)}</span>
        <time className="ambient-clock__time">{timeDisplay}</time>
        {weather && (
          <div className="ambient-weather">
            <WeatherGlyph condition={weather.condition} />
            <span>{weather.location}</span>
            <span className="ambient-weather__dot" aria-hidden="true">
              ·
            </span>
            <span>{weather.tempC}°</span>
          </div>
        )}
      </div>

      {showSettings && (
        <button
          type="button"
          className={`settings-trigger ${settingsOpen ? 'is-open' : ''}`}
          onClick={onToggleSettings}
          aria-label={settingsOpen ? 'Close settings' : 'Open settings'}
          aria-expanded={settingsOpen}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path
              d="M19.4 15a1.6 1.6 0 0 0 .32 1.76l.06.06a1.95 1.95 0 1 1-2.76 2.76l-.06-.06a1.6 1.6 0 0 0-1.76-.32 1.6 1.6 0 0 0-.97 1.47V21a1.95 1.95 0 1 1-3.9 0v-.09a1.6 1.6 0 0 0-1.05-1.47 1.6 1.6 0 0 0-1.76.32l-.06.06a1.95 1.95 0 1 1-2.76-2.76l.06-.06a1.6 1.6 0 0 0 .32-1.76 1.6 1.6 0 0 0-1.47-.97H3a1.95 1.95 0 1 1 0-3.9h.09a1.6 1.6 0 0 0 1.47-1.05 1.6 1.6 0 0 0-.32-1.76l-.06-.06a1.95 1.95 0 1 1 2.76-2.76l.06.06a1.6 1.6 0 0 0 1.76.32h.08a1.6 1.6 0 0 0 .97-1.47V3a1.95 1.95 0 1 1 3.9 0v.09a1.6 1.6 0 0 0 .97 1.47 1.6 1.6 0 0 0 1.76-.32l.06-.06a1.95 1.95 0 1 1 2.76 2.76l-.06.06a1.6 1.6 0 0 0-.32 1.76v.08a1.6 1.6 0 0 0 1.47.97H21a1.95 1.95 0 1 1 0 3.9h-.09a1.6 1.6 0 0 0-1.47.97Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      )}
    </header>
  );
}
