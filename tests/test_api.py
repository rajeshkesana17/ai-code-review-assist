import os
import tempfile
import unittest
from unittest.mock import MagicMock, patch

from app import app
from gemini_service import GeminiService
from google.genai.errors import APIError


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.database_directory = tempfile.TemporaryDirectory()
        self.previous_database = os.environ.get('CODE_REVIEW_DB')
        os.environ['CODE_REVIEW_DB'] = os.path.join(self.database_directory.name, 'reviews.sqlite3')
        app.config['TESTING'] = True
        self.client = app.test_client()

    def tearDown(self):
        if self.previous_database is None:
            os.environ.pop('CODE_REVIEW_DB', None)
        else:
            os.environ['CODE_REVIEW_DB'] = self.previous_database
        self.database_directory.cleanup()

    def test_empty_code_returns_400(self):
        response = self.client.post('/api/analyze', json={'code': ''})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.get_json()['error'], 'No code provided.')

    def test_non_object_json_returns_400(self):
        response = self.client.post('/api/analyze', json=['not', 'an', 'object'])
        self.assertEqual(response.status_code, 400)

    def test_oversized_code_returns_413(self):
        response = self.client.post('/api/analyze', json={'code': 'x' * 30001})
        self.assertEqual(response.status_code, 413)

    @patch('app.gemini_service.analyze_code')
    def test_language_and_explanation_language_are_forwarded(self, analyze_code):
        analyze_code.return_value = {
            'overall_score': 90,
            'summary': 'Looks good',
            'issues': [],
            'refactored_code': 'print(1)',
            'language': 'Python',
            'explanation_language': 'Telugu',
        }
        response = self.client.post(
            '/api/analyze',
            json={
                'code': 'print(1)',
                'language': 'Python',
                'explanation_language': 'Telugu',
            },
        )
        self.assertEqual(response.status_code, 200)
        analyze_code.assert_called_once_with('print(1)', 'Python', 'Telugu')
        self.assertEqual(response.get_json()['explanation_language'], 'Telugu')

    @patch('app.gemini_service.analyze_code')
    def test_analysis_preserves_source_whitespace(self, analyze_code):
        analyze_code.return_value = {'overall_score': 90}
        code = '\n    print(1)\n  '
        response = self.client.post('/api/analyze', json={'code': code})
        self.assertEqual(response.status_code, 200)
        analyze_code.assert_called_once_with(code, 'Auto-detect', 'English')

    @patch('app.gemini_service.analyze_code')
    def test_completed_review_is_persisted_and_retrievable(self, analyze_code):
        analyze_code.return_value = {
            'overall_score': 92,
            'metrics': {'security': 96, 'performance': 88, 'code_quality': 92},
            'summary': 'Looks good',
            'issues': [],
            'refactored_code': 'print(1)',
            'language': 'Python',
            'explanation_language': 'English',
        }
        response = self.client.post(
            '/api/analyze',
            json={'code': 'print(1)', 'language': 'Python', 'filename': 'sample.py'},
        )
        self.assertEqual(response.status_code, 200)
        review_id = response.get_json()['review_id']

        history = self.client.get('/api/history').get_json()
        self.assertEqual(len(history), 1)
        self.assertEqual(history[0]['filename'], 'sample.py')
        saved = self.client.get(f'/api/history/{review_id}')
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.get_json()['code'], 'print(1)')
        self.assertEqual(saved.get_json()['review']['metrics']['security'], 96)

    @patch('app.gemini_service.chat')
    def test_chat_validates_history_and_returns_reply(self, chat):
        invalid = self.client.post(
            '/api/chat',
            json={'code': 'print(1)', 'message': 'Explain', 'history': [{'role': 'system', 'content': 'x'}]},
        )
        self.assertEqual(invalid.status_code, 400)
        chat.return_value = {'reply': 'This prints one.'}
        response = self.client.post(
            '/api/chat',
            json={'code': 'print(1)', 'message': 'Explain', 'language': 'Python'},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()['reply'], 'This prints one.')
        chat.assert_called_once_with('print(1)', 'Explain', [], 'Python')

    @patch('app.gemini_service.generate_tests')
    def test_generate_tests_endpoint(self, generate_tests):
        generate_tests.return_value = {'tests': 'def test_example(): pass'}
        response = self.client.post(
            '/api/generate-tests',
            json={'code': 'def example(): pass', 'language': 'Python'},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()['tests'], 'def test_example(): pass')

    @patch('app.gemini_service.solve_problem')
    def test_solve_problem_forwards_examples_and_conversation(self, solve_problem):
        solve_problem.return_value = {
            'reply': 'Use a hash map.',
            'approach': 'Count values in one pass.',
            'time_complexity': 'O(n)',
            'space_complexity': 'O(n)',
            'assumptions': 'Values are integers.',
            'code': 'print("solution")',
            'language': 'Python',
        }
        payload = {
            'problem': 'Find duplicate values.',
            'language': 'Python',
            'sample_input': '1 2 1',
            'expected_output': '1',
            'message': 'Make it efficient.',
            'history': [{'role': 'user', 'content': 'Explain the constraints.'}],
            'previous_solution': 'print("old")',
        }
        response = self.client.post('/api/solve-problem', json=payload)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()['code'], 'print("solution")')
        solve_problem.assert_called_once_with(
            'Find duplicate values.',
            'Python',
            '1 2 1',
            '1',
            'Make it efficient.',
            [{'role': 'user', 'content': 'Explain the constraints.'}],
            'print("old")',
        )

    @patch('app.gemini_service.solve_problem')
    def test_solve_problem_rejects_empty_statement_and_invalid_history(self, solve_problem):
        empty_problem = self.client.post('/api/solve-problem', json={'problem': '  '})
        invalid_history = self.client.post(
            '/api/solve-problem',
            json={
                'problem': 'Find duplicates.',
                'history': [{'role': 'system', 'content': 'invalid'}],
            },
        )

        self.assertEqual(empty_problem.status_code, 400)
        self.assertEqual(invalid_history.status_code, 400)
        solve_problem.assert_not_called()

    def test_missing_history_item_returns_404(self):
        response = self.client.get('/api/history/999')
        self.assertEqual(response.status_code, 404)

    @patch('app.gemini_service.generate_audio_summary')
    def test_audio_summary_returns_wav(self, generate_audio_summary):
        generate_audio_summary.return_value = b'RIFFfake-wav'
        response = self.client.post(
            '/api/audio-summary',
            json={'review': {'summary': 'Looks good', 'issues': []}},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.mimetype, 'audio/wav')
        self.assertEqual(response.data, b'RIFFfake-wav')

    def test_audio_summary_rejects_malformed_issues(self):
        response = self.client.post(
            '/api/audio-summary',
            json={'review': {'summary': 'Looks good', 'issues': ['not an issue object']}},
        )
        self.assertEqual(response.status_code, 400)

    @patch('gemini_service.time.sleep')
    def test_gemini_service_retries_temporary_provider_errors(self, sleep):
        service = GeminiService()
        service.client = MagicMock()
        expected = object()
        service.client.models.generate_content.side_effect = [
            APIError(503, {'error': {'message': 'Temporarily unavailable'}}),
            expected,
        ]

        result = service._generate_content(model='test-model', contents='test')

        self.assertIs(result, expected)
        self.assertEqual(service.client.models.generate_content.call_count, 2)
        sleep.assert_called_once_with(0.75)

    @patch('gemini_service.time.sleep')
    def test_gemini_service_does_not_retry_quota_errors(self, sleep):
        service = GeminiService()
        service.client = MagicMock()
        quota_error = APIError(429, {'error': {'message': 'Daily quota exceeded'}})
        service.client.models.generate_content.side_effect = quota_error

        with self.assertRaises(APIError):
            service._generate_content(model='test-model', contents='test')

        self.assertEqual(service.client.models.generate_content.call_count, 1)
        sleep.assert_not_called()
        self.assertIn(
            'quota or rate limit reached',
            service._provider_error_message(quota_error, 'solve the problem'),
        )


if __name__ == '__main__':
    unittest.main()
