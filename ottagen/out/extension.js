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
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline';" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>
      :root {
        /* Apple Obsidian Glass */
        --bg: #050505;
        --glass-surface: rgba(30, 30, 30, 0.4);
        --glass-border: rgba(255, 255, 255, 0.12);
        --glass-highlight: rgba(255, 255, 255, 0.05);
        --accent: #0A84FF;
        --text: #F5F5F7;
        --text-muted: #A1A1A6;
        --bubble-user: rgba(10, 132, 255, 0.8);
        --bubble-system: rgba(255, 255, 255, 0.08);
      }

      [data-theme="light"] {
        /* Apple Arctic Glass */
        --bg: #F5F5F7;
        --glass-surface: rgba(255, 255, 255, 0.4);
        --glass-border: rgba(0, 0, 0, 0.08);
        --glass-highlight: rgba(255, 255, 255, 0.7);
        --accent: #007AFF;
        --text: #1D1D1F;
        --text-muted: #86868B;
        --bubble-user: rgba(0, 122, 255, 0.8);
        --bubble-system: rgba(0, 0, 0, 0.04);
      }

      * { box-sizing: border-box; margin: 0; padding: 0; }
      
      body {
        background-color: var(--bg);
        /* El fondo sutil para notar el efecto glassy al hacer scroll */
        background-image: radial-gradient(circle at 50% -20%, #1e293b 0%, transparent 50%);
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
        color: var(--text);
        height: 100vh;
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }

      /* --- HEADER GLASSY --- */
      .header {
        height: 60px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0 24px;
        background: var(--glass-surface);
        backdrop-filter: blur(50px) saturate(210%);
        -webkit-backdrop-filter: blur(50px) saturate(210%);
        border-bottom: 0.5px solid var(--glass-border);
        z-index: 100;
      }

      .header strong { font-size: 16px; letter-spacing: -0.03em; font-weight: 600; }

      /* --- CHAT SCROLL AREA --- */
      .chat {
        flex: 1;
        overflow-y: auto;
        padding: 24px;
        display: flex;
        flex-direction: column;
        gap: 20px;
        background: transparent;
      }

      /* --- BUBBLES WITH GLASS EFFECT --- */
      .bubble {
        max-width: 88%;
        padding: 14px 18px;
        border-radius: 20px;
        font-size: 14px;
        line-height: 1.5;
        position: relative;
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
        border: 0.5px solid var(--glass-border);
        transition: all 0.3s ease;
      }

      .bubble.system {
        background: var(--bubble-system);
        align-self: flex-start;
        border-bottom-left-radius: 4px;
      }

      .bubble.user {
        background: var(--bubble-user);
        color: white;
        align-self: flex-end;
        border-bottom-right-radius: 4px;
        box-shadow: 0 8px 32px rgba(0, 0, 0, 0.2);
        border: 0.5px solid rgba(255, 255, 255, 0.2);
      }

      /* Efecto de brillo al pasar el ratón sobre las burbujas */
      .bubble:hover {
        border-color: rgba(255, 255, 255, 0.3);
        transform: translateY(-1px);
        background: rgba(255, 255, 255, 0.12);
      }

      code-block {
        display: block;
        font-family: "SF Mono", Menlo, monospace;
        font-size: 11px;
        background: rgba(0, 0, 0, 0.3);
        padding: 12px;
        border-radius: 12px;
        margin-top: 10px;
        border: 0.5px solid var(--glass-border);
        color: #8be9fd;
      }

      /* --- FOOTER / DOCK GLASS --- */
      .footer {
        padding: 20px 24px 30px;
        background: var(--glass-surface);
        backdrop-filter: blur(60px) saturate(200%);
        -webkit-backdrop-filter: blur(60px) saturate(200%);
        border-top: 0.5px solid var(--glass-border);
      }

      .input-glass-container {
        display: flex;
        align-items: center;
        background: rgba(255, 255, 255, 0.05);
        border: 0.5px solid var(--glass-border);
        border-radius: 16px;
        padding: 6px 8px;
        box-shadow: inset 0 0 10px rgba(0,0,0,0.1);
        transition: all 0.2s ease;
      }

      .input-glass-container:focus-within {
        background: rgba(255, 255, 255, 0.1);
        border-color: var(--accent);
      }

      .input-glass-container input {
        flex: 1;
        background: transparent;
        border: none;
        padding: 10px;
        color: var(--text);
        font-size: 14px;
        outline: none;
      }

      .send-btn {
        background: var(--accent);
        color: white;
        border: none;
        width: 32px;
        height: 32px;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: transform 0.2s;
      }
      .send-btn:hover { transform: scale(1.05); background: var(--accent-hover); }

      /* --- SEGMENTED CONTROL (GLASSY) --- */
      .segmented {
        display: flex;
        background: rgba(120, 120, 128, 0.12);
        padding: 3px;
        border-radius: 12px;
        margin-bottom: 16px;
      }

      .segmented button {
        flex: 1;
        background: transparent;
        border: none;
        color: var(--text);
        padding: 6px 0;
        font-size: 11px;
        font-weight: 600;
        border-radius: 9px;
        cursor: pointer;
        transition: all 0.2s;
      }

      .segmented button.active {
        background: rgba(255, 255, 255, 0.15);
        backdrop-filter: blur(10px);
        box-shadow: 0 2px 8px rgba(0,0,0,0.2);
      }

      /* --- MODAL FULL GLASS --- */
      .modalBackdrop {
        display: none;
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.4);
        backdrop-filter: blur(25px);
        -webkit-backdrop-filter: blur(25px);
        z-index: 1000;
        padding: 40px;
      }

      .modal {
        background: rgba(25, 25, 25, 0.6);
        height: 100%;
        width: 100%;
        max-width: 1200px;
        margin: 0 auto;
        border-radius: 28px;
        border: 0.5px solid rgba(255, 255, 255, 0.2);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        box-shadow: 0 40px 100px rgba(0,0,0,0.6);
      }

      .modal-header {
        padding: 20px 24px;
        background: rgba(255, 255, 255, 0.03);
        border-bottom: 0.5px solid var(--glass-border);
        display: flex;
        justify-content: space-between;
        align-items: center;
      }

      .revert-pill {
        background: transparent;
        color: var(--text-muted);
        border: 1px solid var(--glass-border);
        padding: 6px 12px;
        border-radius: 10px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
        transition: all 0.2s;
      }
      .revert-pill:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); }

      ::-webkit-scrollbar { width: 5px; }
      ::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 10px; }

    </style>
  </head>
  <body>
    <div class="header">
      <div style="display:flex; align-items:center; gap:8px;">
        <div style="width:12px; height:12px; border-radius:50%; background:#FF5F56;"></div>
        <strong>Ottagen AI</strong>
      </div>
      <span class="badge" id="langLabel">Python</span>
    </div>

    <div class="chat" id="chat">
      <div class="bubble system">
        <strong>Context Analysis:</strong>
        <code-block>${escapedSelectedText}</code-block>
      </div>
    </div>

    <div class="footer">
      <div class="segmented">
        <button id="btnFT" class="active">Finetuned</button>
        <button id="btnBase">Base</button>
        <button id="btnBoth">Compare</button>
      </div>

      <div class="input-glass-container">
        <input id="msgInput" type="text" placeholder="What should I do?" autocomplete="off" />
        <button id="sendBtn" class="send-btn">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"></line><polyline points="5 12 12 5 19 12"></polyline></svg>
        </button>
      </div>

      <div style="display:flex; justify-content:space-between; margin-top:12px;">
        <button id="revertBtn" class="revert-pill" disabled>Revert Change</button>
        <button id="themeBtn" style="background:transparent; border:none; color:var(--text-muted); font-size:11px; cursor:pointer;">Light/Dark</button>
      </div>
    </div>

    <!-- Modal Compare -->
    <div id="cmpBackdrop" class="modalBackdrop">
      <div class="modal">
        <div class="modal-header">
          <strong style="font-size:18px;">Compare Implementations</strong>
          <button id="cmpClose" style="background:rgba(255,255,255,0.1); border:none; color:white; width:30px; height:30px; border-radius:50%; cursor:pointer;">&times;</button>
        </div>
        <div style="display:grid; grid-template-columns: 1fr 1fr; flex:1; overflow:hidden;">
          <div class="code-pane" style="padding:20px; overflow-y:auto;">
            <div style="display:flex; justify-content:space-between; margin-bottom:15px;">
              <span style="font-weight:800; opacity:0.5;">BASE</span>
              <button id="applyBase" class="revert-pill" style="background:var(--accent); color:white; border:none;">Apply</button>
            </div>
            <pre id="baseTable" style="font-family:'SF Mono',monospace; font-size:11px; color:#ff79c6;"></pre>
          </div>
          <div class="code-pane" style="padding:20px; overflow-y:auto; border-left:0.5px solid var(--glass-border); background: rgba(255,255,255,0.02);">
            <div style="display:flex; justify-content:space-between; margin-bottom:15px;">
              <span style="font-weight:800; color:var(--accent);">FINETUNED</span>
              <button id="applyFT" class="revert-pill" style="background:var(--accent); color:white; border:none;">Apply</button>
            </div>
            <pre id="ftTable" style="font-family:'SF Mono',monospace; font-size:11px; color:#50fa7b;"></pre>
          </div>
        </div>
      </div>
    </div>

    <script>
      (function() {
        const vscode = acquireVsCodeApi();
        let modelVariant = 'finetuned';
        let lastBase = '', lastFT = '';

        function setMode(next) {
          modelVariant = next;
          document.querySelectorAll('.segmented button').forEach(b => b.classList.remove('active'));
          if(next === 'finetuned') document.getElementById('btnFT').classList.add('active');
          if(next === 'base') document.getElementById('btnBase').classList.add('active');
          if(next === 'both') document.getElementById('btnBoth').classList.add('active');
        }

        document.getElementById('btnFT').onclick = () => setMode('finetuned');
        document.getElementById('btnBase').onclick = () => setMode('base');
        document.getElementById('btnBoth').onclick = () => setMode('both');

        const input = document.getElementById('msgInput');
        document.getElementById('sendBtn').onclick = () => {
          if(!input.value.trim()) return;
          const msg = input.value;
          const chat = document.getElementById('chat');
          const div = document.createElement('div');
          div.className = 'bubble user';
          div.textContent = msg;
          chat.appendChild(div);
          chat.scrollTop = chat.scrollHeight;
          vscode.postMessage({ command: 'send', text: msg, modelVariant });
          input.value = '';
        };

        input.onkeypress = (e) => { if(e.key === 'Enter') document.getElementById('sendBtn').click(); };

        document.getElementById('themeBtn').onclick = () => {
          const html = document.documentElement;
          html.setAttribute('data-theme', html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
        };

        document.getElementById('revertBtn').onclick = () => vscode.postMessage({ command: 'revert' });
        document.getElementById('cmpClose').onclick = () => document.getElementById('cmpBackdrop').style.display = 'none';

        window.addEventListener('message', event => {
          const m = event.data;
          if(m.command === 'reply') {
            const chat = document.getElementById('chat');
            const div = document.createElement('div');
            div.className = 'bubble system';
            div.textContent = m.text;
            chat.appendChild(div);
            chat.scrollTop = chat.scrollHeight;
          }
          if(m.command === 'setLang') document.getElementById('langLabel').textContent = m.lang.toUpperCase();
          if(m.command === 'enableRevert') {
            document.getElementById('revertBtn').disabled = !m.canRevert;
          }
          if(m.command === 'showCompare') {
            lastBase = m.base; lastFT = m.finetuned;
            document.getElementById('baseTable').textContent = m.base;
            document.getElementById('ftTable').textContent = m.finetuned;
            document.getElementById('cmpBackdrop').style.display = 'block';
          }
          if(m.command === 'showChangeActions') {
            const chat = document.getElementById('chat');
            const div = document.createElement('div');
            div.className = 'bubble system';
            div.style.borderLeft = '4px solid var(--accent)';
            div.innerHTML = '<strong>Update Ready</strong><div style="display:flex; gap:8px; margin-top:10px;">' +
              '<button style="background:var(--accent); color:white; border:none; padding:8px 15px; border-radius:10px; font-weight:700; cursor:pointer;" id="aB">Keep</button>' +
              '<button style="background:rgba(255,255,255,0.1); color:var(--text); border:none; padding:8px 15px; border-radius:10px; font-weight:700; cursor:pointer;" id="rB">Undo</button></div>';
            chat.appendChild(div);
            div.querySelector('#aB').onclick = () => { vscode.postMessage({ command: 'acceptLastChange' }); div.remove(); };
            div.querySelector('#rB').onclick = () => { vscode.postMessage({ command: 'rejectLastChange' }); div.remove(); };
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