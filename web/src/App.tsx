import { lazy, Suspense, useEffect, useState } from "react";
import { NavLink, Route, Routes, useLocation } from "react-router-dom";

import { BrandMark } from "./components/Brand";
import {
  IconComplexity,
  IconGithub,
  IconLab,
  IconMenu,
  IconMethods,
  IconMoon,
  IconOverview,
  IconReplay,
  IconSun,
  IconTradeoff,
} from "./components/Icons";
import { Loading } from "./components/Controls";
import { useApiStatus } from "./lib/api";
import { useJson } from "./lib/data";
import { useTheme } from "./lib/theme";
import type { Manifest } from "./lib/types";

const Overview = lazy(() => import("./pages/Overview"));
const Replay = lazy(() => import("./pages/Replay"));
const Tradeoffs = lazy(() => import("./pages/Tradeoffs"));
const Lab = lazy(() => import("./pages/Lab"));
const Complexity = lazy(() => import("./pages/Complexity"));
const Methods = lazy(() => import("./pages/Methods"));

export const REPO_URL = "https://github.com/zhuohao-chen/stable-adaptive-ui";

const NAV = [
  {
    section: "Explore",
    items: [
      { to: "/", label: "Overview", icon: IconOverview },
      { to: "/replay", label: "Live replay", icon: IconReplay },
      { to: "/tradeoffs", label: "Stability trade-off", icon: IconTradeoff },
    ],
  },
  {
    section: "Algorithms",
    items: [
      { to: "/lab", label: "Algorithm lab", icon: IconLab },
      { to: "/complexity", label: "Complexity", icon: IconComplexity },
    ],
  },
  {
    section: "Project",
    items: [{ to: "/methods", label: "Methods & data", icon: IconMethods }],
  },
];

export function App() {
  const [theme, toggleTheme] = useTheme();
  const api = useApiStatus();
  const manifest = useJson<Manifest>("manifest.json");
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="shell">
      <div className="mobile-bar">
        <button className="btn btn-icon" onClick={() => setOpen(true)} aria-label="Open navigation">
          <IconMenu />
        </button>
        <BrandMark size={24} />
        <strong>StableUI Studio</strong>
      </div>
      <aside className={`sidebar${open ? " open" : ""}`} aria-label="Navigation">
        <NavLink to="/" className="brand">
          <BrandMark />
          <div>
            <div className="brand-name">StableUI Studio</div>
            <div className="brand-sub">Stable adaptive interfaces</div>
          </div>
        </NavLink>
        {NAV.map((group) => (
          <nav key={group.section} aria-label={group.section}>
            <div className="nav-section">{group.section}</div>
            {group.items.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}
              >
                <Icon />
                {label}
              </NavLink>
            ))}
          </nav>
        ))}
        <div className="sidebar-foot">
          <div className="status-row" title="Algorithm lab back end (uvicorn stableui.api:app)">
            <span>Solver API</span>
            <span className="badge">
              <span
                className={`dot${api === "live" ? " live-dot" : ""}`}
                style={{ background: api === "live" ? "var(--good)" : "var(--ink-3)" }}
              />
              {api === "live" ? "Live" : api === "checking" ? "Checking" : "Snapshot"}
            </span>
          </div>
          {manifest.data && (
            <div className="status-row" title={`Exported ${manifest.data.generated_at}`}>
              <span>Data build</span>
              <span className="mono">
                {manifest.data.git_sha}
                {manifest.data.git_dirty ? "*" : ""}
              </span>
            </div>
          )}
          <div className="row">
            <button
              className="btn"
              style={{ flex: 1 }}
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            >
              {theme === "dark" ? <IconSun /> : <IconMoon />}
              {theme === "dark" ? "Light" : "Dark"}
            </button>
            <a className="btn btn-icon" href={REPO_URL} target="_blank" rel="noreferrer" aria-label="Source code">
              <IconGithub />
            </a>
          </div>
        </div>
      </aside>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <main className="main">
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Overview />} />
            <Route path="/replay" element={<Replay />} />
            <Route path="/tradeoffs" element={<Tradeoffs />} />
            <Route path="/lab" element={<Lab />} />
            <Route path="/complexity" element={<Complexity />} />
            <Route path="/methods" element={<Methods />} />
            <Route path="*" element={<Overview />} />
          </Routes>
        </Suspense>
      </main>
    </div>
  );
}
