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
        // create webview panel
        const panel = vscode.window.createWebviewPanel('ottagenChat', 'Ottagen Chat', vscode.ViewColumn.Beside, {
            enableScripts: true
        });
        panel.webview.html = getWebviewContent(selectedText);
        // Webview -> Extension
        panel.webview.onDidReceiveMessage(async (message) => {
            switch (message.command) {
                case 'send': {
                    const userMsg = message.text ?? '';
                    // stream into the SAME editor
                    if (!originalEditor.document.isClosed) {
                        await streamIntoEditor(originalEditor, selectionRange, 'print("Ottawa")');
                    }
                    // send feedback back to webview so it shows in chat
                    panel.webview.postMessage({
                        command: 'reply',
                        text: `Streamed print("Ottawa") into your selection.`
                    });
                    // (removed the vscode.window.showInformationMessage popup)
                    return;
                }
            }
        }, undefined, context.subscriptions);
    });
    context.subscriptions.push(disposable);
}
function deactivate() { }
/**
 * Deletes the selected range and types the given text character-by-character.
 */
async function streamIntoEditor(editor, range, text) {
    // 1. delete the original selection first
    await editor.edit(editBuilder => {
        editBuilder.delete(range);
    });
    // current position where we type
    let pos = range.start;
    for (const ch of text) {
        await editor.edit(editBuilder => {
            editBuilder.insert(pos, ch);
        });
        // move position forward
        pos = advancePosition(editor.document, pos, ch);
        // small delay to make it look like streaming/typing
        await delay(70);
    }
}
function advancePosition(doc, pos, ch) {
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
        gap: 10px;
        padding: 0 16px;
        border-bottom: 1px solid rgba(148,163,184,0.05);
        background: linear-gradient(90deg, rgba(15,23,42,0.4), rgba(15,23,42,0));
      }
      .titlebar .badge {
        background: rgba(148,163,184,0.1);
        border: 1px solid rgba(148,163,184,0.08);
        border-radius: 9999px;
        padding: 4px 10px;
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
      code {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
      }
      .inputs {
        padding: 10px 14px 12px;
        border-top: 1px solid rgba(148,163,184,0.05);
        background: rgba(15,23,42,0.35);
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
        <strong>Ottagen Chat</strong>
        <span class="badge">Selected code attached</span>
      </div>
      <div class="chat" id="chat">
        <div class="bubble system">
          Selected code:<br/>
          <code style="opacity:.7; font-size:0.7rem; display:inline-block; margin-top:4px;">${escapeHtml(selectedText).slice(0, 280) || '— no selection —'}</code>
        </div>
        <div class="bubble system">
          Type anything and I will stream <code>print("Ottawa")</code> into your editor.
        </div>
      </div>
      <div class="inputs">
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
        // show user message in UI
        addBubble(val, 'user');
        vscode.postMessage({ command: 'send', text: val });
        input.value = '';
      });

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          sendBtn.click();
        }
      });

      // extension -> webview
      window.addEventListener('message', event => {
        const message = event.data;
        if (message.command === 'reply') {
          addBubble(message.text, 'system');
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