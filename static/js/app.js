const languageSelect = document.getElementById('languageSelect');
const explanationLanguage = document.getElementById('explanationLanguage');
const lineCount = document.getElementById('lineCount');
const analyzeBtn = document.getElementById('analyzeBtn');
const errorState = document.getElementById('errorState');
const toolError = document.getElementById('toolError');
const reviewState = document.getElementById('reviewState');
const show = element => element.classList.remove('hidden');
const hide = element => element.classList.add('hidden');

const languageMap = {
    'Auto-detect': 'plaintext', Python: 'python', Java: 'java', C: 'c', 'C++': 'cpp',
    'C#': 'csharp', JavaScript: 'javascript', TypeScript: 'typescript', HTML: 'html',
    CSS: 'css', SQL: 'sql', PHP: 'php', Go: 'go', Rust: 'rust', Kotlin: 'kotlin',
    Swift: 'swift', Ruby: 'ruby', Dart: 'dart', R: 'r', Scala: 'scala', Bash: 'shell',
    PowerShell: 'powershell', Lua: 'lua', Perl: 'perl', Julia: 'julia'
};

let editor = null;
let currentReview = null;
let currentFilename = 'Pasted code';
let chatHistory = [];
let lastChatCode = '';
let problemHistory = [];
let currentSolutionCode = '';

function renderProblemSolution(solution) {
    currentSolutionCode = solution.code || '';
    document.getElementById('solutionReply').textContent = solution.reply || '';
    document.getElementById('solutionApproach').textContent = solution.approach || '';
    document.getElementById('timeComplexity').textContent = solution.time_complexity || 'Not specified';
    document.getElementById('spaceComplexity').textContent = solution.space_complexity || 'Not specified';
    document.getElementById('solutionAssumptions').textContent = solution.assumptions || 'None stated.';
    document.getElementById('assumptionsBlock').classList.toggle('hidden', !solution.assumptions);
    document.getElementById('solutionCode').textContent = currentSolutionCode;
    show(document.getElementById('problemResults'));
}

function appendProblemMessage(role, text) {
    const message = document.createElement('div');
    message.className = `problem-chat-message ${role}`;
    const label = document.createElement('strong');
    label.textContent = role === 'assistant' ? 'Problem assistant' : 'You';
    const content = document.createElement('p');
    content.textContent = text;
    message.append(label, content);
    document.getElementById('problemChatMessages').appendChild(message);
    message.scrollIntoView({ block: 'nearest' });
}

function resetChat() {
    chatHistory = [];
    lastChatCode = '';
    const messages = document.getElementById('chatMessages');
    messages.replaceChildren();
    const placeholder = document.createElement('p');
    placeholder.className = 'muted';
    placeholder.textContent = 'Run a review or add code, then ask for an explanation, implementation idea, or debugging help.';
    messages.appendChild(placeholder);
}

function updateLineCount() {
    if (!editor) return;
    const count = editor.getModel().getLineCount();
    lineCount.textContent = `${count} line${count === 1 ? '' : 's'}`;
}

function setEditorLanguage() {
    if (editor) {
        monaco.editor.setModelLanguage(editor.getModel(), languageMap[languageSelect.value] || 'plaintext');
    }
}

function initializeEditor() {
    require.config({ paths: { vs: 'https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.52.2/min/vs' } });
    require(['vs/editor/editor.main'], () => {
        editor = monaco.editor.create(document.getElementById('codeEditor'), {
            value: 'def find_duplicates(items):\n    duplicates = []\n    for item in items:\n        if items.count(item) > 1 and item not in duplicates:\n            duplicates.append(item)\n    return duplicates',
            language: 'python',
            theme: 'vs-dark',
            automaticLayout: true,
            minimap: { enabled: false },
            fontSize: 13,
            lineHeight: 21,
            tabSize: 4,
            scrollBeyondLastLine: false,
            wordWrap: 'off',
            padding: { top: 14, bottom: 14 },
            suggestOnTriggerCharacters: true
        });
        editor.onDidChangeModelContent(updateLineCount);
        updateLineCount();
        document.getElementById('uploadBtn').disabled = false;
        analyzeBtn.disabled = false;
        refreshHistory().catch(error => showToolError(error.message));
    });
}

