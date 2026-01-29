import json
import ast
import torch
from collections import defaultdict
from transformers import AutoTokenizer, AutoModelForCausalLM
from peft import PeftModel
from manual_tests import TASK_TESTS
from tester import run_unit_tests
import re

# =========================
# CONFIG
# =========================
BASE_MODEL_ID = "Qwen/Qwen2.5-0.5B-Instruct"
ADAPTER_REPO_ID = "jonathanyly/qwen2-bpc_new_2_last_final_model"
JSONL_PATH = "holdout_manual_30.jsonl"

SELECTED_INDICES = SELECTED_INDICES = list(TASK_TESTS.keys())

MAX_SEQ_LENGTH = 2048
MAX_NEW_TOKENS = 256

SYSTEM_PROMPT = "You are a helpful Python programming assistant."
NUM_SAMPLES = 1
TEMPERATURES = [0.2]

OUT_JSON = "full_benchmark_results.json"

device = "cuda" if torch.cuda.is_available() else "cpu"
dtype = torch.float16 if device == "cuda" else torch.float32

# =========================
# MARKERS
# =========================
USER_START = "<|im_start|>user"
END_MARKER = "<|im_end|>"

# =========================
# PARSING
# =========================
def extract_user_prompt(text: str) -> str:
    if USER_START not in text:
        raise ValueError("Missing user block")
    user_part = text.split(USER_START, 1)[1]
    return user_part.split(END_MARKER, 1)[0].strip()


def build_model_input(user_prompt: str) -> str:
    return (
        f"<|im_start|>system\n{SYSTEM_PROMPT}<|im_end|>\n"
        f"<|im_start|>user\n{user_prompt}<|im_end|>\n"
        f"<|im_start|>assistant\n"
    )

# =========================
# CHECKS
# =========================
def check_syntax(code: str) -> bool:
    """Checks if the code is syntactically valid."""
    if not code.strip():
        return False
    try:
        ast.parse(code)
        return True
    except SyntaxError as e:
        return False


def check_runtime(code: str) -> bool:
    """Executes the code in an isolated scope to catch runtime exceptions."""
    if not code.strip():
        return False
    
    # Use a fresh dictionary for global/local scope to prevent leakage
    exec_globals = {"__builtins__": __builtins__}
    try:
        exec(code, exec_globals)
        return True
    except Exception as e:
        # Returns the type of error (NameError, TypeError, etc.) and the message
        return False

# =========================
# LOAD MODELS
# =========================
device = "cuda" if torch.cuda.is_available() else "cpu"
print(f"Targeting device: {device.upper()}")
print("Loading tokenizer.")
tokenizer = AutoTokenizer.from_pretrained(BASE_MODEL_ID, trust_remote_code=True)
if tokenizer.pad_token is None:
    tokenizer.pad_token = tokenizer.eos_token
tokenizer.model_max_length = MAX_SEQ_LENGTH
print("Loading base model.")
base_model = AutoModelForCausalLM.from_pretrained(
    BASE_MODEL_ID,
    torch_dtype=dtype,
    device_map={"": device},
    trust_remote_code=True,
).eval()
print("Loading fine-tuned model.")
ft_model = PeftModel.from_pretrained(
    base_model, ADAPTER_REPO_ID
).eval()
# ADD THESE LINES HERE:
print("-" * 30)
print(f"✅ Base Model is on: {base_model.device}")
print(f"✅ Fine-tuned Model is on: {ft_model.device}")
print(f"✅ Using Dtype: {ft_model.dtype}")
print("-" * 30)

# =========================
# LOAD TASKS
# =========================
tasks = {}
with open(JSONL_PATH, "r", encoding="utf-8") as f:
    for i, line in enumerate(f, 1):
        if i in SELECTED_INDICES:
            row = json.loads(line)
            tasks[i] = extract_user_prompt(row["text"])

print(f"✔ Loaded {len(tasks)} tasks: {sorted(tasks.keys())}")

# =========================
# GENERATION
# =========================
def generate_batched(model, prompt: str, temperature: float, num_samples: int) -> str:
    inputs = tokenizer(
        [prompt] * num_samples,
        return_tensors="pt",
        truncation=True,
        padding=True,
        max_length=MAX_SEQ_LENGTH,
    ).to(model.device)

    with torch.no_grad():
        out = model.generate(
            **inputs,
            max_new_tokens=MAX_NEW_TOKENS,
            do_sample=(temperature > 0.0),
            temperature=temperature if temperature > 0.0 else None,
            pad_token_id=tokenizer.pad_token_id,
            eos_token_id=tokenizer.eos_token_id,
        )

    responses = []
    input_len = inputs["input_ids"].shape[-1]
    for i in range(num_samples):
        decoded = tokenizer.decode(out[i][input_len:], skip_special_tokens=True)
        if END_MARKER in decoded:
            decoded = decoded.split(END_MARKER, 1)[0]
        responses.append(decoded.strip())
        
    return responses
