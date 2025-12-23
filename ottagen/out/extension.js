"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const http = __importStar(require("http"));
const https = __importStar(require("https"));
const url_1 = require("url");
// Flask läuft hier:
const BACKEND_BASE_URL = 'http://127.0.0.1:5000';
const BACKEND_STREAM_URL = `${BACKEND_BASE_URL}/generate-stream`; // expects: model_variant=base|finetuned|both (SSE for both)
function activate(context) {
    const disposable = vscode.commands.registerCommand('extension.handleSelection', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showErrorMessage('No active editor.');
            return;
        }
        // remember editor + selection
        const selectedText = editor.document.getText(editor.selection) || '';
        const selectionRange = new vscode.Range(editor.selection.start, editor.selection.end);
        const originalEditor = editor; // keep reference
        const languageId = editor.document.languageId;
        // Track history for revert functionality
        let changeHistory = [];
        // 1) highlight selection
        const selectionDecoration = vscode.window.createTextEditorDecorationType({
            backgroundColor: 'rgba(56, 189, 248, 0.15)',
            border: '1px solid rgba(56, 189, 248, 0.4)',
            borderRadius: '4px'
        });
        originalEditor.setDecorations(selectionDecoration, [selectionRange]);
        context.subscriptions.push(selectionDecoration);
        // 2) little cursor at start of selection
        const selectionCursorDecoration = vscode.window.createTextEditorDecorationType({
            borderColor: '#38bdf8',
            borderStyle: 'solid',
            borderWidth: '0 0 0 2px',
            overviewRulerColor: 'rgba(56, 189, 248, 0.5)',
            overviewRulerLane: vscode.OverviewRulerLane.Center
        });
        originalEditor.setDecorations(selectionCursorDecoration, [
            new vscode.Range(selectionRange.start, selectionRange.start)
        ]);
        context.subscriptions.push(selectionCursorDecoration);
        // 3) changed code decoration (grün)
        const changedDecoration = vscode.window.createTextEditorDecorationType({
            backgroundColor: 'rgba(34, 197, 94, 0.15)',
            border: '1px solid rgba(34, 197, 94, 0.5)',
            borderRadius: '4px'
        });
        context.subscriptions.push(changedDecoration);
        // create webview
        const panel = vscode.window.createWebviewPanel('ottagenChat', 'Ottagen Chat', vscode.ViewColumn.Beside, {
            enableScripts: true
        });
        panel.webview.html = getWebviewContent(selectedText);
        // send language
        panel.webview.postMessage({
            command: 'setLang',
            lang: languageId
        });
        // clear everything on close
        panel.onDidDispose(() => {
            if (!originalEditor.document.isClosed) {
                originalEditor.setDecorations(selectionDecoration, []);
                originalEditor.setDecorations(selectionCursorDecoration, []);
                originalEditor.setDecorations(changedDecoration, []);
            }
        });
        // listen to webview
        panel.webview.onDidReceiveMessage(async (message) => {
            switch (message.command) {
                case 'acceptLastChange': {
                    if (changeHistory.length === 0) {
                        panel.webview.postMessage({ command: 'reply', text: 'No change to accept.' });
                        return;
                    }
                    originalEditor.setDecorations(changedDecoration, []);
                    changeHistory.pop();
                    panel.webview.postMessage({ command: 'enableRevert', canRevert: changeHistory.length > 0 });
                    panel.webview.postMessage({ command: 'reply', text: 'Change accepted.' });
                    return;
                }
                case 'rejectLastChange': {
                    if (changeHistory.length === 0) {
                        panel.webview.postMessage({ command: 'reply', text: 'No change to reject.' });
                        return;
                    }
                    if (!originalEditor.document.isClosed) {
                        const lastChange = changeHistory[changeHistory.length - 1];
                        const startOffset = originalEditor.document.offsetAt(lastChange.range.start);
                        const endOffset = startOffset + lastChange.newText.length;
                        const currentRange = new vscode.Range(originalEditor.document.positionAt(startOffset), originalEditor.document.positionAt(endOffset));
                        await originalEditor.edit(editBuilder => {
                            editBuilder.replace(currentRange, lastChange.oldText);
                        });
                        originalEditor.setDecorations(changedDecoration, []);
                        changeHistory.pop();
                        panel.webview.postMessage({ command: 'enableRevert', canRevert: changeHistory.length > 0 });
                        panel.webview.postMessage({ command: 'reply', text: 'Change rejected and reverted.' });
                    }
                    return;
                }
                case 'revert': {
                    if (changeHistory.length === 0) {
                        panel.webview.postMessage({ command: 'reply', text: 'No changes to revert.' });
                        return;
                    }
                    if (!originalEditor.document.isClosed) {
                        const lastChange = changeHistory[changeHistory.length - 1];
                        const startOffset = originalEditor.document.offsetAt(lastChange.range.start);
                        const endOffset = startOffset + lastChange.newText.length;
                        const currentRange = new vscode.Range(originalEditor.document.positionAt(startOffset), originalEditor.document.positionAt(endOffset));
                        await originalEditor.edit(editBuilder => {
                            editBuilder.replace(currentRange, lastChange.oldText);
                        });
                        originalEditor.setDecorations(changedDecoration, []);
                        originalEditor.setDecorations(selectionDecoration, [selectionRange]);
                        originalEditor.setDecorations(selectionCursorDecoration, [
                            new vscode.Range(selectionRange.start, selectionRange.start)
                        ]);
                        changeHistory.pop();
                        panel.webview.postMessage({ command: 'enableRevert', canRevert: changeHistory.length > 0 });
                        panel.webview.postMessage({ command: 'reply', text: 'Changes reverted to original code.' });
                    }
                    return;
                }
                // main send
                case 'send': {
                    const userMsg = (message.text ?? '').trim();
                    const modelVariant = (message.modelVariant ?? 'finetuned').toString().trim().toLowerCase();
                    if (!['base', 'finetuned', 'both'].includes(modelVariant)) {
                        panel.webview.postMessage({ command: 'reply', text: 'Invalid model selection.' });
                        return;
                    }
                    // explain mode (lokal)
                    if (userMsg.toLowerCase().includes('explain')) {
                        if (!originalEditor.document.isClosed) {
                            const insertPos = selectionRange.start.with(undefined, 0);
                            const explanationText = '# Explanation: this code prints "Ottawa"\n';
                            await originalEditor.edit(editBuilder => {
                                editBuilder.insert(insertPos, explanationText);
                            });
                            const explainRange = new vscode.Range(insertPos, insertPos.translate(1, 0));
                            changeHistory.push({ range: explainRange, oldText: '', newText: explanationText });
                            originalEditor.setDecorations(changedDecoration, [explainRange]);
                            panel.webview.postMessage({ command: 'enableRevert', canRevert: true });
                            panel.webview.postMessage({ command: 'showChangeActions' });
                        }
                        panel.webview.postMessage({
                            command: 'reply',
                            text: 'Explanation: This snippet simply outputs "Ottawa" to the console.'
                        });
                        return;
                    }
                    // ⇣ BACKEND CALL ⇣
                    try {
                        const originalText = originalEditor.document.getText(selectionRange);
                        // Compare mode: generate both outputs and show diff UI (do NOT auto-apply)
                        if (modelVariant === 'both') {
                            panel.webview.postMessage({ command: 'reply', text: 'Comparing base vs finetuned…' });
                            const res = await callBackendCompareSSE({ selectedText, userPrompt: userMsg });
                            panel.webview.postMessage({
                                command: 'showCompare',
                                base: stripCodeFences(res.base),
                                finetuned: stripCodeFences(res.finetuned)
                            });
                            panel.webview.postMessage({
                                command: 'reply',
                                text: 'Generated both outputs. Review side-by-side and apply the one you want.'
                            });
                            return;
                        }
                        // Single model: apply
                        const writtenRange = await callBackendAndStreamIntoEditor({
                            editor: originalEditor,
                            selectionRange,
                            selectedText,
                            userPrompt: userMsg,
                            modelVariant: modelVariant
                        });
                        if (writtenRange) {
                            const newText = originalEditor.document.getText(writtenRange);
                            changeHistory.push({ range: writtenRange, oldText: originalText, newText });
                            originalEditor.setDecorations(changedDecoration, [writtenRange]);
                            panel.webview.postMessage({ command: 'enableRevert', canRevert: true });
                            panel.webview.postMessage({ command: 'showChangeActions' });
                        }
                        originalEditor.setDecorations(selectionCursorDecoration, []);
                        originalEditor.setDecorations(selectionDecoration, []);
                        panel.webview.postMessage({
                            command: 'reply',
                            text: `Code generated with "${modelVariant}" and applied to editor.`
                        });
                    }
                    catch (err) {
                        panel.webview.postMessage({
                            command: 'reply',
                            text: `Backend unavailable. (${err?.message ?? 'error'})`
                        });
                    }
                    return;
                }
                // quick actions
                case 'insertSnippet': {
                    const snippet = message.text ?? '';
                    if (!originalEditor.document.isClosed) {
                        const originalText = originalEditor.document.getText(selectionRange);
                        const writtenRange = await streamIntoEditor(originalEditor, selectionRange, snippet);
                        const newText = originalEditor.document.getText(writtenRange);
                        changeHistory.push({ range: writtenRange, oldText: originalText, newText });
                        originalEditor.setDecorations(changedDecoration, [writtenRange]);
                        originalEditor.setDecorations(selectionCursorDecoration, []);
                        originalEditor.setDecorations(selectionDecoration, []);
                        panel.webview.postMessage({ command: 'enableRevert', canRevert: true });
                        panel.webview.postMessage({ command: 'showChangeActions' });
                    }
                    panel.webview.postMessage({ command: 'reply', text: 'Inserted quick action snippet.' });
                    return;
                }
                case 'applyProposal': {
                    const proposal = message.text ?? '';
                    if (!originalEditor.document.isClosed) {
                        const originalText = originalEditor.document.getText(selectionRange);
                        const startPos = selectionRange.start;
                        let endPos;
                        await originalEditor.edit(editBuilder => {
                            editBuilder.replace(selectionRange, proposal);
                        });
                        const lines = proposal.split('\n');
                        if (lines.length === 1) {
                            endPos = new vscode.Position(startPos.line, startPos.character + proposal.length);
                        }
                        else {
                            endPos = new vscode.Position(startPos.line + lines.length - 1, lines[lines.length - 1].length);
                        }
                        const writtenRange = new vscode.Range(startPos, endPos);
                        const newText = originalEditor.document.getText(writtenRange);
                        changeHistory.push({ range: writtenRange, oldText: originalText, newText });
                        originalEditor.setDecorations(changedDecoration, [writtenRange]);
                        originalEditor.setDecorations(selectionCursorDecoration, []);
                        originalEditor.setDecorations(selectionDecoration, []);
                        panel.webview.postMessage({ command: 'enableRevert', canRevert: true });
                        panel.webview.postMessage({ command: 'showChangeActions' });
                    }
                    panel.webview.postMessage({ command: 'reply', text: 'Applied proposal to editor.' });
                    return;
                }
                case 'discardProposal': {
                    panel.webview.postMessage({ command: 'reply', text: 'Proposal discarded.' });
                    return;
                }
                default:
                    return;
            }
        }, undefined, context.subscriptions);
    });
    context.subscriptions.push(disposable);
}
function deactivate() { }
/**
 * ruft Flask an und streamt das Ergebnis in den Editor
 * (hier: wir sammeln alles und schreiben es in einem Rutsch)
 */
