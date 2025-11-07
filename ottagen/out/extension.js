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
        // highlight (pre-change)
        const selectionDecoration = vscode.window.createTextEditorDecorationType({
            backgroundColor: 'rgba(56, 189, 248, 0.15)',
            border: '1px solid rgba(56, 189, 248, 0.4)',
            borderRadius: '4px'
        });
        originalEditor.setDecorations(selectionDecoration, [selectionRange]);
        context.subscriptions.push(selectionDecoration);
        // decoration for changed code (post-change)
        const changedDecoration = vscode.window.createTextEditorDecorationType({
            backgroundColor: 'rgba(34, 197, 94, 0.15)',
            border: '1px solid rgba(34, 197, 94, 0.5)',
            borderRadius: '4px'
        });
        context.subscriptions.push(changedDecoration);
        // create webview panel
        const panel = vscode.window.createWebviewPanel('ottagenChat', 'Ottagen Chat', vscode.ViewColumn.Beside, {
            enableScripts: true
        });
        panel.webview.html = getWebviewContent(selectedText);
        // tell the webview what language we are in
        panel.webview.postMessage({
            command: 'setLang',
            lang: languageId
        });
        // when the panel is closed -> clear highlight
        panel.onDidDispose(() => {
            if (!originalEditor.document.isClosed) {
                originalEditor.setDecorations(selectionDecoration, []);
                originalEditor.setDecorations(changedDecoration, []);
            }
        });
        // Webview -> Extension
        panel.webview.onDidReceiveMessage(async (message) => {
            switch (message.command) {
                // main chat input
                case 'send': {
                    const userMsg = (message.text ?? '').trim();
                    // 1) "explain" mode – don't overwrite, just add a comment above + chat reply
                    if (userMsg.toLowerCase().includes('explain')) {
                        if (!originalEditor.document.isClosed) {
                            const insertPos = selectionRange.start.with(undefined, 0);
                            await originalEditor.edit(editBuilder => {
                                editBuilder.insert(insertPos, '# Explanation: this code prints "Ottawa"\n');
                            });
                            // mark the inserted line as changed
                            const explainRange = new vscode.Range(insertPos, insertPos.translate(1, 0));
                            originalEditor.setDecorations(changedDecoration, [explainRange]);
                        }
                        panel.webview.postMessage({
                            command: 'reply',
                            text: 'Explanation: This snippet simply outputs "Ottawa" to the console.'
                        });
                        return;
                    }
                    // 2) normal mode – two-phase streaming
                    if (!originalEditor.document.isClosed) {
                        // phase 1: comment (we get back the range we wrote)
                        const phase1Range = await streamIntoEditor(originalEditor, selectionRange, '# generated by Ottagen\n');
                        // phase 2: code right after phase 1
                        const afterCommentPos = phase1Range.end;
                        const phase2Range = await streamAtPosition(originalEditor, afterCommentPos, 'print("Ottawa")');
                        // mark the whole changed region green
                        const fullChangedRange = new vscode.Range(phase1Range.start, phase2Range.end);
                        originalEditor.setDecorations(changedDecoration, [fullChangedRange]);
                    }
                    panel.webview.postMessage({
                        command: 'reply',
                        text: 'Streamed generated snippet into your selection.'
                    });
                    return;
                }
                // quick action buttons
                case 'insertSnippet': {
                    const snippet = message.text ?? '';
                    if (!originalEditor.document.isClosed) {
                        const changedRange = await streamIntoEditor(originalEditor, selectionRange, snippet);
                        originalEditor.setDecorations(changedDecoration, [changedRange]);
                    }
                    panel.webview.postMessage({
                        command: 'reply',
                        text: 'Inserted quick action snippet.'
                    });
                    return;
                }
                // user clicked "apply" on a proposed change
                case 'applyProposal': {
                    const proposal = message.text ?? 'print("Ottawa")';
                    if (!originalEditor.document.isClosed) {
                        const changedRange = await streamIntoEditor(originalEditor, selectionRange, proposal);
                        originalEditor.setDecorations(changedDecoration, [changedRange]);
                    }
                    panel.webview.postMessage({
                        command: 'reply',
                        text: 'Applied proposal to editor.'
                    });
                    return;
                }
                // user clicked "discard" on a proposed change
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
 * Deletes the selected range and types the given text character-by-character.
 * Returns the range of the text it wrote so we can decorate it.
 */
async function streamIntoEditor(editor, range, text) {
    // delete the original selection first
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
        await delay(50);
    }
    return new vscode.Range(start, pos);
}
/**
 * Streams text starting at a given position (used for phase 2).
 * Returns the range written.
 */
async function streamAtPosition(editor, startPos, text) {
    let pos = startPos;
    const start = startPos;
    for (const ch of text) {
        await editor.edit(editBuilder => {
            editBuilder.insert(pos, ch);
        });
        pos = advancePosition(pos, ch);
        await delay(50);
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
function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
function getWebviewContent(selectedText) {
    return /* html */ `
  <!DOCTYPE html>
  <html lang="en">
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
        --bg: #0f172a;
        --surface: #111827;
        --border: rgba(148,163,184,0.15);
        --text: #e2e8f0;
        --muted: #94a3b8;
        --accent: #38bdf8;
      }
      * { box-sizing: border-box; }
      html, body { height: 100%; }
      body {
        margin: 0;
        background: radial-gradient(circle at top, rgba(56,189,248,0.05), #0f172a 40%);
        font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        color: var(--text);
      }
      .container {
        height: 100%;
        display: flex;
        flex-direction: column;
      }
      .titlebar {
        height: 44px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 0 16px;
        border-bottom: 1px solid rgba(148,163,184,0.05);
        background: linear-gradient(90deg, rgba(15,23,42,0.4), rgba(15,23,42,0));
      }
      .title-left {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .badge {
        background: rgba(148,163,184,0.1);
        border: 1px solid rgba(148,163,184,0.08);
        border-radius: 9999px;
        padding: 4px 10px;
        font-size: 0.65rem;
        color: var(--muted);
        white-space: nowrap;
      }
      .lang-label {
        font-size: 0.65rem;
        color: var(--muted);
      }
      .chat {
        flex: 1;
        padding: 14px 16px 8px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        overflow-y: auto;
      }
      .bubble {
        max-width: 70%;
        padding: 8px 12px 9px;
        border-radius: 14px;
        font-size: 0.78rem;
        line-height: 1.25rem;
      }
      .bubble.system {
        background: rgba(15,23,42,0.22);
        border: 1px solid rgba(148,163,184,0.06);
      }
      .bubble.user {
        background: rgba(56,189,248,0.16);
        border: 1px solid rgba(56,189,248,0.35);
        margin-left: auto;
      }
      .proposal {
        background: rgba(252, 211, 77, 0.12);
        border: 1px solid rgba(252, 211, 77, 0.4);
      }
      .inputs {
        padding: 10px 14px 12px;
        border-top: 1px solid rgba(148,163,184,0.05);
        background: rgba(15,23,42,0.35);
      }
      .qa-row {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
        margin-bottom: 8px;
      }
      .qa {
        background: rgba(15,23,42,0.6);
        border: 1px solid rgba(148,163,184,0.25);
        border-radius: 9999px;
        padding: 3px 10px 4px;
        font-size: 0.65rem;
        color: var(--text);
        cursor: pointer;
      }
      .qa:hover {
        border-color: rgba(56,189,248,0.7);
      }
      .input-row {
        display: flex;
        gap: 8px;
      }
      .input-row input {
        flex: 1;
        background: rgba(15,23,42,0.5);
        border: 1px solid rgba(148,163,184,0.22);
        border-radius: 10px;
        padding: 7px 10px;
        color: var(--text);
        font-size: 0.78rem;
        outline: none;
      }
      .input-row input:focus {
        border-color: rgba(56,189,248,0.8);
      }
      .input-row button {
        background: var(--accent);
        border: none;
        border-radius: 10px;
        padding: 0 14px;
        color: #0f172a;
        font-weight: 600;
        font-size: 0.72rem;
        cursor: pointer;
        transition: transform 0.05s ease-out;
      }
      .input-row button:active {
        transform: scale(0.97);
      }
      .small {
        font-size: 0.65rem;
        color: var(--muted);
        margin-top: 4px;
      }
      .proposal-actions {
        display: flex;
        gap: 6px;
        margin-top: 6px;
      }
      .btn-outline {
        background: transparent;
        border: 1px solid rgba(148,163,184,0.4);
        border-radius: 6px;
        padding: 2px 8px 3px;
        font-size: 0.65rem;
        color: var(--text);
        cursor: pointer;
      }
      ::-webkit-scrollbar { width: 4px; }
      ::-webkit-scrollbar-thumb {
        background: rgba(148,163,184,0.18);
        border-radius: 99px;
      }
    </style>
  </head>
  <body>
    <div class="container">
      <div class="titlebar">
        <div class="title-left">
          <strong>Ottagen Chat</strong>
          <span class="badge">Selected code attached</span>
        </div>
        <div class="lang-label" id="langLabel">Unknown file</div>
      </div>
      <div class="chat" id="chat">
        <div class="bubble system">
          Selected code:<br/>
          <code style="opacity:.7; font-size:0.7rem; display:inline-block; margin-top:4px;">${escapeHtml(selectedText).slice(0, 280) || '— no selection —'}</code>
        </div>
        <div class="bubble system">
          Tip: type <code>explain</code> and I will insert an explanation comment above your code. Otherwise I will stream a snippet into your editor.
        </div>
      </div>
      <div class="inputs">
        <div class="small" style="margin-bottom:6px;">Quick actions:</div>
        <div class="qa-row">
          <button class="qa" data-snippet='print("Ottawa")'>Print</button>
          <button class="qa" data-snippet='# TODO: implement'>TODO</button>
          <button class="qa" data-snippet='def helper():\n    pass'>Helper (py)</button>
          <button class="qa" data-snippet='// log\\nconsole.log("Ottawa");'>Log (js)</button>
        </div>
        <div class="input-row">
          <input id="msgInput" type="text" placeholder="Your message..." />
          <button id="sendBtn">Send</button>
        </div>
        <div class="small">No VS Code popup, just editor changes.</div>
      </div>
    </div>

    <script>
      const vscode = acquireVsCodeApi();
      const input = document.getElementById('msgInput');
      const sendBtn = document.getElementById('sendBtn');
      const chat = document.getElementById('chat');
      const langLabel = document.getElementById('langLabel');

      function addBubble(text, from='user') {
        const div = document.createElement('div');
        div.className = 'bubble ' + from;
        div.textContent = text;
        chat.appendChild(div);
        chat.scrollTop = chat.scrollHeight;
      }

      sendBtn.addEventListener('click', () => {
        const val = input.value.trim();
        if (!val) return;
        addBubble(val, 'user');
        vscode.postMessage({ command: 'send', text: val });
        input.value = '';
      });

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          sendBtn.click();
        }
      });

      // quick actions
      document.querySelectorAll('.qa').forEach(btn => {
        btn.addEventListener('click', () => {
          const snippet = btn.getAttribute('data-snippet') || '';
          addBubble('Insert: ' + snippet, 'user');
          vscode.postMessage({ command: 'insertSnippet', text: snippet });
        });
      });

      // extension -> webview
      window.addEventListener('message', event => {
        const message = event.data;
        if (message.command === 'reply') {
          addBubble(message.text, 'system');
        }
        if (message.command === 'setLang') {
          langLabel.textContent = 'Working on: ' + message.lang;
        }
        if (message.command === 'showProposal') {
          const div = document.createElement('div');
          div.className = 'bubble system proposal';
          div.innerText = 'Proposed change:\\n' + message.text;

          const actions = document.createElement('div');
          actions.className = 'proposal-actions';

          const applyBtn = document.createElement('button');
          applyBtn.className = 'btn-outline';
          applyBtn.textContent = 'Apply';
          applyBtn.addEventListener('click', () => {
            vscode.postMessage({ command: 'applyProposal', text: message.text });
            div.remove();
          });

          const discardBtn = document.createElement('button');
          discardBtn.className = 'btn-outline';
          discardBtn.textContent = 'Discard';
          discardBtn.addEventListener('click', () => {
            vscode.postMessage({ command: 'discardProposal' });
            div.remove();
          });

          actions.appendChild(applyBtn);
          actions.appendChild(discardBtn);
          div.appendChild(actions);

          chat.appendChild(div);
          chat.scrollTop = chat.scrollHeight;
        }
      });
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