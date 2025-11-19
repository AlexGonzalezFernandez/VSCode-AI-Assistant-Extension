## 1. Introduction: The Problem We Solve (1 Minute)

| Point | Script (Focus on 'Why we did this') |
| :--- | :--- |
| **Project Identity** | We've built **Ottagen**, a Visual Studio Code extension for AI-powered, user-directed code refactoring. |
| **The Pivot** | Our original idea was simple: an auto-formatter/cleaner. However, we realized that market is saturated. We pivoted to solve a more valuable problem: **custom code transformation**. We now allow the user to select any code block and give the LLM specific, complex instructions—like "add logging," "convert to async," or "refactor this class." |
| **Core Feature** | The entire system is built around the VS Code right-click action: select code, provide a prompt, and get a tailored solution. |

---

## 2. The Architecture: Performance and Safety (2 Minutes)

| Point | Script (Focus on 'The critical engineering decisions') |
| :--- | :--- |
| **Client-Server Split** | The most critical engineering decision was the **Decoupled Client-Server Architecture**. Our Client is the **VS Code Extension (TypeScript)**; our Server is a **Python/Flask** application. |
| **Why Python? (The Why)** | We had to use Python for the heavy lifting (LLM inference), but we couldn't run it inside VS Code. The Flask server isolates the computational load, preventing the LLM from crashing or slowing down the developer's editor. |
| **Real-Time Streaming** | To make it feel fast, we implemented **real-time streaming** (`/generate-stream`). The Python backend runs the model in a **separate thread** and sends the output chunk by chunk, so the user sees the code appear instantly. |
| **Safety First** | We prioritize safety. We maintain a **`changeHistory` array** in the extension (`extension.ts`) for every suggestion. The user gets a visual prompt with explicit **Accept** or **Reject** buttons, ensuring they have the final say and can instantly undo any AI error. |

---

## 3. Technology and Key Patterns (1.5 Minutes)

| Point | Script (Focus on 'Technical deep dive') |
| :--- | :--- |
| **Technology Stack** | Our stack uses **TypeScript** for the front-end and **Python/Flask** for the back-end, powered by the **Qwen2-1.5B-Instruct LLM** and **PyTorch/Transformers**. |
| **The Adapter Pattern** | We used the **Adapter Pattern** in `model.py` to abstract the AI core. This module handles all the complex stuff: device management (e.g., detecting and using CUDA or MPS) and the specific prompt formatting required by Qwen2. This means if we switch to a different LLM (like Llama), we only change `model.py`. |
| **The Strategy Pattern** | The backend uses the **Strategy Pattern** in `routes.py`, offering two distinct routes (`/generate` for non-streaming previews and `/generate-stream` for direct streaming) \cite{uploaded:routes.py}. |

---

## 4. Conclusion (0.5 Minute)

| Point | Script (Focus on 'Summary and Next Steps') |
| :--- | :--- |
| **Summary** | Ottagen provides a powerful, fast, and safe way to use LLMs directly in the editor, built on a robust, separated architecture. |
| **Next Steps** | We are looking forward to expanding this to multi-file refactoring and integrating more advanced prompting techniques. |