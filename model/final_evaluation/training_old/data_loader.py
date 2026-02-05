# model/src/data_loader.py
from datasets import load_dataset
import re
SYSTEM_PROMPT = (
         "You are a code refactoring assistant. "
            "Respond ONLY with the final refactored code in Python."
    )
def clean_assistant(text):
    if text is None:
        return ""
    if not isinstance(text, str):
        text = str(text)
    text = text.strip().replace("<|endoftext|>", "").strip()
    # remove fenced markdown blocks if present
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z0-9_-]*\n?", "", text)
        text = re.sub(r"\n?```$", "", text)
        text = text.strip()
    # remove stray "python" tag line
    if text:
        lines = text.splitlines()
        if lines[0].strip().lower() in {"python", "py"} and len(lines) > 1:
            text = "\n".join(lines[1:]).lstrip()
            
    return text.strip()
class CodeDatasetHandler:
    def __init__(self, dataset_name):
        self.dataset_name = dataset_name
        
    
    @staticmethod
    def formatting_func(example):
        # 1. Prepare parts
        user_prompt = (example.get("instruction") or "").strip()
        original_code = (example.get("input") or "").strip()
        output = clean_assistant(example.get("output"))

        # 2. Build the System Segment
        # We use the 'dual-purpose' prompt we discussed
        system_segment = f"<|im_start|>system\n{SYSTEM_PROMPT}<|im_end|>\n"

        # 3. Build the User Segment
        if original_code:
            user_content = (
                f"{user_prompt}\n\n"
                f"Here is the original code:\n\n"
                f"```python\n{original_code}\n```\n"
                f"Return only the transformed code, no explanations."
            )
        else:
            user_content = user_prompt

        user_segment = f"<|im_start|>user\n{user_content}<|im_end|>\n"

        # 4. Build the Assistant Segment (The Answer)
        assistant_segment = f"<|im_start|>assistant\n{output}<|im_end|>"

        # 5. Join them into one "unmasked" block
        full_text = system_segment + user_segment + assistant_segment

        return full_text

    def load_and_prepare(self):
        """Loads dataset and returns the training split."""
        print(f"Loading dataset: {self.dataset_name}...")
        dataset = load_dataset("alex2110/CodeAlpaca-20k-split")
        return dataset["train"]