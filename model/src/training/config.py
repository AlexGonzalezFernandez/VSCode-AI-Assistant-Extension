# model/src/config.py
from dataclasses import dataclass
from pathlib import Path
import torch

@dataclass
class TrainingConfig:
    
    # Paths
    model_id: str = "Qwen/Qwen2.5-0.5B-Instruct"
    dataset_name: str = "alex2110/CodeAlpaca-20k-split"
    # Dynamic path handling to avoid "Can't find file" errors
    base_dir: Path = Path(__file__).resolve().parent.parent
    output_dir: Path = base_dir / "artifacts" / "results"
    merged_dir: Path = base_dir / "artifacts" / "merged-model"

    # Training Hyperparameters
    num_train_epochs: int = 3
    per_device_train_batch_size: int = 1
    gradient_accumulation_steps: int = 8
    learning_rate: float = 2e-4
    
    # LoRA Config
    lora_r: int = 16
    lora_alpha: int = 8
    lora_dropout: float = 0.1
    print("configuration done")
    def get_device(self):
        if torch.cuda.is_available(): return "cuda"
        if torch.backends.mps.is_available(): return "mps" # For Mac
        return "cpu"