# 🎬 CineMatch

**A hybrid movie recommender with accounts, a streaming-style web app, and real "where to watch" data.**

CineMatch learns your taste from a handful of ratings and recommends movies by blending four models: user-based collaborative filtering, matrix factorization, content-based filtering, and popularity. It is trained on the [MovieLens](https://grouplens.org/datasets/movielens/) dataset, enriched with posters, trailers and streaming availability from [TMDB](https://www.themoviedb.org/) (powered by JustWatch), served by a **FastAPI** backend, and presented in a **React + Vite** front end.

> Built as a course project for **CSE 575: Statistical Machine Learning** at Arizona State University.

---

## Table of contents

- [Features](#features)
- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Installation](#installation)
- [Using the app](#using-the-app)
- [API reference](#api-reference)
- [Configuration](#configuration)
- [Using the larger MovieLens dataset](#using-the-larger-movielens-dataset)
- [Troubleshooting](#troubleshooting)
- [Security notes](#security-notes)
- [Acknowledgements and attribution](#acknowledgements-and-attribution)

---

## Features

**Recommendations**
- 🧠 **Hybrid recommender** that blends user-based CF, matrix factorization, content features and popularity, with weights that shift automatically as you rate more movies.
- 🆕 **Cold-start friendly.** New users get popular, well-known picks; personal taste takes over after a few ratings (matrix factorization "folds in" a new user in milliseconds, no retraining).
- 🎭 **Genre rows** ("Comedy picks for you", ...), ordered by the genres you like most, with **diversity re-ranking (MMR)** so a row is not five near-identical films.
- 💡 **"Because you liked X"** rows and per-movie explanations.
- 🔟 **Top 10 on CineMatch** row with big ranked numbers.
- 🚫 **One film per franchise** on a page, and never something you've already rated.

**Streaming and movie details**
- 🖼️ Posters, backdrops, overviews, taglines, runtimes and TMDB scores.
- ▶️ **Trailers** played in the app (YouTube embed).
- 📺 **Where to watch** in your country (subscription, free, free with ads, rent, buy), with clickable links to each service.
- ✅ **"Only what I can stream"** toggle: recommends only movies on the services you pick (Netflix, Prime Video, Disney+, Max, Hulu, Apple TV+, Peacock, Paramount+, JioHotstar) or that are free.
- 🌍 Country picker: United States, United Kingdom, India, Canada, Germany, Australia.

**App**
- 👤 **Accounts**: sign up / sign in with email and password. Your ratings, My List and streaming services are saved to your account.
- 🎞️ **Hero slider**: a full-width banner that cycles through your top pick from each genre (up to 5 slides) every 7 seconds, with arrows, progress dots, and pause on hover. It also shows how your recommendations are currently weighted (similar users / movie content / popularity).
- ⭐ Half-star ratings, a "Rate movies" onboarding page with search, **My List**, and **My ratings** pages.
- 🎨 A custom dark cinematic theme: deep charcoal background with warm orange and teal glows and fine film grain, warm sand-coloured text, teal secondary accents, and an orange-to-amber brand gradient.
- 🔤 Clean titles: MovieLens names like *"Usual Suspects, The"* are shown as *"The Usual Suspects"*.

---

## How it works

### Architecture

```mermaid
flowchart LR
    subgraph Offline["Offline (run once)"]
        A[MovieLens CSVs<br/>data/raw/] --> B[data_pipeline.py<br/>clean + split]
        B --> C[tune.py<br/>validation grid search]
        C --> D[train_models.py]
        B --> D
        D --> E[(models/ml-latest-small.pkl)]
        E --> F[evaluate.py<br/>test metrics + charts]
    end

    subgraph Backend["FastAPI backend :8000"]
        E --> G[main.py<br/>hybrid recommender]
        G <--> H[(app.db SQLite<br/>accounts, sessions,<br/>ratings, My List,<br/>TMDB cache)]
        G <--> I[tmdb_client.py]
    end

    I <--> J[TMDB API<br/>posters, trailers,<br/>JustWatch providers]

    subgraph Frontend["React + Vite :5173"]
        K[App.jsx + components]
    end

    K -- "/api/* (Vite proxy)" --> G
```

1. **Offline:** the scripts in `backend/` clean the MovieLens data, tune hyper-parameters on a validation set, train every model and save them to one pickle file.
2. **Backend:** `main.py` loads the pickle once at start-up, stores users and their data in SQLite, scores movies live for each request, and adds TMDB data to the results (cached for 24 hours).
3. **Front end:** the React app talks only to `/api/...`; the Vite dev server forwards those calls to `http://localhost:8000`.

### The recommendation models

| Model | File | Idea |
|---|---|---|
| **Popularity** | `popularity.py` | Baseline. Ranks by number of ratings (log scale) or a Bayesian average. Predicts ratings as `μ + b_u + b_i` with damped biases. Same list for everyone. |
| **User-based CF** | `user_cf.py` | "People like you." For **rating prediction** it uses cosine similarity of mean-centred ratings. For **top-N ranking** it uses the one-class "who watched what" view (Yao et al., 2014): a movie scores by the summed similarity of the *k* nearest neighbours who watched it. |
| **Content-based** | `content.py` | Each movie is a vector of `[genre multi-hot · TF-IDF of user tags · release-decade one-hot]`. A user profile is the sum of the vectors of movies they rated, weighted by (rating − user mean); scores are cosine similarity. |
| **Matrix factorization** | `mf.py` | Biased MF (Koren, Bell & Volinsky, 2009): `r̂ = μ + b_u + b_i + p_u·q_i`, trained with mini-batch SGD and L2 regularisation, early-stopped on validation RMSE. New users are handled by **fold-in**: item vectors stay fixed and a small ridge regression solves for the user's bias and factors. |

### The hybrid

`hybrid.py` combines the models after min-max scaling each score to 0–1:

```
CF     = cf_mix · MatrixFactorization + (1 − cf_mix) · UserKNN(top-N)
final  = w_cf · CF + w_content · Content + w_pop · Popularity
```

The weights slide from a **cold** setting to a **warm** setting as the user rates more movies:

```
alpha = n / (n + n0)          # n = number of ratings the user has given
w     = (1 − alpha) · COLD + alpha · WARM
```

Defaults are `COLD = {cf: 0.0, content: 0.1, pop: 0.9}` and `WARM = {cf: 0.8, content: 0.1, pop: 0.1}`, with `n0 = 3` and `cf_mix = 0.2`. `tune.py` can replace all of these with values chosen on the validation set (saved in `results/best_params.json`). Movies with fewer than 5 ratings and movies the user has already rated are never recommended.

### Home page rows

`GET /api/me/home` builds the page in this order:

1. **Your top genre row**, e.g. "Drama picks for you". Genres are ordered by how much you like them; each row takes the 60 best-scored candidates and picks 5 with **Maximal Marginal Relevance** (relevance vs. content similarity, diversity 0.5), never two films from the same franchise.
2. **Top 10 on CineMatch**: the most-rated movies you haven't rated.
3. **Because you liked X** (up to two rows), seeded by your favourite movies (rated 4+). Similarity is 60% co-watching ("people who watched it also watched") and 40% content similarity, skipping sequels of the seed movie.
4. **The rest of your genre rows** (up to 6 genres in total).
5. **My List**, if you have saved anything.

Each recommended movie can carry a **"Because you liked ..."** note naming the liked movie it is most similar to. With **Only what I can stream** on, the backend first checks TMDB availability for your top 300 candidates plus the 100 most popular movies, and limits every row to what you can watch.

### Evaluation

- **Split:** for each user, 20% of ratings go to test, 10% to validation, 70% to training (random, seed 42), so every test user also has training data. Users with fewer than 5 ratings are dropped.
- **Rating accuracy:** RMSE and MAE.
- **Ranking accuracy:** Precision@10, Recall@10 and NDCG@10, where a test rating of **4.0 or higher** counts as relevant.
- **Tuning** (`tune.py`) only ever looks at the **validation** set: MF factors × regularisation, UserKNN neighbours, hybrid warm weights × `cf_mix`, and cold-start weights × `n0`.
- **Final test** (`evaluate.py`) compares Popularity (count and Bayesian), User-based CF, Content-based, Matrix factorization and the Hybrid, then runs a **cold-start experiment** that pretends each test user has rated only 1, 3, 5, 10, 20 or 50 movies.

Running the scripts writes results to `results/`: `test_results.md`/`.csv`, `cold_start.csv`, `model_comparison.png`, `cold_start.png`, `mf_learning_curve.png`, `tuning_log.csv`, `best_params.json` and `eda.png`. No numbers are quoted here because they depend on your run; paste your own `results/test_results.md` into this section to show them.

---

## Tech stack

| Layer | Tools |
|---|---|
| ML and data | Python 3.10+, NumPy, pandas, SciPy (sparse matrices), scikit-learn (TF-IDF, multi-label binarizer), Matplotlib |
| Backend | FastAPI, Uvicorn, Pydantic, SQLite (built in), Requests, python-dotenv |
| Front end | React 18, Vite 6, plain CSS |
| External data | MovieLens (GroupLens), TMDB API, JustWatch (via TMDB) |

---

## Project structure

```
movie-rec/
├── backend/
│   ├── config.py          # shared settings: paths, dataset, seed, top-K, TMDB keys
│   ├── data_pipeline.py   # clean MovieLens + per-user train/val/test split
│   ├── eda.py             # exploratory charts -> results/eda.png
│   ├── metrics.py         # RMSE, MAE, Precision@K, Recall@K, NDCG@K
│   ├── popularity.py      # popularity baseline
│   ├── user_cf.py         # user-based collaborative filtering
│   ├── content.py         # content-based model (genres, tags, decade)
│   ├── mf.py              # matrix factorization + fold-in for new users
│   ├── hybrid.py          # hybrid recommender, genre rows, MMR diversity
│   ├── tune.py            # hyper-parameter search on the validation set
│   ├── train_models.py    # train everything -> models/<dataset>.pkl
│   ├── evaluate.py        # test-set metrics, cold-start experiment, charts
│   ├── tmdb_client.py     # TMDB posters/trailers/providers + SQLite cache
│   ├── main.py            # FastAPI app: accounts, ratings, My List, home page
│   ├── requirements.txt
│   └── .env.example       # copy to .env and add your TMDB token
├── frontend/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js     # dev server on :5173, proxies /api -> :8000
│   └── src/
│       ├── main.jsx
│       ├── App.jsx        # app shell + Home, Rate, My List, My ratings pages
│       ├── App.css        # the CineMatch theme
│       ├── api.js         # every backend call + session token handling
│       └── components/
│           ├── AuthPage.jsx        # sign in / create account
│           ├── Navbar.jsx          # nav, streaming toggle, country, profile menu
│           ├── Hero.jsx            # auto-playing hero slider
│           ├── Row.jsx             # horizontal poster rows (+ Top 10 style)
│           ├── MovieCard.jsx       # poster + stars on rating pages
│           ├── MovieModal.jsx      # details, trailer, where to watch
│           ├── ServicesPicker.jsx  # "Which services do you have?"
│           └── StarRating.jsx      # half-star rating control
├── data/
│   └── raw/ml-latest-small/        # put the MovieLens CSVs here
├── .gitignore
└── README.md
```

These are created automatically and are **git-ignored**: `data/processed/`, `models/`, `backend/app.db`, `backend/.env`, `frontend/node_modules/`. (`results/` is also created by the scripts.)

---

## Installation

Commands are shown for **Windows (PowerShell)** and **macOS / Linux**. Run every backend command from the `backend` folder with the virtual environment active.

### 1. Prerequisites

| Tool | Version | Check with |
|---|---|---|
| [Python](https://www.python.org/downloads/) | 3.10 or newer | `python --version` |
| [Node.js](https://nodejs.org/) (includes npm) | 18 or newer (20 LTS recommended) | `node --version` |
| [Git](https://git-scm.com/downloads) | any recent | `git --version` |

On Windows, tick **"Add python.exe to PATH"** in the Python installer. On macOS/Linux use `python3` until the virtual environment is active.

### 2. Get the code

```bash
git clone https://github.com/Hemanth2334/CineMatch.git
cd CineMatch
```

Or download the ZIP from GitHub and extract it. The folder that contains `backend/`, `frontend/` and `data/` is the **project root**.

### 3. Download the MovieLens dataset

1. Go to **https://grouplens.org/datasets/movielens/** and download **ml-latest-small** (about 1 MB: 100k ratings, 600 users, 9,000 movies). Direct link: https://files.grouplens.org/datasets/movielens/ml-latest-small.zip
2. Extract it so these four files sit directly inside `data/raw/ml-latest-small/`:

```
data/raw/ml-latest-small/
├── movies.csv
├── ratings.csv
├── tags.csv
└── links.csv
```

Or from the project root:

**Windows (PowerShell)**
```powershell
Invoke-WebRequest https://files.grouplens.org/datasets/movielens/ml-latest-small.zip -OutFile ml-latest-small.zip
Expand-Archive ml-latest-small.zip -DestinationPath data\raw -Force
Remove-Item ml-latest-small.zip
```

**macOS / Linux**
```bash
curl -L -o ml-latest-small.zip https://files.grouplens.org/datasets/movielens/ml-latest-small.zip
unzip -o ml-latest-small.zip -d data/raw
rm ml-latest-small.zip
```

> Watch out for a double folder like `data/raw/ml-latest-small/ml-latest-small/`. The CSVs must be exactly one folder below `raw`.

### 4. Get a TMDB API token

The token is free and is what makes posters, trailers and "where to watch" appear.

1. Create an account at **https://www.themoviedb.org/signup** and verify your email.
2. Open **Settings → API** (https://www.themoviedb.org/settings/api) and request an API key (developer / personal use; your GitHub repo URL is fine for the website field).
3. On the same page, copy the long **API Read Access Token** (it starts with `eyJ`). That is your `TMDB_READ_TOKEN`.

The shorter "API Key" also works (set `TMDB_API_KEY` instead), but the Read Access Token is recommended.

### 5. Set up the backend

**Windows (PowerShell)**, from the project root:
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r backend\requirements.txt
Copy-Item backend\.env.example backend\.env
notepad backend\.env
```

**macOS / Linux**, from the project root:
```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r backend/requirements.txt
cp backend/.env.example backend/.env
nano backend/.env        # or open it in any editor
```

In `backend/.env`, paste your token:

```ini
TMDB_READ_TOKEN=eyJhbGciOi...your_token...
DATASET=ml-latest-small
```

> If PowerShell refuses to run `Activate.ps1`, see [Troubleshooting](#troubleshooting). Your prompt shows `(.venv)` when the environment is active.

### 6. Prepare data and train the models

```bash
cd backend
```

Then run, in order:

| # | Command | What it does | Output |
|---|---|---|---|
| 1 | `python data_pipeline.py` | Cleans MovieLens, extracts years, links TMDB ids, merges tags, splits each user's ratings into train/val/test | `data/processed/ml-latest-small/` |
| 2 | `python eda.py` *(optional)* | Exploratory charts of the data | `results/eda.png` |
| 3 | `python tune.py` *(optional, recommended)* | Grid-searches every model's settings on the **validation** set. Takes a while. | `results/best_params.json`, `results/tuning_log.csv` |
| 4 | `python train_models.py` | Trains all models with the tuned settings (or defaults if step 3 was skipped) | `models/ml-latest-small.pkl` |
| 5 | `python evaluate.py` *(optional)* | Test-set metrics for every model, cold-start experiment, charts | `results/test_results.md`, `cold_start.csv`, `*.png` |

Only steps 1 and 4 are needed to run the app. If you skip `tune.py`, `train_models.py` prints `No best_params.json yet -> using defaults` and carries on.

### 7. Start the API

Still in `backend/` with the virtual environment active:

```bash
uvicorn main:app --reload --port 8000
```

- Health check: http://localhost:8000/api/health
- Interactive API docs (Swagger): http://localhost:8000/docs

The first start creates `backend/app.db` (SQLite) for accounts, ratings, My List and the TMDB cache. Keep this terminal open.

### 8. Start the front end

Open a **second terminal** at the project root:

```bash
cd frontend
npm install
npm run dev
```

Then open **http://localhost:5173**. `npm install` is only needed the first time.

### Quick reference

After the first setup, starting CineMatch takes two terminals:

**Windows (PowerShell)**
```powershell
# Terminal 1 - API
.\.venv\Scripts\Activate.ps1
cd backend
uvicorn main:app --reload --port 8000

# Terminal 2 - website
cd frontend
npm run dev
```

**macOS / Linux**
```bash
# Terminal 1 - API
source .venv/bin/activate
cd backend
uvicorn main:app --reload --port 8000

# Terminal 2 - website
cd frontend
npm run dev
```

Production build of the front end: `npm run build` (output in `frontend/dist/`), then `npm run preview` to check it.

---

## Using the app

1. **Create an account** with your name, email and a password (6+ characters).
2. **Pick your streaming services** when asked (or skip; change them any time from the profile menu → *My services*).
3. **Rate at least 5 movies** on the *Rate movies* page. It starts with 24 well-known films across genres, and you can search for any title. Click the left half of a star for a half-star.
4. Press **See my recommendations →** to open **Home**: the hero slider, genre rows, Top 10, "Because you liked ..." and My List.
5. Click any poster for details: **play the trailer**, rate it, add it to **My List**, and see **where to watch** in your country. Provider buttons open that service's search for the movie.
6. Use **Only what I can stream** in the top bar to limit everything to your services plus free options, and the **country** selector to change availability. The first availability check takes a few seconds; TMDB answers are then cached for 24 hours.
7. **My ratings** lets you change or remove ratings; Home refreshes with new recommendations when you go back.

---

## API reference

Base URL: `http://localhost:8000`. Endpoints marked 🔒 need the header `Authorization: Bearer <token>` (returned by sign-up and login). Most movie endpoints accept `region` (two-letter country code, default `US`). Full try-it-out docs are at `/docs`.

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/api/health` | | Status, dataset name and number of movies |
| GET | `/api/services` | | Streaming services a user can pick |
| POST | `/api/auth/signup` | | Body `{name, email, password, legacy_user_id?}` → `{token, user}` |
| POST | `/api/auth/login` | | Body `{email, password}` → `{token, user}` |
| POST | `/api/auth/logout` | 🔒 | Ends the current session |
| GET | `/api/me` | 🔒 | Current user plus number of ratings |
| PUT | `/api/me/services` | 🔒 | Body `{services: ["netflix", "prime", ...]}` |
| GET | `/api/onboarding?n=24` | | Popular starter movies spread across genres |
| GET | `/api/search?q=...&limit=8` | | Title search, most-rated first |
| GET | `/api/me/ratings` | 🔒 | Your rated movies (with TMDB info) |
| PUT | `/api/me/ratings` | 🔒 | Body `{movieId, rating}`; rating 0.5–5.0 in steps of 0.5 |
| DELETE | `/api/me/ratings/{movie_id}` | 🔒 | Remove a rating |
| GET | `/api/me/list` | 🔒 | Your My List |
| PUT | `/api/me/list/{movie_id}` | 🔒 | Add to My List |
| DELETE | `/api/me/list/{movie_id}` | 🔒 | Remove from My List |
| GET | `/api/me/home?only_mine=false&per_genre=5&max_genres=6` | 🔒 | The full home page: rows, current hybrid weights, model time in ms |

Service keys: `netflix`, `prime`, `disney`, `max`, `hulu`, `appletv`, `peacock`, `paramount`, `hotstar`.

---

## Configuration

**`backend/.env`**

| Variable | Default | Meaning |
|---|---|---|
| `TMDB_READ_TOKEN` | *(empty)* | TMDB API Read Access Token (recommended) |
| `TMDB_API_KEY` | *(empty)* | Alternative: the short v3 API key |
| `DATASET` | `ml-latest-small` | Which folder in `data/raw/` and which model file the API uses |
| `TMDB_BASE_URL` | `https://api.themoviedb.org/3` | Optional override |
| `TMDB_IMG_BASE` | `https://image.tmdb.org/t/p/` | Optional override |

`backend/config.py` holds the shared settings: random seed (42), relevance threshold (4.0), top-K (10) and the TMDB cache lifetime (24 hours). `backend/main.py` has the session length (30 days), password hashing rounds and the "only what I can stream" candidate pool (300). Streaming services and provider links live in `backend/tmdb_client.py`.

---

## Using the larger MovieLens dataset

The pipeline also works with the full **ml-32m** dataset (32 million ratings) by sampling users. Download it from the same GroupLens page, extract it to `data/raw/ml-32m/`, then:

```bash
python data_pipeline.py --dataset ml-32m --sample-users 20000
python tune.py --dataset ml-32m --quick
python train_models.py --dataset ml-32m
python evaluate.py --dataset ml-32m --max-users 2000
```

To serve it, set `DATASET=ml-32m` in `backend/.env` and restart the API. Expect longer training times and more memory use.

---

## Troubleshooting

<details>
<summary><b>PowerShell: "Activate.ps1 cannot be loaded because running scripts is disabled on this system"</b></summary>

Allow local scripts for your user account (one time), then activate again:

```powershell
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
.\.venv\Scripts\Activate.ps1
```

Or allow it only for the current window: `Set-ExecutionPolicy -ExecutionPolicy Bypass -Scope Process`.
</details>

<details>
<summary><b>InconsistentVersionWarning from scikit-learn when the API starts</b></summary>

`models/*.pkl` was created with a different scikit-learn version from the one installed now (trained on another machine or before an upgrade). Re-train in your current environment:

```bash
python train_models.py
```

Each machine should run `train_models.py` itself rather than copying the pickle.
</details>

<details>
<summary><b>No posters, trailers or "where to watch" (grey tiles with only titles)</b></summary>

The backend has no TMDB token. At start-up the API prints `WARNING: no TMDB_READ_TOKEN or TMDB_API_KEY in backend/.env - posters will be missing`.

- Make sure the file is named exactly `backend/.env` (not `.env.txt`; on Windows turn on "File name extensions" in Explorer to check).
- Make sure the line is `TMDB_READ_TOKEN=eyJ...` with no quotes or spaces.
- Restart `uvicorn` after editing `.env`.
- Test the token on its own: `python tmdb_client.py` (from `backend/`) should print Toy Story's details.

A few older movies have no TMDB match or poster; that is normal.
</details>

<details>
<summary><b>"models/ml-latest-small.pkl not found - run data_pipeline.py and train_models.py first"</b></summary>

Run steps 1 and 4 of [section 6](#6-prepare-data-and-train-the-models). If you trained a different dataset, check `DATASET` in `backend/.env`.
</details>

<details>
<summary><b>FileNotFoundError for ratings.csv when running data_pipeline.py</b></summary>

The CSVs are in the wrong place. They must be at `data/raw/ml-latest-small/ratings.csv` (plus `movies.csv`, `tags.csv`, `links.csv`), not in a nested `ml-latest-small/ml-latest-small/` folder.
</details>

<details>
<summary><b>Port 8000 or 5173 is already in use</b></summary>

Another program (often an old uvicorn or Vite window) is using the port. Close it, or find and stop it:

```powershell
# Windows
netstat -ano | findstr :8000
taskkill /PID <pid> /F
```
```bash
# macOS / Linux
lsof -i :8000
kill <pid>
```

If you run the API on another port, change the proxy target in `frontend/vite.config.js` too. If Vite moves to another port (e.g. 5174), note that the backend's CORS list only allows 5173, so free up 5173 or add the new origin in `main.py`.
</details>

<details>
<summary><b>The website loads but every request fails</b></summary>

The API is not running, or was started from the wrong folder. Start it from `backend/` with `uvicorn main:app --reload --port 8000` and check http://localhost:8000/api/health.
</details>

<details>
<summary><b>"Session expired - please sign in again"</b></summary>

Sessions last 30 days, so sign in again. If you deleted `backend/app.db`, all accounts were removed and you need to create a new one.
</details>

<details>
<summary><b>"Only what I can stream" is slow the first time</b></summary>

The backend checks availability for a few hundred movies on TMDB. The answers are cached in SQLite for 24 hours, so it is fast afterwards.
</details>

<details>
<summary><b>'python' or 'npm' is not recognized</b></summary>

Python or Node.js is not on your PATH. Reinstall with the "Add to PATH" option, then open a new terminal.
</details>

---

## Security notes

- Passwords are never stored in plain text: each one is hashed with **PBKDF2-SHA256** (200,000 rounds) and a random salt.
- Logging in returns a random session token that the browser sends as `Authorization: Bearer <token>`. Only a SHA-256 hash of the token is stored.
- `backend/.env` (your TMDB token) and `backend/app.db` (accounts) are git-ignored. **Never commit them.**
- This is a course project meant to run locally. A public deployment would need HTTPS, rate limiting and a production database.

---

## Acknowledgements and attribution

- **Ratings data:** [MovieLens](https://grouplens.org/datasets/movielens/) by GroupLens Research, University of Minnesota. F. Maxwell Harper and Joseph A. Konstan. 2015. *The MovieLens Datasets: History and Context.* ACM Transactions on Interactive Intelligent Systems 5(4). The dataset is not redistributed in this repository.
- **Movie metadata and images:** This product uses the TMDB API but is not endorsed or certified by TMDB.
- **Streaming availability:** provided by [JustWatch](https://www.justwatch.com/) via TMDB.
- **Trailers:** YouTube.
- **Methods:** Koren, Bell & Volinsky (2009), *Matrix Factorization Techniques for Recommender Systems*; Yao et al. (2014), one-class collaborative filtering; Carbonell & Goldstein (1998), Maximal Marginal Relevance.

