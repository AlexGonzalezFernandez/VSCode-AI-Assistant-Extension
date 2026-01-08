import threading
from typing import Generator
from transformers import TextIteratorStreamer
from ai.model import tokenizer, device, format_prompt, get_model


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

    def stream_refactor(self, original_code: str, user_prompt: str) -> Generator[str, None, None]:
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
            max_new_tokens=1024,
            do_sample=False,
            temperature=0.0,
            streamer=streamer,
        )

        thread = threading.Thread(target=self.model.generate, kwargs=gen_kwargs)
        thread.start()

        for new_text in streamer:
            yield new_text