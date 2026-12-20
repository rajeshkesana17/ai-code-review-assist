import os
from flask import Flask, jsonify, render_template, request, send_file
from io import BytesIO
from gemini_service import gemini_service
import history_store

app = Flask(__name__)

MAX_CODE_LENGTH = int(os.getenv('MAX_CODE_LENGTH', '30000'))
MAX_MESSAGE_LENGTH = int(os.getenv('MAX_MESSAGE_LENGTH', '4000'))
MAX_PROBLEM_LENGTH = int(os.getenv('MAX_PROBLEM_LENGTH', '12000'))
MAX_SAMPLE_LENGTH = int(os.getenv('MAX_SAMPLE_LENGTH', '4000'))
app.config['MAX_CONTENT_LENGTH'] = int(os.getenv('MAX_REQUEST_BYTES', '1048576'))


def _request_data():
    data = request.get_json(silent=True)
    if data is None:
        return {}
    if not isinstance(data, dict):
        return None
    return data


def _read_code_payload(data):
    code = data.get('code', '')
    if not isinstance(code, str):
        return None, (jsonify({'error': 'Code must be a string.'}), 400)
    if not code.strip():
        return None, (jsonify({'error': 'No code provided.'}), 400)
    if len(code) > MAX_CODE_LENGTH:
        return None, (jsonify({'error': f'Code is too large. Maximum supported size is {MAX_CODE_LENGTH} characters.'}), 413)
    return code, None

@app.get('/')
def index():
    return render_template('index.html')


@app.errorhandler(413)
def request_too_large(_error):
    return jsonify({'error': 'Request is too large.'}), 413


@app.post('/api/analyze')
def analyze():
    data = _request_data()
    if data is None:
        return jsonify({'error': 'Request body must be a JSON object.'}), 400
    code, error_response = _read_code_payload(data)
    if error_response:
        return error_response
    language = str(data.get('language', 'Auto-detect')).strip() or 'Auto-detect'
    explanation_language = str(data.get('explanation_language', 'English')).strip() or 'English'
    result = gemini_service.analyze_code(code, language, explanation_language)
    if 'error' in result:
        return jsonify(result), 502
    review_id = history_store.save_review(
        str(data.get('filename', 'Pasted code'))[:255],
        result.get('language', language),
        code,
        result,
    )
    result['review_id'] = review_id
    return jsonify(result)


@app.get('/api/history')
def review_history():
    return jsonify(history_store.list_reviews())


@app.get('/api/history/<int:review_id>')
def review_detail(review_id):
    review = history_store.get_review(review_id)
    if review is None:
        return jsonify({'error': 'Review not found.'}), 404
    return jsonify(review)


@app.post('/api/chat')
def pair_programming_chat():
    data = _request_data()
    if data is None:
        return jsonify({'error': 'Request body must be a JSON object.'}), 400
    code, error_response = _read_code_payload(data)
    if error_response:
        return error_response
    message = data.get('message', '')
    if not isinstance(message, str) or not message.strip():
        return jsonify({'error': 'A chat message is required.'}), 400
    if len(message) > MAX_MESSAGE_LENGTH:
        return jsonify({'error': f'Message is too large. Maximum supported size is {MAX_MESSAGE_LENGTH} characters.'}), 413
    history = data.get('history', [])
    if not isinstance(history, list) or len(history) > 12:
        return jsonify({'error': 'Chat history must contain no more than 12 messages.'}), 400
    clean_history = []
    for item in history:
        if (
            not isinstance(item, dict)
            or item.get('role') not in ('user', 'assistant')
            or not isinstance(item.get('content'), str)
        ):
            return jsonify({'error': 'Chat history contains an invalid message.'}), 400
        clean_history.append({'role': item['role'], 'content': item['content'][:MAX_MESSAGE_LENGTH]})
    result = gemini_service.chat(
        code,
        message.strip(),
        clean_history,
        str(data.get('language', 'Auto-detect')),
    )
    return jsonify(result), 200 if 'error' not in result else 502


