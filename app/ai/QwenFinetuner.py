import math
from dataclasses import dataclass
from typing import Dict, List, Optional, Union

import torch
from datasets import load_dataset
from torch.utils.data import Dataset
from transformers import (
    AutoModelForCausalLM,
    AutoTokenizer,
    PreTrainedTokenizerBase,
    Trainer,
    TrainingArguments,
)


# -------------------------
# Config
# -------------------------

@dataclass
class QwenConfig:
    model_name: str = "Qwen/Qwen2-0.5B-Instruct"
    max_length: int = 1024
    train_batch_size: int = 1
    grad_accumulation_steps: int = 8
    num_train_epochs: int = 1
    learning_rate: float = 2e-5
    weight_decay: float = 0.01
    warmup_ratio: float = 0.03
    logging_steps: int = 50
    save_steps: int = 500
    save_total_limit: int = 2
    output_dir: str = "./qwen2-1_5b-finetuned"
    report_to: Optional[str] = "none"  # e.g. "wandb" if you want
    dataset_name: str = "tatsu-lab/alpaca"
    dataset_split: str = "train"
    system_prompt: str = "You are a helpful assistant."


# -------------------------
# Model & tokenizer wrapper
# -------------------------

class QwenModel:
    def __init__(self, config: QwenConfig):
        self.config = config
        self.device = self._choose_device()
        print(f"[LLM] Using device: {self.device}")

        self.tokenizer = AutoTokenizer.from_pretrained(
            self.config.model_name,
            trust_remote_code=True,
            use_fast=True,
        )
        # Padding setup
        if self.tokenizer.pad_token is None:
            self.tokenizer.pad_token = self.tokenizer.eos_token
        self.tokenizer.padding_side = "right"

        dtype = torch.float16 if self.device != "cpu" else torch.float32
        self.model = AutoModelForCausalLM.from_pretrained(
            self.config.model_name,
            torch_dtype=dtype,
            low_cpu_mem_usage=True,
        )

        self.model.to(self.device)
        self.model.config.use_cache = False

    @staticmethod
    def _choose_device() -> str:
        if torch.backends.mps.is_available():
            return "mps"
        elif torch.cuda.is_available():
            return "cuda"
        else:
            return "cpu"

    @staticmethod
    def format_prompt(system: str, user: str) -> str:
        """
        Chat-style prompt formatting for Qwen2-Instruct.
        """
        return (
            f"<|im_start|>system\n{system}<|im_end|>\n"
            f"<|im_start|>user\n{user}<|im_end|>\n"
            f"<|im_start|>assistant\n"
        )


# -------------------------
# Dataset / preprocessing
# -------------------------

class InstructionDataset(Dataset):
    """
    Wraps a Hugging Face dataset (e.g. tatsu-lab/alpaca) and turns it into
    tokenized examples for causal LM training.
    """

    def __init__(self, qwen_model: QwenModel, config: QwenConfig):
        self.qwen_model = qwen_model
        self.config = config
        self.tokenizer = qwen_model.tokenizer

        print(f"[DATA] Loading dataset: {config.dataset_name} ({config.dataset_split})")
        raw_dataset = load_dataset(config.dataset_name)[config.dataset_split]

        self.processed = raw_dataset.map(
            self._format_and_tokenize,
            remove_columns=raw_dataset.column_names,
        )

    def _format_and_tokenize(self, example: Dict) -> Dict:
        """
        Convert an instruction-style example to a single training string,
        then tokenize.
        Assumes fields: instruction, input, output (Alpaca format).
        """

        system = self.config.system_prompt
        instruction = example.get("instruction", "")
        _input = example.get("input", "")
        output = example.get("output", "")

        if _input:
            user_msg = instruction + "\n\n" + _input
        else:
            user_msg = instruction

        prompt = self.qwen_model.format_prompt(system, user_msg)
        full_text = prompt + output + self.tokenizer.eos_token

        tokenized = self.tokenizer(
            full_text,
            truncation=True,
            max_length=self.config.max_length,
            add_special_tokens=False,
        )

        return {
            "input_ids": tokenized["input_ids"],
            "attention_mask": tokenized["attention_mask"],
        }

    def __len__(self) -> int:
        return len(self.processed)

    def __getitem__(self, idx: int) -> Dict[str, List[int]]:
        return {
            "input_ids": self.processed[idx]["input_ids"],
            "attention_mask": self.processed[idx]["attention_mask"],
        }