async function callBackendAndStreamIntoEditor(opts) {
    const { editor, selectionRange, selectedText, userPrompt, modelVariant } = opts;
    const url = new url_1.URL(BACKEND_STREAM_URL);
    const isHttps = url.protocol === 'https:';
    const httpModule = isHttps ? https : http;
    const postData = new URLSearchParams({
        original_code: selectedText,
        user_prompt: userPrompt,
        model_variant: modelVariant
    }).toString();
    const options = {
        method: 'POST',
        hostname: url.hostname,
        port: url.port ? Number(url.port) : (isHttps ? 443 : 80),
        path: url.pathname,
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': Buffer.byteLength(postData),
            'Accept': 'text/plain'
        }
    };
    const backendTextRaw = await new Promise((resolve, reject) => {
        const chunks = [];
        const req = httpModule.request(options, res => {
            if (res.statusCode && res.statusCode >= 400) {
                reject(new Error(`Backend responded with ${res.statusCode}`));
                return;
            }
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
            res.on('error', reject);
        });
        req.on('error', reject);
        req.write(postData);
        req.end();
    });
    const backendText = stripCodeFences(backendTextRaw);
    const startPos = selectionRange.start;
    let endPos;
    await editor.edit(editBuilder => {
        editBuilder.replace(selectionRange, backendText);
    });
    const lines = backendText.split('\n');
    if (lines.length === 1) {
        endPos = new vscode.Position(startPos.line, startPos.character + backendText.length);
    }
    else {
        endPos = new vscode.Position(startPos.line + lines.length - 1, lines[lines.length - 1].length);
    }
    return new vscode.Range(startPos, endPos);
}
/**
 * Compare mode: calls backend with model_variant=both and parses SSE
 * backend must return:
 *  event: model  data: base|finetuned
 *  event: chunk  data: <text>
 *  event: all_done data: true
 */
