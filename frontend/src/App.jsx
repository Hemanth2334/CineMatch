import { useCallback, useEffect, useState } from "react";
import { api } from "./api.js";
import Navbar, { REGIONS } from "./components/Navbar.jsx";
import Hero from "./components/Hero.jsx";
import Row, { SkeletonRows } from "./components/Row.jsx";
import MovieModal from "./components/MovieModal.jsx";
import MovieCard from "./components/MovieCard.jsx";

const MIN_RATINGS = 5;

export default function App() {
  const [userId, setUserId] = useState(localStorage.getItem("userId"));
  const [region, setRegion] = useState(localStorage.getItem("region") || "US");
  const [view, setView] = useState(null); // "home" | "rate" | "mine"
  const [ratings, setRatings] = useState({}); // movieId -> rating
  const [modal, setModal] = useState(null); // { movie, trailer }
  const [dirty, setDirty] = useState(false); // ratings changed since the home rows were loaded
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState("");

  // Make sure we have a user id (stored in the browser so a refresh keeps your ratings)
  useEffect(() => {
    async function init() {
      try {
        let id = userId;
        if (!id) {
          id = (await api.createUser()).user_id;
          localStorage.setItem("userId", id);
          setUserId(id);
        }
        const mine = await api.myRatings(id);
        setRatings(Object.fromEntries(mine.map((m) => [m.movieId, m.rating])));
        setView((v) => v || (mine.length >= MIN_RATINGS ? "home" : "rate"));
      } catch (e) {
        localStorage.removeItem("userId"); // e.g. the backend database was reset
        setUserId(null);
        setError("Could not reach the backend. Is it running on port 8000?");
      }
    }
    init();
  }, [userId]);

  useEffect(() => {
    localStorage.setItem("region", region);
  }, [region]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  async function rate(movieId, rating) {
    setRatings((r) => ({ ...r, [movieId]: rating }));
    setDirty(true);
    await api.rate(userId, movieId, rating);
  }

  async function unrate(movieId) {
    setRatings(({ [movieId]: _, ...rest }) => rest);
    setDirty(true);
    await api.unrate(userId, movieId);
  }

  const openMovie = useCallback((movie, trailer = false) => setModal({ movie, trailer }), []);
  const closeModal = useCallback(() => {
    setModal(null);
    // new ratings were added inside the pop-up -> reload the home rows once it closes
    setDirty((d) => {
      if (d) setRefreshKey((k) => k + 1);
      return false;
    });
  }, []);

  const goHome = () => {
    if (dirty) {
      setDirty(false);
      setRefreshKey((k) => k + 1);
    }
    setView("home");
  };

  const count = Object.keys(ratings).length;
  return (
    <div className="app">
      <Navbar
        view={view}
        setView={(v) => (v === "home" ? goHome() : setView(v))}
        region={region}
        setRegion={setRegion}
        count={count}
        minRatings={MIN_RATINGS}
      />

      {error && <p className="error page">{error}</p>}
      {userId && view === "home" && (
        <HomePage userId={userId} region={region} ratings={ratings} onOpen={openMovie} refreshKey={refreshKey} />
      )}
      {userId && view === "rate" && (
        <RatePage region={region} ratings={ratings} onRate={rate} onOpen={openMovie} count={count} goHome={goHome} />
      )}
      {userId && view === "mine" && (
        <MyRatingsPage userId={userId} ratings={ratings} onRate={rate} onRemove={unrate} onOpen={openMovie} />
      )}

      {modal && (
        <MovieModal
          movie={modal.movie}
          startWithTrailer={modal.trailer}
          rating={ratings[modal.movie.movieId]}
          onRate={rate}
          onClose={closeModal}
        />
      )}

      <footer>
        <span className="logo small">Cine<span>Match</span></span>
        <p>
          This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming availability data provided by
          JustWatch. Ratings data: MovieLens (GroupLens, University of Minnesota). CSE 575 course project.
        </p>
      </footer>
    </div>
  );
}

function HomePage({ userId, region, ratings, onOpen, refreshKey }) {
  const [data, setData] = useState(null);
  const [top10, setTop10] = useState([]);

  useEffect(() => {
    let alive = true;
    setData(null);
    api.recommendations(userId, region).then((d) => alive && setData(d));
    api.onboarding(region).then((m) => alive && setTop10(m.slice(0, 10)));
    return () => {
      alive = false;
    };
  }, [userId, region, refreshKey]);

  const groups = data?.groups || [];
  // Hero slides: the top pick from each genre row (no repeats), up to 5
  const slides = [];
  groups.forEach((g, i) => {
    const m = g.movies[0];
    if (m && slides.length < 5 && !slides.some((s) => s.movie.movieId === m.movieId)) {
      slides.push({ movie: m, label: i === 0 ? "Your #1 pick" : `Top ${g.genre} pick for you` });
    }
  });

  return (
    <main className="home">
      <Hero slides={data ? slides : null} weights={data?.weights} nRatings={data?.n_ratings} onOpen={onOpen} />
      <div className="rows">
        {!data ? (
          <SkeletonRows />
        ) : (
          <>
            {groups.slice(0, 1).map((g) => (
              <Row key={g.genre} title={`${g.genre} picks for you`} movies={g.movies} ratings={ratings} onOpen={onOpen} />
            ))}
            <Row title={`Top 10 on CineMatch`} movies={top10} ratings={ratings} onOpen={onOpen} ranked />
            {groups.slice(1).map((g) => (
              <Row key={g.genre} title={`${g.genre} picks for you`} movies={g.movies} ratings={ratings} onOpen={onOpen} />
            ))}
          </>
        )}
      </div>
    </main>
  );
}

function RatePage({ region, ratings, onRate, onOpen, count, goHome }) {
  const [movies, setMovies] = useState([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);

  useEffect(() => {
    api.onboarding(region).then(setMovies);
  }, [region]);

  async function search(e) {
    e.preventDefault();
    if (query.trim()) setResults(await api.search(query.trim(), region));
  }

  const progress = Math.min(count / MIN_RATINGS, 1);
  return (
    <main className="page">
      <section className="rate-header">
        <div>
          <h1>Rate movies you've seen</h1>
          <p className="muted">
            {count < MIN_RATINGS
              ? `Rate ${MIN_RATINGS - count} more to unlock your CineMatch home.`
              : "Nice. The more you rate, the more CineMatch learns from people with similar taste."}
          </p>
          <div className="progress"><div style={{ width: `${progress * 100}%` }} /></div>
        </div>
        <button className="btn btn-accent" disabled={count < MIN_RATINGS} onClick={goHome}>
          See my recommendations →
        </button>
      </section>

      <form onSubmit={search} className="search">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search for a movie you've seen…" />
        <button type="submit" className="btn btn-glass">Search</button>
      </form>

      {results && (
        <>
          <h2 className="section-title">Search results</h2>
          {results.length === 0 && <p className="muted">No movies found.</p>}
          <div className="grid">
            {results.map((m) => (
              <MovieCard key={m.movieId} movie={m} rating={ratings[m.movieId]} onRate={onRate} onOpen={onOpen} />
            ))}
          </div>
        </>
      )}

      <h2 className="section-title">Popular movies to get started</h2>
      <div className="grid">
        {movies.map((m) => (
          <MovieCard key={m.movieId} movie={m} rating={ratings[m.movieId]} onRate={onRate} onOpen={onOpen} />
        ))}
      </div>
    </main>
  );
}

function MyRatingsPage({ userId, ratings, onRate, onRemove, onOpen }) {
  const [list, setList] = useState(null);
  useEffect(() => {
    api.myRatings(userId).then(setList);
  }, [userId]);

  const remove = (id) => {
    onRemove(id);
    setList((l) => l.filter((x) => x.movieId !== id));
  };

  return (
    <main className="page">
      <h1>My ratings</h1>
      <p className="muted">Change a rating or remove it. Your recommendations update when you go back to Home.</p>
      {list && list.length === 0 && <p className="muted">Nothing yet.</p>}
      <div className="grid">
        {(list || []).map((m) => (
          <MovieCard key={m.movieId} movie={m} rating={ratings[m.movieId]} onRate={onRate} onOpen={onOpen} onRemove={remove} />
        ))}
      </div>
    </main>
  );
}

export { REGIONS };
