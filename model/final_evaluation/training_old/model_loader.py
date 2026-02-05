import torch
from transformers import AutoModelForCausalLM, AutoTokenizer
from .config import TrainingConfig

class ModelLoader:
    def __init__(self, config: TrainingConfig):
        self.config = config
        self.device = config.get_device()

    def load_base_model(self):
        """Loads the base model and tokenizer."""
        print(f"Loading base model on {self.device}...")
        self.model = AutoModelForCausalLM.from_pretrained(
            self.config.model_id, # always fetches unmodified Qwen weights
            device_map=self.device, # guaranteed new start for every training run
            torch_dtype=torch.float16,
            low_cpu_mem_usage=True
        )
        self.model.config.use_cache = False # Required for training
        
        self.tokenizer = AutoTokenizer.from_pretrained(
            self.config.model_id, 
            trust_remote_code=True
        )
        self.tokenizer.pad_token = self.tokenizer.eos_token
        self.tokenizer.padding_side = "right"
        return self.model, self.tokenizer, self.device