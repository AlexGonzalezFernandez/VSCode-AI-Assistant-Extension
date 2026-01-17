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
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>
      :root {
        /* Apple System Colors */
        --bg: #000000;
        --surface: rgba(28, 28, 30, 0.7);
        --surface-opaque: #1c1c1e;
        --accent: #0A84FF;
        --accent-hover: #5AC8FA;
        --text: #ffffff;
        --text-muted: #8e8e93;
        --border: rgba(255, 255, 255, 0.1);
        --glass: rgba(28, 28, 30, 0.8);
        --code-bg: #000000;
      }

      [data-theme="light"] {
        --bg: #f5f5f7;
        --surface: rgba(255, 255, 255, 0.7);
        --surface-opaque: #ffffff;
        --accent: #007AFF;
        --accent-hover: #0051a3;
        --text: #1d1d1f;
        --text-muted: #86868b;
        --border: rgba(0, 0, 0, 0.1);
        --glass: rgba(255, 255, 255, 0.8);
        --code-bg: #ffffff;
      }

      * { 
        box-sizing: border-box; 
        margin: 0; padding: 0; 
        -webkit-font-smoothing: antialiased;
      }

      body {
        background: var(--bg);
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Helvetica Neue", Arial, sans-serif;
        color: var(--text);
        font-size: 14px;
        line-height: 1.47;
        height: 100vh;
        display: flex;
        flex-direction: column;
      }

      /* --- Header --- */
      .titlebar {
        padding: 20px 24px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        backdrop-filter: blur(20px) saturate(180%);
        background: var(--surface);
        border-bottom: 0.5px solid var(--border);
        position: sticky;
        top: 0;
        z-index: 100;
      }

      .titlebar strong {
        font-size: 19px;
        font-weight: 600;
        letter-spacing: -0.015em;
      }

      .badge {
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        font-weight: 700;
        color: var(--text-muted);
        background: var(--border);
        padding: 4px 8px;
        border-radius: 6px;
        margin-left: 10px;
      }

      /* --- Chat Area --- */
      .chat {
        flex: 1;
        overflow-y: auto;
        padding: 24px;
        display: flex;
        flex-direction: column;
        gap: 20px;
        scroll-behavior: smooth;
      }

      .bubble {
        max-width: 80%;
        padding: 12px 16px;
        border-radius: 18px;
        font-size: 15px;
        position: relative;
        transition: transform 0.2s cubic-bezier(0.4, 0, 0.2, 1);
      }

      .bubble.system {
        align-self: flex-start;
        background: var(--surface-opaque);
        color: var(--text);
        border-bottom-left-radius: 4px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.1);
      }

      .bubble.user {
        align-self: flex-end;
        background: var(--accent);
        color: #fff;
        border-bottom-right-radius: 4px;
        font-weight: 500;
      }

      code {
        font-family: "SF Mono", "Menlo", "Monaco", monospace;
        font-size: 13px;
        background: rgba(0,0,0,0.2);
        padding: 2px 4px;
        border-radius: 4px;
      }

      /* --- Input Section --- */
      .inputs {
        padding: 20px 24px 34px;
        background: var(--glass);
        backdrop-filter: blur(20px) saturate(180%);
        border-top: 0.5px solid var(--border);
      }

      .input-container {
        display: flex;
        background: var(--bg);
        border: 1px solid var(--border);
        border-radius: 22px;
        padding: 6px;
        align-items: center;
        box-shadow: inset 0 1px 3px rgba(0,0,0,0.1);
      }

      .input-container input {
        flex: 1;
        background: transparent;
        border: none;
        padding: 10px 15px;
        color: var(--text);
        font-size: 15px;
        outline: none;
      }

      .send-btn {
        background: var(--accent);
        color: white;
        border: none;
        width: 32px;
        height: 32px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: all 0.2s ease;
      }

      .send-btn:hover {
        transform: scale(1.05);
        background: var(--accent-hover);
      }

      /* --- Segmented Control (Model Selector) --- */
      .segmented-control {
        display: flex;
        background: var(--border);
        padding: 2px;
        border-radius: 10px;
        margin-bottom: 16px;
      }

      .segmented-control button {
        flex: 1;
        background: transparent;
        border: none;
        color: var(--text);
        padding: 6px 12px;
        font-size: 12px;
        font-weight: 600;
        border-radius: 8px;
        cursor: pointer;
        transition: all 0.2s ease;
      }

      .segmented-control button.active {
        background: var(--surface-opaque);
        box-shadow: 0 2px 8px rgba(0,0,0,0.15);
      }

      /* --- Apple Style Modal --- */
      .modalBackdrop {
        display: none;
        position: fixed;
        inset: 0;
        background: rgba(0,0,0,0.4);
        backdrop-filter: blur(10px);
        z-index: 1000;
        padding: 40px 20px;
      }

      .modal {
        background: var(--surface-opaque);
        width: 100%;
        max-width: 1000px;
        height: 100%;
        margin: 0 auto;
        border-radius: 24px;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        box-shadow: 0 30px 60px rgba(0,0,0,0.5);
        border: 1px solid var(--border);
      }

      .modal-header {
        padding: 20px 24px;
        border-bottom: 0.5px solid var(--border);
        display: flex;
        justify-content: space-between;
        align-items: center;
      }

      .apply-btn {
        background: var(--accent);
        color: white;
        border: none;
        padding: 8px 16px;
        border-radius: 12px;
        font-weight: 600;
        font-size: 13px;
        cursor: pointer;
      }

      .pane {
        padding: 10px;
        overflow-y: auto;
      }

      .code-card {
        background: var(--code-bg);
        border-radius: 14px;
        border: 1px solid var(--border);
        height: 100%;
        overflow: hidden;
      }

      /* Custom Scrollbar */
      ::-webkit-scrollbar { width: 8px; }
      ::-webkit-scrollbar-track { background: transparent; }
      ::-webkit-scrollbar-thumb { background: var(--border); border-radius: 10px; }
      ::-webkit-scrollbar-thumb:hover { background: var(--text-muted); }

      .proposal-actions {
        display: flex;
        gap: 10px;
        margin-top: 12px;
      }

      .apple-btn-secondary {
        background: var(--border);
        border: none;
        color: var(--text);
        padding: 8px 14px;
        border-radius: 10px;
        font-weight: 600;
        font-size: 13px;
        cursor: pointer;
      }

    </style>
  </head>
  <body>
    <div class="titlebar">
      <div>
        <strong>Ottagen</strong><span class="badge">Pro</span>
      </div>
      <button id="themeBtn" class="apple-btn-secondary">Light Mode</button>
    </div>

    <div class="chat" id="chat">
      <div class="bubble system">
        Hello. I've analyzed your selection. What would you like to change?
      </div>
    </div>

    <div class="inputs">
      <div class="segmented-control">
        <button id="btnFT" class="active">Finetuned</button>
        <button id="btnBase">Base</button>
        <button id="btnBoth">Compare</button>
      </div>

      <div class="input-container">
        <input id="msgInput" type="text" placeholder="Ask Ottagen..." autocomplete="off" />
        <button id="sendBtn" class="send-btn">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M8 13.5V2.5M8 2.5L3 7.5M8 2.5L13 7.5" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
      </div>
      
      <div style="display:flex; justify-content: space-between; margin-top: 12px;">
        <button class="apple-btn-secondary" id="revertBtn" disabled style="font-size: 11px; opacity: 0.5;">↶ Revert</button>
        <span style="font-size: 11px; color: var(--text-muted);">Press Enter to send</span>
      </div>
    </div>

    <!-- Modal remains logically same but styled as Apple Window -->
    <div id="cmpBackdrop" class="modalBackdrop">
        <div class="modal">
            <div class="modal-header">
                <div>
                    <div style="font-weight:700;">Compare Versions</div>
                    <div style="font-size:11px; color:var(--text-muted)" id="cmpStats">No differences</div>
                </div>
                <button id="cmpClose" class="apple-btn-secondary">Done</button>
            </div>
            <div style="display:grid; grid-template-columns: 1fr 1fr; flex:1; overflow:hidden;">
                <div class="pane">
                    <div style="display:flex; justify-content:space-between; margin-bottom:10px;">
                        <span style="font-weight:600; font-size:12px;">Base Model</span>
                        <button id="applyBase" class="apply-btn">Apply</button>
                    </div>
                    <div class="code-card">
                        <table class="codeTable" id="baseTable" style="width:100%; border-collapse:collapse; font-family:SF Mono, monospace; font-size:11px;"></table>
                    </div>
                </div>
                <div class="pane" style="border-left: 0.5px solid var(--border);">
                    <div style="display:flex; justify-content:space-between; margin-bottom:10px;">
                        <span style="font-weight:600; font-size:12px;">Finetuned</span>
                        <button id="applyFT" class="apply-btn">Apply</button>
                    </div>
                    <div class="code-card">
                        <table class="codeTable" id="ftTable" style="width:100%; border-collapse:collapse; font-family:SF Mono, monospace; font-size:11px;"></table>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <script>
      (function() {
        const vscode = acquireVsCodeApi();
        let modelVariant = 'finetuned';
        let lastBase = '', lastFT = '';

        // UI Helpers
        function setMode(next) {
          modelVariant = next;
          document.querySelectorAll('.segmented-control button').forEach(btn => {
            btn.classList.remove('active');
          });
          if(next === 'finetuned') document.getElementById('btnFT').classList.add('active');
          if(next === 'base') document.getElementById('btnBase').classList.add('active');
          if(next === 'both') document.getElementById('btnBoth').classList.add('active');
        }

        function addBubble(text, from) {
          const chat = document.getElementById('chat');
          const div = document.createElement('div');
          div.className = 'bubble ' + from;
          div.innerHTML = text;
          chat.appendChild(div);
          chat.scrollTop = chat.scrollHeight;
        }

        // Event Listeners
        document.getElementById('btnFT').addEventListener('click', () => setMode('finetuned'));
        document.getElementById('btnBase').addEventListener('click', () => setMode('base'));
        document.getElementById('btnBoth').addEventListener('click', () => setMode('both'));

        document.getElementById('sendBtn').addEventListener('click', () => {
          const input = document.getElementById('msgInput');
          if(!input.value.trim()) return;
          addBubble(input.value, 'user');
          vscode.postMessage({ command: 'send', text: input.value, modelVariant });
          input.value = '';
        });

        document.getElementById('msgInput').addEventListener('keypress', (e) => {
          if (e.key === 'Enter') document.getElementById('sendBtn').click();
        });

        document.getElementById('themeBtn').addEventListener('click', function() {
          const html = document.documentElement;
          const isDark = html.getAttribute('data-theme') === 'dark';
          html.setAttribute('data-theme', isDark ? 'light' : 'dark');
          this.textContent = isDark ? 'Dark Mode' : 'Light Mode';
        });

        document.getElementById('cmpClose').addEventListener('click', () => {
          document.getElementById('cmpBackdrop').style.display = 'none';
        });

        window.addEventListener('message', event => {
          const message = event.data;
          if (message.command === 'reply') addBubble(message.text, 'system');
          if (message.command === 'showCompare') {
              lastBase = message.base;
              lastFT = message.finetuned;
              // Simple line display for this demo
              document.getElementById('baseTable').innerHTML = '<tr><td><pre style="padding:10px">' + message.base + '</pre></td></tr>';
              document.getElementById('ftTable').innerHTML = '<tr><td><pre style="padding:10px">' + message.finetuned + '</pre></td></tr>';
              document.getElementById('cmpBackdrop').style.display = 'block';
          }
          if (message.command === 'showChangeActions') {
            const chat = document.getElementById('chat');
            const div = document.createElement('div');
            div.className = 'bubble system';
            div.innerHTML = '<div style="font-weight:600">Update applied.</div><div class="proposal-actions">' +
              '<button class="apply-btn" id="accBtn">Keep</button>' +
              '<button class="apple-btn-secondary" id="rejBtn">Revert</button></div>';
            chat.appendChild(div);
            div.querySelector('#accBtn').onclick = () => { vscode.postMessage({ command: 'acceptLastChange' }); div.remove(); };
            div.querySelector('#rejBtn').onclick = () => { vscode.postMessage({ command: 'rejectLastChange' }); div.remove(); };
            chat.scrollTop = chat.scrollHeight;
          }
        });

        document.getElementById('applyBase').onclick = () => {
            vscode.postMessage({ command: 'applyProposal', text: lastBase });
            document.getElementById('cmpBackdrop').style.display = 'none';
        };
        document.getElementById('applyFT').onclick = () => {
            vscode.postMessage({ command: 'applyProposal', text: lastFT });
            document.getElementById('cmpBackdrop').style.display = 'none';
        };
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