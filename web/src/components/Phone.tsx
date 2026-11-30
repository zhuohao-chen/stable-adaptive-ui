import { AnimatePresence, motion } from "framer-motion";

import { iconGradient, monogram, shortName } from "@/lib/meta";

/** A launcher-style app icon (monogram on a gradient; illustrative, not data). */
export function AppIcon({ name, size = 48 }: { name: string; size?: number }) {
  const [a, b] = iconGradient(name);
  return (
    <div
      className="app-icon"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.27,
        background: `linear-gradient(145deg, ${a}, ${b})`,
        fontSize: size * 0.34,
      }}
      aria-hidden
    >
      {monogram(name)}
    </div>
  );
}

export interface PhoneProps {
  apps: string[];
  /** App index per shortcut slot, in on-screen order. */
  slots: number[];
  /** Slots whose app changed at this step. */
  changed: boolean[];
  /** Launches per candidate app in the current hour. */
  launches: number[];
  /** Launches of apps outside the candidate set in the current hour. */
  other: number;
  time: string;
  date: string;
  /** Changes on every step so launch badges replay. */
  stepKey: string;
  compact?: boolean;
}

/**
 * Phone mock-up of the adaptive shortcut bar. Apps that stay keep their slot;
 * a replaced slot flips to the new app. Launches in the current hour pop up as
 * badges: green on a shortcut (a hit), grey in the app library (a miss).
 */
export function Phone({ apps, slots, changed, launches, other, time, date, stepKey, compact }: PhoneProps) {
  const shown = new Set(slots);
  const library = apps.map((_, i) => i).filter((i) => !shown.has(i));
  const iconSize = compact ? 40 : 50;
  return (
    <div className={`phone${compact ? " phone-compact" : ""}`}>
      <div className="phone-screen">
        <div className="phone-status">
          <span className="num">{time}</span>
          <span className="phone-island" />
          <span className="phone-status-icons" aria-hidden>
            <svg width="16" height="10" viewBox="0 0 16 10">
              <rect x="0" y="6" width="3" height="4" rx="0.8" fill="currentColor" />
              <rect x="4.3" y="4" width="3" height="6" rx="0.8" fill="currentColor" />
              <rect x="8.6" y="2" width="3" height="8" rx="0.8" fill="currentColor" />
              <rect x="12.9" y="0" width="3" height="10" rx="0.8" fill="currentColor" />
            </svg>
            <svg width="22" height="11" viewBox="0 0 22 11">
              <rect x="0.5" y="0.5" width="18" height="10" rx="3" fill="none" stroke="currentColor" opacity=".5" />
              <rect x="2" y="2" width="13" height="7" rx="1.6" fill="currentColor" />
              <rect x="19.5" y="3.5" width="1.6" height="4" rx="0.8" fill="currentColor" opacity=".5" />
            </svg>
          </span>
        </div>
        <div className="phone-clock">
          <div className="phone-clock-time num">{time}</div>
          <div className="phone-clock-date">{date}</div>
        </div>

        <div className="phone-section-label">Suggested</div>
        <div className="phone-dock" style={{ gridTemplateColumns: `repeat(${slots.length}, 1fr)` }}>
          {slots.map((app, i) => (
            <div className="phone-slot" key={i}>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div
                  key={app}
                  className="phone-tile"
                  initial={{ rotateY: 90, opacity: 0 }}
                  animate={{ rotateY: 0, opacity: 1 }}
                  exit={{ rotateY: -90, opacity: 0 }}
                  transition={{ duration: 0.28, ease: "easeOut" }}
                >
                  <div className={`tile-ring${changed[i] ? " tile-ring-changed" : ""}`}>
                    <AppIcon name={apps[app]} size={iconSize} />
                    <LaunchBadge count={launches[app]} hit stepKey={stepKey} />
                  </div>
                  <div className="phone-tile-name">{shortName(apps[app], 10)}</div>
                </motion.div>
              </AnimatePresence>
            </div>
          ))}
        </div>

        <div className="phone-section-label">App library</div>
        <div className="phone-library">
          {library.map((app) => (
            <div className="phone-lib-tile" key={app}>
              <div className="tile-ring">
                <AppIcon name={apps[app]} size={compact ? 26 : 30} />
                <LaunchBadge count={launches[app]} hit={false} stepKey={stepKey} />
              </div>
            </div>
          ))}
          <div className="phone-lib-tile">
            <div className="tile-ring">
              <div className="app-icon app-icon-other" style={{ width: compact ? 26 : 30, height: compact ? 26 : 30 }}>
                ···
              </div>
              <LaunchBadge count={other} hit={false} stepKey={stepKey} />
            </div>
          </div>
        </div>
        <div className="phone-home-bar" />
      </div>
    </div>
  );
}

function LaunchBadge({ count, hit, stepKey }: { count: number; hit: boolean; stepKey: string }) {
  return (
    <AnimatePresence>
      {count > 0 && (
        <motion.span
          key={stepKey}
          className={`launch-badge ${hit ? "launch-hit" : "launch-miss"}`}
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0, opacity: 0 }}
          transition={{ type: "spring", stiffness: 520, damping: 24, delay: 0.18 }}
          aria-label={`${count} launch${count > 1 ? "es" : ""}${hit ? " from a shortcut" : " from the library"}`}
        >
          {count}
        </motion.span>
      )}
    </AnimatePresence>
  );
}
