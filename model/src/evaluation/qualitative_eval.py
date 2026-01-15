import torch
import random
from tqdm import tqdm

def run_qualitative_evaluation(model, tokenizer, dataset, num_samples=200, max_new_tokens=512):
    """
    Evaluates the model using the ChatML training format.
    """
    print(f"\n🚀 Starting Qualitative Evaluation (ChatML Format) on {num_samples} samples...")
    model.eval()
    
    num_samples = min(num_samples, len(dataset))
    indices = random.sample(range(len(dataset)), num_samples)
    
    # Use the same prompt you have in your formatting_func
    SYSTEM_PROMPT = ( "You are a code refactoring assistant. "
            "Respond ONLY with the final refactored code in Python.")

    for i, idx in enumerate(indices):
        example = dataset[idx]
        
        # 1. Prepare parts (Mirrors your formatting_func)
        user_prompt = (example.get("instruction") or "").strip()
        original_code = (example.get("input") or "").strip()
        ground_truth = (example.get("output") or "").strip()

        # 2. Build the Prompt (System + User segments only)
        system_segment = f"<|im_start|>system\n{SYSTEM_PROMPT}<|im_end|>\n"
        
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
        
        # The prompt ends right where the assistant should start typing
        full_prompt = system_segment + user_segment + "<|im_start|>assistant\n"

        # 3. Inference
        inputs = tokenizer(full_prompt, return_tensors="pt").to(model.device)
        
        with torch.no_grad():
            generated_ids = model.generate(
                **inputs,
                max_new_tokens=max_new_tokens,
                temperature=0.1,
                do_sample=True,
                # Stop generation at the end of the assistant segment
                eos_token_id=tokenizer.encode("<|im_end|>")[0] 
            )
        
        # Decode only the NEW tokens
        generated_text = tokenizer.decode(generated_ids[0][inputs['input_ids'].shape[-1]:], skip_special_tokens=True)
        # Clean up any leftover ChatML tags if they appear
        prediction = generated_text.replace("<|im_end|>", "").strip()

        # 4. Display
        print(f"\n" + "="*80)
        print(f"📊 SAMPLE {i+1}/{num_samples} (Index: {idx})")
        print("="*80)
        print(f"\n[USER INSTRUCTION]:\n{user_prompt}")
        print(f"\n[ORIGINAL CODE]:\n{original_code}")
        print(f"\n" + "-"*40)
        print(f"[MODEL REFACTORED]:\n{prediction}")
        print(f"\n" + "-"*40)
        print(f"[EXPECTED (GT)]:\n{ground_truth}")

        if (i + 1) % 10 == 0:
            if input("\nContinue? (y/n): ").lower() == 'n': break