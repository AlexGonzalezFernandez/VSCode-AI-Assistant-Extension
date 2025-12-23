import os
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer
from peft import PeftModel

# Prevent accidental bitsandbytes init on macOS (best fix: uninstall bitsandbytes)
os.environ.setdefault("BITSANDBYTES_NOWELCOME", "1")

ADAPTER_NAME = "jonathanyly/qwen2-bpc"
BASE_NAME = "Qwen/Qwen2.5-0.5B-Instruct"

if torch.backends.mps.is_available():
    device = "mps"
elif torch.cuda.is_available():
    device = "cuda"
else:
    device = "cpu"

print(f"[LLM] Using device: {device}")

tokenizer = AutoTokenizer.from_pretrained(
    BASE_NAME,
    trust_remote_code=True,
    use_fast=True,
)
tokenizer.pad_token = tokenizer.eos_token
tokenizer.padding_side = "right"

dtype = torch.float16 if device != "cpu" else torch.float32

# IMPORTANT:
# Load TWO separate base models so "base" is truly base, and "finetuned" is base+adapter.
# If you wrap the same base_model with PEFT, the underlying model can effectively be shared,
# causing base vs finetuned to look identical.
base_model = AutoModelForCausalLM.from_pretrained(
    BASE_NAME,
    torch_dtype=dtype,
    low_cpu_mem_usage=True,
    trust_remote_code=True,
).to(device)
base_model.eval()

ft_base_model = AutoModelForCausalLM.from_pretrained(
    BASE_NAME,
    torch_dtype=dtype,
    low_cpu_mem_usage=True,
    trust_remote_code=True,
).to(device)
ft_base_model.eval()

finetuned_model = PeftModel.from_pretrained(ft_base_model, ADAPTER_NAME).to(device)
finetuned_model.eval()

def get_model(variant: str):
    v = (variant or "finetuned").strip().lower()
    if v == "base":
        return base_model
    if v == "finetuned":
        return finetuned_model
    raise ValueError("variant must be 'base' or 'finetuned'")
#
def format_prompt(system: str, user: str) -> str:
    return (
        f"<|im_start|>system\n{system}<|im_end|>\n"
        f"<|im_start|>user\n{user}<|im_end|>\n"
        f"<|im_start|>assistant\n"
    )