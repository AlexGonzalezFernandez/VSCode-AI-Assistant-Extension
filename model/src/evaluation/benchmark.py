import argparse, time
from pathlib import Path
import torch
from transformers import AutoTokenizer, AutoModelForCausalLM
from datasets import load_dataset
import evaluate

def format_prompt(system: str, user: str) -> str:
    return (
        f"<|im_start|>system\n{system}<|im_end|>\n"
        f"<|im_start|>user\n{user}<|im_end|>\n"
        f"<|im_start|>assistant\n"
    )

def load_model_and_tokenizer(model_ref: str, device: str, fallback_tokenizer: str = None):
    # Try loading tokenizer from model_ref, fallback if fails
    try:
        tok = AutoTokenizer.from_pretrained(model_ref, trust_remote_code=True, use_fast=True)
    except (TypeError, OSError) as e:
        if fallback_tokenizer:
            print(f"Warning: Could not load tokenizer from {model_ref}, using fallback: {fallback_tokenizer}")
            tok = AutoTokenizer.from_pretrained(fallback_tokenizer, trust_remote_code=True, use_fast=True)
        else:
            raise e
    
    tok.pad_token = tok.eos_token
    tok.padding_side = "right"
    dtype = torch.float16 if device != "cpu" else torch.float32
    mdl = AutoModelForCausalLM.from_pretrained(
        model_ref,
        torch_dtype=dtype,
        low_cpu_mem_usage=True,
    )
    mdl.to(device)
    mdl.config.use_cache = False
    return mdl, tok

def generate(model, tokenizer, device, prompt, max_new_tokens=256, temperature=0.0):
    inputs = tokenizer(prompt, return_tensors="pt")
    inputs = {k: v.to(device) for k, v in inputs.items()}
    with torch.no_grad():
        out = model.generate(
            **inputs,
            max_new_tokens=max_new_tokens,
            do_sample=(temperature > 0.0),
            temperature=temperature,
        )
    gen_ids = out[0][inputs["input_ids"].shape[1]:]
    return tokenizer.decode(gen_ids, skip_special_tokens=True).strip()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base_id", default="Qwen/Qwen2-1.5B-Instruct")
    parser.add_argument("--finetuned_dir", default=None, help="Path to merged finetuned model")
    parser.add_argument("--dataset", default="sahil2801/CodeAlpaca-20k")
    parser.add_argument("--samples", type=int, default=100)
    parser.add_argument("--temperature", type=float, default=0.0)
    args = parser.parse_args()

    device = "cuda" if torch.cuda.is_available() else ("mps" if torch.backends.mps.is_available() else "cpu")
    print(f"Device: {device}")

    if args.finetuned_dir is None:
        src_dir = Path(__file__).resolve().parents[1]  # model/src
        args.finetuned_dir = str(src_dir / "artifacts" / "merged-model")

    print("Loading base model:", args.base_id)
    base_model, base_tok = load_model_and_tokenizer(args.base_id, device)

    print("Loading finetuned model:", args.finetuned_dir)
    ft_model, ft_tok = load_model_and_tokenizer(args.finetuned_dir, device, fallback_tokenizer=args.base_id)

    print("Loading dataset:", args.dataset)
    ds = load_dataset(args.dataset)["train"]
    if args.samples > len(ds):
        print(f"Requested {args.samples} > dataset size {len(ds)}; using full dataset.")
        args.samples = len(ds)
    ds = ds.shuffle(seed=42).select(range(args.samples))

    rouge = evaluate.load("rouge")
    bleu = evaluate.load("bleu")

    base_preds, ft_preds, refs = [], [], []
    base_times, ft_times = [], []

    system = "You are a helpful assistant for code tasks. Respond directly to the instruction."
    for i, ex in enumerate(ds):
        instr = ex.get("instruction", "")
        inp = ex.get("input", "")
        out_ref = ex.get("output", "")
        user = f"Instruction:\n{instr}\n\nInput:\n{inp}" if inp else f"Instruction:\n{instr}"
        prompt = format_prompt(system, user)

        t0 = time.perf_counter()
        base_out = generate(base_model, base_tok, device, prompt, temperature=args.temperature)
        base_times.append(time.perf_counter() - t0)

        t0 = time.perf_counter()
        ft_out = generate(ft_model, ft_tok, device, prompt, temperature=args.temperature)
        ft_times.append(time.perf_counter() - t0)

        base_preds.append(base_out)
        ft_preds.append(ft_out)
        refs.append(out_ref)

        if (i + 1) % 1 == 0:
            print(f"Processed {i+1}/{args.samples}")

    print("\n=== Metrics ===")
    base_rouge = rouge.compute(predictions=base_preds, references=refs)
    ft_rouge = rouge.compute(predictions=ft_preds, references=refs)
    base_bleu = bleu.compute(predictions=base_preds, references=[[r] for r in refs])
    ft_bleu = bleu.compute(predictions=ft_preds, references=[[r] for r in refs])

    print("Base ROUGE:", base_rouge)
    print("Finetuned ROUGE:", ft_rouge)
    print("Base BLEU:", base_bleu)
    print("Finetuned BLEU:", ft_bleu)
    print(f"Avg latency (s) Base: {sum(base_times)/len(base_times):.3f}")
    print(f"Avg latency (s) Finetuned: {sum(ft_times)/len(ft_times):.3f}")

if __name__ == "__main__":
    main()
