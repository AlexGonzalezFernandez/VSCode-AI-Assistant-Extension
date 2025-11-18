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
const BACKEND_STREAM_URL = `${BACKEND_BASE_URL}/generate-stream`; // für Direct-Apply
const BACKEND_GENERATE_URL = `${BACKEND_BASE_URL}/generate`; // für Preview
function activate(context) {
    // Live mode state
    let liveModeEnabled = false;
    let liveStatusBarItem;
    let inlineCompletionProvider;
    let activeWebviewPanels = []; // Track all open panels
    // Create status bar item for live mode
    liveStatusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    liveStatusBarItem.command = 'extension.toggleLiveMode';
    updateLiveStatusBar();
    liveStatusBarItem.show();
    context.subscriptions.push(liveStatusBarItem);
    function updateLiveStatusBar() {
        if (liveStatusBarItem) {
            liveStatusBarItem.text = liveModeEnabled
                ? '$(sparkle) Ottagen Live: ON'
                : '$(circle-slash) Ottagen Live: OFF';
            liveStatusBarItem.tooltip = liveModeEnabled
                ? 'Click to disable live AI suggestions'
                : 'Click to enable live AI suggestions';
            liveStatusBarItem.backgroundColor = liveModeEnabled
                ? new vscode.ThemeColor('statusBarItem.warningBackground')
                : undefined;
        }
    }
    function broadcastLiveModeStatus() {
        // Send status to all open webview panels
        activeWebviewPanels.forEach(panel => {
            if (panel && !panel.webview)
                return;
            try {
                panel.webview.postMessage({
                    command: 'liveModeStatus',
                    enabled: liveModeEnabled
                });
            }
            catch (err) {
                // Panel might be disposed
            }
        });
    }
    // Toggle live mode command
    const toggleLiveMode = vscode.commands.registerCommand('extension.toggleLiveMode', () => {
        liveModeEnabled = !liveModeEnabled;
        updateLiveStatusBar();
        broadcastLiveModeStatus();
        if (liveModeEnabled) {
            // Enable inline completion provider
            enableLiveMode();
            vscode.window.showInformationMessage('✨ Ottagen Live mode enabled! Start typing to see AI suggestions.');
        }
        else {
            // Disable inline completion provider
            disableLiveMode();
            vscode.window.showInformationMessage('Ottagen Live mode disabled.');
        }
    });
    context.subscriptions.push(toggleLiveMode);
    function enableLiveMode() {
        if (inlineCompletionProvider) {
            inlineCompletionProvider.dispose();
        }
        inlineCompletionProvider = vscode.languages.registerInlineCompletionItemProvider({ pattern: '**' }, // All files
        {
            provideInlineCompletionItems: async (document, position, context, token) => {
                if (!liveModeEnabled) {
                    return [];
                }
                // Don't suggest if user is actively selecting text or in specific contexts
                if (context.selectedCompletionInfo || context.triggerKind === vscode.InlineCompletionTriggerKind.Automatic) {
                    // Only respond to automatic triggers after a pause
                }
                try {
                    // Get context around cursor
                    const currentLine = document.lineAt(position.line).text;
                    const textBeforeCursor = currentLine.substring(0, position.character);
                    // Only trigger if there's something to work with and we're not at the start
                    if (textBeforeCursor.trim().length < 2) {
                        return [];
                    }
                    // Get more context (previous lines)
                    const startLine = Math.max(0, position.line - 20);
                    const contextRange = new vscode.Range(new vscode.Position(startLine, 0), position);
                    const fullContext = document.getText(contextRange);
                    // Call backend for suggestion
                    const suggestion = await getInlineSuggestion(fullContext, document.languageId, token);
                    if (!suggestion || token.isCancellationRequested) {
                        return [];
                    }
                    return [
                        new vscode.InlineCompletionItem(suggestion, new vscode.Range(position, position))
                    ];
                }
                catch (err) {
                    // Silently fail - don't interrupt user's flow
                    console.error('Ottagen inline suggestion error:', err);
                    return [];
                }
            }
        });
    }
    function disableLiveMode() {
        if (inlineCompletionProvider) {
            inlineCompletionProvider.dispose();
            inlineCompletionProvider = undefined;
        }
    }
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
        // Track this panel
        activeWebviewPanels.push(panel);
        // send language
        panel.webview.postMessage({
            command: 'setLang',
            lang: languageId
        });
        // Send initial live mode status
        panel.webview.postMessage({
            command: 'liveModeStatus',
            enabled: liveModeEnabled
        });
        // clear everything on close
        panel.onDidDispose(() => {
            // Remove from tracking
            activeWebviewPanels = activeWebviewPanels.filter(p => p !== panel);
            if (!originalEditor.document.isClosed) {
                originalEditor.setDecorations(selectionDecoration, []);
                originalEditor.setDecorations(selectionCursorDecoration, []);
                originalEditor.setDecorations(changedDecoration, []);
            }
        });
        // listen to webview
        panel.webview.onDidReceiveMessage(async (message) => {
            switch (message.command) {
                case 'toggleLiveMode': {
                    // Trigger the global toggle command
                    vscode.commands.executeCommand('extension.toggleLiveMode');
                    return;
                }
                case 'acceptLastChange': {
                    if (changeHistory.length === 0) {
                        panel.webview.postMessage({
                            command: 'reply',
                            text: 'No change to accept.'
                        });
                        return;
                    }
                    // Letzte Änderung als "final" markieren: nur Highlight weg + History optional anpassen
                    const lastChange = changeHistory[changeHistory.length - 1];
                    // Grün-Highlight entfernen
                    originalEditor.setDecorations(changedDecoration, []);
                    // Optional: aus History entfernen, damit Revert sie nicht mehr zurücknimmt
                    changeHistory.pop();
                    panel.webview.postMessage({
                        command: 'enableRevert',
                        canRevert: changeHistory.length > 0
                    });
                    panel.webview.postMessage({
                        command: 'reply',
                        text: 'Change accepted.'
                    });
                    return;
                }
                case 'rejectLastChange': {
                    if (changeHistory.length === 0) {
                        panel.webview.postMessage({
                            command: 'reply',
                            text: 'No change to reject.'
                        });
                        return;
                    }
                    if (!originalEditor.document.isClosed) {
                        const lastChange = changeHistory[changeHistory.length - 1];
                        // Range anhand der neuen Textlänge berechnen
                        const startOffset = originalEditor.document.offsetAt(lastChange.range.start);
                        const endOffset = startOffset + lastChange.newText.length;
                        const currentRange = new vscode.Range(originalEditor.document.positionAt(startOffset), originalEditor.document.positionAt(endOffset));
                        // Code zurücksetzen
                        await originalEditor.edit(editBuilder => {
                            editBuilder.replace(currentRange, lastChange.oldText);
                        });
                        // Grün-Highlight weg
                        originalEditor.setDecorations(changedDecoration, []);
                        // Aus History entfernen
                        changeHistory.pop();
                        // Revert-Button anpassen
                        panel.webview.postMessage({
                            command: 'enableRevert',
                            canRevert: changeHistory.length > 0
                        });
                        panel.webview.postMessage({
                            command: 'reply',
                            text: 'Change rejected and reverted.'
                        });
                    }
                    return;
                }
                case 'revert': {
                    if (changeHistory.length === 0) {
                        panel.webview.postMessage({
                            command: 'reply',
                            text: 'No changes to revert.'
                        });
                        return;
                    }
                    if (!originalEditor.document.isClosed) {
                        // Get the last change
                        const lastChange = changeHistory[changeHistory.length - 1];
                        const startOffset = originalEditor.document.offsetAt(lastChange.range.start);
                        const endOffset = startOffset + lastChange.newText.length;
                        const currentRange = new vscode.Range(originalEditor.document.positionAt(startOffset), originalEditor.document.positionAt(endOffset));
                        // Revert the change
                        await originalEditor.edit(editBuilder => {
                            editBuilder.replace(currentRange, lastChange.oldText);
                        });
                        // Clear decorations
                        originalEditor.setDecorations(changedDecoration, []);
                        // Restore original selection highlight
                        originalEditor.setDecorations(selectionDecoration, [selectionRange]);
                        originalEditor.setDecorations(selectionCursorDecoration, [
                            new vscode.Range(selectionRange.start, selectionRange.start)
                        ]);
                        // Remove from history
                        changeHistory.pop();
                        // Update revert button state
                        panel.webview.postMessage({
                            command: 'enableRevert',
                            canRevert: changeHistory.length > 0
                        });
                        panel.webview.postMessage({
                            command: 'reply',
                            text: 'Changes reverted to original code.'
                        });
                    }
                    return;
                }
                // main send
                case 'send': {
                    const userMsg = (message.text ?? '').trim();
                    // explain mode (lokal)
                    if (userMsg.toLowerCase().includes('explain')) {
                        if (!originalEditor.document.isClosed) {
                            const insertPos = selectionRange.start.with(undefined, 0);
                            const explanationText = '# Explanation: this code prints "Ottawa"\n';
                            await originalEditor.edit(editBuilder => {
                                editBuilder.insert(insertPos, explanationText);
                            });
                            const explainRange = new vscode.Range(insertPos, insertPos.translate(1, 0));
                            // Track this change
                            changeHistory.push({
                                range: explainRange,
                                oldText: '',
                                newText: explanationText
                            });
                            originalEditor.setDecorations(changedDecoration, [explainRange]);
                            // Enable revert button
                            panel.webview.postMessage({
                                command: 'enableRevert',
                                canRevert: true
                            });
                            // Im Chat Accept/Reject anbieten
                            panel.webview.postMessage({
                                command: 'showChangeActions'
                            });
                        }
                        panel.webview.postMessage({
                            command: 'reply',
                            text: 'Explanation: This snippet simply outputs "Ottawa" to the console.'
                        });
                        return;
                    }
                    // ⇣ BACKEND CALL ⇣
                    try {
                        // Store original text before change (replace mode)
                        const originalText = originalEditor.document.getText(selectionRange);
                        const writtenRange = await callBackendAndStreamIntoEditor({
                            editor: originalEditor,
                            selectionRange,
                            selectedText,
                            userPrompt: userMsg
                        });
                        if (writtenRange) {
                            // Track this change
                            const newText = originalEditor.document.getText(writtenRange);
                            changeHistory.push({
                                range: writtenRange,
                                oldText: originalText,
                                newText: newText
                            });
                            originalEditor.setDecorations(changedDecoration, [writtenRange]);
                            // Enable revert button
                            panel.webview.postMessage({
                                command: 'enableRevert',
                                canRevert: true
                            });
                            // Im Chat Accept/Reject anbieten
                            panel.webview.postMessage({
                                command: 'showChangeActions'
                            });
                        }
                        // clear pre-highlights
                        originalEditor.setDecorations(selectionCursorDecoration, []);
                        originalEditor.setDecorations(selectionDecoration, []);
                        panel.webview.postMessage({
                            command: 'reply',
                            text: 'Code generated from backend and streamed into editor.'
                        });
                    }
                    catch (err) {
                        // Fallback auf altes Verhalten
                        if (!originalEditor.document.isClosed) {
                            const originalText = originalEditor.document.getText(selectionRange);
                            const phase1Range = await streamIntoEditor(originalEditor, selectionRange, '# generated by Ottagen\n');
                            const phase2Range = await streamAtPosition(originalEditor, phase1Range.end, 'print("Ottawa")');
                            const writtenRange = new vscode.Range(phase1Range.start, phase2Range.end);
                            // Track this change
                            const newText = originalEditor.document.getText(writtenRange);
                            changeHistory.push({
                                range: writtenRange,
                                oldText: originalText,
                                newText: newText
                            });
                            originalEditor.setDecorations(changedDecoration, [writtenRange]);
                            originalEditor.setDecorations(selectionCursorDecoration, []);
                            originalEditor.setDecorations(selectionDecoration, []);
                            // Enable revert button
                            panel.webview.postMessage({
                                command: 'enableRevert',
                                canRevert: true
                            });
                            // Im Chat Accept/Reject anbieten
                            panel.webview.postMessage({
                                command: 'showChangeActions'
                            });
                        }
                        panel.webview.postMessage({
                            command: 'reply',
                            text: `Backend unavailable, used fallback. (${err?.message ?? 'error'})`
                        });
                    }
                    return;
                }
                // quick actions
                case 'insertSnippet': {
                    const snippet = message.text ?? '';
                    if (!originalEditor.document.isClosed) {
                        // Always replace mode
                        const originalText = originalEditor.document.getText(selectionRange);
                        const writtenRange = await streamIntoEditor(originalEditor, selectionRange, snippet);
                        // Track this change
                        const newText = originalEditor.document.getText(writtenRange);
                        changeHistory.push({
                            range: writtenRange,
                            oldText: originalText,
                            newText: newText
                        });
                        originalEditor.setDecorations(changedDecoration, [writtenRange]);
                        originalEditor.setDecorations(selectionCursorDecoration, []);
                        originalEditor.setDecorations(selectionDecoration, []);
                        // Enable revert button
                        panel.webview.postMessage({
                            command: 'enableRevert',
                            canRevert: true
                        });
                        // Im Chat Accept/Reject anbieten
                        panel.webview.postMessage({
                            command: 'showChangeActions'
                        });
                    }
                    panel.webview.postMessage({
                        command: 'reply',
                        text: 'Inserted quick action snippet.'
                    });
                    return;
                }
                case 'applyProposal': {
                    const proposal = message.text ?? '';
                    if (!originalEditor.document.isClosed) {
                        // Always replace mode
                        const originalText = originalEditor.document.getText(selectionRange);
                        let startPos = selectionRange.start;
                        let endPos;
                        // Replace instantly
                        await originalEditor.edit(editBuilder => {
                            editBuilder.replace(selectionRange, proposal);
                        });
                        // Calculate end position
                        const lines = proposal.split('\n');
                        if (lines.length === 1) {
                            endPos = new vscode.Position(startPos.line, startPos.character + proposal.length);
                        }
                        else {
                            endPos = new vscode.Position(startPos.line + lines.length - 1, lines[lines.length - 1].length);
                        }
                        const writtenRange = new vscode.Range(startPos, endPos);
                        // Track this change
                        const newText = originalEditor.document.getText(writtenRange);
                        changeHistory.push({
                            range: writtenRange,
                            oldText: originalText,
                            newText: newText
                        });
                        originalEditor.setDecorations(changedDecoration, [writtenRange]);
                        originalEditor.setDecorations(selectionCursorDecoration, []);
                        originalEditor.setDecorations(selectionDecoration, []);
                        // Enable revert button
                        panel.webview.postMessage({
                            command: 'enableRevert',
                            canRevert: true
                        });
                        // Im Chat Accept/Reject anbieten
                        panel.webview.postMessage({
                            command: 'showChangeActions'
                        });
                    }
                    panel.webview.postMessage({
                        command: 'reply',
                        text: 'Applied proposal to editor.'
                    });
                    return;
                }
                case 'discardProposal': {
                    panel.webview.postMessage({
                        command: 'reply',
                        text: 'Proposal discarded.'
                    });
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
    const { editor, selectionRange, selectedText, userPrompt } = opts;
    const url = new url_1.URL(BACKEND_STREAM_URL);
    const isHttps = url.protocol === 'https:';
    const httpModule = isHttps ? https : http;
    const postData = new URLSearchParams({
        original_code: selectedText,
        user_prompt: userPrompt
    }).toString();
    const options = {
        method: 'POST',
        hostname: url.hostname,
        port: url.port ? Number(url.port) : (isHttps ? 443 : 80),
        path: url.pathname,
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': Buffer.byteLength(postData)
        }
    };
    // Collect all chunks first
    const backendTextRaw = await new Promise((resolve, reject) => {
        const chunks = [];
        const req = httpModule.request(options, res => {
            if (res.statusCode && res.statusCode >= 400) {
                reject(new Error(`Backend responded with ${res.statusCode}`));
                return;
            }
            res.on('data', (chunk) => {
                chunks.push(chunk);
            });
            res.on('end', () => {
                const fullText = Buffer.concat(chunks).toString('utf-8');
                resolve(fullText);
            });
            res.on('error', (err) => {
                reject(err);
            });
        });
        req.on('error', err => {
            reject(err);
        });
        req.write(postData);
        req.end();
    });
    const backendText = stripCodeFences(backendTextRaw);
    // Apply instantly without streaming (always replace mode)
    let startPos = selectionRange.start;
    let endPos;
    await editor.edit(editBuilder => {
        editBuilder.replace(selectionRange, backendText);
    });
    // Calculate end position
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
    // Entfernt führendes ```python / ```lang
    let cleaned = text.replace(/^```[a-zA-Z0-9_+\-]*\s*\n/, '');
    // Entfernt abschließendes ``` + evtl. Leerzeichen/Quotes
    cleaned = cleaned.replace(/```[\s"]*$/m, '');
    return cleaned.trim();
}
function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
async function getBackendPreview(originalCode, userPrompt) {
    const url = new url_1.URL(BACKEND_GENERATE_URL);
    const isHttps = url.protocol === 'https:';
    const httpModule = isHttps ? https : http;
    const postData = new URLSearchParams({
        original_code: originalCode,
        user_prompt: userPrompt
    }).toString();
    const options = {
        method: 'POST',
        hostname: url.hostname,
        port: url.port ? Number(url.port) : (isHttps ? 443 : 80),
        path: url.pathname,
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': Buffer.byteLength(postData)
        }
    };
    return new Promise((resolve, reject) => {
        const chunks = [];
        const req = httpModule.request(options, res => {
            if (res.statusCode && res.statusCode >= 400) {
                reject(new Error(`Backend responded with ${res.statusCode}`));
                return;
            }
            res.on('data', (chunk) => {
                chunks.push(chunk);
            });
            res.on('end', () => {
                const fullText = Buffer.concat(chunks).toString('utf-8');
                const cleaned = stripCodeFences(fullText);
                resolve(cleaned);
            });
            res.on('error', (err) => {
                reject(err);
            });
        });
        req.on('error', err => {
            reject(err);
        });
        req.write(postData);
        req.end();
    });
}
/**
 * Get inline AI suggestion for live mode
 */
let suggestionCache = new Map();
let pendingRequest = null;
async function getInlineSuggestion(context, languageId, token) {
    // Create cache key
    const cacheKey = `${languageId}:${context.slice(-200)}`; // Last 200 chars
    // Check cache (valid for 30 seconds)
    const cached = suggestionCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < 30000) {
        return cached.suggestion;
    }
    // If there's already a pending request, wait for it
    if (pendingRequest) {
        try {
            return await pendingRequest;
        }
        catch {
            // If the pending request fails, continue to make a new one
        }
    }
    // Create the request promise
    pendingRequest = (async () => {
        const url = new url_1.URL(BACKEND_GENERATE_URL);
        const isHttps = url.protocol === 'https:';
        const httpModule = isHttps ? https : http;
        // Create a prompt for inline completion
        const prompt = `Continue writing this ${languageId} code. Provide only the next line or completion, nothing else:`;
        const postData = new URLSearchParams({
            original_code: context,
            user_prompt: prompt
        }).toString();
        const options = {
            method: 'POST',
            hostname: url.hostname,
            port: url.port ? Number(url.port) : (isHttps ? 443 : 80),
            path: url.pathname,
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Content-Length': Buffer.byteLength(postData)
            },
            timeout: 5000 // 5 second timeout for inline suggestions
        };
        return new Promise((resolve, reject) => {
            if (token.isCancellationRequested) {
                reject(new Error('Cancelled'));
                return;
            }
            const chunks = [];
            const req = httpModule.request(options, res => {
                if (res.statusCode && res.statusCode >= 400) {
                    reject(new Error(`Backend responded with ${res.statusCode}`));
                    return;
                }
                res.on('data', (chunk) => {
                    if (token.isCancellationRequested) {
                        req.destroy();
                        reject(new Error('Cancelled'));
                        return;
                    }
                    chunks.push(chunk);
                });
                res.on('end', () => {
                    if (token.isCancellationRequested) {
                        reject(new Error('Cancelled'));
                        return;
                    }
                    const fullText = Buffer.concat(chunks).toString('utf-8');
                    const cleaned = stripCodeFences(fullText).trim();
                    // Cache the result
                    suggestionCache.set(cacheKey, {
                        suggestion: cleaned,
                        timestamp: Date.now()
                    });
                    // Clean old cache entries (keep last 10)
                    if (suggestionCache.size > 10) {
                        const entries = Array.from(suggestionCache.entries());
                        entries.sort((a, b) => b[1].timestamp - a[1].timestamp);
                        suggestionCache = new Map(entries.slice(0, 10));
                    }
                    resolve(cleaned);
                });
                res.on('error', (err) => {
                    reject(err);
                });
            });
            req.on('error', err => {
                reject(err);
            });
            req.on('timeout', () => {
                req.destroy();
                reject(new Error('Request timeout'));
            });
            // Handle cancellation
            token.onCancellationRequested(() => {
                req.destroy();
                reject(new Error('Cancelled'));
            });
            req.write(postData);
            req.end();
        });
    })();
    try {
        const result = await pendingRequest;
        return result;
    }
    finally {
        pendingRequest = null;
    }
}
/**
 * HTML with no mode selection buttons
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
        --border: rgba(148,163,184,0.12);
        --text: #e2e8f0;
        --text-muted: #94a3b8;
        --accent: #38bdf8;
        --accent-hover: #0ea5e9;
        --success: #22c55e;
        --warning: #fbbf24;
      }
      [data-theme="light"] {
        --bg: #f8fafc;
        --surface: #ffffff;
        --surface2: #f1f5f9;
        --border: rgba(148,163,184,0.25);
        --text: #0f172a;
        --text-muted: #64748b;
        --accent: #0ea5e9;
        --accent-hover: #0284c7;
        --success: #16a34a;
        --warning: #f59e0b;
      }
      
      * { 
        box-sizing: border-box;
        margin: 0;
        padding: 0;
      }
      
      html, body { 
        height: 100%;
        overflow: hidden;
      }
      
      body {
        background: var(--bg);
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Inter', sans-serif;
        color: var(--text);
        font-size: 15px;
        line-height: 1.6;
      }
      
      .container {
        height: 100%;
        display: flex;
        flex-direction: column;
        max-width: 100%;
      }
      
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
      
      .title-left {
        display: flex;
        align-items: center;
        gap: 12px;
      }
      
      .title-left strong {
        font-size: 17px;
        font-weight: 600;
        letter-spacing: -0.02em;
      }
      
      .badge {
        background: var(--surface2);
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 6px 12px;
        font-size: 12px;
        font-weight: 500;
        color: var(--text-muted);
      }
      
      .title-right {
        display: flex;
        align-items: center;
        gap: 12px;
      }
      
      .lang-label {
        font-size: 13px;
        color: var(--text-muted);
        font-weight: 500;
      }
      
      .theme-btn {
        background: var(--surface2);
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 6px 14px;
        font-size: 13px;
        font-weight: 500;
        color: var(--text);
        cursor: pointer;
        transition: all 0.15s ease;
      }
      
      .theme-btn:hover {
        background: var(--accent);
        color: var(--bg);
        border-color: var(--accent);
      }
      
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
        from {
          opacity: 0;
          transform: translateY(8px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }
      
      .bubble.system {
        background: var(--surface);
        border: 1px solid var(--border);
        align-self: flex-start;
      }
      
      .bubble.user {
        background: var(--accent);
        color: var(--bg);
        align-self: flex-end;
        font-weight: 500;
      }
      
      .bubble code {
        background: var(--surface2);
        padding: 2px 6px;
        border-radius: 4px;
        font-size: 13px;
        font-family: 'Monaco', 'Menlo', 'Consolas', monospace;
      }
      
      .bubble.user code {
        background: rgba(0, 0, 0, 0.15);
        color: var(--bg);
      }
      
      .proposal {
        background: rgba(251, 191, 36, 0.1) !important;
        border: 1px solid var(--warning) !important;
        max-width: 95% !important;
      }
      
      .proposal-actions {
        display: flex;
        gap: 8px;
        margin-top: 12px;
        flex-wrap: wrap;
      }
      
      .inputs {
        padding: 20px 24px 24px;
        border-top: 1px solid var(--border);
        background: var(--surface);
        flex-shrink: 0;
      }
      
      .revert-row {
        display: flex;
        gap: 8px;
        margin-bottom: 16px;
      }
      
      .revert-btn {
        background: var(--surface2);
        border: 1px solid var(--border);
        border-radius: 10px;
        padding: 8px 16px;
        font-size: 13px;
        font-weight: 500;
        color: var(--text);
        cursor: pointer;
        transition: all 0.15s ease;
      }
      
      .revert-btn:hover:not(:disabled) {
        background: var(--accent);
        border-color: var(--accent);
        color: var(--bg);
      }
      
      .revert-btn:disabled {
        opacity: 0.4;
        cursor: not-allowed;
      }
      
      .input-row {
        display: flex;
        gap: 10px;
        margin-bottom: 12px;
      }
      
      .input-row input {
        flex: 1;
        background: var(--bg);
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 12px 16px;
        color: var(--text);
        font-size: 14px;
        outline: none;
        transition: all 0.15s ease;
      }
      
      .input-row input:focus {
        border-color: var(--accent);
        box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.1);
      }
      
      .input-row input::placeholder {
        color: var(--text-muted);
      }
      
      .input-row button {
        background: var(--accent);
        border: none;
        border-radius: 12px;
        padding: 12px 28px;
        color: var(--bg);
        font-weight: 600;
        font-size: 14px;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      
      .input-row button:hover {
        background: var(--accent-hover);
        transform: translateY(-1px);
        box-shadow: 0 4px 12px rgba(56, 189, 248, 0.3);
      }
      
      .input-row button:active {
        transform: translateY(0);
      }
      
      .footer-hint {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 12px;
        color: var(--text-muted);
      }
      
      .btn-outline {
        background: transparent;
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 6px 14px;
        font-size: 13px;
        font-weight: 500;
        color: var(--text);
        cursor: pointer;
        transition: all 0.15s ease;
      }
      
      .btn-outline:hover {
        background: var(--accent);
        border-color: var(--accent);
        color: var(--bg);
      }
      
      ::-webkit-scrollbar {
        width: 8px;
      }
      
      ::-webkit-scrollbar-track {
        background: var(--bg);
      }
      
      ::-webkit-scrollbar-thumb {
        background: var(--border);
        border-radius: 10px;
      }
      
      ::-webkit-scrollbar-thumb:hover {
        background: var(--text-muted);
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
          <button id="liveBtn" class="theme-btn" style="margin-right: 8px;">⚡ Live Mode</button>
          <button id="themeBtn" class="theme-btn">☀️ Light</button>
        </div>
      </div>

      <div class="chat" id="chat">
        <div class="bubble system">
          <strong>Selected code:</strong><br/>
          <code style="display:block; margin-top:8px; opacity:0.8;">${escapedSelectedText}</code>
        </div>
        <div class="bubble system">
          💡 <strong>Tip:</strong> Type <code>explain</code> to add comments, or send your prompt to refactor the code.
        </div>
      </div>

      <div class="inputs">
        <div class="revert-row">
          <button class="revert-btn" id="revertBtn" disabled>↶ Revert</button>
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

    <script>
      (function() {
        const vscode = acquireVsCodeApi();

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

        function sendMessage() {
          const input = document.getElementById('msgInput');
          const val = input.value.trim();
          
          if (!val) return;
          
          addBubble(escapeHtml(val), 'user');
          vscode.postMessage({ command: 'send', text: val });
          input.value = '';
        }

        window.addEventListener('DOMContentLoaded', function() {
          const input = document.getElementById('msgInput');
          const sendBtn = document.getElementById('sendBtn');
          const revertBtn = document.getElementById('revertBtn');
          const themeBtn = document.getElementById('themeBtn');
          const liveBtn = document.getElementById('liveBtn');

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

          liveBtn.addEventListener('click', function() {
            vscode.postMessage({ command: 'toggleLiveMode' });
          });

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

          if (message.command === 'liveModeStatus') {
            const liveBtn = document.getElementById('liveBtn');
            if (message.enabled) {
              liveBtn.textContent = '⚡ Live: ON';
              liveBtn.style.background = 'var(--success)';
              liveBtn.style.color = 'white';
              liveBtn.style.borderColor = 'var(--success)';
            } else {
              liveBtn.textContent = '⚡ Live Mode';
              liveBtn.style.background = 'var(--surface2)';
              liveBtn.style.color = 'var(--text)';
              liveBtn.style.borderColor = 'var(--border)';
            }
          }
          
          if (message.command === 'enableRevert') {
            const revertBtn = document.getElementById('revertBtn');
            revertBtn.disabled = !message.canRevert;
            revertBtn.style.opacity = message.canRevert ? '1' : '0.4';
            revertBtn.style.cursor = message.canRevert ? 'pointer' : 'not-allowed';
          }
          
          if (message.command === 'showChangeActions') {
            const chat = document.getElementById('chat');

            const div = document.createElement('div');
            div.className = 'bubble system proposal';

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
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}
//# sourceMappingURL=extension.js.map