function showToolError(message) {
    toolError.textContent = message;
    show(toolError);
}

async function postJson(url, payload) {
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok || data.error) throw new Error(data.error || 'Request failed.');
    return data;
}

function renderIssues(issues = []) {
    const box = document.getElementById('issues');
    box.replaceChildren();
    document.getElementById('issueCount').textContent = issues.length;
    issues.forEach(issue => {
        const card = document.createElement('article');
        card.className = 'issue';
        const top = document.createElement('div');
        top.className = 'issue-top';
        const location = document.createElement('span');
        location.className = 'badge';
        location.textContent = issue.line || 'Section';
        const severity = document.createElement('span');
        severity.className = `severity ${String(issue.severity || 'medium').toLowerCase()}`;
        severity.textContent = issue.severity || 'medium';
        const category = document.createElement('span');
        category.className = 'category';
        category.textContent = issue.category || 'Issue';
        top.append(location, severity, category);
        card.appendChild(top);

        const description = document.createElement('p');
        description.textContent = issue.description || 'Issue detected.';
        card.appendChild(description);
        if (issue.simple_explanation) {
            const simple = document.createElement('p');
            simple.className = 'simple-explanation';
            const strong = document.createElement('strong');
            strong.textContent = `${explanationLanguage.value}: `;
            simple.append(strong, document.createTextNode(issue.simple_explanation));
            card.appendChild(simple);
        }
        if (issue.fix) {
            const fix = document.createElement('p');
            fix.className = 'fix';
            fix.textContent = `Fix: ${issue.fix}`;
            card.appendChild(fix);
        }
        box.appendChild(card);
    });
}

function renderReview(review) {
    currentReview = review;
    hide(document.getElementById('generatedTestsPanel'));
    hide(document.getElementById('audioPanel'));
    document.getElementById('generatedTests').textContent = '';
    const audio = document.getElementById('summaryAudio');
    if (audio.src) URL.revokeObjectURL(audio.src);
    audio.removeAttribute('src');
    resetChat();
    document.getElementById('score').textContent = `${review.overall_score}/100`;
    document.getElementById('scoreBar').style.width = `${Math.max(0, Math.min(100, review.overall_score))}%`;
    document.getElementById('summary').textContent =
        `${review.language || languageSelect.value} · ${review.explanation_language || explanationLanguage.value}: ${review.summary || 'Review completed.'}`;
    const metrics = review.metrics || {};
    document.getElementById('securityMetric').textContent = `${metrics.security ?? '—'}/100`;
    document.getElementById('performanceMetric').textContent = `${metrics.performance ?? '—'}/100`;
    document.getElementById('qualityMetric').textContent = `${metrics.code_quality ?? '—'}/100`;
    document.getElementById('refactored').textContent = review.refactored_code || 'No refactored code returned.';
    renderIssues(review.issues);
    document.getElementById('downloadReportBtn').dataset.filename = currentFilename;
    hide(document.getElementById('emptyState'));
    hide(document.getElementById('loading'));
    hide(errorState);
    show(document.getElementById('results'));
    show(document.getElementById('downloadReportBtn'));
    reviewState.textContent = 'Complete';
}

async function refreshHistory() {
    const response = await fetch('/api/history');
    const reviews = await response.json();
    if (!response.ok) throw new Error(reviews.error || 'Unable to load review history.');
    const list = document.getElementById('historyList');
    list.replaceChildren();
    if (!reviews.length) {
        const empty = document.createElement('p');
        empty.className = 'muted';
        empty.textContent = 'No reviews yet. Completed reviews are saved here.';
        list.appendChild(empty);
        return;
    }
    reviews.forEach(review => {
        const button = document.createElement('button');
        button.className = 'history-item';
        button.type = 'button';
        const title = document.createElement('strong');
        title.textContent = review.filename;
        const details = document.createElement('span');
        const date = new Date(review.created_at).toLocaleString();
        details.textContent = `${review.language} · ${review.overall_score ?? '—'}/100 · ${date}`;
        button.append(title, details);
        button.addEventListener('click', () => loadHistoryItem(review.id));
        list.appendChild(button);
    });
}

