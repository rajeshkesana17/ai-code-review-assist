# CodeLens — AI Code Review Assist

Flask + Google Gemini application for source-code reviews, structured quality metrics, refactored code, pair-programming chat, and generated unit tests. Completed reviews are stored in SQLite; Gemini TTS can generate an audio summary.

## Run locally
1. `pip install -r requirements.txt`
2. Create `.env` with `GEMINI_API_KEY=...`
3. `python app.py`
4. Open `http://localhost:5001`

Use **Open file** or drag a text source file into the editor to review it. Review results can be reopened from **Review history** and exported as JSON. Generated tests and pair-programming chat are available in the interface; audio summaries require an account/model with Gemini TTS access.

The SQLite database is created at `instance/reviews.sqlite3` by default. Set `CODE_REVIEW_DB` to choose another path. `PORT`, `FLASK_HOST`, `FLASK_PORT`, `FLASK_DEBUG`, `GEMINI_MODEL`, and `GEMINI_TTS_MODEL` can be configured through environment variables.

## API
- `POST /api/analyze` — review code and save the result to history.
- `GET /api/history` and `GET /api/history/<id>` — list and retrieve saved reviews.
- `POST /api/chat` — ask a question about code with optional conversation history.
- `POST /api/generate-tests` — generate a unit test suite.
- `POST /api/audio-summary` — return a WAV audio summary for a review.

Run tests with `./venv/bin/python -m unittest discover -s tests -v` (or use the Python environment where the requirements are installed).
