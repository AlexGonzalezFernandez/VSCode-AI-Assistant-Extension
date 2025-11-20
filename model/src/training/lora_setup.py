from peft import LoraConfig
from .config import TrainingConfig
from trl import SFTConfig

class LoRASetup:

    def __init__(self, config: TrainingConfig):
        # This is where 'self.config' is set for the first time
        self.config = config

    def setup_lora(self):
        """Configures LoRA adapters."""
        print("Setting up LoRA configuration...")
        return LoraConfig(
            r=self.config.lora_r,
            lora_alpha=self.config.lora_alpha,
            lora_dropout=self.config.lora_dropout,
            bias="none",
            task_type="CAUSAL_LM"
        )

    def setup_sft_args(self):
        """Internal helper to create SFTConfig object from TrainingConfig."""
        print("Setting up SFT training arguments...")
        return SFTConfig(
            output_dir=str(self.config.output_dir),
            num_train_epochs=self.config.num_train_epochs,
            per_device_train_batch_size=self.config.per_device_train_batch_size,
            gradient_accumulation_steps=self.config.gradient_accumulation_steps,
            optim="adamw_torch", 
            learning_rate=self.config.learning_rate,
            logging_steps=10,
            fp16=False, # Set based on hardware (MPS vs CUDA)
            bf16=False,
            max_steps=-1,
            group_by_length=True,
            dataset_kwargs={'add_special_tokens': False, 'append_concat_token': False}
        )