async function loadHistoryItem(id) {
    if (!editor) return;
    try {
        const response = await fetch(`/api/history/${id}`);
        const item = await response.json();
        if (!response.ok) throw new Error(item.error || 'Unable to open review.');
        currentFilename = item.filename;
        resetChat();
        languageSelect.value = item.language;
        if (item.review.explanation_language) {
            explanationLanguage.value = item.review.explanation_language;
        }
        setEditorLanguage();
        if (editor) editor.setValue(item.code);
        renderReview(item.review);
        document.getElementById('downloadReportBtn').dataset.filename = item.filename;
    } catch (error) {
        showToolError(error.message);
    }
}

languageSelect.addEventListener('change', () => {
    setEditorLanguage();
    reviewState.textContent = `Ready · ${languageSelect.value}`;
    if (editor) editor.focus();
});

document.getElementById('clearBtn').addEventListener('click', () => {
    if (editor) {
        editor.setValue('');
        editor.focus();
        updateLineCount();
    }
    currentFilename = 'Pasted code';
    resetChat();
});

document.getElementById('uploadBtn').addEventListener('click', () => document.getElementById('fileInput').click());
document.getElementById('fileInput').addEventListener('change', event => {
    const file = event.target.files[0];
    if (!file) return;
    if (file.size > 30000) {
        showToolError('File is too large. Maximum supported size is 30,000 characters.');
        return;
    }
    const reader = new FileReader();
    reader.onload = () => {
        if (!editor) return;
        editor.setValue(String(reader.result));
        currentFilename = file.name;
        resetChat();
        hide(toolError);
    };
    reader.onerror = () => showToolError('Unable to read the selected file.');
    reader.readAsText(file);
    event.target.value = '';
});

const dropZone = document.getElementById('dropZone');
dropZone.addEventListener('dragover', event => {
    event.preventDefault();
    show(document.getElementById('dropHint'));
});
dropZone.addEventListener('dragleave', event => {
    if (!dropZone.contains(event.relatedTarget)) hide(document.getElementById('dropHint'));
});
dropZone.addEventListener('drop', event => {
    event.preventDefault();
    hide(document.getElementById('dropHint'));
    const file = event.dataTransfer.files[0];
    if (!file) return;
    if (!editor) {
        showToolError('The code editor is still loading. Try again in a moment.');
        return;
    }
    if (file.size > 30000) {
        showToolError('File is too large. Maximum supported size is 30,000 characters.');
        return;
    }
    const reader = new FileReader();
    reader.onload = () => {
        editor.setValue(String(reader.result));
        currentFilename = file.name;
        resetChat();
        hide(toolError);
    };
    reader.onerror = () => showToolError('Unable to read the selected file.');
    reader.readAsText(file);
});

analyzeBtn.addEventListener('click', async () => {
    const code = editor ? editor.getValue() : '';
    if (!code.trim()) {
        errorState.textContent = 'Paste some code before running the review.';
        show(errorState);
        return;
    }
    hide(document.getElementById('emptyState'));
    hide(document.getElementById('results'));
    hide(errorState);
    show(document.getElementById('loading'));
    analyzeBtn.disabled = true;
    reviewState.textContent = `Analyzing ${languageSelect.value}…`;
    try {
        const review = await postJson('/api/analyze', {
            code,
            language: languageSelect.value,
            explanation_language: explanationLanguage.value,
            filename: currentFilename
        });
        renderReview(review);
        await refreshHistory();
    } catch (error) {
        hide(document.getElementById('loading'));
        show(errorState);
        errorState.textContent = error.message;
        reviewState.textContent = 'Failed';
    } finally {
        analyzeBtn.disabled = false;
    }
});