# -------------------------
# Data collator
# -------------------------

class CausalLMDataCollator:
    """
    Pads a batch and creates labels for causal language modeling,
    masking padding tokens with -100.
    """

    def __init__(self, tokenizer: PreTrainedTokenizerBase):
        self.tokenizer = tokenizer

    def __call__(self, features: List[Dict[str, Union[List[int], torch.Tensor]]]) -> Dict[str, torch.Tensor]:
        batch = self.tokenizer.pad(
            features,
            padding=True,
            return_tensors="pt",
        )
        labels = batch["input_ids"].clone()
        labels[batch["attention_mask"] == 0] = -100
        batch["labels"] = labels
        return batch


# -------------------------
# Fine-tuner wrapper
# -------------------------

class QwenFineTuner:
    def __init__(self, qwen_model: QwenModel, dataset: InstructionDataset, config: QwenConfig):
        self.qwen_model = qwen_model
        self.dataset = dataset
        self.config = config

        self.data_collator = CausalLMDataCollator(qwen_model.tokenizer)

        fp16 = (qwen_model.device == "cuda")
        bf16 = False  # set to True if your GPU supports bf16 and you want it

        training_args = TrainingArguments(
            output_dir=config.output_dir,
            num_train_epochs=config.num_train_epochs,
            per_device_train_batch_size=config.train_batch_size,
            gradient_accumulation_steps=config.grad_accumulation_steps,
            learning_rate=config.learning_rate,
            weight_decay=config.weight_decay,
            warmup_ratio=config.warmup_ratio,
            logging_steps=config.logging_steps,
            save_steps=config.save_steps,
            save_total_limit=config.save_total_limit,
            fp16=fp16,
            bf16=bf16,
            report_to=None if config.report_to == "none" else config.report_to,
        )

        self.trainer = Trainer(
            model=self.qwen_model.model,
            args=training_args,
            train_dataset=self.dataset,
            data_collator=self.data_collator,
        )

    def train(self):
        print("[TRAIN] Starting training...")
        self.trainer.train()
        print("[TRAIN] Training finished.")

    def save(self):
        print(f"[TRAIN] Saving model to: {self.config.output_dir}")
        self.trainer.save_model(self.config.output_dir)
        self.qwen_model.tokenizer.save_pretrained(self.config.output_dir)


# -------------------------
# Optional: small helper
# -------------------------

def compute_perplexity_on_subset(qwen_model: QwenModel, dataset: InstructionDataset, num_examples: int = 100) -> float:
    """
    Optional helper to quickly measure perplexity on a small subset.
    """
    model = qwen_model.model
    tokenizer = qwen_model.tokenizer
    device = qwen_model.device

    model.eval()
    total_loss = 0.0
    total_tokens = 0

    with torch.no_grad():
        for idx in range(min(num_examples, len(dataset))):
            batch = dataset[idx]
            input_ids = torch.tensor([batch["input_ids"]], device=device)
            attention_mask = torch.tensor([batch["attention_mask"]], device=device)
            labels = input_ids.clone()
            labels[attention_mask == 0] = -100

            outputs = model(
                input_ids=input_ids,
                attention_mask=attention_mask,
                labels=labels,
            )
            loss = outputs.loss

            non_pad = (attention_mask == 1).sum().item()
            total_loss += loss.item() * non_pad
            total_tokens += non_pad

    avg_loss = total_loss / max(1, total_tokens)
    ppl = math.exp(avg_loss)
    print(f"[EVAL] Avg loss: {avg_loss:.4f}, Perplexity: {ppl:.2f}")
    return ppl
