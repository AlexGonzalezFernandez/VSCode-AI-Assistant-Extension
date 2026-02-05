import json
import os

INPUT_JSONL = "holdout_manual_check_formatted.jsonl"
OUTPUT_JSONL = "holdout_def_only.jsonl"

ASSIST_MARKER = "<|im_start|>assistant\n"
END_MARKER = "<|im_end|>"

def extract_gt(text: str):
    if ASSIST_MARKER not in text:
        return ""
    after = text.split(ASSIST_MARKER, 1)[1]
    gt = after.split(END_MARKER, 1)[0].strip()
    return gt

kept = 0
total = 0

with open(INPUT_JSONL, "r", encoding="utf-8") as fin, \
     open(OUTPUT_JSONL, "w", encoding="utf-8") as fout:

    for line in fin:
        total += 1
        obj = json.loads(line)
        text = obj.get("text", "")
        gt = extract_gt(text)

        if gt.startswith("def "):
            fout.write(json.dumps(obj, ensure_ascii=False) + "\n")
            kept += 1

print(f"Filtered dataset written to: {OUTPUT_JSONL}")
print(f"Kept {kept}/{total} samples ({kept/total:.2%})")