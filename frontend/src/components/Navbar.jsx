import { useEffect, useState } from "react";

export const REGIONS = { US: "United States", GB: "United Kingdom", IN: "India", CA: "Canada", DE: "Germany", AU: "Australia" };

// Top bar: transparent over the hero banner, turns solid once you scroll.
export default function Navbar({ view, setView, region, setRegion, count, minRatings }) {
  const [solid, setSolid] = useState(false);

  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 10);
    onScroll();
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const link = (id, label, disabled = false) => (
    <button className={`nav-link ${view === id ? "active" : ""}`} disabled={disabled} onClick={() => setView(id)}>
      {label}
    </button>
  );

  return (
    <header className={`navbar ${solid || view !== "home" ? "solid" : ""}`}>
      <div className="nav-left">
        <button className="logo" onClick={() => setView(count >= minRatings ? "home" : "rate")}>
          Cine<span>Match</span>
        </button>
        <nav>
          {link("home", "Home", count < minRatings)}
          {link("rate", "Rate movies")}
          {link("mine", `My ratings (${count})`)}
        </nav>
      </div>
      <div className="nav-right">
        <select className="region" value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Country">
          {Object.entries(REGIONS).map(([code, name]) => (
            <option key={code} value={code}>{name}</option>
          ))}
        </select>
      </div>
    </header>
  );
}