document.getElementById('copyBtn').addEventListener('click', async event => {
    await navigator.clipboard.writeText(document.getElementById('refactored').textContent);
    event.currentTarget.textContent = 'Copied';
    setTimeout(() => { event.currentTarget.textContent = 'Copy'; }, 1200);
});

document.getElementById('downloadReportBtn').addEventListener('click', () => {
    if (!currentReview) return;
    const blob = new Blob([JSON.stringify(currentReview, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(currentFilename || 'code-review').replace(/[^\w.-]+/g, '-')}-review.json`;
    link.click();
    URL.revokeObjectURL(url);
});

document.getElementById('generateTestsBtn').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    hide(toolError);
    try {
        const data = await postJson('/api/generate-tests', {
            code: editor.getValue(),
            language: languageSelect.value
        });
        document.getElementById('generatedTests').textContent = data.tests;
        show(document.getElementById('generatedTestsPanel'));
    } catch (error) {
        showToolError(error.message);
    } finally {
        button.disabled = false;
    }
});

document.getElementById('copyTestsBtn').addEventListener('click', async event => {
    await navigator.clipboard.writeText(document.getElementById('generatedTests').textContent);
    event.currentTarget.textContent = 'Copied';
    setTimeout(() => { event.currentTarget.textContent = 'Copy'; }, 1200);
});

document.getElementById('audioSummaryBtn').addEventListener('click', async event => {
    if (!currentReview) return;
    const button = event.currentTarget;
    button.disabled = true;
    hide(toolError);
    try {
        const response = await fetch('/api/audio-summary', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ review: currentReview })
        });
        if (!response.ok) {
            const error = await response.json();
            throw new Error(error.error || 'Unable to generate audio summary.');
        }
        const audio = document.getElementById('summaryAudio');
        if (audio.src) URL.revokeObjectURL(audio.src);
        audio.src = URL.createObjectURL(await response.blob());
        show(document.getElementById('audioPanel'));
    } catch (error) {
        showToolError(error.message);
    } finally {
        button.disabled = false;
    }
});

function appendChatMessage(role, text) {
    const messages = document.getElementById('chatMessages');
    const placeholder = messages.querySelector('.muted');
    if (placeholder) placeholder.remove();
    const message = document.createElement('div');
    message.className = `chat-message ${role}`;
    const label = document.createElement('strong');
    label.textContent = role === 'assistant' ? 'Copilot' : 'You';
    const content = document.createElement('p');
    content.textContent = text;
    message.append(label, content);
    messages.appendChild(message);
    message.scrollIntoView({ block: 'nearest' });
}

document.getElementById('chatForm').addEventListener('submit', async event => {
    event.preventDefault();
    const input = document.getElementById('chatInput');
    const message = input.value.trim();
    const code = editor ? editor.getValue() : '';
    if (!code.trim() || !message) {
        showToolError('Add code and a question before chatting.');
        return;
    }
    if (lastChatCode && lastChatCode !== code) resetChat();
    lastChatCode = code;
    const sendButton = document.getElementById('chatSendBtn');
    sendButton.disabled = true;
    hide(toolError);
    appendChatMessage('user', message);
    input.value = '';
    try {
        const data = await postJson('/api/chat', {
            code,
            language: languageSelect.value,
            message,
            history: chatHistory
        });
        chatHistory.push({ role: 'user', content: message }, { role: 'assistant', content: data.reply });
        chatHistory = chatHistory.slice(-12);
        appendChatMessage('assistant', data.reply);
    } catch (error) {
        showToolError(error.message);
    } finally {
        sendButton.disabled = false;
    }
});

document.getElementById('refreshHistoryBtn').addEventListener('click', () => {
    refreshHistory().catch(error => showToolError(error.message));
});

const problemForm = document.getElementById('problemForm');
const problemResults = document.getElementById('problemResults');
const problemError = document.getElementById('problemError');
const problemLoading = document.getElementById('problemLoading');

function setProblemInputsDisabled(disabled) {
    for (const control of problemForm.elements) control.disabled = disabled;
}

problemForm.addEventListener('submit', async event => {
    event.preventDefault();
    const problem = document.getElementById('problemStatement').value;
    if (!problem.trim()) {
        problemError.textContent = 'Enter a problem statement first.';
        show(problemError);
        return;
    }

    setProblemInputsDisabled(true);
    hide(problemError);
    hide(problemResults);
    show(problemLoading);
    problemHistory = [];
    currentSolutionCode = '';
    document.getElementById('problemChatMessages').replaceChildren();
    try {
        const solution = await postJson('/api/solve-problem', {
            problem,
            language: document.getElementById('solutionLanguage').value,
            sample_input: document.getElementById('sampleInput').value,
            expected_output: document.getElementById('expectedOutput').value,
            history: []
        });
        renderProblemSolution(solution);
        problemHistory.push({
            role: 'assistant',
            content: `${solution.reply}\nApproach: ${solution.approach}\nTime: ${solution.time_complexity}\nSpace: ${solution.space_complexity}`
        });
    } catch (error) {
        problemError.textContent = error.message;
        show(problemError);
    } finally {
        hide(problemLoading);
        setProblemInputsDisabled(false);
    }
});

document.getElementById('problemFollowupForm').addEventListener('submit', async event => {
    event.preventDefault();
    const input = document.getElementById('problemFollowup');
    const message = input.value.trim();
    if (!currentSolutionCode || !message) {
        problemError.textContent = currentSolutionCode
            ? 'Enter a follow-up question.'
            : 'Generate a solution before asking a follow-up.';
        show(problemError);
        return;
    }

    const button = document.getElementById('problemFollowupBtn');
    button.disabled = true;
    input.disabled = true;
    setProblemInputsDisabled(true);
    hide(problemError);
    appendProblemMessage('user', message);
    input.value = '';
    try {
        const solution = await postJson('/api/solve-problem', {
            problem: document.getElementById('problemStatement').value,
            language: document.getElementById('solutionLanguage').value,
            sample_input: document.getElementById('sampleInput').value,
            expected_output: document.getElementById('expectedOutput').value,
            message,
            history: problemHistory,
            previous_solution: currentSolutionCode
        });
        problemHistory.push(
            { role: 'user', content: message },
            {
                role: 'assistant',
                content: `${solution.reply}\nApproach: ${solution.approach}\nTime: ${solution.time_complexity}\nSpace: ${solution.space_complexity}`
            }
        );
        problemHistory = problemHistory.slice(-12);
        renderProblemSolution(solution);
        appendProblemMessage('assistant', solution.reply);
    } catch (error) {
        problemError.textContent = error.message;
        show(problemError);
    } finally {
        button.disabled = false;
        input.disabled = false;
        setProblemInputsDisabled(false);
    }
});

for (const input of [
    document.getElementById('problemStatement'),
    document.getElementById('sampleInput'),
    document.getElementById('expectedOutput'),
    document.getElementById('solutionLanguage')
]) {
    input.addEventListener(input.tagName === 'SELECT' ? 'change' : 'input', () => {
        if (!currentSolutionCode) return;
        currentSolutionCode = '';
        problemHistory = [];
        document.getElementById('problemChatMessages').replaceChildren();
        hide(problemResults);
    });
}

document.getElementById('copySolutionBtn').addEventListener('click', async event => {
    await navigator.clipboard.writeText(currentSolutionCode);
    event.currentTarget.textContent = 'Copied';
    setTimeout(() => { event.currentTarget.textContent = 'Copy code'; }, 1200);
});

initializeEditor();
analyzeBtn.disabled = true;
refreshHistory().catch(error => showToolError(error.message));
