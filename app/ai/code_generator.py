import os
import json
import requests
import time

class CodeGenerator:
    """
    Calls Gemini REST API (no SDK). Supports normal and streaming refactor calls.
    """
    def __init__(self, model: str = "gemini-2.0-flash-exp"):
        self.api_key = os.getenv("GEMINI_API_KEY") or "AIzaSyCIvDEaGQwINKHH9A99fnoC99XzpR1uiHs"
        if not self.api_key:
            raise ValueError("GEMINI_API_KEY is not set")

        self.model = model
        # normal endpoint
        self.url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        # streaming endpoint - note the alt=sse parameter
        self.stream_url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse&key={self.api_key}"

        self.headers = {
            "Content-Type": "application/json",
        }

    def _build_prompt(self, original_code: str, user_prompt: str) -> str:
        return (
            "You are a coding assistant. The user has provided code and a request.\n\n"
            f"Original code:\n{original_code}\n\n"
            f"User request:\n{user_prompt}\n\n"
            "CRITICAL: Return ONLY the raw code without any markdown formatting.\n"
            "Do NOT wrap the code in ```python or ``` blocks.\n"
            "Do NOT include ANY explanations or comments outside the code.\n"
            "Return the code exactly as it should appear in a code file."
        )

    def refactor(self, original_code: str, user_prompt: str) -> str:
        """Non-streaming version (kept for compatibility)."""
        prompt = self._build_prompt(original_code, user_prompt)
        payload = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {
                "temperature": 0.6,
                "maxOutputTokens": 1200,
            },
        }
        time.sleep(0.3)
        url_with_key = f"{self.url}?key={self.api_key}"
        resp = requests.post(url_with_key, headers=self.headers, json=payload, timeout=30)
        resp.raise_for_status()
        data = resp.json()
        return data["candidates"][0]["content"]["parts"][0]["text"]

    def stream_refactor(self, original_code: str, user_prompt: str):
        """
        Streaming version: yields text chunks as they come from Gemini.
        """
        prompt = self._build_prompt(original_code, user_prompt)
        payload = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {
                "temperature": 0.6,
                "maxOutputTokens": 1200,
            },
        }

        resp = requests.post(
            self.stream_url,
            headers=self.headers,
            json=payload,
            stream=True,
            timeout=60,
        )
        resp.raise_for_status()
        
        for line in resp.iter_lines(decode_unicode=True):
            if not line or line.strip() == "":
                continue
            
            # Skip "data: " prefix if present
            if line.startswith("data: "):
                line = line[6:]
            
            # Skip empty data lines
            if line.strip() == "":
                continue
                
            try:
                chunk = json.loads(line)
                
                # Extract text from the response
                if "candidates" in chunk:
                    for candidate in chunk["candidates"]:
                        if "content" in candidate and "parts" in candidate["content"]:
                            for part in candidate["content"]["parts"]:
                                if "text" in part:
                                    yield part["text"]
                                    
            except json.JSONDecodeError as e:
                # Debug: print problematic lines
                print(f"JSON decode error: {e}, line: {line[:100]}")
                continue