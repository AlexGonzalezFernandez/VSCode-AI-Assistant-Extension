# model/src/trainer.py
from trl import SFTTrainer, SFTConfig
# Local dependencies for configuration and components
from .config import TrainingConfig
from .model_loader import ModelLoader 
from .lora_setup import LoRASetup
# Note: Reduced imports. No need for torch, AutoModelForCausalLM, PeftModel here.

class TrainingExecutor:
    """
    Handles the single responsibility of executing the SFTTrainer loop
    and saving the temporary LoRA adapter weights.
    """
    def __init__(self, config: TrainingConfig):
        # 1. Dependency Injection: Get configuration
        self.config = config
        
        # 2. Use ModelLoader to get model and tokenizer (SRP adherence)
        model_loader = ModelLoader(config)
        self.model, self.tokenizer, self.device = model_loader.load_base_model()
        print("Model and tokenizer loaded for training.")
        # 3. Instantiate LoRASetup for getting configs later
        self.lora_setup = LoRASetup(config)

    def execute_training(self, train_dataset,formatting_func):
        """
        Executes the SFT Training loop using models and configs provided by
        other components.
        """
        print(train_dataset.column_names)
        print(type(train_dataset[0].get("text")))
        print(train_dataset[0].get("text"))
        # 1. Get necessary configurations from the dedicated setup class
        peft_config = self.lora_setup.setup_lora()
        sft_args = self.lora_setup.setup_sft_args() # Helper method to simplify the flow
        print("Starting SFT training execution...")
        # 2. Initialize SFTTrainer
        trainer = SFTTrainer(
            model=self.model,
            args=sft_args,
            train_dataset=train_dataset,
            peft_config=peft_config,
            formatting_func=formatting_func,
        )
        
        print(f"Starting training on device: {self.device}...")
        trainer.train()
        
        # 3. Save only the adapter (ModelMerger handles the final merge)
        print(f"Saving temporary adapter weights to {self.config.output_dir}")
        trainer.model.save_pretrained(self.config.output_dir)
        self.tokenizer.save_pretrained(self.config.output_dir)