@app.post('/api/generate-tests')
def generate_tests():
    data = _request_data()
    if data is None:
        return jsonify({'error': 'Request body must be a JSON object.'}), 400
    code, error_response = _read_code_payload(data)
    if error_response:
        return error_response
    result = gemini_service.generate_tests(code, str(data.get('language', 'Auto-detect')))
    return jsonify(result), 200 if 'error' not in result else 502


@app.post('/api/solve-problem')
def solve_problem():
    data = _request_data()
    if data is None:
        return jsonify({'error': 'Request body must be a JSON object.'}), 400
    problem = data.get('problem', '')
    if not isinstance(problem, str) or not problem.strip():
        return jsonify({'error': 'A problem statement is required.'}), 400
    if len(problem) > MAX_PROBLEM_LENGTH:
        return jsonify({'error': f'Problem statement is too large. Maximum supported size is {MAX_PROBLEM_LENGTH} characters.'}), 413

    sample_input = data.get('sample_input', '')
    expected_output = data.get('expected_output', '')
    previous_solution = data.get('previous_solution', '')
    for name, value in (
        ('Sample input', sample_input),
        ('Expected output', expected_output),
        ('Current solution', previous_solution),
    ):
        if not isinstance(value, str):
            return jsonify({'error': f'{name} must be a string.'}), 400
    if len(sample_input) > MAX_SAMPLE_LENGTH or len(expected_output) > MAX_SAMPLE_LENGTH:
        return jsonify({'error': f'Sample input and expected output must each be no more than {MAX_SAMPLE_LENGTH} characters.'}), 413
    if len(previous_solution) > MAX_CODE_LENGTH:
        return jsonify({'error': f'Current solution is too large. Maximum supported size is {MAX_CODE_LENGTH} characters.'}), 413

    message = data.get('message', '')
    if not isinstance(message, str):
        return jsonify({'error': 'Follow-up message must be a string.'}), 400
    if len(message) > MAX_MESSAGE_LENGTH:
        return jsonify({'error': f'Message is too large. Maximum supported size is {MAX_MESSAGE_LENGTH} characters.'}), 413

    history = data.get('history', [])
    if not isinstance(history, list) or len(history) > 12:
        return jsonify({'error': 'Conversation history must contain no more than 12 messages.'}), 400
    clean_history = []
    for item in history:
        if (
            not isinstance(item, dict)
            or item.get('role') not in ('user', 'assistant')
            or not isinstance(item.get('content'), str)
        ):
            return jsonify({'error': 'Conversation history contains an invalid message.'}), 400
        clean_history.append({'role': item['role'], 'content': item['content'][:MAX_MESSAGE_LENGTH]})

    result = gemini_service.solve_problem(
        problem,
        str(data.get('language', 'Python')),
        sample_input,
        expected_output,
        message.strip(),
        clean_history,
        previous_solution,
    )
    return jsonify(result), 200 if 'error' not in result else 502


@app.post('/api/audio-summary')
def audio_summary():
    data = _request_data()
    if data is None:
        return jsonify({'error': 'Request body must be a JSON object.'}), 400
    review = data.get('review')
    if (
        not isinstance(review, dict)
        or not isinstance(review.get('summary'), str)
        or not isinstance(review.get('issues', []), list)
        or not all(isinstance(issue, dict) for issue in review.get('issues', []))
    ):
        return jsonify({'error': 'A valid code review is required.'}), 400
    audio = gemini_service.generate_audio_summary(review)
    if isinstance(audio, dict) and 'error' in audio:
        return jsonify(audio), 502
    return send_file(BytesIO(audio), mimetype='audio/wav', download_name='code-review-summary.wav')

if __name__ == '__main__':
    host = os.getenv('FLASK_HOST', '0.0.0.0')
    port = int(os.getenv('PORT', os.getenv('FLASK_PORT', '5001')))
    debug = os.getenv('FLASK_DEBUG', 'false').lower() == 'true'
    app.run(host=host, port=port, debug=debug)
