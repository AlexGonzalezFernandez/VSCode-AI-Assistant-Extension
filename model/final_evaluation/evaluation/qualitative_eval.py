import os
import random
import json
import torch
from datetime import datetime
from datasets import load_dataset
from transformers import AutoTokenizer, AutoModelForCausalLM
from peft import PeftModel

# =========================
# CONFIG
# =========================
BASE_MODEL_ID = "Qwen/Qwen2.5-0.5B-Instruct"
ADAPTER_REPO_ID = "jonathanyly/qwen2-bpc_new_2_last_final_model"
EVAL_JSONL_PATH = "model/src/evaluation/holdout_manual_check_formatted.jsonl"
MAX_SEQ_LENGTH = 2048

NUM_SAMPLES = 20
MAX_NEW_TOKENS = 1024
TEMPERATURE = 0.1
TOP_P = 0.95

SAVE_DIR = "manual_eval_outputs"
os.makedirs(SAVE_DIR, exist_ok=True)

# Make filename unique per run
RUN_ID = datetime.now().strftime("%Y%m%d_%H%M%S")
OUT_JSONL_PATH = os.path.join(SAVE_DIR, f"qual_eval_{RUN_ID}.jsonl")
OUT_JSON_PATH  = os.path.join(SAVE_DIR, f"qual_eval_{RUN_ID}.json")

device = "cuda" if torch.cuda.is_available() else "cpu"
dtype = torch.float16 if device == "cuda" else torch.float32

# =========================
# LOAD BASE TOKENIZER + MODEL (Transformers)
# =========================
tokenizer = AutoTokenizer.from_pretrained(
    BASE_MODEL_ID,
    trust_remote_code=True,
)

if tokenizer.pad_token is None:
    tokenizer.pad_token = tokenizer.eos_token

model = AutoModelForCausalLM.from_pretrained(
    BASE_MODEL_ID,
    torch_dtype=dtype,
    device_map="auto" if device == "cuda" else None,
    trust_remote_code=True,
)

tokenizer.model_max_length = MAX_SEQ_LENGTH

# =========================
# LOAD LoRA ADAPTER FROM HF
# =========================
model = PeftModel.from_pretrained(model, ADAPTER_REPO_ID)
model.eval()

# =========================
# LOAD JSONL DATASET (formatted)
# =========================
eval_ds = load_dataset("json", data_files=EVAL_JSONL_PATH, split="train")
print("Loaded eval samples:", len(eval_ds))
print("Columns:", eval_ds.column_names)

# =========================
# HELPERS
# =========================
ASSIST_MARKER = "<|im_start|>assistant\n"
END_MARKER = "<|im_end|>"

def extract_prompt_and_gt(text: str):
    if ASSIST_MARKER not in text:
        return text, ""
    before, after = text.split(ASSIST_MARKER, 1)
    prompt = before + ASSIST_MARKER
    gt = after.split(END_MARKER, 1)[0].strip() if END_MARKER in after else after.strip()
    return prompt, gt

def extract_user_part(prompt: str):
    try:
        return prompt.split("<|im_start|>user\n", 1)[1].split(END_MARKER, 1)[0]
    except Exception:
        return ""

def generate_from_prompt(prompt: str):
    inputs = tokenizer(
        prompt,
        return_tensors="pt",
        truncation=True,
        max_length=MAX_SEQ_LENGTH,
    )
    inputs = {k: v.to(model.device) for k, v in inputs.items()}

    with torch.no_grad():
        out_ids = model.generate(
            **inputs,
            max_new_tokens=MAX_NEW_TOKENS,
            do_sample=True,
            temperature=TEMPERATURE,
            top_p=TOP_P,
            repetition_penalty=1.05,
            pad_token_id=tokenizer.pad_token_id,
            eos_token_id=tokenizer.eos_token_id,
        )

    new_tokens = out_ids[0][inputs["input_ids"].shape[-1]:]
    pred = tokenizer.decode(new_tokens, skip_special_tokens=True)

    if END_MARKER in pred:
        pred = pred.split(END_MARKER, 1)[0]

    return pred.strip()

def append_jsonl(path: str, obj: dict):
    with open(path, "a", encoding="utf-8") as f:
        f.write(json.dumps(obj, ensure_ascii=False) + "\n")

# =========================
# QUALITATIVE EVAL + SAVE
# =========================
def run_qualitative_eval_and_save(dataset, num_samples=20, seed=55):
    rng = random.Random(seed)
    n = min(num_samples, len(dataset))
    indices = rng.sample(range(len(dataset)), n)

    all_results = []
    print(f"\n🚀 Qualitative evaluation on {n} random samples from: {EVAL_JSONL_PATH}")
    print(f"📝 Writing JSONL live to: {OUT_JSONL_PATH}")

    # Initialize JSONL (overwrite if exists)
    if os.path.exists(OUT_JSONL_PATH):
        os.remove(OUT_JSONL_PATH)

    for i, idx in enumerate(indices, start=1):
        row = dataset[idx]
        text = row.get("text", "")
        prompt, gt = extract_prompt_and_gt(text)
        user_part = extract_user_part(prompt)
        pred = generate_from_prompt(prompt)

        record = {
            "run_id": RUN_ID,
            "sample_num": i,
            "dataset_index": idx,
            "base_model": BASE_MODEL_ID,
            "adapter_repo": ADAPTER_REPO_ID,
            "generation": {
                "max_new_tokens": MAX_NEW_TOKENS,
                "temperature": TEMPERATURE,
                "top_p": TOP_P,
            },
            "prompt": prompt,
            "user_prompt": user_part,
            "prediction": pred,
            "ground_truth": gt,
        }

        # Save each item immediately (so you keep results even if run stops)
        append_jsonl(OUT_JSONL_PATH, record)
        all_results.append(record)

        # Print to console
        print("\n" + "=" * 100)
        print(f"SAMPLE {i}/{n} | idx={idx}")
        print("=" * 100)
        print("\n[USER PROMPT]\n", user_part)
        print("\n" + "-" * 50)
        print("[MODEL OUTPUT]\n", pred)
        print("\n" + "-" * 50)
        print("[EXPECTED (GT)]\n", gt)

        if i % 10 == 0:
            cont = input("\nContinue? (y/n): ").strip().lower()
            if cont == "n":
                break

    # Also write a single JSON (easy to open in tools)
    with open(OUT_JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(all_results, f, ensure_ascii=False, indent=2)

    print("\n✅ Saved:")
    print(" - JSONL (streaming):", OUT_JSONL_PATH)
    print(" - JSON  (full list):", OUT_JSON_PATH)

run_qualitative_eval_and_save(eval_ds, num_samples=NUM_SAMPLES, seed=3407)