# =========================
# FUNCTION EXTRACTION
# =========================
def extract_raw_code(text: str) -> str:
    """
    Extracts Python code from raw LLM output.
    
    Handles:
    - ```python ... ```
    - ``` ... ```
    - ''' ... '''
    - Leading/trailing non-code text
    """

    if not text or not text.strip():
        return ""

    text = text.strip()

    # 1. Try fenced code blocks first (```python ... ```)
    fence_match = re.search(
        r"```(?:python)?\s*(.*?)```",
        text,
        re.DOTALL | re.IGNORECASE,
    )
    if fence_match:
        return fence_match.group(1).strip()

    # 2. Try triple-quoted blocks (''' ... ''' or """ ... """)
    triple_match = re.search(
        r"(?:'''|\"\"\")\s*(.*?)\s*(?:'''|\"\"\")",
        text,
        re.DOTALL,
    )
    if triple_match:
        return triple_match.group(1).strip()

    # 3. Fallback: return text as-is
    return text
def extract_func_code(text: str) -> str:
    """
    Extracts the first top-level function definition from Python code.
    Returns ONLY the function scope.
    Returns empty string if extraction fails.
    """

    if not text or not text.strip():
        return ""

    try:
        tree = ast.parse(text)
    except SyntaxError:
        return ""

    # Find first top-level function
    for node in tree.body:
        if isinstance(node, ast.FunctionDef):
            try:
                return ast.unparse(node).strip()
            except Exception:
                return ""

    return ""

# =========================
# MAIN BENCHMARK
# =========================
def run_benchmark():
    results = defaultdict(lambda: defaultdict(lambda: defaultdict(int)))
    topic_results = defaultdict(
    lambda: defaultdict(lambda: {"success": 0, "total": 0}))
    total_tasks = len(tasks)

    for task_idx, user_prompt in tasks.items():
        print("\n" + "=" * 90)
        print(f"🧪 TASK {task_idx}  ({list(tasks.keys()).index(task_idx)+1}/{total_tasks})")
        print("=" * 90)
        print(user_prompt)

        prompt = build_model_input(user_prompt)

        for model_name, model in [("base", base_model), ("finetuned", ft_model)]:
            print(f"\n▶ MODEL: {model_name.upper()}")

            for temp in TEMPERATURES:
                
                print(f"  🔥 Temperature = {temp} | Generating {NUM_SAMPLES} samples at once...")

                batch_responses = generate_batched(model, prompt, temp, NUM_SAMPLES)

                for sample_idx, generated_raw in enumerate(batch_responses, 1):
                    print(f"    ➤ Processing Sample {sample_idx}/{NUM_SAMPLES}", end=" ")
                    clean_code = extract_raw_code(generated_raw)
                    func_code = extract_func_code(clean_code)
                    syntax_ok = check_syntax(clean_code)
                    runtime_ok = check_runtime(func_code)

                    passed, total = 0, 0
                    if syntax_ok and  runtime_ok and task_idx in TASK_TESTS:
                        passed, total = run_unit_tests(
                            code=func_code,
                            task_index=task_idx,
                            test_registry=TASK_TESTS,
                        )    
                    if task_idx in TASK_TESTS:
                        topic = TASK_TESTS[task_idx]["topic"]
                        
                        topic_results[model_name][topic]["total"] += len(TASK_TESTS[task_idx]["tests"])
                        topic_results[model_name][topic]["success"] += passed

                    print("-" * 40)
                    print(f"GENERATED CODE:\n{func_code}")
                    print("-" * 40)

                    results[model_name][temp]["total"] += 1
                    if syntax_ok:
                        results[model_name][temp]["syntax_ok"] += 1
                    if runtime_ok:
                        results[model_name][temp]["runtime_ok"] += 1
                    results[model_name][temp]["unit_passed"] += passed
                    results[model_name][temp]["unit_total"] += total
                    print(
                        f"| syntax={'OK' if syntax_ok else 'FAIL'} "
                        f"| runtime={'OK' if runtime_ok else 'FAIL'}"
                        f"| tests={f'{passed}/{total}' if syntax_ok and runtime_ok else 'N/A'}"
                    )

    # =========================
    # SUMMARY
    # =========================
    summary = {}
    for model in results:
        summary[model] = {}
        for temp in results[model]:
            total = results[model][temp]["total"]
            summary[model][temp] = {
                "syntax_rate": results[model][temp]["syntax_ok"] / total,
                "runtime_rate": results[model][temp]["runtime_ok"] / total,
                "unit_test_pass_rate": (
                results[model][temp].get("unit_passed", 0) /
                results[model][temp].get("unit_total", 1)
                if results[model][temp].get("unit_total", 0) > 0
                else 0.0
                ),
                "unit_tests_passed": results[model][temp].get("unit_passed", 0),
                "unit_tests_total": results[model][temp].get("unit_total", 0),
                "total_samples": total,
            }
            summary["topic_wise"] = {}
            # -------------------------
    # TOPIC-WISE SUMMARY
    # -------------------------
    summary["topic_wise"] = {}

    for model_name, topics in topic_results.items():
        summary["topic_wise"][model_name] = {}
        for topic, stats in topics.items():
            summary["topic_wise"][model_name][topic] = {
                "passed": stats["success"],
                "total": stats["total"]
            }



    with open(OUT_JSON, "w") as f:
        json.dump(summary, f, indent=2)

    print("\n" + "=" * 90)
    print("📊 BENCHMARK SUMMARY")
    print("=" * 90)
    print(json.dumps(summary, indent=2))



if __name__ == "__main__":
    run_benchmark()
