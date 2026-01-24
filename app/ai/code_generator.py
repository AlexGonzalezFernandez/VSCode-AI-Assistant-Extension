import threading
from typing import Generator
from transformers import TextIteratorStreamer
from .model import tokenizer, device, format_prompt, get_model


class CodeGenerator:

    def __init__(self, model_variant: str = "finetuned"):
        self.model_variant = model_variant
        self.model = get_model(model_variant)
        self.system_prompt = (
            "You are a code refactoring assistant. "
            "Respond ONLY with the final refactored code in Python."
        )

    def _build_user_message(self, original_code: str, user_prompt: str) -> str:
        return (
            f"{user_prompt}\n\n"
            f"Here is the original code:\n\n"
            f"```python\n{original_code}\n```\n"
            f"Return only the transformed code, no explanations."
        )

    def stream_refactor(
        self,
        original_code: str,
        user_prompt: str,
        max_new_tokens: int = 512,
        temperature: float = 0.0,
    ) -> Generator[str, None, None]:
        """
        Stream the generated refactored code as text chunks.
        Yields strings (partial text) coming from the TextIteratorStreamer.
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
            max_new_tokens=max_new_tokens,
            do_sample=False,
            temperature=temperature,
            streamer=streamer,
        )

        thread = threading.Thread(target=self.model.generate, kwargs=gen_kwargs)
        thread.start()

        try:
            for new_text in streamer:
                yield new_text
        except GeneratorExit:
            return

    def refactor(
        self,
        original_code: str,
        user_prompt: str,
        max_new_tokens: int = 512,
        temperature: float = 0.0,
    ) -> str:
        """
        Non-streaming helper: run generation and return the full generated text.
        """
        pieces = []
        for chunk in self.stream_refactor(original_code, user_prompt, max_new_tokens, temperature):
            pieces.append(chunk)
        return "".join(pieces)
