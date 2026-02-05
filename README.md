# Ottawa - AI Code Refactoring Extension

Ottawa is a VS Code extension that uses fine-tuned AI models to refactor and improve code based on user prompts.

## Prerequisites

- **Python 3.10+** (tested with 3.10)
- **Node.js 18+** and npm
- **VS Code 1.105.0+**
- **Git**
- (Optional) CUDA-compatible GPU for faster inference

## Project Structure

```
ottawa/
├── app/                    # Flask backend
│   ├── ai/                # AI model handlers
│   ├── routes.py          # API endpoints
│   └── templates/         # Web UI
├── model/               
│   ├── final_evaluation/  # Contains all files for the final evaluation
│   └── final_training/    # Contains all files for the final finetuning (incl. hyperparam and overfitting)
├── ottagen/               # VS Code extension
│   └── src/
│       └── extension.ts   # Extension entry point
├── requirements.txt       # Python dependencies
└── run.py                # Flask server entry point
```

---

## Installation & Setup

### 1. Clone the Repository

```bash
git clone <your-repo-url>
cd ottawa
```

### 2. Set Up Python Environment

```bash
# Create virtual environment
python -m venv ai-refactor
source ai-refactor/bin/activate  # On Windows: ai-refactor\Scripts\activate

# Install dependencies
pip install -r requirements.txt
```

### 3. Configure Hugging Face Token (Optional)

If you encounter authentication errors or rate limits, create a `.env` file in the project root:

```bash
echo "HUGGINGFACE_TOKEN=your_hf_token_here" > .env

### 4. Set Up VS Code Extension

```bash
cd ottagen
npm install
npm run build
cd ..
```

---

## Running the Extension

### Step 1: Start the Backend (Flask Server)

The backend handles AI inference requests from the extension.

```bash
# From project root, with virtual environment activated
python run.py
```

The server will run on `http://localhost:5000` by default.

**Keep this terminal running** while using the extension.

### Step 2: Launch the Extension in VS Code

1. Open the `ottagen` folder in VS Code:
   ```bash
   code ottagen/
   ```

2. Press **F5** to launch the extension in a new VS Code window (Extension Development Host).

3. In the new window, open any code file.

### Step 3: Use the Extension

1. **Select code** you want to refactor in the editor.

2. **Right-click** on the selection and choose:
   - "Adjust the selected Code with Ottagen"
   
   Or use the command palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and search for:
   - "Adjust the selected Code with Ottagen"

3. **Enter your prompt** when asked (e.g., "Add type hints", "Optimize performance", "Add error handling").

4. The extension will send your code and prompt to the backend, and display the refactored code.

---

## Workflow Summary

Every time you want to use the extension:

1. **Activate Python environment:**
   ```bash
   source ai-refactor/bin/activate
   ```

2. **Start Flask backend:**
   ```bash
   python run.py
   ```

3. **Open extension in VS Code:**
   ```bash
   code ottagen/
   ```

4. **Press F5** to launch the extension.

5. **Use the extension** in the new VS Code window.

---

## Development Mode

If you're making changes to the extension:

### Watch Mode (Auto-Recompile)

```bash
cd ottagen
npm run watch
```

This will automatically recompile TypeScript files when you save changes.

### Reload Extension

After making changes:
- In the Extension Development Host window, press `Ctrl+R` (Windows/Linux) or `Cmd+R` (Mac) to reload the extension.

---

## Troubleshooting

### Extension Not Responding

**Check if backend is running:**
```bash
# Should see "Running on http://127.0.0.1:5000"
python run.py
```

**Check VS Code Developer Tools:**
- In the Extension Development Host window: Help → Toggle Developer Tools
- Look for errors in the Console tab

### Missing Dependencies

```bash
# Python dependencies
pip install -r requirements.txt

# Node.js dependencies
cd ottagen
npm install
```

### Import Errors

Ensure you're running the backend from the project root:
```bash
python run.py
```

### Extension Not Loading in VS Code

1. Rebuild the extension:
   ```bash
   cd ottagen
   npm run build
   ```

2. Restart VS Code and press F5 again.

3. Check that `ottagen/out/extension.js` exists after building.

### Hugging Face Authentication Issues

```bash
# Re-login via CLI
huggingface-cli login

# Or ensure .env file has valid token
cat .env
# Should show: HUGGINGFACE_TOKEN=hf_xxxxx
```

### Slow Inference

The extension uses the `jonathanyly/qwen2-bpc_new_2_last_final_model` model (fine-tuned Qwen 2.5 0.5B):
- **CPU:** Inference takes 5-30 seconds per request
- **GPU:** Much faster (1-5 seconds)

If too slow, you can modify `app/ai/code_generator.py` to use a smaller model or reduce `max_new_tokens`.

---

## Configuration

### Backend Settings

Edit `app/ai/code_generator.py` to change:
- Model ID (currently `jonathanyly/qwen2-bpc_new_2_last_final_model`)
- Generation parameters (temperature, max_tokens)
- Server port (default: 5000)

### Extension Settings

Edit `ottagen/package.json` to modify:
- Command names and titles
- Keyboard shortcuts
- Context menu placement

---

## Tech Stack

- **Backend:** Flask, PyTorch, Transformers
- **Extension:** TypeScript, VS Code Extension API
- **Model:** Fine-tuned Qwen 2.5 (0.5B) from `jonathanyly/qwen2-bpc_new_2_last_final_model`

---

[Add contributors here]