async function callBackendCompareSSE(opts) {
    const { selectedText, userPrompt } = opts;
    const url = new url_1.URL(BACKEND_STREAM_URL);
    const isHttps = url.protocol === 'https:';
    const httpModule = isHttps ? https : http;
    const postData = new URLSearchParams({
        original_code: selectedText,
        user_prompt: userPrompt,
        model_variant: 'both'
    }).toString();
    const options = {
        method: 'POST',
        hostname: url.hostname,
        port: url.port ? Number(url.port) : (isHttps ? 443 : 80),
        path: url.pathname,
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': Buffer.byteLength(postData),
            'Accept': 'text/event-stream'
        }
    };
    return new Promise((resolve, reject) => {
        const req = httpModule.request(options, res => {
            if (res.statusCode && res.statusCode >= 400) {
                reject(new Error(`Backend responded with ${res.statusCode}`));
                return;
            }
            let buf = '';
            let currentModel = null;
            let baseOut = '';
            let ftOut = '';
            res.on('data', (chunk) => {
                buf += chunk.toString('utf-8');
                // SSE events are separated by a blank line
                const parts = buf.split('\n\n');
                buf = parts.pop() ?? '';
                for (const msg of parts) {
                    const lines = msg.split('\n');
                    let event = null;
                    let data = '';
                    for (const line of lines) {
                        if (line.startsWith('event:')) {
                            event = line.slice(6).trim();
                            continue;
                        }
                        if (line.startsWith('data:')) {
                            // Keep indentation: only remove ONE optional leading space after "data:"
                            let payload = line.slice(5);
                            if (payload.startsWith(' '))
                                payload = payload.slice(1);
                            // If multiple data: lines exist, join them with newline (SSE spec)
                            data = data.length === 0 ? payload : (data + '\n' + payload);
                        }
                    }
                    if (event === 'model') {
                        const v = data.trim().toLowerCase();
                        if (v === 'base' || v === 'finetuned')
                            currentModel = v;
                    }
                    else if (event === 'chunk') {
                        if (currentModel === 'base')
                            baseOut += data;
                        if (currentModel === 'finetuned')
                            ftOut += data;
                    }
                    else if (event === 'all_done') {
                        resolve({ base: baseOut, finetuned: ftOut });
                    }
                    else if (event === 'error') {
                        reject(new Error(data || 'Backend error'));
                    }
                }
            });
            res.on('end', () => resolve({ base: baseOut, finetuned: ftOut }));
            res.on('error', reject);
        });
        req.on('error', reject);
        req.write(postData);
        req.end();
    });
}
/**
 * replace selection and stream text (char-by-char)
 */
