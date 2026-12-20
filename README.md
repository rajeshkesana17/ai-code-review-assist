# CodeLens — AI Code Review Assist

Flask + Google Gemini application for source-code reviews, structured quality metrics, refactored code, pair-programming chat, problem-solving assistance, and generated unit tests. Completed reviews are stored in SQLite; Gemini TTS can generate an audio summary.

## Run locally
1. `pip install -r requirements.txt`
2. Create `.env` with `GEMINI_API_KEY=...`
3. `python app.py`
4. Open `http://localhost:5001`

Use **Open file** or drag a text source file into the editor to review it. Review results can be reopened from **Review history** and exported as JSON. The problem-solving assistant generates code from a problem statement and optional sample input/expected output, and supports follow-up questions. Generated tests and pair-programming chat are also available; audio summaries require an account/model with Gemini TTS access.

The SQLite database is created at `instance/reviews.sqlite3` by default. Set `CODE_REVIEW_DB` to choose another path. `PORT`, `FLASK_HOST`, `FLASK_PORT`, `FLASK_DEBUG`, `GEMINI_MODEL`, and `GEMINI_TTS_MODEL` can be configured through environment variables.

## API
- `POST /api/analyze` — review code and save the result to history.
- `GET /api/history` and `GET /api/history/<id>` — list and retrieve saved reviews.
- `POST /api/chat` — ask a question about code with optional conversation history.
- `POST /api/solve-problem` — generate or refine a solution from a problem statement, examples, and follow-up questions.
- `POST /api/generate-tests` — generate a unit test suite.
- `POST /api/audio-summary` — return a WAV audio summary for a review.

Run tests with `./venv/bin/python -m unittest discover -s tests -v` (or use the Python environment where the requirements are installed).

## Deploy on Render
1. In the Render Dashboard, choose **New → Blueprint** and connect this GitHub repository on the `main` branch.
2. Render reads `render.yaml` and creates the Python web service. Enter `GEMINI_API_KEY` as a secret when prompted; never commit it to the repository.
3. Deploy, then open the service's `onrender.com` URL. Each later push to `main` can trigger an automatic deploy.

The included Blueprint uses Render's free web-service plan. Free services can sleep when idle and have an ephemeral filesystem, so SQLite review history is lost when the service restarts, spins down, or redeploys. For persistent history, use a paid web-service plan with a persistent disk mounted at `/var/data`, and set `CODE_REVIEW_DB=/var/data/reviews.sqlite3` in Render. The smallest always-on web service currently starts at $7/month; disk storage is $0.25/GB/month. Check Render's [current pricing](https://render.com/pricing) before enabling paid resources.
