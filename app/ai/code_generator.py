import threading
from typing import Generator

import torch
from transformers import TextIteratorStreamer

from .model import model, tokenizer, device, format_prompt


class CodeGenerator:
    def __init__(self):
        # System prompt for refactoring
        self.system_prompt = (
            "You are a code refactoring assistant. "
            "Respond ONLY with the final refactored code in Python."
        )

    def _build_user_message(self, original_code: str, user_prompt: str) -> str:
        """
        Combine user instructions and original code into one 'user' message.
        """
        return (
            f"{user_prompt}\n\n"
            f"Here is the original code:\n\n"
            f"```python\n{original_code}\n```"
            f"```DO NOT ADD AN EXPLANATION JUST THE CODE```"
        )

    def refactor(self, original_code: str, user_prompt: str) -> str:
        """
        Non-streaming refactor: returns the full refactored code as a string.
        """
        user_message = self._build_user_message(original_code, user_prompt)
        prompt = format_prompt(self.system_prompt, user_message)

        inputs = tokenizer(prompt, return_tensors="pt")
        inputs = {k: v.to(device) for k, v in inputs.items()}

        with torch.no_grad():
            output_ids = model.generate(
                **inputs,
                max_new_tokens=512,
            )

        # Cut off the prompt and decode only the new tokens
        generated_ids = output_ids[0][inputs["input_ids"].shape[1]:]
        text = tokenizer.decode(generated_ids, skip_special_tokens=True)

        return text.strip()

    def stream_refactor(
        self, original_code: str, user_prompt: str
    ) -> Generator[str, None, None]:
        """
        Streaming refactor: yields chunks of text as they are generated.
        """
        user_message = self._build_user_message(original_code, user_prompt)
        prompt = format_prompt(self.system_prompt, user_message)

        inputs = tokenizer(prompt, return_tensors="pt")
        inputs = {k: v.to(device) for k, v in inputs.items()}

        streamer = TextIteratorStreamer(
            tokenizer,
            skip_prompt=True,
            skip_special_tokens=True,
        )

        gen_kwargs = dict(
            **inputs,
            max_new_tokens=512,
            streamer=streamer,
        )

        # Run generation in a background thread and stream tokens
        thread = threading.Thread(target=model.generate, kwargs=gen_kwargs)
        thread.start()

        for new_text in streamer:
            # You could also format this as SSE if you like
            yield new_text