async function streamIntoEditor(editor, range, text) {
    await editor.edit(editBuilder => {
        editBuilder.delete(range);
    });
    let pos = range.start;
    const start = range.start;
    for (const ch of text) {
        await editor.edit(editBuilder => {
            editBuilder.insert(pos, ch);
        });
        pos = advancePosition(pos, ch);
        await delay(45);
    }
    return new vscode.Range(start, pos);
}
/**
 * stream text at a position
 */
async function streamAtPosition(editor, startPos, text) {
    let pos = startPos;
    const start = startPos;
    for (const ch of text) {
        await editor.edit(editBuilder => {
            editBuilder.insert(pos, ch);
        });
        pos = advancePosition(pos, ch);
        await delay(45);
    }
    return new vscode.Range(start, pos);
}
function advancePosition(pos, ch) {
    if (ch === '\n') {
        return new vscode.Position(pos.line + 1, 0);
    }
    else {
        return new vscode.Position(pos.line, pos.character + 1);
    }
}
function stripCodeFences(text) {
    let cleaned = text.replace(/^```[a-zA-Z0-9_+\-]*\s*\n/, '');
    cleaned = cleaned.replace(/```[\s"]*$/m, '');
    return cleaned.trim();
}
function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
/**
 * Better compare window + proper code formatting (monospace, line numbers, sticky headers, nicer diff)
 */
function getWebviewContent(selectedText) {
    const escapedSelectedText = escapeHtml(selectedText).slice(0, 300) || '— no selection —';
    return /* html */ `
  <!DOCTYPE html>
  <html lang="en" data-theme="dark">
  <head>
    <meta charset="UTF-8" />
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'none'; img-src https: data:; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline';"
    />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Ottagen Chat</title>
    <style>
      :root {
        --bg: #0a0e1a;
        --surface: #151921;
        --surface2: #1e232e;
        --surface3: #0f1422;
        --border: rgba(148,163,184,0.12);
        --text: #e2e8f0;
        --text-muted: #94a3b8;
        --accent: #38bdf8;
        --accent-hover: #0ea5e9;
        --success: #22c55e;
        --warning: #fbbf24;
        --danger: #f87171;

        --code-bg: rgba(2,6,23,0.65);
        --code-border: rgba(148,163,184,0.14);
        --code-text: #e5e7eb;
        --code-muted: rgba(148,163,184,0.75);
      }
      [data-theme="light"] {
        --bg: #f8fafc;
        --surface: #ffffff;
        --surface2: #f1f5f9;
        --surface3: #eef2ff;
        --border: rgba(148,163,184,0.25);
        --text: #0f172a;
        --text-muted: #64748b;
        --accent: #0ea5e9;
        --accent-hover: #0284c7;
        --success: #16a34a;
        --warning: #f59e0b;
        --danger: #ef4444;

        --code-bg: rgba(255,255,255,0.9);
        --code-border: rgba(15,23,42,0.10);
        --code-text: #0f172a;
        --code-muted: rgba(100,116,139,0.85);
      }

      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body { height: 100%; overflow: hidden; }
      body {
        background: var(--bg);
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Inter', sans-serif;
        color: var(--text);
        font-size: 15px;
        line-height: 1.6;
      }

      .container { height: 100%; display: flex; flex-direction: column; max-width: 100%; }

      .titlebar {
        height: 56px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0 24px;
        background: var(--surface);
        border-bottom: 1px solid var(--border);
        flex-shrink: 0;
      }
      .title-left { display:flex; align-items:center; gap:12px; }
      .title-left strong { font-size: 17px; font-weight: 600; letter-spacing: -0.02em; }
      .badge {
        background: var(--surface2);
        border: 1px solid var(--border);
        border-radius: 999px;
        padding: 6px 12px;
        font-size: 12px;
        font-weight: 600;
        color: var(--text-muted);
      }
      .title-right { display:flex; align-items:center; gap:12px; }
      .lang-label { font-size: 13px; color: var(--text-muted); font-weight: 600; }

      .theme-btn {
        background: var(--surface2);
        border: 1px solid var(--border);
        border-radius: 10px;
        padding: 7px 14px;
        font-size: 13px;
        font-weight: 700;
        color: var(--text);
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .theme-btn:hover { background: var(--accent); color: var(--bg); border-color: var(--accent); }

      .chat {
        flex: 1;
        padding: 24px;
        display: flex;
        flex-direction: column;
        gap: 16px;
        overflow-y: auto;
        background: var(--bg);
      }

      .bubble {
        max-width: 85%;
        padding: 14px 18px;
        border-radius: 16px;
        font-size: 14px;
        line-height: 1.6;
        word-wrap: break-word;
        animation: slideIn 0.2s ease;
      }
      @keyframes slideIn {
        from { opacity: 0; transform: translateY(8px); }
        to { opacity: 1; transform: translateY(0); }
      }
      .bubble.system { background: var(--surface); border: 1px solid var(--border); align-self: flex-start; }
      .bubble.user { background: var(--accent); color: var(--bg); align-self: flex-end; font-weight: 600; }

      .inputs {
        padding: 18px 24px 22px;
        border-top: 1px solid var(--border);
        background: var(--surface);
        flex-shrink: 0;
      }

      .revert-row { display:flex; gap:8px; margin-bottom:14px; }

      .revert-btn {
        background: var(--surface2);
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 9px 16px;
        font-size: 13px;
        font-weight: 700;
        color: var(--text);
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .revert-btn:hover:not(:disabled) { background: var(--accent); border-color: var(--accent); color: var(--bg); }
      .revert-btn:disabled { opacity: 0.4; cursor: not-allowed; }

      .mode-row { display:flex; gap:10px; margin-bottom:12px; align-items:center; flex-wrap:wrap; }

      .btn-outline {
        background: transparent;
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 8px 12px;
        font-size: 13px;
        font-weight: 800;
        color: var(--text);
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .btn-outline:hover { background: var(--accent); border-color: var(--accent); color: var(--bg); }

      .pill { margin-left:auto; }

      .input-row { display:flex; gap:10px; margin-bottom: 10px; }
      .input-row input {
        flex: 1;
        background: var(--bg);
        border: 1px solid var(--border);
        border-radius: 14px;
        padding: 12px 16px;
        color: var(--text);
        font-size: 14px;
        outline: none;
        transition: all 0.15s ease;
      }
      .input-row input:focus { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.12); }
      .input-row input::placeholder { color: var(--text-muted); }

      .input-row button {
        background: var(--accent);
        border: none;
        border-radius: 14px;
        padding: 12px 26px;
        color: var(--bg);
        font-weight: 900;
        font-size: 14px;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .input-row button:hover { background: var(--accent-hover); transform: translateY(-1px); box-shadow: 0 6px 16px rgba(56, 189, 248, 0.25); }
      .input-row button:active { transform: translateY(0); }

      .footer-hint {
        display:flex;
        justify-content: space-between;
        align-items:center;
        font-size: 12px;
        color: var(--text-muted);
      }

      /* ---------- Compare Modal (nicer) ---------- */
      .modalBackdrop {
        display:none;
        position: fixed;
        inset: 0;
        background: rgba(0,0,0,0.55);
        backdrop-filter: blur(8px);
        z-index: 999;
        padding: 22px;
      }

      .modal {
        height: 100%;
        max-height: 100%;
        width: 100%;
        max-width: 1180px;
        margin: 0 auto;
        background: linear-gradient(180deg, var(--surface), var(--surface2));
        border: 1px solid var(--border);
        border-radius: 20px;
        overflow: hidden;
        display:flex;
        flex-direction: column;
        box-shadow: 0 18px 60px rgba(0,0,0,0.45);
      }

      .modalHeader {
        padding: 14px 16px;
        border-bottom: 1px solid var(--border);
        display:flex;
        align-items:center;
        justify-content: space-between;
        gap: 10px;
      }

      .modalHeaderLeft {
        display:flex;
        flex-direction: column;
        gap: 2px;
      }

      .modalTitle {
        font-size: 14px;
        font-weight: 900;
        letter-spacing: -0.01em;
      }

      .modalSub {
        font-size: 12px;
        color: var(--text-muted);
        font-weight: 700;
      }

      .modalHeaderRight {
        display:flex;
        gap: 10px;
        align-items:center;
      }

      .chip {
        display:inline-flex;
        align-items:center;
        gap: 8px;
        padding: 7px 10px;
        border-radius: 999px;
        border: 1px solid var(--border);
        background: var(--surface3);
        font-size: 12px;
        font-weight: 800;
        color: var(--text-muted);
      }

      .chipDot {
        width: 8px;
        height: 8px;
        border-radius: 999px;
        background: var(--accent);
      }

      .modalBody {
        flex: 1;
        min-height: 0;
        display:grid;
        grid-template-columns: 1fr 1fr;
      }

      .pane {
        display:flex;
        flex-direction: column;
        min-height: 0;
      }

      .pane + .pane {
        border-left: 1px solid var(--border);
      }

      .paneHead {
        position: sticky;
        top: 0;
        z-index: 2;
        padding: 12px 14px;
        border-bottom: 1px solid var(--border);
        background: linear-gradient(180deg, rgba(255,255,255,0.02), rgba(255,255,255,0.00));
        display:flex;
        justify-content: space-between;
        align-items: center;
        gap: 10px;
      }

      .paneTitle {
        display:flex;
        flex-direction: column;
        gap: 2px;
      }

      .paneTitle strong {
        font-size: 13px;
        font-weight: 900;
      }

      .paneTitle span {
        font-size: 12px;
        color: var(--text-muted);
        font-weight: 700;
      }

      .applyBtn {
        background: rgba(56, 189, 248, 0.15);
        border: 1px solid rgba(56, 189, 248, 0.35);
        color: var(--text);
        border-radius: 12px;
        padding: 8px 12px;
        cursor: pointer;
        font-weight: 900;
        font-size: 12px;
        transition: all 0.15s ease;
      }
      .applyBtn:hover {
        background: var(--accent);
        border-color: var(--accent);
        color: var(--bg);
        transform: translateY(-1px);
      }

      .codeWrap {
        flex: 1;
        min-height: 0;
        overflow: auto;
        background: var(--code-bg);
      }

      .codeTable {
        width: 100%;
        border-collapse: collapse;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 12px;
        color: var(--code-text);
        table-layout: fixed;
      }

      .ln {
        width: 56px;
        text-align: right;
        padding: 0 10px;
        color: var(--code-muted);
        user-select: none;
        border-right: 1px solid var(--code-border);
        background: rgba(2,6,23,0.35);
        position: sticky;
        left: 0;
      }

      .codeLine {
        padding: 0 12px;
        white-space: pre;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      tr.lineRow:hover td {
        background: rgba(148,163,184,0.08);
      }

      tr.diffLeft td.codeLine {
        background: rgba(248,113,113,0.12);
      }

      tr.diffRight td.codeLine {
        background: rgba(34,197,94,0.12);
      }

      .modalFooter {
        padding: 12px 14px;
        border-top: 1px solid var(--border);
        display:flex;
        align-items:center;
        justify-content: space-between;
        gap: 10px;
      }

      .muted { font-size: 12px; color: var(--text-muted); font-weight: 700; }

      .ghostBtn {
        background: transparent;
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 8px 12px;
        cursor: pointer;
        font-weight: 900;
        font-size: 12px;
        color: var(--text);
        transition: all 0.15s ease;
      }
      .ghostBtn:hover {
        background: var(--surface3);
      }
    </style>
  </head>
  <body>
    <div class="container">
      <div class="titlebar">
        <div class="title-left">
          <strong>Ottagen Chat</strong>
          <span class="badge">Code Selected</span>
        </div>
        <div class="title-right">
          <div class="lang-label" id="langLabel">Unknown file</div>
          <button id="themeBtn" class="theme-btn">☀️ Light</button>
        </div>
      </div>

      <div class="chat" id="chat">
        <div class="bubble system">
          <strong>Selected code:</strong><br/>
          <code style="display:block; margin-top:8px; opacity:0.85; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;">${escapedSelectedText}</code>
        </div>
        <div class="bubble system">
          💡 <strong>Tip:</strong> Type <code>explain</code> to add comments, or send your prompt to refactor the code.
        </div>
      </div>

      <div class="inputs">
        <div class="revert-row">
          <button class="revert-btn" id="revertBtn" disabled>↶ Revert</button>
        </div>

        <div class="mode-row">
          <span style="font-size:13px; color: var(--text-muted); font-weight:800;">Model</span>
          <button id="btnFT" class="btn-outline" style="border-color: var(--accent);">Finetuned</button>
          <button id="btnBase" class="btn-outline">Base</button>
          <button id="btnBoth" class="btn-outline">Compare</button>
          <span id="modePill" class="badge pill">finetuned</span>
        </div>

        <div class="input-row">
          <input id="msgInput" type="text" placeholder="Describe what you want to do with this code..." autocomplete="off" />
          <button id="sendBtn" type="button">Send</button>
        </div>

        <div class="footer-hint">
          <span>Press <strong>Enter</strong> to send</span>
          <span style="opacity:.7;">Powered by Ottagen</span>
        </div>
      </div>
    </div>

    <!-- Compare Modal -->
    <div id="cmpBackdrop" class="modalBackdrop">
      <div class="modal">
        <div class="modalHeader">
          <div class="modalHeaderLeft">
            <div class="modalTitle">Compare outputs</div>
            <div class="modalSub">Base vs Finetuned • Apply whichever is best</div>
          </div>

          <div class="modalHeaderRight">
            <span class="chip"><span class="chipDot"></span><span id="cmpStats">—</span></span>
            <button id="cmpClose" class="ghostBtn">Close</button>
          </div>
        </div>

        <div class="modalBody">
          <div class="pane">
            <div class="paneHead">
              <div class="paneTitle">
                <strong>Base</strong>
                <span id="baseMeta">model: base</span>
              </div>
              <button id="applyBase" class="applyBtn">Apply Base</button>
            </div>
            <div class="codeWrap">
              <table class="codeTable" id="baseTable"></table>
            </div>
          </div>

          <div class="pane">
            <div class="paneHead">
              <div class="paneTitle">
                <strong>Finetuned</strong>
                <span id="ftMeta">model: finetuned</span>
              </div>
              <button id="applyFT" class="applyBtn">Apply Finetuned</button>
            </div>
            <div class="codeWrap">
              <table class="codeTable" id="ftTable"></table>
            </div>
          </div>
        </div>

        <div class="modalFooter">
          <div class="muted">Line highlighting uses a simple line-by-line diff (fast + readable).</div>
          <div style="display:flex; gap:10px;">
            <button id="toggleDiff" class="ghostBtn">Toggle diff</button>
          </div>
        </div>
      </div>
    </div>

    <script>
      (function() {
        const vscode = acquireVsCodeApi();

        let modelVariant = 'finetuned';
        let lastBase = '';
        let lastFT = '';
        let diffOn = true;

        function escapeHtml(text) {
          const div = document.createElement('div');
          div.textContent = text;
          return div.innerHTML;
        }

        function addBubble(text, from) {
          const chat = document.getElementById('chat');
          const div = document.createElement('div');
          div.className = 'bubble ' + from;
          div.innerHTML = text;
          chat.appendChild(div);
          chat.scrollTop = chat.scrollHeight;
        }

        function setMode(next) {
          modelVariant = next;
          document.getElementById('modePill').textContent = next;

          const btnFT = document.getElementById('btnFT');
          const btnBase = document.getElementById('btnBase');
          const btnBoth = document.getElementById('btnBoth');

          btnFT.style.borderColor = next === 'finetuned' ? 'var(--accent)' : 'var(--border)';
          btnBase.style.borderColor = next === 'base' ? 'var(--accent)' : 'var(--border)';
          btnBoth.style.borderColor = next === 'both' ? 'var(--accent)' : 'var(--border)';
        }

        function sendMessage() {
          const input = document.getElementById('msgInput');
          const val = input.value.trim();
          if (!val) return;

          addBubble(escapeHtml(val), 'user');
          vscode.postMessage({ command: 'send', text: val, modelVariant });
          input.value = '';
        }

        function normalizeCode(text) {
          return (text || '').replace(/\\r\\n/g, '\\n').replace(/\\r/g, '\\n');
        }

        function buildCodeTable(tableEl, lines, diffMask, isRight) {
          let html = '';
          for (let i = 0; i < lines.length; i++) {
            const ln = i + 1;
            const lineText = lines[i] ?? '';
            const isDiff = diffMask[i] === true;

            const diffClass = (!diffOn || !isDiff)
              ? ''
              : (isRight ? 'diffRight' : 'diffLeft');

            html += \`
              <tr class="lineRow \${diffClass}">
                <td class="ln">\${ln}</td>
                <td class="codeLine">\${escapeHtml(lineText)}</td>
              </tr>
            \`;
          }
          tableEl.innerHTML = html;
        }

        function computeDiffMask(aLines, bLines) {
          const max = Math.max(aLines.length, bLines.length);
          const aMask = new Array(max).fill(false);
          const bMask = new Array(max).fill(false);

          for (let i = 0; i < max; i++) {
            const A = aLines[i] ?? '';
            const B = bLines[i] ?? '';
            if (A !== B) {
              aMask[i] = true;
              bMask[i] = true;
            }
          }

          const changed = aMask.filter(Boolean).length;
          return { aMask, bMask, changed, max };
        }

        function showCompare(baseText, ftText) {
          lastBase = normalizeCode(baseText);
          lastFT = normalizeCode(ftText);

          const baseLines = lastBase.split('\\n');
          const ftLines = lastFT.split('\\n');

          const { aMask, bMask, changed, max } = computeDiffMask(baseLines, ftLines);

          const baseTable = document.getElementById('baseTable');
          const ftTable = document.getElementById('ftTable');

          buildCodeTable(baseTable, baseLines, aMask, false);
          buildCodeTable(ftTable, ftLines, bMask, true);

          document.getElementById('cmpStats').textContent = \`\${changed} changed line(s) • \${max} line(s)\`;

          document.getElementById('cmpBackdrop').style.display = 'block';
        }

        function hideCompare() {
          document.getElementById('cmpBackdrop').style.display = 'none';
        }

        window.addEventListener('DOMContentLoaded', function() {
          const input = document.getElementById('msgInput');
          const sendBtn = document.getElementById('sendBtn');
          const revertBtn = document.getElementById('revertBtn');
          const themeBtn = document.getElementById('themeBtn');

          document.getElementById('btnFT').addEventListener('click', () => setMode('finetuned'));
          document.getElementById('btnBase').addEventListener('click', () => setMode('base'));
          document.getElementById('btnBoth').addEventListener('click', () => setMode('both'));

          document.getElementById('cmpClose').addEventListener('click', hideCompare);

          // click outside modal closes
          document.getElementById('cmpBackdrop').addEventListener('click', (e) => {
            if (e.target && e.target.id === 'cmpBackdrop') hideCompare();
          });

          document.getElementById('applyBase').addEventListener('click', () => {
            vscode.postMessage({ command: 'applyProposal', text: lastBase });
            hideCompare();
          });

          document.getElementById('applyFT').addEventListener('click', () => {
            vscode.postMessage({ command: 'applyProposal', text: lastFT });
            hideCompare();
          });

          document.getElementById('toggleDiff').addEventListener('click', () => {
            diffOn = !diffOn;
            showCompare(lastBase, lastFT);
          });

          sendBtn.addEventListener('click', function(e) {
            e.preventDefault();
            sendMessage();
          });

          input.addEventListener('keypress', function(e) {
            if (e.key === 'Enter') {
              e.preventDefault();
              sendMessage();
            }
          });

          revertBtn.addEventListener('click', function() {
            vscode.postMessage({ command: 'revert' });
          });

          themeBtn.addEventListener('click', function() {
            const html = document.documentElement;
            const current = html.getAttribute('data-theme') || 'dark';
            const next = current === 'dark' ? 'light' : 'dark';
            html.setAttribute('data-theme', next);
            themeBtn.textContent = next === 'dark' ? '☀️ Light' : '🌙 Dark';
          });

          setMode('finetuned');
          input.focus();
        });

        window.addEventListener('message', function(event) {
          const message = event.data;

          if (message.command === 'reply') {
            addBubble(escapeHtml(message.text), 'system');
          }

          if (message.command === 'setLang') {
            document.getElementById('langLabel').textContent = message.lang;
          }

          if (message.command === 'enableRevert') {
            const revertBtn = document.getElementById('revertBtn');
            revertBtn.disabled = !message.canRevert;
            revertBtn.style.opacity = message.canRevert ? '1' : '0.4';
            revertBtn.style.cursor = message.canRevert ? 'pointer' : 'not-allowed';
          }

          if (message.command === 'showCompare') {
            showCompare(message.base || '', message.finetuned || '');
          }

          if (message.command === 'showChangeActions') {
            const chat = document.getElementById('chat');

            const div = document.createElement('div');
            div.className = 'bubble system';
            div.style.borderColor = 'rgba(251, 191, 36, 0.45)';
            div.style.background = 'rgba(251, 191, 36, 0.08)';

            div.innerHTML = '<strong>✅ Code updated.</strong><div style="margin-top: 8px;">Do you want to keep this change?</div>';

            const actions = document.createElement('div');
            actions.className = 'proposal-actions';

            const acceptBtn = document.createElement('button');
            acceptBtn.className = 'btn-outline';
            acceptBtn.style.cssText = 'background: var(--success); color: white; border-color: var(--success);';
            acceptBtn.textContent = '✓ Accept change';
            acceptBtn.addEventListener('click', function() {
              vscode.postMessage({ command: 'acceptLastChange' });
              div.remove();
            });

            const rejectBtn = document.createElement('button');
            rejectBtn.className = 'btn-outline';
            rejectBtn.style.cssText = 'background: var(--warning); color: white; border-color: var(--warning);';
            rejectBtn.textContent = '✕ Reject change';
            rejectBtn.addEventListener('click', function() {
              vscode.postMessage({ command: 'rejectLastChange' });
              div.remove();
            });

            actions.appendChild(acceptBtn);
            actions.appendChild(rejectBtn);
            div.appendChild(actions);

            chat.appendChild(div);
            chat.scrollTop = chat.scrollHeight;
          }
        });
      })();
    </script>
  </body>
  </html>
  `;
}
function escapeHtml(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
//# sourceMappingURL=extension.js.map