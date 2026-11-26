// Big banner at the top of the home page: the user's #1 recommendation.
const pct = (x) => `${Math.round(x * 100)}%`;

export function runtimeText(min) {
  return min ? `${Math.floor(min / 60)}h ${min % 60}m` : null;
}

export default function Hero({ movie, weights, nRatings, onOpen }) {
  if (!movie) return <section className="hero hero-skeleton" />;
  const bg = movie.backdrop || movie.poster;

  return (
    <section className="hero" style={{ backgroundImage: bg ? `url(${bg})` : "none" }}>
      <div className="hero-shade" />
      <div className="hero-content">
        <div className="hero-kicker">Your #1 pick</div>
        <h1 className="hero-title">{movie.title}</h1>
        <div className="meta">
          {movie.year && <span>{movie.year}</span>}
          {runtimeText(movie.runtime) && <span>{runtimeText(movie.runtime)}</span>}
          {movie.tmdb_rating ? <span className="meta-score">★ {movie.tmdb_rating.toFixed(1)}</span> : null}
          {movie.genres && <span>{movie.genres.split("|").slice(0, 3).join(" · ")}</span>}
        </div>
        <p className="hero-overview">{movie.overview}</p>
        <div className="hero-buttons">
          {movie.trailer && (
            <button className="btn btn-light" onClick={() => onOpen(movie, true)}>▶ Play trailer</button>
          )}
          <button className="btn btn-glass" onClick={() => onOpen(movie)}>ⓘ More info</button>
        </div>
        {weights && (
          <div className="hero-mix">
            Based on your {nRatings} ratings · {pct(weights.cf)} similar users · {pct(weights.content)} movie content ·{" "}
            {pct(weights.pop)} popularity
          </div>
        )}
      </div>
    </section>
  );
}
